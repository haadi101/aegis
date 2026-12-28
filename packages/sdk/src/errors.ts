import { CONTRACT_ERRORS } from "./constants.js";
import type { AegisErrorInfo } from "./types.js";

const CONTRACT_ERROR_PATTERNS = [
  /Error\(\s*Contract\s*,\s*#(\d+)\s*\)/i,
  /contract\s+error\s*#?(\d+)/i,
  /HostError:.*?#(\d+)/i,
];

function stringifyRawError(rawError: unknown): string {
  if (typeof rawError === "string") {
    return rawError;
  }
  if (rawError instanceof Error) {
    const parts = [rawError.message];
    const cause = (rawError as { cause?: unknown }).cause;
    if (cause !== undefined) {
      parts.push(stringifyRawError(cause));
    }
    const extras = (rawError as { extras?: unknown }).extras;
    if (extras !== undefined) {
      try {
        parts.push(JSON.stringify(extras));
      } catch {
        parts.push(String(extras));
      }
    }
    return parts.filter(Boolean).join(" | ");
  }
  if (rawError && typeof rawError === "object") {
    try {
      return JSON.stringify(rawError);
    } catch {
      return String(rawError);
    }
  }
  return String(rawError);
}

export class AegisContractError extends Error {
  readonly info: AegisErrorInfo;

  constructor(info: AegisErrorInfo) {
    const prefix = info.code !== null ? `[#${info.code} ${info.name}] ` : "";
    super(`${prefix}${info.message}`);
    this.name = "AegisContractError";
    this.info = info;
  }
}

/**
 * Parse a Soroban RPC / HostError / simulation error into a structured AegisErrorInfo object.
 */
export function decodeContractError(rawError: unknown): AegisErrorInfo {
  if (rawError instanceof AegisContractError) {
    return rawError.info;
  }

  const raw = stringifyRawError(rawError);

  for (const pattern of CONTRACT_ERROR_PATTERNS) {
    const match = raw.match(pattern);
    if (match?.[1]) {
      const code = Number.parseInt(match[1], 10);
      const spec = CONTRACT_ERRORS[code];
      if (spec) {
        return {
          code: spec.code,
          name: spec.name,
          title: spec.title,
          message: spec.message,
          raw,
        };
      }
      return {
        code,
        name: `UnknownContractError_${code}`,
        title: `Contract Error #${code}`,
        message: `Soroban contract returned unrecognized error code #${code}.`,
        raw,
      };
    }
  }

  if (/auth/i.test(raw) && /missing|invalid|unauthorized|signature/i.test(raw)) {
    return {
      code: null,
      name: "Unauthorized",
      title: "Authorization Failed",
      message: "Transaction lacked a required signature from the vault owner or registered agent.",
      raw,
    };
  }

  return {
    code: null,
    name: "UnknownError",
    title: "Transaction Error",
    message: raw || "An unknown Soroban or network error occurred.",
    raw,
  };
}
