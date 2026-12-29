import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { CONTRACT_ERRORS, STELLAR_TESTNET } from "./config";

export interface Vault {
  id: bigint;
  owner: string;
  token: string;
  balance: bigint;
  frozen: boolean;
  createdAt: number;
}

export interface AgentPolicy {
  vaultId: bigint;
  agent: string;
  perTxCap: bigint;
  windowCap: bigint;
  windowSeconds: number;
  windowStart: number;
  windowSpent: bigint;
  allowedRecipients: string[];
  expiresAt: number;
  revoked: boolean;
  totalSpent: bigint;
  txCount: number;
}

export interface PaymentReceipt {
  vaultId: bigint;
  agent: string;
  recipient: string;
  token: string;
  amount: bigint;
  taskHash: string;
  timestamp: number;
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
  createdAt: number;
  resolvedAt: number;
}

function parseProposal(raw: unknown): PaymentProposal | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const rawStatus = obj.status;
  let status: ProposalStatus = "Pending";
  if (rawStatus === 1 || rawStatus === 1n || rawStatus === "Approved") {
    status = "Approved";
  } else if (rawStatus === 2 || rawStatus === 2n || rawStatus === "Rejected") {
    status = "Rejected";
  } else if (Array.isArray(rawStatus) && typeof rawStatus[0] === "string") {
    if (rawStatus[0] === "Approved") status = "Approved";
    else if (rawStatus[0] === "Rejected") status = "Rejected";
  }
  const rawHash = obj.task_hash;
  const taskHash =
    rawHash instanceof Uint8Array
      ? bytesToHex(rawHash)
      : Array.isArray(rawHash)
        ? bytesToHex(Uint8Array.from(rawHash as number[]))
        : String(rawHash ?? "").toLowerCase();
  return {
    id: BigInt(String(obj.id ?? "0")),
    vaultId: BigInt(String(obj.vault_id ?? "0")),
    agent: String(obj.agent ?? ""),
    recipient: String(obj.recipient ?? ""),
    token: String(obj.token ?? ""),
    amount: BigInt(String(obj.amount ?? "0")),
    taskHash,
    status,
    createdAt: Number(obj.created_at ?? 0),
    resolvedAt: Number(obj.resolved_at ?? 0),
  };
}

export interface DecodedContractError {
  code: number | null;
  name: string;
  title: string;
  message: string;
  raw: string;
}

export interface TxResult<T = unknown> {
  txHash: string;
  ledger: number;
  returnValue: T;
}

export interface PolicyParams {
  perTxCap: bigint;
  windowCap: bigint;
  windowSeconds: number;
  allowedRecipients: string[];
  expiresAt: number;
}

export interface X402Challenge {
  error: string;
  protocol: string;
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

export type TxSigner = (xdrString: string) => Promise<string>;

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase().replace(/^0x/, "");
  if (clean.length !== 64 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error(`taskHash must be a 64-character hex string (got length ${clean.length})`);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function generateTaskHash(seed?: string): Promise<string> {
  const input = seed ?? `aegis:${Date.now()}:${crypto.randomUUID()}`;
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export function decodeContractError(rawError: unknown): DecodedContractError {
  const raw =
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === "string"
        ? rawError
        : JSON.stringify(rawError);

  // Match Soroban HostError patterns: Error(Contract, #7), Contract, #7, error(contract, #7)
  const contractCodeMatch =
    raw.match(/Error\(\s*Contract\s*,\s*#(\d+)\s*\)/i) ??
    raw.match(/Contract\s*,\s*#(\d+)/i) ??
    raw.match(/contract error\s*#?(\d+)/i);

  if (contractCodeMatch) {
    const code = parseInt(contractCodeMatch[1], 10);
    const meta = CONTRACT_ERRORS[code];
    if (meta) {
      return {
        code: meta.code,
        name: meta.name,
        title: meta.title,
        message: meta.message,
        raw,
      };
    }
    return {
      code,
      name: `ContractError_${code}`,
      title: `Contract Error #${code}`,
      message: `Soroban contract rejected transaction with Error(Contract, #${code}).`,
      raw,
    };
  }

  return {
    code: null,
    name: "RpcError",
    title: "Transaction Rejected",
    message: raw.slice(0, 260),
    raw,
  };
}

function toBigInt(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (typeof v === "string") return BigInt(v);
  return 0n;
}

function toNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string") return Number(v);
  return 0;
}

function toAddressString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof (v as { toString?: () => string }).toString === "function") {
    return (v as { toString: () => string }).toString();
  }
  return String(v);
}

function parseVault(raw: unknown): Vault {
  const obj = raw as Record<string, unknown>;
  return {
    id: toBigInt(obj.id),
    owner: toAddressString(obj.owner),
    token: toAddressString(obj.token),
    balance: toBigInt(obj.balance),
    frozen: Boolean(obj.frozen),
    createdAt: toNumber(obj.created_at),
  };
}

function parsePolicy(raw: unknown): AgentPolicy {
  const obj = raw as Record<string, unknown>;
  const recipients = Array.isArray(obj.allowed_recipients)
    ? obj.allowed_recipients.map(toAddressString)
    : [];
  return {
    vaultId: toBigInt(obj.vault_id),
    agent: toAddressString(obj.agent),
    perTxCap: toBigInt(obj.per_tx_cap),
    windowCap: toBigInt(obj.window_cap),
    windowSeconds: toNumber(obj.window_seconds),
    windowStart: toNumber(obj.window_start),
    windowSpent: toBigInt(obj.window_spent),
    allowedRecipients: recipients,
    expiresAt: toNumber(obj.expires_at),
    revoked: Boolean(obj.revoked),
    totalSpent: toBigInt(obj.total_spent),
    txCount: toNumber(obj.tx_count),
  };
}

function parseReceipt(raw: unknown): PaymentReceipt | null {
  if (raw === null || raw === undefined) return null;
  const obj = raw as Record<string, unknown>;
  if (!obj || typeof obj !== "object" || obj.vault_id === undefined) return null;
  const rawHash = obj.task_hash;
  let taskHash = "";
  if (rawHash instanceof Uint8Array) {
    taskHash = bytesToHex(rawHash);
  } else if (Array.isArray(rawHash)) {
    taskHash = bytesToHex(new Uint8Array(rawHash as number[]));
  } else if (typeof rawHash === "string") {
    taskHash = rawHash;
  }
  return {
    vaultId: toBigInt(obj.vault_id),
    agent: toAddressString(obj.agent),
    recipient: toAddressString(obj.recipient),
    token: toAddressString(obj.token),
    amount: toBigInt(obj.amount),
    taskHash,
    timestamp: toNumber(obj.timestamp),
  };
}

function encodeAddress(addr: string): xdr.ScVal {
  return Address.fromString(addr.trim()).toScVal();
}

function encodeU64(value: bigint | number): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

function encodeI128(value: bigint | number): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "i128" });
}

function encodeBool(value: boolean): xdr.ScVal {
  return nativeToScVal(Boolean(value), { type: "bool" });
}

function encodeAddressVec(addresses: string[]): xdr.ScVal {
  const clean = addresses.map((a) => a.trim()).filter(Boolean);
  return xdr.ScVal.scvVec(clean.map((a) => encodeAddress(a)));
}

function encodeBytes32(hex: string): xdr.ScVal {
  return xdr.ScVal.scvBytes(hexToBytes(hex) as unknown as Buffer);
}

export async function fundWithFriendbot(publicKey: string): Promise<void> {
  const url = `${STELLAR_TESTNET.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // Friendbot returns 400 if already funded on testnet (tolerate idempotently)
    if (body.includes("createAccountAlreadyExist")) return;
    throw new Error(`Friendbot funding failed (${res.status}): ${body.slice(0, 200)}`);
  }
}

export function keypairSigner(keypair: Keypair): TxSigner {
  return async (xdrString: string) => {
    const tx = TransactionBuilder.fromXDR(xdrString, STELLAR_TESTNET.networkPassphrase);
    tx.sign(keypair);
    return tx.toXDR();
  };
}

export class AegisWebClient {
  readonly contractId: string;
  readonly rpcUrl: string;
  readonly networkPassphrase: string;
  readonly server: rpc.Server;
  private readonly contract: Contract;

  constructor(contractId: string, rpcUrl: string = STELLAR_TESTNET.rpcUrl) {
    this.contractId = contractId;
    this.rpcUrl = rpcUrl;
    this.networkPassphrase = STELLAR_TESTNET.networkPassphrase;
    this.server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
    this.contract = new Contract(contractId);
  }

  async getLatestLedger(): Promise<{ sequence: number; protocolVersion: number }> {
    const latest = await this.server.getLatestLedger();
    return { sequence: latest.sequence, protocolVersion: Number(latest.protocolVersion) };
  }

  async getAccountXlmBalance(publicKey: string): Promise<string> {
    const res = await fetch(`${STELLAR_TESTNET.horizonUrl}/accounts/${encodeURIComponent(publicKey)}`);
    if (!res.ok) return "0.00";
    const data = (await res.json()) as {
      balances?: Array<{ asset_type: string; balance: string }>;
    };
    const native = data.balances?.find((b) => b.asset_type === "native");
    if (!native) return "0.00";
    return Number(native.balance).toFixed(2);
  }

  private async simulateRead(
    method: string,
    args: xdr.ScVal[],
    sourcePublicKey?: string
  ): Promise<xdr.ScVal | undefined> {
    const dummySource = sourcePublicKey ?? Keypair.random().publicKey();
    const account = sourcePublicKey
      ? await this.server.getAccount(sourcePublicKey)
      : {
          accountId: () => dummySource,
          sequenceNumber: () => "0",
          incrementSequenceNumber: () => {},
        };

    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(sim.error);
    }
    return sim.result?.retval;
  }

  private async waitForTransaction(txHash: string, timeoutMs = 45_000): Promise<rpc.Api.GetSuccessfulTransactionResponse> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const resp = await this.server.getTransaction(txHash);
      if (resp.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return resp;
      }
      if (resp.status === rpc.Api.GetTransactionStatus.FAILED) {
        const resultXdr = resp.resultXdr ? String(resp.resultXdr.toXDR("base64")) : "";
        throw new Error(`Transaction failed on-chain (hash=${txHash}). ${resultXdr}`);
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
    throw new Error(`Timed out waiting for Stellar transaction ${txHash}`);
  }

  private async invoke(
    sourcePublicKey: string,
    signer: TxSigner,
    method: string,
    args: xdr.ScVal[]
  ): Promise<TxResult<unknown>> {
    const account = await this.server.getAccount(sourcePublicKey);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(sim.error);
    }

    const prepared = rpc.assembleTransaction(tx, sim).build();
    const signedXdr = await signer(prepared.toXDR());
    const signedTx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    const sendRes = await this.server.sendTransaction(signedTx);

    if (sendRes.status === "ERROR") {
      const detail = sendRes.errorResult ? sendRes.errorResult.toXDR("base64") : "sendTransaction ERROR";
      throw new Error(`Failed to submit transaction: ${detail}`);
    }

    const finalResp = await this.waitForTransaction(sendRes.hash);
    const returnValue = finalResp.returnValue ? scValToNative(finalResp.returnValue) : undefined;
    return {
      txHash: sendRes.hash,
      ledger: finalResp.ledger,
      returnValue,
    };
  }

  // ---- Read methods ----

  async getVault(vaultId: bigint | number, source?: string): Promise<Vault> {
    const retval = await this.simulateRead("get_vault", [encodeU64(vaultId)], source);
    if (!retval) throw new Error("Empty response from get_vault");
    return parseVault(scValToNative(retval));
  }

  async getAgentPolicy(vaultId: bigint | number, agent: string, source?: string): Promise<AgentPolicy> {
    const retval = await this.simulateRead(
      "get_agent_policy",
      [encodeU64(vaultId), encodeAddress(agent)],
      source
    );
    if (!retval) throw new Error("Empty response from get_agent_policy");
    return parsePolicy(scValToNative(retval));
  }

  async getReceipt(vaultId: bigint | number, taskHash: string, source?: string): Promise<PaymentReceipt | null> {
    const retval = await this.simulateRead(
      "get_receipt",
      [encodeU64(vaultId), encodeBytes32(taskHash)],
      source
    );
    if (!retval) return null;
    if (retval.switch().name === "scvVoid") return null;
    return parseReceipt(scValToNative(retval));
  }

  async getOwnerVaults(owner: string): Promise<bigint[]> {
    const retval = await this.simulateRead("get_owner_vaults", [encodeAddress(owner)], owner);
    if (!retval) return [];
    const arr = scValToNative(retval);
    return Array.isArray(arr) ? arr.map(toBigInt) : [];
  }

  // ---- Write methods ----

  async initVault(owner: string, token: string, signer: TxSigner): Promise<TxResult<bigint>> {
    const res = await this.invoke(owner, signer, "init", [encodeAddress(owner), encodeAddress(token)]);
    return { ...res, returnValue: toBigInt(res.returnValue) };
  }

  async deposit(vaultId: bigint | number, from: string, amount: bigint, signer: TxSigner): Promise<TxResult<void>> {
    const res = await this.invoke(from, signer, "deposit", [
      encodeU64(vaultId),
      encodeAddress(from),
      encodeI128(amount),
    ]);
    return { ...res, returnValue: undefined };
  }

  async withdraw(vaultId: bigint | number, owner: string, to: string, amount: bigint, signer: TxSigner): Promise<TxResult<void>> {
    const res = await this.invoke(owner, signer, "withdraw", [
      encodeU64(vaultId),
      encodeAddress(to),
      encodeI128(amount),
    ]);
    return { ...res, returnValue: undefined };
  }

  async registerAgent(
    vaultId: bigint | number,
    owner: string,
    agent: string,
    policy: PolicyParams,
    signer: TxSigner
  ): Promise<TxResult<void>> {
    const res = await this.invoke(owner, signer, "register_agent", [
      encodeU64(vaultId),
      encodeAddress(agent),
      encodeI128(policy.perTxCap),
      encodeI128(policy.windowCap),
      encodeU64(policy.windowSeconds),
      encodeAddressVec(policy.allowedRecipients),
      encodeU64(policy.expiresAt),
    ]);
    return { ...res, returnValue: undefined };
  }

  async updatePolicy(
    vaultId: bigint | number,
    owner: string,
    agent: string,
    policy: PolicyParams,
    signer: TxSigner
  ): Promise<TxResult<void>> {
    const res = await this.invoke(owner, signer, "update_policy", [
      encodeU64(vaultId),
      encodeAddress(agent),
      encodeI128(policy.perTxCap),
      encodeI128(policy.windowCap),
      encodeU64(policy.windowSeconds),
      encodeAddressVec(policy.allowedRecipients),
      encodeU64(policy.expiresAt),
    ]);
    return { ...res, returnValue: undefined };
  }

  async revokeAgent(vaultId: bigint | number, owner: string, agent: string, signer: TxSigner): Promise<TxResult<void>> {
    const res = await this.invoke(owner, signer, "revoke_agent", [
      encodeU64(vaultId),
      encodeAddress(agent),
    ]);
    return { ...res, returnValue: undefined };
  }

  async setFrozen(vaultId: bigint | number, owner: string, frozen: boolean, signer: TxSigner): Promise<TxResult<void>> {
    const res = await this.invoke(owner, signer, "set_frozen", [
      encodeU64(vaultId),
      encodeBool(frozen),
    ]);
    return { ...res, returnValue: undefined };
  }

  async agentPay(
    vaultId: bigint | number,
    agent: string,
    recipient: string,
    amount: bigint,
    taskHash: string,
    signer: TxSigner
  ): Promise<TxResult<PaymentReceipt | null>> {
    const res = await this.invoke(agent, signer, "agent_pay", [
      encodeU64(vaultId),
      encodeAddress(agent),
      encodeAddress(recipient),
      encodeI128(amount),
      encodeBytes32(taskHash),
    ]);
    return { ...res, returnValue: parseReceipt(res.returnValue) };
  }

  async simulateAgentPay(
    vaultId: bigint | number,
    agent: string,
    recipient: string,
    amount: bigint,
    taskHash: string
  ): Promise<{ ok: boolean; error?: DecodedContractError }> {
    try {
      await this.simulateRead(
        "agent_pay",
        [
          encodeU64(vaultId),
          encodeAddress(agent),
          encodeAddress(recipient),
          encodeI128(amount),
          encodeBytes32(taskHash),
        ],
        agent
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: decodeContractError(err) };
    }
  }

  async getProposal(proposalId: bigint | number): Promise<PaymentProposal | null> {
    const retval = await this.simulateRead("get_proposal", [encodeU64(proposalId)]);
    if (!retval || retval.switch().name === "scvVoid") return null;
    return parseProposal(scValToNative(retval));
  }

  async getVaultProposals(vaultId: bigint | number): Promise<bigint[]> {
    const retval = await this.simulateRead("get_vault_proposals", [encodeU64(vaultId)]);
    if (!retval || retval.switch().name === "scvVoid") return [];
    const raw = scValToNative(retval);
    if (!Array.isArray(raw)) return [];
    return raw.map((id) => BigInt(String(id)));
  }

  async getPendingProposalCount(vaultId: bigint | number, agent: string): Promise<number> {
    const retval = await this.simulateRead("get_pending_proposal_count", [
      encodeU64(vaultId),
      encodeAddress(agent),
    ]);
    if (!retval || retval.switch().name === "scvVoid") return 0;
    return Number(scValToNative(retval) ?? 0);
  }

  async proposePayment(
    vaultId: bigint | number,
    agent: string,
    recipient: string,
    amount: bigint,
    taskHash: string,
    signer: TxSigner
  ): Promise<TxResult<PaymentProposal | null>> {
    const res = await this.invoke(agent, signer, "propose_payment", [
      encodeU64(vaultId),
      encodeAddress(agent),
      encodeAddress(recipient),
      encodeI128(amount),
      encodeBytes32(taskHash),
    ]);
    return { ...res, returnValue: parseProposal(res.returnValue) };
  }

  async approvePayment(
    vaultId: bigint | number,
    owner: string,
    proposalId: bigint | number,
    signer: TxSigner
  ): Promise<TxResult<PaymentReceipt | null>> {
    const res = await this.invoke(owner, signer, "approve_payment", [
      encodeU64(vaultId),
      encodeU64(proposalId),
    ]);
    return { ...res, returnValue: parseReceipt(res.returnValue) };
  }

  async rejectPayment(
    vaultId: bigint | number,
    owner: string,
    proposalId: bigint | number,
    signer: TxSigner
  ): Promise<TxResult<void>> {
    const res = await this.invoke(owner, signer, "reject_payment", [
      encodeU64(vaultId),
      encodeU64(proposalId),
    ]);
    return { ...res, returnValue: undefined };
  }
}
