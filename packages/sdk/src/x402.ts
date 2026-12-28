import type { Keypair } from "@stellar/stellar-sdk";
import type { AegisClient } from "./client.js";
import {
  TESTNET_NATIVE_XLM_SAC,
  X402_HEADERS,
  X402_PROTOCOL_VERSION,
  formatXlm,
  txUrl,
} from "./constants.js";
import type {
  ChallengePayload,
  X402Challenge,
  X402PaymentResult,
  X402VerificationProof,
} from "./types.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Initial hash constants & round constants (FIPS 180-4 / RFC 6234)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Synchronous, dependency-free SHA-256 returning a 64-character lowercase hex digest.
 * Works identically in Node.js, Edge runtimes, and browsers.
 */
export function sha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 =
        rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Generate a 64-character lowercase hex SHA-256 task hash.
 * If `seed` is provided, the output is deterministic for that seed.
 */
export function generateTaskHash(seed?: string): string {
  if (seed !== undefined) {
    return sha256Hex(seed);
  }
  const randomBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(randomBytes);
  const nonce = new Uint8Array(randomBytes.length + 8);
  nonce.set(randomBytes, 0);
  const ts = BigInt(Date.now());
  for (let i = 0; i < 8; i++) {
    nonce[randomBytes.length + i] = Number((ts >> BigInt(i * 8)) & 0xffn);
  }
  return sha256Hex(nonce);
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(input)) {
    throw new Error("Invalid base64url string");
  }
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 8) {
    throw new Error("Challenge secret must be at least 8 characters long");
  }
  const rawKey = encoder.encode(secret);
  return globalThis.crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export interface CreateChallengeOptions {
  contractId: string;
  recipient: string;
  amount: bigint | string;
  endpoint: string;
  secret: string;
  token?: string;
  assetSymbol?: string;
  network?: string;
  taskHash?: string;
  ttlSeconds?: number;
  nowSeconds?: number;
}

/**
 * Create a stateless HMAC-SHA256 signed HTTP 402 (aegis-x402-v1) challenge.
 * Uses Web Crypto API so it works in Node 20+, Next.js serverless, Edge, and browsers.
 */
export async function createChallenge(
  opts: CreateChallengeOptions,
): Promise<X402Challenge> {
  const token = opts.token ?? TESTNET_NATIVE_XLM_SAC;
  const assetSymbol = opts.assetSymbol ?? "XLM";
  const network = opts.network ?? "testnet";
  const amount = typeof opts.amount === "bigint" ? opts.amount.toString() : opts.amount;
  const taskHash = (opts.taskHash ?? generateTaskHash()).toLowerCase();
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttlSeconds = opts.ttlSeconds ?? 300;
  const expiresAt = nowSeconds + ttlSeconds;

  const payload: ChallengePayload = {
    protocol: X402_PROTOCOL_VERSION,
    network,
    contractId: opts.contractId,
    token,
    recipient: opts.recipient,
    amount,
    taskHash,
    endpoint: opts.endpoint,
    expiresAt,
  };

  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(opts.secret);
  const signature = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payloadB64),
  );
  const sigB64 = base64UrlEncode(new Uint8Array(signature));
  const challengeToken = `${payloadB64}.${sigB64}`;

  return {
    error: "Payment Required",
    protocol: X402_PROTOCOL_VERSION,
    network,
    contractId: opts.contractId,
    token,
    assetSymbol,
    recipient: opts.recipient,
    amount,
    amountFormatted: formatXlm(amount),
    taskHash,
    endpoint: opts.endpoint,
    expiresAt,
    challengeToken,
  };
}

export interface ChallengeVerificationResult {
  valid: boolean;
  payload?: ChallengePayload;
  error?: string;
}

/**
 * Verify a stateless HMAC-SHA256 challenge token's signature, structure, and expiration.
 */
export async function verifyChallengeToken(
  token: string,
  secret: string,
  options?: {
    nowSeconds?: number;
    expectedEndpoint?: string;
    expectedTaskHash?: string;
    expectedContractId?: string;
  },
): Promise<ChallengeVerificationResult> {
  if (!token || typeof token !== "string") {
    return { valid: false, error: "Missing challenge token" };
  }

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, error: "Malformed challenge token" };
  }

  const [payloadB64, sigB64] = parts;
  let sigBytes: Uint8Array;
  try {
    sigBytes = base64UrlDecode(sigB64);
  } catch {
    return { valid: false, error: "Invalid challenge signature encoding" };
  }

  try {
    const key = await importHmacKey(secret);
    const sigBuffer = sigBytes.buffer.slice(
      sigBytes.byteOffset,
      sigBytes.byteOffset + sigBytes.byteLength,
    ) as ArrayBuffer;
    const isSignatureValid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      encoder.encode(payloadB64),
    );
    if (!isSignatureValid) {
      return { valid: false, error: "Invalid challenge signature" };
    }
  } catch {
    return { valid: false, error: "Failed to verify challenge signature" };
  }

  let payload: ChallengePayload;
  try {
    const decoded = decoder.decode(base64UrlDecode(payloadB64));
    payload = JSON.parse(decoded) as ChallengePayload;
  } catch {
    return { valid: false, error: "Invalid challenge payload encoding" };
  }

  if (
    payload.protocol !== X402_PROTOCOL_VERSION ||
    typeof payload.contractId !== "string" ||
    typeof payload.recipient !== "string" ||
    typeof payload.token !== "string" ||
    typeof payload.amount !== "string" ||
    typeof payload.taskHash !== "string" ||
    typeof payload.endpoint !== "string" ||
    typeof payload.expiresAt !== "number"
  ) {
    return { valid: false, error: "Challenge payload missing required fields" };
  }

  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (nowSeconds > payload.expiresAt) {
    return { valid: false, error: "Challenge token has expired" };
  }

  if (options?.expectedEndpoint && payload.endpoint !== options.expectedEndpoint) {
    return {
      valid: false,
      error: `Challenge endpoint mismatch: expected ${options.expectedEndpoint}, got ${payload.endpoint}`,
    };
  }

  if (
    options?.expectedTaskHash &&
    payload.taskHash.toLowerCase() !== options.expectedTaskHash.toLowerCase()
  ) {
    return { valid: false, error: "Challenge taskHash mismatch" };
  }

  if (options?.expectedContractId && payload.contractId !== options.expectedContractId) {
    return { valid: false, error: "Challenge contractId mismatch" };
  }

  return { valid: true, payload };
}

export type X402StepEvent =
  | { step: "request"; url: string }
  | { step: "challenge"; status: number; challenge: X402Challenge }
  | { step: "paying"; challenge: X402Challenge; vaultId: string }
  | { step: "paid"; payment: X402PaymentResult }
  | { step: "retrying"; url: string; headers: Record<string, string> }
  | { step: "verified"; status: number; verification?: X402VerificationProof };

export interface X402FetchOptions {
  client: AegisClient;
  vaultId: bigint | number | string;
  agentKeypair: Keypair;
  fetchFn?: typeof fetch;
  headers?: Record<string, string>;
  method?: string;
  body?: BodyInit | null;
  maxAmountStroops?: bigint;
  explorerBaseUrl?: string;
  onStep?: (event: X402StepEvent) => void;
}

export interface X402FetchResult<T = unknown> {
  data: T;
  status: number;
  challenge?: X402Challenge;
  payment?: X402PaymentResult;
  verification?: X402VerificationProof;
}

/**
 * Full autonomous HTTP 402 (aegis-x402-v1) client loop:
 * 1. Request target URL
 * 2. On HTTP 402, parse challenge and execute Soroban `agent_pay` using delegated agent key
 * 3. Retry request with X-Aegis-* settlement proof headers
 * 4. Return verified payload, payment receipt, and proof metadata
 */
export async function x402Fetch<T = unknown>(
  url: string,
  options: X402FetchOptions,
): Promise<X402FetchResult<T>> {
  const fetchImpl = options.fetchFn ?? globalThis.fetch;
  if (!fetchImpl) {
    throw new Error("No fetch implementation available");
  }

  const vaultIdStr = options.vaultId.toString();
  const baseHeaders: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers ?? {}),
  };

  options.onStep?.({ step: "request", url });

  const initialRes = await fetchImpl(url, {
    method: options.method ?? "GET",
    headers: baseHeaders,
    body: options.body,
  });

  if (initialRes.status !== 402) {
    const data = (await initialRes.json()) as T;
    if (!initialRes.ok) {
      throw new Error(
        `Request failed with status ${initialRes.status}: ${JSON.stringify(data)}`,
      );
    }
    return { data, status: initialRes.status };
  }

  const challenge = (await initialRes.json()) as X402Challenge;
  if (challenge.protocol !== X402_PROTOCOL_VERSION) {
    throw new Error(
      `Unsupported HTTP 402 protocol: ${String(challenge.protocol)}`,
    );
  }
  if (!challenge.recipient || !challenge.amount || !challenge.taskHash || !challenge.challengeToken) {
    throw new Error("Incomplete HTTP 402 challenge payload");
  }

  const requiredAmount = BigInt(challenge.amount);
  if (
    options.maxAmountStroops !== undefined &&
    requiredAmount > options.maxAmountStroops
  ) {
    throw new Error(
      `Challenge price ${challenge.amount} stroops exceeds client safety limit ${options.maxAmountStroops.toString()}`,
    );
  }

  options.onStep?.({ step: "challenge", status: 402, challenge });
  options.onStep?.({ step: "paying", challenge, vaultId: vaultIdStr });

  const payResult = await options.client.agentPay(options.agentKeypair, {
    vaultId: options.vaultId,
    recipient: challenge.recipient,
    amount: requiredAmount,
    taskHash: challenge.taskHash,
  });

  const payment: X402PaymentResult = {
    txHash: payResult.txHash,
    vaultId: vaultIdStr,
    taskHash: challenge.taskHash,
    receipt: payResult.receipt,
    explorerUrl: txUrl(payResult.txHash, options.explorerBaseUrl),
  };

  options.onStep?.({ step: "paid", payment });

  const retryHeaders: Record<string, string> = {
    ...baseHeaders,
    [X402_HEADERS.txHash]: payment.txHash,
    [X402_HEADERS.vaultId]: vaultIdStr,
    [X402_HEADERS.taskHash]: challenge.taskHash,
    [X402_HEADERS.challenge]: challenge.challengeToken,
  };

  options.onStep?.({ step: "retrying", url, headers: retryHeaders });

  const paidRes = await fetchImpl(url, {
    method: options.method ?? "GET",
    headers: retryHeaders,
    body: options.body,
  });

  const body = (await paidRes.json()) as {
    verification?: X402VerificationProof;
  } & T;

  if (!paidRes.ok) {
    throw new Error(
      `Paid retry failed with status ${paidRes.status}: ${JSON.stringify(body)}`,
    );
  }

  options.onStep?.({
    step: "verified",
    status: paidRes.status,
    verification: body.verification,
  });

  return {
    data: body,
    status: paidRes.status,
    challenge,
    payment,
    verification: body.verification,
  };
}
