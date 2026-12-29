export const STELLAR_TESTNET = {
  network: "testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  nativeXlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  explorerBaseUrl: "https://stellar.expert/explorer/testnet",
  protocol: "aegis-x402-v1",
} as const;

export const STROOPS_PER_XLM = 10_000_000n;

export interface ContractErrorMeta {
  code: number;
  name: string;
  title: string;
  message: string;
}

export const CONTRACT_ERRORS: Record<number, ContractErrorMeta> = {
  1: {
    code: 1,
    name: "VaultNotFound",
    title: "Vault Not Found",
    message: "Vault ID does not exist on this Aegis contract.",
  },
  2: {
    code: 2,
    name: "VaultFrozen",
    title: "Vault Frozen",
    message: "Kill switch is armed. All agent spends are blocked on-chain while owner emergency withdraw remains active.",
  },
  3: {
    code: 3,
    name: "AgentNotRegistered",
    title: "Agent Not Registered",
    message: "This agent public key has no policy registered on the vault.",
  },
  4: {
    code: 4,
    name: "AgentRevoked",
    title: "Agent Revoked",
    message: "Agent policy has been revoked by the vault owner.",
  },
  5: {
    code: 5,
    name: "SessionExpired",
    title: "Session Expired",
    message: "Ledger timestamp exceeded the agent session expiry (expires_at).",
  },
  6: {
    code: 6,
    name: "InvalidAmount",
    title: "Invalid Amount",
    message: "Payment or transfer amount must be greater than zero stroops.",
  },
  7: {
    code: 7,
    name: "PerTxCapExceeded",
    title: "Per-Tx Cap Exceeded",
    message: "Requested payment exceeds the agent's strict per_tx_cap policy guardrail.",
  },
  8: {
    code: 8,
    name: "RecipientNotAllowed",
    title: "Recipient Not Allowed",
    message: "Destination address is not on the vault's on-chain allowed_recipients whitelist.",
  },
  9: {
    code: 9,
    name: "WindowCapExceeded",
    title: "Window Cap Exceeded",
    message: "Cumulative spend in the active rolling window would exceed window_cap.",
  },
  10: {
    code: 10,
    name: "InsufficientBalance",
    title: "Insufficient Balance",
    message: "Vault XLM balance is lower than the requested transfer amount.",
  },
  11: {
    code: 11,
    name: "TaskHashReplayed",
    title: "Task Hash Replayed",
    message: "A receipt already exists on-chain for this (vault_id, task_hash). Replay blocked.",
  },
  12: {
    code: 12,
    name: "InvalidPolicy",
    title: "Invalid Policy",
    message: "Policy violated invariants (per_tx_cap > 0, window_cap >= per_tx_cap, window_seconds > 0, expires_at > now).",
  },
  13: {
    code: 13,
    name: "TooManyPendingProposals",
    title: "Too Many Pending Proposals",
    message: "Agent already has 5 pending proposals awaiting owner review. Approve or reject one first.",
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
};

export interface PaidEndpointSpec {
  id: "stellar-brief" | "contract-risk" | "market-pulse" | "deep-audit";
  path: `/api/paid/${"stellar-brief" | "contract-risk" | "market-pulse" | "deep-audit"}`;
  title: string;
  subtitle: string;
  priceXlm: string;
  priceStroops: string;
  badge: string;
  accent: "cyan" | "emerald" | "amber" | "indigo";
}

export const PAID_ENDPOINTS: PaidEndpointSpec[] = [
  {
    id: "stellar-brief",
    path: "/api/paid/stellar-brief",
    title: "Stellar Network Brief",
    subtitle: "Live latest ledger, Soroban protocol version, fee stats & close-time telemetry.",
    priceXlm: "1.5",
    priceStroops: "15000000",
    badge: "HORIZON + RPC",
    accent: "cyan",
  },
  {
    id: "contract-risk",
    path: "/api/paid/contract-risk",
    title: "Contract Risk Audit",
    subtitle: "Live Soroban contract footprint, WASM health, and active vault policy posture.",
    priceXlm: "2.0",
    priceStroops: "20000000",
    badge: "SOROBAN AUDIT",
    accent: "amber",
  },
  {
    id: "market-pulse",
    path: "/api/paid/market-pulse",
    title: "XLM / USDC Market Pulse",
    subtitle: "Real-time Horizon testnet orderbook spread, depth, and liquidity snapshot.",
    priceXlm: "1.0",
    priceStroops: "10000000",
    badge: "ORDERBOOK",
    accent: "emerald",
  },
  {
    id: "deep-audit",
    path: "/api/paid/deep-audit",
    title: "Deep Audit (Owner Co-Sign)",
    subtitle: "Exceeds 2.00 XLM autonomous cap. Triggers Tier 2 owner approval via propose_payment.",
    priceXlm: "4.5",
    priceStroops: "45000000",
    badge: "TIER 2 APPROVAL",
    accent: "indigo",
  },
];

export interface PublicAppConfig {
  network: string;
  contractId: string;
  contractSource: "env" | "manifest" | "unset";
  nativeXlmSac: string;
  rpcUrl: string;
  horizonUrl: string;
  explorerBaseUrl: string;
  gatewayUrl: string | null;
  defaultMerchantAddress: string | null;
  demoVaultId: string | null;
  wasmHash: string | null;
  paidEndpoints: PaidEndpointSpec[];
}

export function xlmToStroops(xlm: string | number): bigint {
  const str = String(xlm).trim();
  if (!str || Number.isNaN(Number(str)) || Number(str) < 0) return 0n;
  const [wholeRaw, fracRaw = ""] = str.split(".");
  const whole = BigInt(wholeRaw || "0");
  const fracPadded = (fracRaw + "0000000").slice(0, 7);
  return whole * STROOPS_PER_XLM + BigInt(fracPadded);
}

export function stroopsToXlm(stroops: bigint | string | number, decimals = 2): string {
  const val = typeof stroops === "bigint" ? stroops : BigInt(String(stroops || "0"));
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const whole = abs / STROOPS_PER_XLM;
  const frac = abs % STROOPS_PER_XLM;
  if (decimals === 0) return `${neg ? "-" : ""}${whole.toString()}`;
  const fracStr = frac.toString().padStart(7, "0").slice(0, Math.min(7, decimals));
  const trimmed = fracStr.replace(/0+$/, "");
  if (decimals <= 2) {
    return `${neg ? "-" : ""}${whole.toString()}.${fracStr}`;
  }
  return trimmed ? `${neg ? "-" : ""}${whole.toString()}.${trimmed}` : `${neg ? "-" : ""}${whole.toString()}`;
}

export function shortenAddress(addr: string | null | undefined, head = 6, tail = 5): string {
  if (!addr) return "-";
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m ${rem.toString().padStart(2, "0")}s`;
  if (m > 0) return `${m}m ${rem.toString().padStart(2, "0")}s`;
  return `${rem}s`;
}

export function explorerTxUrl(txHash: string, base: string = STELLAR_TESTNET.explorerBaseUrl): string {
  return `${base}/tx/${txHash}`;
}

export function explorerContractUrl(contractId: string, base: string = STELLAR_TESTNET.explorerBaseUrl): string {
  return `${base}/contract/${contractId}`;
}

export function explorerAccountUrl(address: string, base: string = STELLAR_TESTNET.explorerBaseUrl): string {
  return `${base}/account/${address}`;
}
