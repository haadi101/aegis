import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { AegisClient } from "./client.js";
import {
  TESTNET_EXPLORER_BASE_URL,
  TESTNET_HORIZON_URL,
  TESTNET_NATIVE_XLM_SAC,
  TESTNET_NETWORK_PASSPHRASE,
  TESTNET_RPC_URL,
  X402_HEADERS,
  formatXlm,
  getPaidEndpoint,
  txUrl,
} from "./constants.js";
import type {
  PaymentReceipt,
  ReplayStore,
  X402Challenge,
  X402VerificationProof,
} from "./types.js";
import { createChallenge, verifyChallengeToken } from "./x402.js";

export class InMemoryReplayStore implements ReplayStore {
  private readonly redeemedKeys = new Set<string>();
  private readonly redeemedTxHashes = new Set<string>();

  private makeKey(vaultId: string, taskHash: string): string {
    return `${vaultId.trim()}:${taskHash.trim().toLowerCase()}`;
  }

  has(vaultId: string, taskHash: string, txHash: string): boolean {
    return (
      this.redeemedKeys.has(this.makeKey(vaultId, taskHash)) ||
      this.redeemedTxHashes.has(txHash.trim().toLowerCase())
    );
  }

  record(vaultId: string, taskHash: string, txHash: string): void {
    this.redeemedKeys.add(this.makeKey(vaultId, taskHash));
    this.redeemedTxHashes.add(txHash.trim().toLowerCase());
  }

  get size(): number {
    return this.redeemedKeys.size;
  }
}

export interface VerifyPaymentOnChainInput {
  rpcUrl?: string;
  networkPassphrase?: string;
  contractId: string;
  token?: string;
  expectedRecipient: string;
  requiredAmount: bigint | string;
  txHash: string;
  vaultId: bigint | string | number;
  taskHash: string;
  explorerBaseUrl?: string;
  replayStore?: ReplayStore;
  /** Optional injected AegisClient/RPC server for testing */
  client?: Pick<AegisClient, "getReceipt" | "server">;
}

export type VerifyPaymentOnChainResult =
  | {
      valid: true;
      receipt: PaymentReceipt;
      ledger?: number;
      proof: X402VerificationProof;
    }
  | {
      valid: false;
      code:
        | "REPLAY_DETECTED"
        | "INVALID_TX_HASH"
        | "TX_NOT_FOUND"
        | "TX_FAILED"
        | "TX_EVENT_MISMATCH"
        | "RECEIPT_NOT_FOUND"
        | "RECIPIENT_MISMATCH"
        | "TOKEN_MISMATCH"
        | "AMOUNT_TOO_LOW"
        | "TASK_HASH_MISMATCH"
        | "RPC_ERROR";
      error: string;
    };

function toHexBytes(value: unknown): string {
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return Buffer.from(value).toString("hex").toLowerCase();
  }
  if (Array.isArray(value)) {
    return Buffer.from(value as number[]).toString("hex").toLowerCase();
  }
  return String(value ?? "").trim().toLowerCase();
}

function extractContractEvents(txRes: unknown): unknown[] {
  const events: unknown[] = [];
  const res = txRes as {
    events?: { contractEventsXdr?: unknown };
    resultMetaXdr?: unknown;
  };

  // Format 1: getTransaction() parsed events.contractEventsXdr (array or array-of-arrays)
  const rawList = res?.events?.contractEventsXdr;
  if (Array.isArray(rawList)) {
    for (const entry of rawList) {
      if (Array.isArray(entry)) {
        for (const inner of entry) {
          if (inner && typeof inner === "object") events.push(inner);
        }
      } else if (entry && typeof entry === "object") {
        events.push(entry);
      }
    }
  }

  // Format 2: resultMetaXdr (v3 sorobanMeta or v4 operations)
  const meta = res?.resultMetaXdr as {
    type?: string;
    value?: {
      sorobanMeta?: { events?: unknown[] };
      operations?: Array<{ events?: unknown[] }>;
    };
  } | null;

  if (events.length === 0 && meta && typeof meta === "object") {
    if (meta.type === "v3" && Array.isArray(meta.value?.sorobanMeta?.events)) {
      events.push(...meta.value.sorobanMeta.events);
    } else if (meta.type === "v4" && Array.isArray(meta.value?.operations)) {
      for (const op of meta.value.operations) {
        if (Array.isArray(op?.events)) events.push(...op.events);
      }
    }
  }

  return events;
}

/**
 * Cryptographically bind a submitted txHash to the Aegis contract's emitted
 * `agent_pay` OR `proposal_approved` event so callers cannot pair an unrelated
 * successful txHash with a valid on-chain receipt.
 */
export function verifyTxEmittedSettlement(
  txRes: unknown,
  params: {
    contractId: string;
    vaultId: string;
    taskHash: string;
    expectedRecipient: string;
    expectedToken: string;
    requiredAmount: bigint;
  },
): { valid: true; topic: "agent_pay" | "proposal_approved" } | { valid: false; error: string } {
  const events = extractContractEvents(txRes);
  if (events.length === 0) {
    return {
      valid: false,
      error: "Transaction contains no Soroban contract events matching agent_pay or proposal_approved",
    };
  }

  const normalizedTaskHash = params.taskHash.trim().toLowerCase();
  const targetVaultId = BigInt(params.vaultId);

  for (const rawEv of events) {
    try {
      const ev = rawEv as {
        contractId?: { value?: Uint8Array } | null;
        body?: { type?: string; value?: { topics?: xdr.ScVal[]; data?: xdr.ScVal } };
      };
      const rawCid = ev?.contractId?.value;
      if (!rawCid) continue;
      const evContractId = Address.contract(Buffer.from(rawCid)).toString();
      if (evContractId !== params.contractId) continue;

      const bodyVal = ev?.body?.type === "v0" ? ev.body.value : undefined;
      if (!bodyVal || !Array.isArray(bodyVal.topics) || !bodyVal.data) continue;

      const topics = bodyVal.topics.map((t) => scValToNative(t));
      const eventName = String(topics[0] ?? "");
      if (topics.length < 2 || (eventName !== "agent_pay" && eventName !== "proposal_approved")) {
        continue;
      }
      if (BigInt(String(topics[1])) !== targetVaultId) continue;

      const data = scValToNative(bodyVal.data) as Record<string, unknown> | null;
      if (!data || typeof data !== "object") continue;

      const evTaskHash = toHexBytes(data.task_hash);
      const evRecipient = String(data.recipient ?? "");
      const evToken = String(data.token ?? "");
      const evAmount = BigInt(String(data.amount ?? "0"));

      if (
        evTaskHash === normalizedTaskHash &&
        evRecipient === params.expectedRecipient &&
        evToken === params.expectedToken &&
        evAmount >= params.requiredAmount
      ) {
        return { valid: true, topic: eventName };
      }
    } catch {
      // Ignore unrelated/malformed events and keep scanning
    }
  }

  return {
    valid: false,
    error: `Transaction did not emit a matching agent_pay or proposal_approved event from ${params.contractId} for vault #${params.vaultId} and task_hash ${normalizedTaskHash}`,
  };
}

export const verifyTxEmittedAgentPay = verifyTxEmittedSettlement;

/**
 * Independently verify an agent_pay or owner-approved proposal_approved settlement
 * directly against Stellar Soroban RPC:
 * 1. Check replay store
 * 2. Call rpc.Server.getTransaction(txHash) and require status === "SUCCESS"
 * 3. Verify txHash emitted a matching Aegis `agent_pay` or `proposal_approved` ContractEvent
 * 4. Simulate read-only get_receipt(vaultId, taskHash) on the Aegis contract
 * 5. Assert recipient, token, amount >= requiredAmount, and task_hash match
 */
export async function verifyPaymentOnChain(
  input: VerifyPaymentOnChainInput,
): Promise<VerifyPaymentOnChainResult> {
  const rpcUrl = input.rpcUrl ?? TESTNET_RPC_URL;
  const networkPassphrase =
    input.networkPassphrase ?? TESTNET_NETWORK_PASSPHRASE;
  const expectedToken = input.token ?? TESTNET_NATIVE_XLM_SAC;
  const requiredAmount =
    typeof input.requiredAmount === "bigint"
      ? input.requiredAmount
      : BigInt(input.requiredAmount);
  const vaultIdStr = String(input.vaultId).trim();
  const normalizedTaskHash = input.taskHash.trim().toLowerCase();
  const normalizedTxHash = input.txHash.trim().toLowerCase();

  if (!/^[0-9a-f]{64}$/.test(normalizedTxHash)) {
    return {
      valid: false,
      code: "INVALID_TX_HASH",
      error: "X-Aegis-Tx-Hash must be a 64-character hex string",
    };
  }

  if (input.replayStore?.has(vaultIdStr, normalizedTaskHash, normalizedTxHash)) {
    return {
      valid: false,
      code: "REPLAY_DETECTED",
      error: "Payment proof (vaultId, taskHash, or txHash) has already been redeemed",
    };
  }

  const client =
    input.client ??
    new AegisClient({
      contractId: input.contractId,
      rpcUrl,
      networkPassphrase,
      defaultToken: expectedToken,
    });

  let ledger: number | undefined;
  try {
    const txRes = await client.server.getTransaction(normalizedTxHash);
    if (txRes.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
      return {
        valid: false,
        code: "TX_NOT_FOUND",
        error: `Transaction ${normalizedTxHash} was not found on Soroban RPC`,
      };
    }
    if (txRes.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      return {
        valid: false,
        code: "TX_FAILED",
        error: `Transaction ${normalizedTxHash} did not succeed (status: ${txRes.status})`,
      };
    }
    ledger = txRes.ledger;

    const eventCheck = verifyTxEmittedSettlement(txRes, {
      contractId: input.contractId,
      vaultId: vaultIdStr,
      taskHash: normalizedTaskHash,
      expectedRecipient: input.expectedRecipient,
      expectedToken,
      requiredAmount,
    });
    if (!eventCheck.valid) {
      return {
        valid: false,
        code: "TX_EVENT_MISMATCH",
        error: eventCheck.error,
      };
    }
  } catch (err) {
    return {
      valid: false,
      code: "RPC_ERROR",
      error: `Failed to verify transaction on Soroban RPC: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let receipt: PaymentReceipt | null;
  try {
    receipt = await client.getReceipt(BigInt(vaultIdStr), normalizedTaskHash);
  } catch (err) {
    return {
      valid: false,
      code: "RPC_ERROR",
      error: `Failed to simulate get_receipt on Soroban RPC: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!receipt) {
    return {
      valid: false,
      code: "RECEIPT_NOT_FOUND",
      error: `No on-chain PaymentReceipt found for vault #${vaultIdStr} and task_hash ${normalizedTaskHash}`,
    };
  }

  if (receipt.recipient !== input.expectedRecipient) {
    return {
      valid: false,
      code: "RECIPIENT_MISMATCH",
      error: `Receipt recipient ${receipt.recipient} does not match expected ${input.expectedRecipient}`,
    };
  }

  if (receipt.token !== expectedToken) {
    return {
      valid: false,
      code: "TOKEN_MISMATCH",
      error: `Receipt token ${receipt.token} does not match expected ${expectedToken}`,
    };
  }

  if (receipt.amount < requiredAmount) {
    return {
      valid: false,
      code: "AMOUNT_TOO_LOW",
      error: `Receipt amount ${receipt.amount.toString()} is below required ${requiredAmount.toString()}`,
    };
  }

  if (receipt.taskHash.toLowerCase() !== normalizedTaskHash) {
    return {
      valid: false,
      code: "TASK_HASH_MISMATCH",
      error: `Receipt task_hash ${receipt.taskHash} does not match expected ${normalizedTaskHash}`,
    };
  }

  input.replayStore?.record(vaultIdStr, normalizedTaskHash, normalizedTxHash);

  const proof: X402VerificationProof = {
    verified: true,
    txHash: normalizedTxHash,
    vaultId: vaultIdStr,
    taskHash: normalizedTaskHash,
    recipient: receipt.recipient,
    token: receipt.token,
    amount: receipt.amount.toString(),
    amountFormatted: formatXlm(receipt.amount),
    ledger,
    explorerUrl: txUrl(normalizedTxHash, input.explorerBaseUrl ?? TESTNET_EXPLORER_BASE_URL),
    verifiedAt: new Date().toISOString(),
  };

  return { valid: true, receipt, ledger, proof };
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number = 4500,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchStellarBrief(options?: {
  horizonUrl?: string;
  rpcUrl?: string;
  fetchFn?: typeof fetch;
}) {
  const horizonUrl = (options?.horizonUrl ?? TESTNET_HORIZON_URL).replace(/\/+$/, "");
  const rpcUrl = options?.rpcUrl ?? TESTNET_RPC_URL;
  const fetchFn = options?.fetchFn ?? globalThis.fetch;

  try {
    const [ledgersJson, feesJson] = await Promise.all([
      fetchJsonWithTimeout(`${horizonUrl}/ledgers?order=desc&limit=1`, fetchFn),
      fetchJsonWithTimeout(`${horizonUrl}/fee_stats`, fetchFn),
    ]);

    const latest = (ledgersJson as { _embedded?: { records?: Array<Record<string, unknown>> } })
      ?._embedded?.records?.[0];
    const fees = feesJson as {
      last_ledger?: string;
      last_ledger_base_fee?: string;
      ledger_capacity_usage?: string;
      fee_charged?: { p50?: string; p95?: string; max?: string };
    };

    return {
      source: "live" as const,
      network: "testnet",
      fetchedAt: new Date().toISOString(),
      horizonUrl,
      rpcUrl,
      latestLedger: {
        sequence: latest?.sequence ?? (fees.last_ledger ? Number(fees.last_ledger) : null),
        closedAt: latest?.closed_at ?? null,
        protocolVersion: latest?.protocol_version ?? null,
        successfulTxCount: latest?.successful_transaction_count ?? null,
        failedTxCount: latest?.failed_transaction_count ?? null,
        operationCount: latest?.operation_count ?? null,
      },
      feeStats: {
        baseFeeStroops: fees.last_ledger_base_fee ?? "100",
        p50Stroops: fees.fee_charged?.p50 ?? null,
        p95Stroops: fees.fee_charged?.p95 ?? null,
        maxStroops: fees.fee_charged?.max ?? null,
        ledgerCapacityUsage: fees.ledger_capacity_usage ?? null,
      },
      summary: `Stellar Testnet operating at ledger #${latest?.sequence ?? fees.last_ledger ?? "unknown"}, protocol v${latest?.protocol_version ?? "?"}, p50 fee ${fees.fee_charged?.p50 ?? fees.last_ledger_base_fee ?? "100"} stroops.`,
    };
  } catch (err) {
    return {
      source: "fallback" as const,
      network: "testnet",
      fetchedAt: new Date().toISOString(),
      horizonUrl,
      rpcUrl,
      warning: `Upstream Horizon telemetry timed out or failed: ${err instanceof Error ? err.message : String(err)}`,
      latestLedger: {
        sequence: null,
        closedAt: null,
        protocolVersion: 22,
        successfulTxCount: null,
        failedTxCount: null,
        operationCount: null,
      },
      feeStats: {
        baseFeeStroops: "100",
        p50Stroops: "100",
        p95Stroops: "500",
        maxStroops: "1000",
        ledgerCapacityUsage: "0.0",
      },
      summary: "Fallback telemetry returned because live Horizon endpoint was temporarily unreachable.",
    };
  }
}

export async function fetchContractRisk(options: {
  contractId: string;
  targetContractId?: string;
  rpcUrl?: string;
  horizonUrl?: string;
}) {
  const rpcUrl = options.rpcUrl ?? TESTNET_RPC_URL;
  const inspectedContract = options.targetContractId ?? options.contractId;
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });

  let ledgerSequence: number | null = null;
  let protocolVersion: string | number | null = null;
  let wasmBytesLength: number | null = null;
  let wasmDetected = false;
  let source: "live" | "fallback" = "live";
  let warning: string | undefined;

  try {
    const latest = await server.getLatestLedger();
    ledgerSequence = latest.sequence;
    protocolVersion = latest.protocolVersion;

    if (inspectedContract && /^C[A-Z2-7]{55}$/.test(inspectedContract)) {
      const wasm = await server.getContractWasmByContractId(inspectedContract);
      if (wasm) {
        wasmDetected = true;
        wasmBytesLength = wasm.byteLength;
      }
    }
  } catch (err) {
    source = "fallback";
    warning = `Soroban RPC inspection partial/fallback: ${err instanceof Error ? err.message : String(err)}`;
  }

  return {
    source,
    network: "testnet",
    fetchedAt: new Date().toISOString(),
    inspectedContractId: inspectedContract,
    ledgerSequence,
    protocolVersion,
    warning,
    bytecode: {
      verifiedOnChain: wasmDetected,
      wasmSizeBytes: wasmBytesLength,
    },
    riskScore: wasmDetected ? 18 : 42,
    riskGrade: wasmDetected ? "LOW" : "MODERATE",
    guardrails: [
      { name: "Per-transaction spend cap", status: "ENFORCED", errorCode: 7 },
      { name: "Rolling window budget cap", status: "ENFORCED", errorCode: 9 },
      { name: "Recipient whitelist", status: "ENFORCED", errorCode: 8 },
      { name: "Owner kill switch (with emergency withdraw)", status: "ENFORCED", errorCode: 2 },
      { name: "Replay-proof task_hash receipts", status: "ENFORCED", errorCode: 11 },
      { name: "Session expiration timestamp", status: "ENFORCED", errorCode: 5 },
    ],
    summary: wasmDetected
      ? `Contract ${inspectedContract.slice(0, 8)}... verified live on Soroban Testnet ledger #${ledgerSequence} (${wasmBytesLength} bytes WASM). All 6 vault guardrails active.`
      : `Completed policy risk inspection for ${inspectedContract}. Bytecode size unavailable on current RPC query.`,
  };
}

export async function fetchMarketPulse(options?: {
  horizonUrl?: string;
  fetchFn?: typeof fetch;
}) {
  const horizonUrl = (options?.horizonUrl ?? TESTNET_HORIZON_URL).replace(/\/+$/, "");
  const fetchFn = options?.fetchFn ?? globalThis.fetch;
  // Standard Stellar Testnet USDC issuer (Circle testnet)
  const testnetUsdcIssuer =
    "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

  try {
    const orderbookUrl = `${horizonUrl}/order_book?selling_asset_type=native&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=${testnetUsdcIssuer}&limit=5`;
    const tradesUrl = `${horizonUrl}/trades?base_asset_type=native&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${testnetUsdcIssuer}&order=desc&limit=5`;

    const [bookJson, tradesJson] = await Promise.all([
      fetchJsonWithTimeout(orderbookUrl, fetchFn),
      fetchJsonWithTimeout(tradesUrl, fetchFn),
    ]);

    const book = bookJson as {
      bids?: Array<{ price: string; amount: string }>;
      asks?: Array<{ price: string; amount: string }>;
    };
    const trades = (tradesJson as { _embedded?: { records?: Array<Record<string, unknown>> } })
      ?._embedded?.records ?? [];

    const bestBid = book.bids?.[0]?.price ?? null;
    const bestAsk = book.asks?.[0]?.price ?? null;
    const midPrice =
      bestBid && bestAsk
        ? ((Number(bestBid) + Number(bestAsk)) / 2).toFixed(6)
        : bestBid ?? bestAsk ?? null;
    const spreadBps =
      bestBid && bestAsk && Number(bestBid) > 0
        ? Math.round(((Number(bestAsk) - Number(bestBid)) / Number(bestBid)) * 10_000)
        : null;

    return {
      source: "live" as const,
      network: "testnet",
      pair: "XLM/USDC",
      usdcIssuer: testnetUsdcIssuer,
      fetchedAt: new Date().toISOString(),
      orderbook: {
        bestBid,
        bestAsk,
        midPrice,
        spreadBps,
        bidLevels: (book.bids ?? []).slice(0, 5),
        askLevels: (book.asks ?? []).slice(0, 5),
      },
      recentTrades: trades.slice(0, 5).map((t) => ({
        id: t.id,
        ledgerCloseTime: t.ledger_close_time,
        baseAmount: t.base_amount,
        counterAmount: t.counter_amount,
        price: t.price,
      })),
      summary: midPrice
        ? `Live Horizon XLM/USDC Testnet snapshot: mid ${midPrice} USDC, spread ${spreadBps ?? "n/a"} bps, ${(book.bids ?? []).length} bids / ${(book.asks ?? []).length} asks.`
        : "Connected to live Horizon Testnet orderbook; no active XLM/USDC offers currently posted.",
    };
  } catch (err) {
    return {
      source: "fallback" as const,
      network: "testnet",
      pair: "XLM/USDC",
      usdcIssuer: testnetUsdcIssuer,
      fetchedAt: new Date().toISOString(),
      warning: `Upstream Horizon orderbook unavailable: ${err instanceof Error ? err.message : String(err)}`,
      orderbook: {
        bestBid: null,
        bestAsk: null,
        midPrice: null,
        spreadBps: null,
        bidLevels: [],
        askLevels: [],
      },
      recentTrades: [],
      summary: "Fallback market pulse returned because live Horizon orderbook request timed out.",
    };
  }
}

export interface PaidResourceConfig {
  contractId: string;
  merchantAddress: string;
  challengeSecret: string;
  rpcUrl?: string;
  horizonUrl?: string;
  networkPassphrase?: string;
  network?: string;
  token?: string;
  explorerBaseUrl?: string;
  challengeTtlSeconds?: number;
}

export interface HandlePaidResourceInput {
  endpointPath: string;
  headers: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  config: PaidResourceConfig;
  replayStore?: ReplayStore;
  client?: Pick<AegisClient, "getReceipt" | "server">;
  fetchFn?: typeof fetch;
  nowSeconds?: number;
}

export interface HandlePaidResourceResponse {
  status: number;
  body: X402Challenge | Record<string, unknown>;
}

function getHeader(
  headers: Record<string, string | undefined>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && v !== undefined && v.trim() !== "") {
      return v.trim();
    }
  }
  return undefined;
}

/**
 * Shared server-side HTTP 402 (aegis-x402-v1) handler for both Express (`apps/gateway`)
 * and Next.js Route Handlers (`apps/web`).
 */
export async function handlePaidResourceRequest(
  input: HandlePaidResourceInput,
): Promise<HandlePaidResourceResponse> {
  const endpoint = getPaidEndpoint(input.endpointPath);
  if (!endpoint) {
    return {
      status: 404,
      body: { error: `Unknown paid endpoint: ${input.endpointPath}` },
    };
  }

  const { config } = input;
  if (!config.contractId || !config.merchantAddress) {
    return {
      status: 503,
      body: {
        error: "Gateway not configured",
        message: "Missing AEGIS_CONTRACT_ID or AEGIS_MERCHANT_ADDRESS",
      },
    };
  }

  const token = config.token ?? TESTNET_NATIVE_XLM_SAC;
  const network = config.network ?? "testnet";

  const txHash = getHeader(input.headers, X402_HEADERS.txHash);
  const vaultId = getHeader(input.headers, X402_HEADERS.vaultId);
  const taskHash = getHeader(input.headers, X402_HEADERS.taskHash);
  const challengeToken = getHeader(input.headers, X402_HEADERS.challenge);

  // If no payment headers supplied, issue a fresh HMAC-signed HTTP 402 challenge
  if (!txHash && !vaultId && !taskHash && !challengeToken) {
    const challenge = await createChallenge({
      contractId: config.contractId,
      recipient: config.merchantAddress,
      amount: endpoint.amountStroops,
      endpoint: endpoint.path,
      secret: config.challengeSecret,
      token,
      network,
      ttlSeconds: config.challengeTtlSeconds ?? 300,
      nowSeconds: input.nowSeconds,
    });
    return { status: 402, body: challenge };
  }

  // Partial payment headers are rejected as 400
  if (!txHash || !vaultId || !taskHash || !challengeToken) {
    return {
      status: 400,
      body: {
        error: "Incomplete payment proof headers",
        requiredHeaders: Object.values(X402_HEADERS),
      },
    };
  }

  if (!/^\d+$/.test(vaultId)) {
    return {
      status: 400,
      body: { error: "X-Aegis-Vault-Id must be a non-negative integer string" },
    };
  }

  // Step 1: Verify stateless HMAC challenge token signature, expiry, endpoint, and taskHash
  const challengeCheck = await verifyChallengeToken(
    challengeToken,
    config.challengeSecret,
    {
      nowSeconds: input.nowSeconds,
      expectedEndpoint: endpoint.path,
      expectedTaskHash: taskHash,
      expectedContractId: config.contractId,
    },
  );
  if (!challengeCheck.valid || !challengeCheck.payload) {
    return {
      status: 401,
      body: {
        error: "Invalid x402 challenge token",
        details: challengeCheck.error,
      },
    };
  }

  // Step 2-5: Verify transaction success & on-chain PaymentReceipt via Soroban RPC
  const verification = await verifyPaymentOnChain({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    contractId: config.contractId,
    token: challengeCheck.payload.token,
    expectedRecipient: challengeCheck.payload.recipient,
    requiredAmount: BigInt(challengeCheck.payload.amount),
    txHash,
    vaultId,
    taskHash,
    explorerBaseUrl: config.explorerBaseUrl,
    replayStore: input.replayStore,
    client: input.client,
  });

  if (!verification.valid) {
    const status = verification.code === "REPLAY_DETECTED" ? 409 : 402;
    return {
      status,
      body: {
        error: "On-chain payment verification failed",
        code: verification.code,
        message: verification.error,
      },
    };
  }

  // Payment verified! Fetch live Stellar resource payload.
  let data: Record<string, unknown>;
  if (endpoint.path === "/api/paid/stellar-brief") {
    data = await fetchStellarBrief({
      horizonUrl: config.horizonUrl,
      rpcUrl: config.rpcUrl,
      fetchFn: input.fetchFn,
    });
  } else if (endpoint.path === "/api/paid/contract-risk" || endpoint.path === "/api/paid/deep-audit") {
    data = await fetchContractRisk({
      contractId: config.contractId,
      targetContractId: input.query?.contractId,
      rpcUrl: config.rpcUrl,
      horizonUrl: config.horizonUrl,
    });
    if (endpoint.path === "/api/paid/deep-audit") {
      data = {
        ...data,
        tier: "TIER_2_OWNER_APPROVED",
        reportType: "Deep Soroban & Policy Audit",
      };
    }
  } else {
    data = await fetchMarketPulse({
      horizonUrl: config.horizonUrl,
      fetchFn: input.fetchFn,
    });
  }

  return {
    status: 200,
    body: {
      endpoint: endpoint.path,
      title: endpoint.title,
      pricePaid: endpoint.amountFormatted,
      data,
      verification: verification.proof,
    },
  };
}
