import type { X402_PROTOCOL_VERSION } from "./constants.js";

export interface ContractErrorSpec {
  code: number;
  name: string;
  title: string;
  message: string;
}

export interface AegisErrorInfo {
  code: number | null;
  name: string;
  title: string;
  message: string;
  raw: string;
}

export interface PaidEndpoint {
  path: string;
  priceXlm: string;
  amountStroops: string;
  amountFormatted: string;
  title: string;
  description: string;
}

export interface Vault {
  id: bigint;
  owner: string;
  token: string;
  balance: bigint;
  frozen: boolean;
  createdAt: bigint;
}

export interface AgentPolicy {
  vaultId: bigint;
  agent: string;
  perTxCap: bigint;
  windowCap: bigint;
  windowSeconds: bigint;
  windowStart: bigint;
  windowSpent: bigint;
  allowedRecipients: string[];
  expiresAt: bigint;
  revoked: boolean;
  totalSpent: bigint;
  txCount: bigint;
}

export interface PaymentReceipt {
  vaultId: bigint;
  agent: string;
  recipient: string;
  token: string;
  amount: bigint;
  taskHash: string;
  timestamp: bigint;
}

export type ProposalStatus = "Pending" | "Approved" | "Rejected";

export interface PaymentProposal {
  id: bigint;
  vaultId: bigint;
  agent: string;
  recipient: string;
  token: string;
  amount: bigint;
  taskHash: string;
  status: ProposalStatus;
  createdAt: bigint;
  resolvedAt: bigint;
}

export interface PolicyParams {
  vaultId: bigint | number | string;
  agent: string;
  perTxCap: bigint | number | string;
  windowCap: bigint | number | string;
  windowSeconds: bigint | number | string;
  allowedRecipients: string[];
  expiresAt: bigint | number | string;
}

export interface AgentPayParams {
  vaultId: bigint | number | string;
  agent?: string;
  recipient: string;
  amount: bigint | number | string;
  taskHash: string;
}

export interface ChallengePayload {
  protocol: typeof X402_PROTOCOL_VERSION;
  network: string;
  contractId: string;
  token: string;
  recipient: string;
  amount: string;
  taskHash: string;
  endpoint: string;
  expiresAt: number;
}

export interface X402Challenge {
  error: "Payment Required";
  protocol: typeof X402_PROTOCOL_VERSION;
  network: string;
  contractId: string;
  token: string;
  assetSymbol: string;
  recipient: string;
  amount: string;
  amountFormatted: string;
  taskHash: string;
  endpoint: string;
  expiresAt: number;
  challengeToken: string;
}

export interface X402VerificationProof {
  verified: true;
  txHash: string;
  vaultId: string;
  taskHash: string;
  recipient: string;
  token: string;
  amount: string;
  amountFormatted: string;
  ledger?: number;
  explorerUrl: string;
  verifiedAt: string;
}

export interface X402PaymentResult {
  txHash: string;
  vaultId: string;
  taskHash: string;
  receipt: PaymentReceipt;
  explorerUrl: string;
}

export interface ReplayStore {
  has(vaultId: string, taskHash: string, txHash: string): boolean;
  record(vaultId: string, taskHash: string, txHash: string): void;
}
