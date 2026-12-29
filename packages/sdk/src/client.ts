import {
  Account,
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
import {
  TESTNET_FRIENDBOT_URL,
  TESTNET_HORIZON_URL,
  TESTNET_NATIVE_XLM_SAC,
  TESTNET_NETWORK_PASSPHRASE,
  TESTNET_RPC_URL,
} from "./constants.js";
import { AegisContractError, decodeContractError } from "./errors.js";
import type {
  AgentPayParams,
  AgentPolicy,
  PaymentProposal,
  PaymentReceipt,
  PolicyParams,
  ProposalStatus,
  Vault,
} from "./types.js";

const READONLY_SOURCE_ACCOUNT =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error(
      `Invalid BytesN<32> hex string: expected 64 hex chars, got "${hex}"`,
    );
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function toBigInt(value: bigint | number | string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  return BigInt(value.trim());
}

function toAddressScVal(address: string): xdr.ScVal {
  return Address.fromString(address.trim()).toScVal();
}

function toAddressVecScVal(addresses: string[]): xdr.ScVal {
  return xdr.ScVal.scvVec(addresses.map((addr) => toAddressScVal(addr)));
}

function toU64ScVal(value: bigint | number | string): xdr.ScVal {
  return nativeToScVal(toBigInt(value), { type: "u64" });
}

function toI128ScVal(value: bigint | number | string): xdr.ScVal {
  return nativeToScVal(toBigInt(value), { type: "i128" });
}

function toBytes32ScVal(hex: string): xdr.ScVal {
  return nativeToScVal(hexToBytes32(hex), { type: "bytes" });
}

function normalizeTaskHash(raw: unknown): string {
  if (raw instanceof Uint8Array) {
    return bytesToHex(raw);
  }
  if (typeof raw === "string") {
    return raw.toLowerCase().replace(/^0x/, "");
  }
  if (Array.isArray(raw)) {
    return bytesToHex(Uint8Array.from(raw as number[]));
  }
  throw new Error(`Unable to decode task_hash value: ${String(raw)}`);
}

export function parseVault(raw: unknown): Vault {
  const obj = raw as Record<string, unknown>;
  if (!obj || typeof obj !== "object") {
    throw new Error("Invalid Vault struct returned from contract");
  }
  return {
    id: BigInt(obj.id as bigint | number | string),
    owner: String(obj.owner),
    token: String(obj.token),
    balance: BigInt(obj.balance as bigint | number | string),
    frozen: Boolean(obj.frozen),
    createdAt: BigInt(obj.created_at as bigint | number | string),
  };
}

export function parseAgentPolicy(raw: unknown): AgentPolicy {
  const obj = raw as Record<string, unknown>;
  if (!obj || typeof obj !== "object") {
    throw new Error("Invalid AgentPolicy struct returned from contract");
  }
  const allowed = Array.isArray(obj.allowed_recipients)
    ? obj.allowed_recipients.map((item) => String(item))
    : [];
  return {
    vaultId: BigInt(obj.vault_id as bigint | number | string),
    agent: String(obj.agent),
    perTxCap: BigInt(obj.per_tx_cap as bigint | number | string),
    windowCap: BigInt(obj.window_cap as bigint | number | string),
    windowSeconds: BigInt(obj.window_seconds as bigint | number | string),
    windowStart: BigInt(obj.window_start as bigint | number | string),
    windowSpent: BigInt(obj.window_spent as bigint | number | string),
    allowedRecipients: allowed,
    expiresAt: BigInt(obj.expires_at as bigint | number | string),
    revoked: Boolean(obj.revoked),
    totalSpent: BigInt(obj.total_spent as bigint | number | string),
    txCount: BigInt(obj.tx_count as bigint | number | string),
  };
}

export function parsePaymentReceipt(raw: unknown): PaymentReceipt {
  const obj = raw as Record<string, unknown>;
  if (!obj || typeof obj !== "object") {
    throw new Error("Invalid PaymentReceipt struct returned from contract");
  }
  return {
    vaultId: BigInt(obj.vault_id as bigint | number | string),
    agent: String(obj.agent),
    recipient: String(obj.recipient),
    token: String(obj.token),
    amount: BigInt(obj.amount as bigint | number | string),
    taskHash: normalizeTaskHash(obj.task_hash),
    timestamp: BigInt(obj.timestamp as bigint | number | string),
  };
}

export function parsePaymentProposal(raw: unknown): PaymentProposal {
  const obj = raw as Record<string, unknown>;
  if (!obj || typeof obj !== "object") {
    throw new Error("Invalid PaymentProposal struct returned from contract");
  }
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
  return {
    id: BigInt(obj.id as bigint | number | string),
    vaultId: BigInt(obj.vault_id as bigint | number | string),
    agent: String(obj.agent),
    recipient: String(obj.recipient),
    token: String(obj.token),
    amount: BigInt(obj.amount as bigint | number | string),
    taskHash: normalizeTaskHash(obj.task_hash),
    status,
    createdAt: BigInt(obj.created_at as bigint | number | string),
    resolvedAt: BigInt(obj.resolved_at as bigint | number | string),
  };
}

export async function fundWithFriendbot(
  publicKey: string,
  friendbotUrl: string = TESTNET_FRIENDBOT_URL,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<{ funded: boolean; status: number; alreadyFunded?: boolean }> {
  const url = `${friendbotUrl.replace(/\/+$/, "")}/?addr=${encodeURIComponent(publicKey)}`;
  const res = await fetchFn(url);
  if (res.ok) {
    return { funded: true, status: res.status };
  }
  // Friendbot returns 400 with "createAccountAlreadyExist" if account is already funded
  const text = await res.text().catch(() => "");
  if (res.status === 400 && /alreadyexist/i.test(text)) {
    return { funded: true, status: res.status, alreadyFunded: true };
  }
  throw new Error(`Friendbot funding failed (${res.status}): ${text || res.statusText}`);
}

export interface AegisClientOptions {
  contractId: string;
  rpcUrl?: string;
  horizonUrl?: string;
  networkPassphrase?: string;
  defaultToken?: string;
  server?: rpc.Server;
  txTimeoutSeconds?: number;
}

export interface SubmittedTxResult {
  txHash: string;
  returnValue?: xdr.ScVal;
  ledger?: number;
}

export class AegisClient {
  readonly contractId: string;
  readonly rpcUrl: string;
  readonly horizonUrl: string;
  readonly networkPassphrase: string;
  readonly defaultToken: string;
  readonly server: rpc.Server;
  readonly contract: Contract;
  private readonly txTimeoutSeconds: number;

  constructor(options: AegisClientOptions) {
    this.contractId = options.contractId;
    this.rpcUrl = options.rpcUrl ?? TESTNET_RPC_URL;
    this.horizonUrl = options.horizonUrl ?? TESTNET_HORIZON_URL;
    this.networkPassphrase =
      options.networkPassphrase ?? TESTNET_NETWORK_PASSPHRASE;
    this.defaultToken = options.defaultToken ?? TESTNET_NATIVE_XLM_SAC;
    this.txTimeoutSeconds = options.txTimeoutSeconds ?? 45;
    this.server = options.server ?? new rpc.Server(this.rpcUrl, { allowHttp: this.rpcUrl.startsWith("http://") });
    this.contract = new Contract(this.contractId);
  }

  async getLatestLedger() {
    return this.server.getLatestLedger();
  }

  private async simulateRead(
    method: string,
    args: xdr.ScVal[],
    sourcePublicKey: string = READONLY_SOURCE_ACCOUNT,
  ): Promise<xdr.ScVal | undefined> {
    const account = new Account(sourcePublicKey, "0");
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new AegisContractError(decodeContractError(sim.error));
    }
    if (!rpc.Api.isSimulationSuccess(sim)) {
      throw new AegisContractError(
        decodeContractError(`Unexpected simulation result for ${method}`),
      );
    }
    return sim.result?.retval;
  }

  private async buildPreparedTx(
    sourcePublicKey: string,
    method: string,
    args: xdr.ScVal[],
  ) {
    const sourceAccount = await this.server.getAccount(sourcePublicKey);
    const tx = new TransactionBuilder(sourceAccount, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(Math.max(30, this.txTimeoutSeconds))
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new AegisContractError(decodeContractError(sim.error));
    }
    if (!rpc.Api.isSimulationSuccess(sim) && !rpc.Api.isSimulationRestore(sim)) {
      throw new AegisContractError(
        decodeContractError(`Unexpected simulation response for ${method}`),
      );
    }
    if (rpc.Api.isSimulationRestore(sim)) {
      throw new AegisContractError(
        decodeContractError(
          `Contract state for ${method} requires restoration before execution`,
        ),
      );
    }

    return rpc.assembleTransaction(tx, sim).build();
  }

  private async buildUnsignedXdr(
    sourcePublicKey: string,
    method: string,
    args: xdr.ScVal[],
  ): Promise<string> {
    const prepared = await this.buildPreparedTx(sourcePublicKey, method, args);
    return prepared.toXDR();
  }

  private async signAndSubmit(
    signer: Keypair,
    method: string,
    args: xdr.ScVal[],
  ): Promise<SubmittedTxResult> {
    const prepared = await this.buildPreparedTx(signer.publicKey(), method, args);
    prepared.sign(signer);
    return this.sendAndPoll(prepared);
  }

  async submitSignedTransaction(signedXdr: string): Promise<SubmittedTxResult> {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    return this.sendAndPoll(tx);
  }

  private async sendAndPoll(
    tx: ReturnType<typeof TransactionBuilder.fromXDR>,
  ): Promise<SubmittedTxResult> {
    const sendRes = await this.server.sendTransaction(tx);
    if (sendRes.status === "ERROR") {
      throw new AegisContractError(
        decodeContractError(sendRes.errorResult ?? sendRes),
      );
    }
    if (sendRes.status === "TRY_AGAIN_LATER") {
      throw new AegisContractError(
        decodeContractError("Transaction rejected with TRY_AGAIN_LATER"),
      );
    }

    const txHash = sendRes.hash;
    const deadline = Date.now() + this.txTimeoutSeconds * 1000;

    while (Date.now() < deadline) {
      const txRes = await this.server.getTransaction(txHash);
      if (txRes.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return {
          txHash,
          returnValue: txRes.returnValue,
          ledger: txRes.ledger,
        };
      }
      if (txRes.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new AegisContractError(
          decodeContractError(
            txRes.resultXdr ? txRes.resultXdr.toXDR("base64") : txRes,
          ),
        );
      }
      await new Promise((r) => setTimeout(r, 1000));
    }

    throw new Error(
      `Timed out waiting for transaction ${txHash} after ${this.txTimeoutSeconds}s`,
    );
  }

  // ---- Read-only contract views ----

  async getProposal(proposalId: bigint | number | string): Promise<PaymentProposal | null> {
    const retval = await this.simulateRead("get_proposal", [toU64ScVal(proposalId)]);
    if (!retval) return null;
    const native = scValToNative(retval);
    if (native === null || native === undefined) return null;
    return parsePaymentProposal(native);
  }

  async getVaultProposals(vaultId: bigint | number | string): Promise<bigint[]> {
    const retval = await this.simulateRead("get_vault_proposals", [toU64ScVal(vaultId)]);
    if (!retval) return [];
    const native = scValToNative(retval);
    if (!Array.isArray(native)) return [];
    return native.map((v) => BigInt(v as bigint | number | string));
  }

  async getPendingProposalCount(
    vaultId: bigint | number | string,
    agent: string,
  ): Promise<number> {
    const retval = await this.simulateRead("get_pending_proposal_count", [
      toU64ScVal(vaultId),
      toAddressScVal(agent),
    ]);
    if (!retval) return 0;
    return Number(scValToNative(retval) ?? 0);
  }

  async getVault(vaultId: bigint | number | string): Promise<Vault> {
    const retval = await this.simulateRead("get_vault", [toU64ScVal(vaultId)]);
    if (!retval) {
      throw new AegisContractError(decodeContractError("Error(Contract, #1)"));
    }
    return parseVault(scValToNative(retval));
  }

  async getAgentPolicy(
    vaultId: bigint | number | string,
    agent: string,
  ): Promise<AgentPolicy> {
    const retval = await this.simulateRead("get_agent_policy", [
      toU64ScVal(vaultId),
      toAddressScVal(agent),
    ]);
    if (!retval) {
      throw new AegisContractError(decodeContractError("Error(Contract, #3)"));
    }
    return parseAgentPolicy(scValToNative(retval));
  }

  async getReceipt(
    vaultId: bigint | number | string,
    taskHash: string,
  ): Promise<PaymentReceipt | null> {
    const retval = await this.simulateRead("get_receipt", [
      toU64ScVal(vaultId),
      toBytes32ScVal(taskHash),
    ]);
    if (!retval || retval.type === "scvVoid") {
      return null;
    }
    const native = scValToNative(retval);
    if (native === null || native === undefined) {
      return null;
    }
    return parsePaymentReceipt(native);
  }

  async getOwnerVaults(owner: string): Promise<bigint[]> {
    const retval = await this.simulateRead("get_owner_vaults", [
      toAddressScVal(owner),
    ]);
    if (!retval) return [];
    const native = scValToNative(retval);
    if (!Array.isArray(native)) return [];
    return native.map((v) => BigInt(v as bigint | number | string));
  }

  // ---- Unsigned XDR builders (for Freighter wallet signing) ----

  async buildUnsignedInitVault(
    owner: string,
    token: string = this.defaultToken,
  ): Promise<string> {
    return this.buildUnsignedXdr(owner, "init", [
      toAddressScVal(owner),
      toAddressScVal(token),
    ]);
  }

  async buildUnsignedDeposit(
    vaultId: bigint | number | string,
    from: string,
    amount: bigint | number | string,
  ): Promise<string> {
    return this.buildUnsignedXdr(from, "deposit", [
      toU64ScVal(vaultId),
      toAddressScVal(from),
      toI128ScVal(amount),
    ]);
  }

  async buildUnsignedWithdraw(
    vaultId: bigint | number | string,
    to: string,
    amount: bigint | number | string,
    owner?: string,
  ): Promise<string> {
    const source = owner ?? (await this.getVault(vaultId)).owner;
    return this.buildUnsignedXdr(source, "withdraw", [
      toU64ScVal(vaultId),
      toAddressScVal(to),
      toI128ScVal(amount),
    ]);
  }

  async buildUnsignedRegisterAgent(
    params: PolicyParams,
    owner?: string,
  ): Promise<string> {
    const source = owner ?? (await this.getVault(params.vaultId)).owner;
    return this.buildUnsignedXdr(source, "register_agent", [
      toU64ScVal(params.vaultId),
      toAddressScVal(params.agent),
      toI128ScVal(params.perTxCap),
      toI128ScVal(params.windowCap),
      toU64ScVal(params.windowSeconds),
      toAddressVecScVal(params.allowedRecipients),
      toU64ScVal(params.expiresAt),
    ]);
  }

  async buildUnsignedUpdatePolicy(
    params: PolicyParams,
    owner?: string,
  ): Promise<string> {
    const source = owner ?? (await this.getVault(params.vaultId)).owner;
    return this.buildUnsignedXdr(source, "update_policy", [
      toU64ScVal(params.vaultId),
      toAddressScVal(params.agent),
      toI128ScVal(params.perTxCap),
      toI128ScVal(params.windowCap),
      toU64ScVal(params.windowSeconds),
      toAddressVecScVal(params.allowedRecipients),
      toU64ScVal(params.expiresAt),
    ]);
  }

  async buildUnsignedRevokeAgent(
    vaultId: bigint | number | string,
    agent: string,
    owner?: string,
  ): Promise<string> {
    const source = owner ?? (await this.getVault(vaultId)).owner;
    return this.buildUnsignedXdr(source, "revoke_agent", [
      toU64ScVal(vaultId),
      toAddressScVal(agent),
    ]);
  }

  async buildUnsignedSetFrozen(
    vaultId: bigint | number | string,
    frozen: boolean,
    owner?: string,
  ): Promise<string> {
    const source = owner ?? (await this.getVault(vaultId)).owner;
    return this.buildUnsignedXdr(source, "set_frozen", [
      toU64ScVal(vaultId),
      nativeToScVal(frozen, { type: "bool" }),
    ]);
  }

  async buildUnsignedAgentPay(
    params: AgentPayParams & { agent: string },
  ): Promise<string> {
    return this.buildUnsignedXdr(params.agent, "agent_pay", [
      toU64ScVal(params.vaultId),
      toAddressScVal(params.agent),
      toAddressScVal(params.recipient),
      toI128ScVal(params.amount),
      toBytes32ScVal(params.taskHash),
    ]);
  }

  // ---- Signed write helpers ----

  async initVault(
    ownerKeypair: Keypair,
    token: string = this.defaultToken,
  ): Promise<{ vaultId: bigint; txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "init", [
      toAddressScVal(ownerKeypair.publicKey()),
      toAddressScVal(token),
    ]);
    if (!res.returnValue) {
      throw new Error("init succeeded without returning a vault_id");
    }
    const vaultId = BigInt(scValToNative(res.returnValue) as bigint | number | string);
    return { vaultId, txHash: res.txHash };
  }

  async deposit(
    fromKeypair: Keypair,
    vaultId: bigint | number | string,
    amount: bigint | number | string,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(fromKeypair, "deposit", [
      toU64ScVal(vaultId),
      toAddressScVal(fromKeypair.publicKey()),
      toI128ScVal(amount),
    ]);
    return { txHash: res.txHash };
  }

  async withdraw(
    ownerKeypair: Keypair,
    vaultId: bigint | number | string,
    to: string,
    amount: bigint | number | string,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "withdraw", [
      toU64ScVal(vaultId),
      toAddressScVal(to),
      toI128ScVal(amount),
    ]);
    return { txHash: res.txHash };
  }

  async registerAgent(
    ownerKeypair: Keypair,
    params: PolicyParams,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "register_agent", [
      toU64ScVal(params.vaultId),
      toAddressScVal(params.agent),
      toI128ScVal(params.perTxCap),
      toI128ScVal(params.windowCap),
      toU64ScVal(params.windowSeconds),
      toAddressVecScVal(params.allowedRecipients),
      toU64ScVal(params.expiresAt),
    ]);
    return { txHash: res.txHash };
  }

  async updatePolicy(
    ownerKeypair: Keypair,
    params: PolicyParams,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "update_policy", [
      toU64ScVal(params.vaultId),
      toAddressScVal(params.agent),
      toI128ScVal(params.perTxCap),
      toI128ScVal(params.windowCap),
      toU64ScVal(params.windowSeconds),
      toAddressVecScVal(params.allowedRecipients),
      toU64ScVal(params.expiresAt),
    ]);
    return { txHash: res.txHash };
  }

  async revokeAgent(
    ownerKeypair: Keypair,
    vaultId: bigint | number | string,
    agent: string,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "revoke_agent", [
      toU64ScVal(vaultId),
      toAddressScVal(agent),
    ]);
    return { txHash: res.txHash };
  }

  async setFrozen(
    ownerKeypair: Keypair,
    vaultId: bigint | number | string,
    frozen: boolean,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "set_frozen", [
      toU64ScVal(vaultId),
      nativeToScVal(frozen, { type: "bool" }),
    ]);
    return { txHash: res.txHash };
  }

  async agentPay(
    agentKeypair: Keypair,
    params: AgentPayParams,
  ): Promise<{ receipt: PaymentReceipt; txHash: string }> {
    const agentAddress = params.agent ?? agentKeypair.publicKey();
    const res = await this.signAndSubmit(agentKeypair, "agent_pay", [
      toU64ScVal(params.vaultId),
      toAddressScVal(agentAddress),
      toAddressScVal(params.recipient),
      toI128ScVal(params.amount),
      toBytes32ScVal(params.taskHash),
    ]);
    if (!res.returnValue) {
      throw new Error("agent_pay succeeded without returning a PaymentReceipt");
    }
    const receipt = parsePaymentReceipt(scValToNative(res.returnValue));
    return { receipt, txHash: res.txHash };
  }

  async proposePayment(
    agentKeypair: Keypair,
    params: AgentPayParams,
  ): Promise<{ proposal: PaymentProposal; txHash: string }> {
    const agentAddress = params.agent ?? agentKeypair.publicKey();
    const res = await this.signAndSubmit(agentKeypair, "propose_payment", [
      toU64ScVal(params.vaultId),
      toAddressScVal(agentAddress),
      toAddressScVal(params.recipient),
      toI128ScVal(params.amount),
      toBytes32ScVal(params.taskHash),
    ]);
    if (!res.returnValue) {
      throw new Error("propose_payment succeeded without returning a PaymentProposal");
    }
    const proposal = parsePaymentProposal(scValToNative(res.returnValue));
    return { proposal, txHash: res.txHash };
  }

  async approvePayment(
    ownerKeypair: Keypair,
    vaultId: bigint | number | string,
    proposalId: bigint | number | string,
  ): Promise<{ receipt: PaymentReceipt; txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "approve_payment", [
      toU64ScVal(vaultId),
      toU64ScVal(proposalId),
    ]);
    if (!res.returnValue) {
      throw new Error("approve_payment succeeded without returning a PaymentReceipt");
    }
    const receipt = parsePaymentReceipt(scValToNative(res.returnValue));
    return { receipt, txHash: res.txHash };
  }

  async rejectPayment(
    ownerKeypair: Keypair,
    vaultId: bigint | number | string,
    proposalId: bigint | number | string,
  ): Promise<{ txHash: string }> {
    const res = await this.signAndSubmit(ownerKeypair, "reject_payment", [
      toU64ScVal(vaultId),
      toU64ScVal(proposalId),
    ]);
    return { txHash: res.txHash };
  }
}
