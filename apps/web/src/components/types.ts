export type WalletMode = "sandbox" | "freighter" | "readonly";

export type AuditBadge =
  | "VERIFIED"
  | "INIT"
  | "DEPOSIT"
  | "WITHDRAW"
  | "POLICY"
  | "KILL SWITCH"
  | "REVOKED"
  | "UNFROZEN"
  | "REJECTED";

export interface AuditEntry {
  id: string;
  timestamp: string;
  badge: AuditBadge;
  errorCode?: number | null;
  action: string;
  amountXlm?: string;
  detail: string;
  txHash?: string;
  actor?: "owner" | "agent" | "system";
  taskHash?: string;
}

export interface InitStep {
  id: string;
  label: string;
  status: "pending" | "active" | "done" | "error";
  detail?: string;
  txHash?: string;
}

export interface TraceStep {
  id: string;
  phase: "402" | "SIGN" | "VERIFY" | "200" | "ATTACK" | "REJECT";
  title: string;
  status: "pending" | "active" | "ok" | "error";
  timestamp: string;
  detail?: string;
  json?: unknown;
  txHash?: string;
}

export interface AttackAttempt {
  id: string;
  timestamp: string;
  label: string;
  recipient: string;
  amountXlm: string;
  amountStroops: bigint;
  outcome: "blocked" | "permitted";
  errorCode: number | null;
  errorName: string;
  detail: string;
  executionKind: "simulation" | "submitted";
  txHash?: string;
  replayScenario?: "overlimit" | "rogue" | "freeze" | "replay" | "custom";
}

export interface UnlockedPayload {
  endpoint: string;
  title: string;
  data: Record<string, unknown>;
  verification: {
    vaultId: string;
    agent: string;
    recipient: string;
    amountFormatted: string;
    taskHash: string;
    txHash: string;
    ledger: number;
    explorerUrl: string;
    verifiedAt: string;
  };
}
