import type { ContractErrorSpec, PaidEndpoint } from "./types.js";

export const TESTNET_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";
export const TESTNET_FRIENDBOT_URL = "https://friendbot.stellar.org";
export const TESTNET_NATIVE_XLM_SAC =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const TESTNET_EXPLORER_BASE_URL =
  "https://stellar.expert/explorer/testnet";

export const XLM_DECIMALS = 7;
export const STROOPS_PER_XLM = 10_000_000n;
export const X402_PROTOCOL_VERSION = "aegis-x402-v1" as const;

export const X402_HEADERS = {
  txHash: "X-Aegis-Tx-Hash",
  vaultId: "X-Aegis-Vault-Id",
  taskHash: "X-Aegis-Task-Hash",
  challenge: "X-Aegis-Challenge",
} as const;

export function txUrl(
  hash: string,
  baseUrl: string = TESTNET_EXPLORER_BASE_URL,
): string {
  return `${baseUrl.replace(/\/+$/, "")}/tx/${hash}`;
}

export function contractUrl(
  contractId: string,
  baseUrl: string = TESTNET_EXPLORER_BASE_URL,
): string {
  return `${baseUrl.replace(/\/+$/, "")}/contract/${contractId}`;
}

export function accountUrl(
  address: string,
  baseUrl: string = TESTNET_EXPLORER_BASE_URL,
): string {
  return `${baseUrl.replace(/\/+$/, "")}/account/${address}`;
}

/**
 * Convert an XLM amount (string or number) into exact integer stroops (1 XLM = 10^7 stroops).
 */
export function xlmToStroops(xlm: string | number): bigint {
  const raw = typeof xlm === "number" ? xlm.toFixed(XLM_DECIMALS) : xlm.trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid XLM amount: "${raw}"`);
  }
  const [wholePart, fracPart = ""] = raw.split(".");
  if (fracPart.length > XLM_DECIMALS) {
    throw new Error(
      `XLM amount "${raw}" exceeds ${XLM_DECIMALS} decimal places`,
    );
  }
  const paddedFrac = fracPart.padEnd(XLM_DECIMALS, "0");
  return BigInt(wholePart) * STROOPS_PER_XLM + BigInt(paddedFrac || "0");
}

/**
 * Convert integer stroops into a normalized decimal XLM string (trimming trailing fractional zeros).
 */
export function stroopsToXlm(stroops: bigint | string | number): string {
  const value = typeof stroops === "bigint" ? stroops : BigInt(stroops);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / STROOPS_PER_XLM;
  const frac = (abs % STROOPS_PER_XLM)
    .toString()
    .padStart(XLM_DECIMALS, "0")
    .replace(/0+$/, "");
  const formatted = frac.length > 0 ? `${whole}.${frac}` : `${whole}`;
  return negative ? `-${formatted}` : formatted;
}

export function formatXlm(stroops: bigint | string | number): string {
  return `${stroopsToXlm(stroops)} XLM`;
}

export const PAID_ENDPOINTS: readonly PaidEndpoint[] = [
  {
    path: "/api/paid/stellar-brief",
    priceXlm: "1.5",
    amountStroops: "15000000",
    amountFormatted: "1.5 XLM",
    title: "Stellar Network Telemetry Brief",
    description:
      "Live Stellar network telemetry brief (latest ledger, fee stats, protocol version)",
  },
  {
    path: "/api/paid/contract-risk",
    priceXlm: "2.0",
    amountStroops: "20000000",
    amountFormatted: "2 XLM",
    title: "Soroban Contract Risk Inspection",
    description:
      "On-chain Soroban contract inspection & policy risk analysis",
  },
  {
    path: "/api/paid/market-pulse",
    priceXlm: "1.0",
    amountStroops: "10000000",
    amountFormatted: "1 XLM",
    title: "XLM/USDC Market Pulse",
    description:
      "Live XLM/USDC orderbook & liquidity snapshot from Horizon",
  },
  {
    path: "/api/paid/deep-audit",
    priceXlm: "4.5",
    amountStroops: "45000000",
    amountFormatted: "4.5 XLM",
    title: "Deep Soroban & Policy Audit",
    description:
      "Above-cap live Soroban ledger, WASM hash & contract inspection report (Tier 2 owner approval demo)",
  },
] as const;

export const PAID_ENDPOINT_MAP: Readonly<Record<string, PaidEndpoint>> =
  Object.fromEntries(PAID_ENDPOINTS.map((ep) => [ep.path, ep]));

export function getPaidEndpoint(path: string): PaidEndpoint | undefined {
  const normalized = path.split("?")[0].replace(/\/+$/, "");
  return PAID_ENDPOINT_MAP[normalized];
}

export const CONTRACT_ERRORS: Readonly<Record<number, ContractErrorSpec>> = {
  1: {
    code: 1,
    name: "VaultNotFound",
    title: "Vault Not Found",
    message: "Vault ID does not exist on this contract.",
  },
  2: {
    code: 2,
    name: "VaultFrozen",
    title: "Vault Frozen (Kill Switch)",
    message: "Vault is frozen by the owner kill switch; agent spends are blocked.",
  },
  3: {
    code: 3,
    name: "AgentNotRegistered",
    title: "Agent Not Registered",
    message: "Agent has no active policy registered on this vault.",
  },
  4: {
    code: 4,
    name: "AgentRevoked",
    title: "Agent Revoked",
    message: "Agent policy has been permanently revoked by the vault owner.",
  },
  5: {
    code: 5,
    name: "SessionExpired",
    title: "Session Expired",
    message: "Current ledger timestamp exceeds the agent policy expiration time.",
  },
  6: {
    code: 6,
    name: "InvalidAmount",
    title: "Invalid Amount",
    message: "Payment, deposit, or withdrawal amount must be strictly greater than zero.",
  },
  7: {
    code: 7,
    name: "PerTxCapExceeded",
    title: "Per-Transaction Cap Exceeded",
    message: "Requested payment exceeds the agent's per-transaction spend cap.",
  },
  8: {
    code: 8,
    name: "RecipientNotAllowed",
    title: "Recipient Not Whitelisted",
    message: "Recipient address is not in the vault's allowed_recipients whitelist.",
  },
  9: {
    code: 9,
    name: "WindowCapExceeded",
    title: "Rolling Window Cap Exceeded",
    message: "Cumulative spend in the active rolling window would exceed window_cap.",
  },
  10: {
    code: 10,
    name: "InsufficientBalance",
    title: "Insufficient Vault Balance",
    message: "Vault token balance is lower than the requested transfer amount.",
  },
  11: {
    code: 11,
    name: "TaskHashReplayed",
    title: "Task Hash Replayed",
    message: "This task_hash already has a settled payment receipt on this vault.",
  },
  12: {
    code: 12,
    name: "InvalidPolicy",
    title: "Invalid Policy Parameters",
    message:
      "Policy requires per_tx_cap > 0, window_cap >= per_tx_cap, window_seconds > 0, and expires_at in the future.",
  },
  13: {
    code: 13,
    name: "TooManyPendingProposals",
    title: "Too Many Pending Proposals",
    message:
      "Agent already has 5 pending proposals awaiting owner review. Approve or reject one first.",
  },
  14: {
    code: 14,
    name: "ProposalNotFound",
    title: "Proposal Not Found",
    message: "Proposal ID does not exist on this vault.",
  },
  15: {
    code: 15,
    name: "ProposalNotPending",
    title: "Proposal Already Resolved",
    message: "This proposal has already been approved or rejected.",
  },
} as const;
