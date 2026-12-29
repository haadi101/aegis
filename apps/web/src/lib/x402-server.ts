import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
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
import {
  PAID_ENDPOINTS,
  PublicAppConfig,
  STELLAR_TESTNET,
  stroopsToXlm,
  type PaidEndpointSpec,
} from "./config";

interface DeploymentManifest {
  network?: string;
  rpcUrl?: string;
  horizonUrl?: string;
  explorerBaseUrl?: string;
  contractId?: string;
  wasmHash?: string;
  nativeXlmSac?: string;
  demoVaultId?: string | number;
  demoRecipientPublicKey?: string;
}

interface ChallengePayload {
  protocol: string;
  network: string;
  contractId: string;
  token: string;
  recipient: string;
  amount: string;
  taskHash: string;
  endpoint: string;
  expiresAt: number;
}

// Cryptographically random fallback per runtime instance if AEGIS_CHALLENGE_SECRET is unset
const EPHEMERAL_FALLBACK_SECRET =
  process.env.AEGIS_CHALLENGE_SECRET?.trim() ||
  crypto.randomBytes(32).toString("hex");

// In-memory replay guards scoped to server process (contract also enforces on-chain TaskHashReplayed #11)
const redeemedTaskKeys = new Set<string>();
const redeemedTxHashes = new Set<string>();

function readManifest(): DeploymentManifest | null {
  const candidates = [
    path.resolve(process.cwd(), "deployments/testnet.json"),
    path.resolve(process.cwd(), "../../deployments/testnet.json"),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as DeploymentManifest;
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
      // Ignore unreadable manifest and try next candidate
    }
  }
  return null;
}

export function getServerConfig(): PublicAppConfig {
  const manifest = readManifest();
  const envContractId = process.env.NEXT_PUBLIC_AEGIS_CONTRACT_ID?.trim() || process.env.AEGIS_CONTRACT_ID?.trim();
  const manifestContractId = manifest?.contractId?.trim();

  let contractId = "";
  let contractSource: PublicAppConfig["contractSource"] = "unset";
  if (envContractId) {
    contractId = envContractId;
    contractSource = "env";
  } else if (manifestContractId && manifestContractId.startsWith("C")) {
    contractId = manifestContractId;
    contractSource = "manifest";
  }

  return {
    network: manifest?.network || STELLAR_TESTNET.network,
    contractId,
    contractSource,
    nativeXlmSac: process.env.NEXT_PUBLIC_AEGIS_TOKEN_SAC?.trim() || manifest?.nativeXlmSac || STELLAR_TESTNET.nativeXlmSac,
    rpcUrl: process.env.NEXT_PUBLIC_SOROBAN_RPC_URL?.trim() || manifest?.rpcUrl || STELLAR_TESTNET.rpcUrl,
    horizonUrl: manifest?.horizonUrl || STELLAR_TESTNET.horizonUrl,
    explorerBaseUrl: manifest?.explorerBaseUrl || STELLAR_TESTNET.explorerBaseUrl,
    gatewayUrl: process.env.NEXT_PUBLIC_GATEWAY_URL?.trim() || null,
    defaultMerchantAddress:
      process.env.AEGIS_MERCHANT_ADDRESS?.trim() ||
      manifest?.demoRecipientPublicKey?.trim() ||
      null,
    demoVaultId: manifest?.demoVaultId !== undefined ? String(manifest.demoVaultId) : null,
    wasmHash: manifest?.wasmHash || null,
    paidEndpoints: PAID_ENDPOINTS,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

function createChallengeToken(payload: ChallengePayload): string {
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = signPayload(payloadB64, EPHEMERAL_FALLBACK_SECRET);
  return `${payloadB64}.${sig}`;
}

function verifyChallengeToken(token: string): { valid: true; payload: ChallengePayload } | { valid: false; reason: string } {
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false, reason: "Malformed challenge token" };
  const [payloadB64, providedSig] = parts;
  const expectedSig = signPayload(payloadB64, EPHEMERAL_FALLBACK_SECRET);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Challenge token signature mismatch" };
  }
  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64)) as ChallengePayload;
    if (!payload.expiresAt || Math.floor(Date.now() / 1000) > payload.expiresAt) {
      return { valid: false, reason: "Challenge token expired" };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: "Unparseable challenge payload" };
  }
}

function hexToBuffer32(hex: string): Buffer {
  const clean = hex.trim().toLowerCase().replace(/^0x/, "");
  if (clean.length !== 64 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error("Invalid taskHash format");
  }
  return Buffer.from(clean, "hex");
}

function bufferToHex(v: unknown): string {
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) {
    return Buffer.from(v).toString("hex");
  }
  if (Array.isArray(v)) {
    return Buffer.from(v as number[]).toString("hex");
  }
  return String(v ?? "").toLowerCase();
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function buildLivePayload(
  endpointId: PaidEndpointSpec["id"],
  config: PublicAppConfig,
  targetContractId?: string
) {
  const server = new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  const generatedAt = new Date().toISOString();

  if (endpointId === "stellar-brief") {
    const [latestLedger, feeStats, ledgers] = await Promise.all([
      server.getLatestLedger().catch(() => null),
      fetchJsonWithTimeout<Record<string, unknown>>(`${config.horizonUrl}/fee_stats`),
      fetchJsonWithTimeout<{ _embedded?: { records?: Array<Record<string, unknown>> } }>(
        `${config.horizonUrl}/ledgers?order=desc&limit=3`
      ),
    ]);

    const recentLedgers = (ledgers?._embedded?.records ?? []).map((r) => ({
      sequence: r.sequence,
      closedAt: r.closed_at,
      txCount: r.successful_transaction_count,
      failedTxCount: r.failed_transaction_count,
      operationCount: r.operation_count,
    }));

    return {
      feed: "stellar-brief",
      generatedAt,
      network: config.network,
      latestLedger: latestLedger
        ? {
            sequence: latestLedger.sequence,
            protocolVersion: latestLedger.protocolVersion,
          }
        : null,
      feeChargedStroops: feeStats ? feeStats.fee_charged : null,
      ledgerCapacityUsage: feeStats ? feeStats.ledger_capacity_usage : null,
      recentLedgers,
      summary: latestLedger
        ? `Stellar Testnet operating normally at ledger #${latestLedger.sequence} (Protocol ${latestLedger.protocolVersion}).`
        : "Stellar Testnet telemetry retrieved (partial upstream latency).",
    };
  }

  if (endpointId === "contract-risk" || endpointId === "deep-audit") {
    const requested = targetContractId?.trim() || "";
    const inspectedContract = /^C[A-Z2-7]{55}$/.test(requested)
      ? requested
      : config.contractId;

    let latestLedger: { sequence: number; protocolVersion: number } | null = null;
    let wasmDetected = false;
    let wasmBytesLength: number | null = null;
    let wasmSha256: string | null = null;
    let rpcError: string | null = null;

    try {
      const ledger = await server.getLatestLedger();
      latestLedger = {
        sequence: ledger.sequence,
        protocolVersion: Number(ledger.protocolVersion),
      };
      if (inspectedContract && /^C[A-Z2-7]{55}$/.test(inspectedContract)) {
        const wasm = await server.getContractWasmByContractId(inspectedContract);
        if (wasm && wasm.byteLength > 0) {
          wasmDetected = true;
          wasmBytesLength = wasm.byteLength;
          wasmSha256 = crypto.createHash("sha256").update(wasm).digest("hex");
        }
      }
    } catch (err) {
      rpcError = err instanceof Error ? err.message : String(err);
    }

    return {
      feed: endpointId,
      tier: endpointId === "deep-audit" ? "TIER_2_OWNER_APPROVED" : "TIER_1_AUTONOMOUS",
      source: rpcError ? "partial" : "live",
      generatedAt,
      network: config.network,
      inspectedContractId: inspectedContract,
      inspectedAtLedger: latestLedger?.sequence ?? null,
      protocolVersion: latestLedger?.protocolVersion ?? null,
      wasmDetected,
      wasmBytesLength,
      wasmSha256,
      matchesManifestHash:
        Boolean(wasmSha256 && config.wasmHash) &&
        wasmSha256 === config.wasmHash?.toLowerCase(),
      rpcError,
      summary: wasmDetected
        ? `Live Soroban RPC inspection confirmed ${wasmBytesLength?.toLocaleString()} bytes deployed WASM (sha256 ${wasmSha256?.slice(0, 12)}…) at ledger #${latestLedger?.sequence ?? "?"}.`
        : "Contract WASM could not be fetched from Soroban RPC.",
    };
  }

  // market-pulse
  const orderbook = await fetchJsonWithTimeout<{
    bids?: Array<{ price: string; amount: string }>;
    asks?: Array<{ price: string; amount: string }>;
  }>(
    `${config.horizonUrl}/order_book?selling_asset_type=native&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5&limit=5`
  );

  const bids = orderbook?.bids ?? [];
  const asks = orderbook?.asks ?? [];
  const bestBid = bids[0] ? Number(bids[0].price) : null;
  const bestAsk = asks[0] ? Number(asks[0].price) : null;
  const spread =
    bestBid !== null && bestAsk !== null ? Number((bestAsk - bestBid).toFixed(6)) : null;

  return {
    feed: "market-pulse",
    generatedAt,
    pair: "XLM / USDC (Testnet)",
    source: "Horizon Orderbook API",
    bestBid: bids[0]?.price ?? null,
    bestAsk: asks[0]?.price ?? null,
    spread,
    bidDepthLevels: bids.length,
    askDepthLevels: asks.length,
    topBids: bids.slice(0, 3),
    topAsks: asks.slice(0, 3),
    liquidityStatus: bids.length > 0 && asks.length > 0 ? "ACTIVE_BOOK" : "THIN_TESTNET_BOOK",
  };
}

function extractContractEvents(txRes: unknown): xdr.ContractEvent[] {
  const events: xdr.ContractEvent[] = [];
  const res = txRes as {
    events?: { contractEventsXdr?: unknown };
    resultMetaXdr?: unknown;
  };
  const rawList = res?.events?.contractEventsXdr;
  if (Array.isArray(rawList)) {
    for (const entry of rawList) {
      if (Array.isArray(entry)) {
        for (const inner of entry) {
          if (inner && typeof (inner as xdr.ContractEvent).contractId === "function") {
            events.push(inner as xdr.ContractEvent);
          }
        }
      } else if (entry && typeof (entry as xdr.ContractEvent).contractId === "function") {
        events.push(entry as xdr.ContractEvent);
      }
    }
  }
  const meta = res?.resultMetaXdr as {
    switch?: () => { name: string };
    v3?: () => { sorobanMeta?: () => { events?: () => xdr.ContractEvent[] } | null };
    v4?: () => { operations?: () => Array<{ events?: () => xdr.ContractEvent[] }> };
  } | null;
  if (events.length === 0 && meta && typeof meta.switch === "function") {
    const sw = meta.switch().name;
    if (sw === "v3") {
      const evs = meta.v3?.().sorobanMeta?.()?.events?.();
      if (Array.isArray(evs)) events.push(...evs);
    } else if (sw === "v4") {
      const ops = meta.v4?.().operations?.() ?? [];
      for (const op of ops) {
        const evs = op.events?.();
        if (Array.isArray(evs)) events.push(...evs);
      }
    }
  }
  return events;
}

function verifyTxEmittedSettlement(
  txRes: unknown,
  params: {
    contractId: string;
    vaultId: string;
    taskHash: string;
    expectedRecipient: string;
    expectedToken: string;
    requiredAmount: bigint;
  }
): { valid: true; topic: "agent_pay" | "proposal_approved" } | { valid: false; error: string } {
  const events = extractContractEvents(txRes);
  if (events.length === 0) {
    return {
      valid: false,
      error: "Transaction contains no Soroban contract events matching agent_pay or proposal_approved",
    };
  }
  const targetVaultId = BigInt(params.vaultId);
  for (const ev of events) {
    try {
      const rawCid = ev.contractId();
      if (!rawCid) continue;
      if (Address.contract(Buffer.from(rawCid as unknown as Uint8Array)).toString() !== params.contractId) continue;
      const body = ev.body().v0();
      const topics = body.topics().map((t) => scValToNative(t));
      const eventName = String(topics[0] ?? "");
      if (topics.length < 2 || (eventName !== "agent_pay" && eventName !== "proposal_approved")) {
        continue;
      }
      if (BigInt(String(topics[1])) !== targetVaultId) continue;
      const data = scValToNative(body.data()) as Record<string, unknown> | null;
      if (!data || typeof data !== "object") continue;
      if (
        bufferToHex(data.task_hash) === params.taskHash &&
        String(data.recipient ?? "") === params.expectedRecipient &&
        String(data.token ?? "") === params.expectedToken &&
        BigInt(String(data.amount ?? "0")) >= params.requiredAmount
      ) {
        return { valid: true, topic: eventName };
      }
    } catch {
      // Skip non-matching events
    }
  }
  return {
    valid: false,
    error: `Transaction did not emit a matching agent_pay or proposal_approved event from ${params.contractId} for vault #${params.vaultId}`,
  };
}

export async function handlePaidEndpoint(
  request: Request,
  endpointId: PaidEndpointSpec["id"]
): Promise<NextResponse> {
  const spec = PAID_ENDPOINTS.find((e) => e.id === endpointId);
  if (!spec) {
    return NextResponse.json({ error: "Unknown paid endpoint" }, { status: 404 });
  }

  const config = getServerConfig();
  const url = new URL(request.url);
  const targetContractId = url.searchParams.get("contractId")?.trim() || undefined;
  const recipient = config.defaultMerchantAddress || "";

  if (!recipient) {
    return NextResponse.json(
      { error: "AEGIS_MERCHANT_ADDRESS is not configured on the server." },
      { status: 503 }
    );
  }

  const txHash = request.headers.get("x-aegis-tx-hash")?.trim().toLowerCase() || "";
  const vaultIdHeader = request.headers.get("x-aegis-vault-id")?.trim() || "";
  const taskHashHeader = request.headers.get("x-aegis-task-hash")?.trim().toLowerCase() || "";
  const challengeHeader = request.headers.get("x-aegis-challenge")?.trim() || "";

  const contractId = config.contractId;

  // Step 1: No proof headers → issue real HTTP 402 Payment Required challenge
  if (!txHash || !vaultIdHeader || !taskHashHeader || !challengeHeader) {
    if (!contractId) {
      return NextResponse.json(
        { error: "Aegis Contract ID is not configured yet (deployments/testnet.json missing)." },
        { status: 503 }
      );
    }

    const taskHash = crypto
      .createHash("sha256")
      .update(`${spec.path}:${Date.now()}:${crypto.randomBytes(16).toString("hex")}`)
      .digest("hex");
    const expiresAt = Math.floor(Date.now() / 1000) + 600; // 10 min challenge TTL

    const challengePayload: ChallengePayload = {
      protocol: STELLAR_TESTNET.protocol,
      network: config.network,
      contractId,
      token: config.nativeXlmSac,
      recipient,
      amount: spec.priceStroops,
      taskHash,
      endpoint: spec.path,
      expiresAt,
    };

    return NextResponse.json(
      {
        error: "Payment Required",
        ...challengePayload,
        assetSymbol: "XLM",
        amountFormatted: `${spec.priceXlm} XLM`,
        challengeToken: createChallengeToken(challengePayload),
      },
      {
        status: 402,
        headers: {
          "Cache-Control": "no-store",
          "X-Aegis-Protocol": STELLAR_TESTNET.protocol,
        },
      }
    );
  }

  // Step 2: Validate signed stateless challenge token
  const verified = verifyChallengeToken(challengeHeader);
  if (!verified.valid) {
    return NextResponse.json({ error: `Invalid x402 challenge: ${verified.reason}` }, { status: 402 });
  }
  const challenge = verified.payload;

  if (challenge.endpoint !== spec.path) {
    return NextResponse.json({ error: "Challenge endpoint mismatch" }, { status: 402 });
  }
  if (challenge.taskHash !== taskHashHeader) {
    return NextResponse.json({ error: "X-Aegis-Task-Hash does not match signed challenge" }, { status: 402 });
  }
  if (!/^\d+$/.test(vaultIdHeader)) {
    return NextResponse.json({ error: "Invalid X-Aegis-Vault-Id" }, { status: 400 });
  }

  if (challenge.contractId !== config.contractId) {
    return NextResponse.json({ error: "Challenge contract mismatch" }, { status: 402 });
  }
  if (challenge.recipient !== recipient) {
    return NextResponse.json({ error: "Challenge recipient does not match server merchant" }, { status: 402 });
  }
  if (!/^[0-9a-f]{64}$/.test(txHash)) {
    return NextResponse.json({ error: "Invalid X-Aegis-Tx-Hash format" }, { status: 400 });
  }

  // Step 3: Replay guard (per-instance in-memory; on-chain TaskHashReplayed #11 prevents double-settlement)
  const taskKey = `${challenge.contractId}:${vaultIdHeader}:${taskHashHeader}`;
  if (redeemedTaskKeys.has(taskKey) || redeemedTxHashes.has(txHash)) {
    return NextResponse.json(
      { error: "Replay detected: payment proof or taskHash was already redeemed" },
      { status: 409 }
    );
  }

  // Step 4: Independently verify tx & emitted agent_pay event on Stellar Testnet Soroban RPC
  const server = new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  let txLedger = 0;

  try {
    const txResp = await server.getTransaction(txHash);
    if (txResp.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      return NextResponse.json(
        { error: `Transaction not confirmed successful on Stellar Testnet (status=${txResp.status})` },
        { status: 402 }
      );
    }
    txLedger = txResp.ledger;

    const eventCheck = verifyTxEmittedSettlement(txResp, {
      contractId: challenge.contractId,
      vaultId: vaultIdHeader,
      taskHash: taskHashHeader,
      expectedRecipient: challenge.recipient,
      expectedToken: challenge.token,
      requiredAmount: BigInt(challenge.amount),
    });
    if (!eventCheck.valid) {
      return NextResponse.json({ error: eventCheck.error }, { status: 402 });
    }
  } catch (err) {
    return NextResponse.json(
      { error: `Failed to verify tx on Soroban RPC: ${err instanceof Error ? err.message : String(err)}` },
      { status: 402 }
    );
  }

  // Step 5: Simulate read-only get_receipt(vault_id, task_hash)
  try {
    const contract = new Contract(challenge.contractId);
    const dummySource = Keypair.random().publicKey();
    const account = {
      accountId: () => dummySource,
      sequenceNumber: () => "0",
      incrementSequenceNumber: () => {},
    };
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: STELLAR_TESTNET.networkPassphrase,
    })
      .addOperation(
        contract.call(
          "get_receipt",
          nativeToScVal(BigInt(vaultIdHeader), { type: "u64" }),
          xdr.ScVal.scvBytes(hexToBuffer32(taskHashHeader))
        )
      )
      .setTimeout(30)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      return NextResponse.json(
        { error: `get_receipt simulation failed: ${sim.error}` },
        { status: 402 }
      );
    }
    const retval = sim.result?.retval;
    if (!retval || retval.switch().name === "scvVoid") {
      return NextResponse.json(
        { error: "On-chain receipt not found for (vaultId, taskHash)" },
        { status: 402 }
      );
    }

    const receipt = scValToNative(retval) as Record<string, unknown>;
    const receiptRecipient = String(receipt.recipient ?? "");
    const receiptToken = String(receipt.token ?? "");
    const receiptAmount = BigInt(String(receipt.amount ?? "0"));
    const receiptTaskHash = bufferToHex(receipt.task_hash);

    if (receiptRecipient !== challenge.recipient) {
      return NextResponse.json(
        { error: `Receipt recipient mismatch (expected ${challenge.recipient}, got ${receiptRecipient})` },
        { status: 402 }
      );
    }
    if (receiptToken !== challenge.token) {
      return NextResponse.json(
        { error: `Receipt token mismatch (expected ${challenge.token}, got ${receiptToken})` },
        { status: 402 }
      );
    }
    if (receiptAmount < BigInt(challenge.amount)) {
      return NextResponse.json(
        { error: `Insufficient payment amount (required ${challenge.amount}, got ${receiptAmount.toString()})` },
        { status: 402 }
      );
    }
    if (receiptTaskHash !== taskHashHeader) {
      return NextResponse.json(
        { error: `Receipt taskHash mismatch (expected ${taskHashHeader}, got ${receiptTaskHash})` },
        { status: 402 }
      );
    }

    // Mark redeemed ONLY after full RPC + receipt verification
    redeemedTaskKeys.add(taskKey);
    redeemedTxHashes.add(txHash);

    const payload = await buildLivePayload(endpointId, config, targetContractId);

    return NextResponse.json(
      {
        status: "VERIFIED",
        endpoint: spec.path,
        data: payload,
        verification: {
          protocol: STELLAR_TESTNET.protocol,
          network: config.network,
          contractId: challenge.contractId,
          vaultId: vaultIdHeader,
          agent: String(receipt.agent ?? ""),
          recipient: receiptRecipient,
          amountStroops: receiptAmount.toString(),
          amountFormatted: `${stroopsToXlm(receiptAmount, 2)} XLM`,
          taskHash: receiptTaskHash,
          txHash,
          ledger: txLedger,
          receiptTimestamp: Number(receipt.timestamp ?? 0),
          explorerUrl: `${config.explorerBaseUrl}/tx/${txHash}`,
          verifiedAt: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Aegis-Verified": "true",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: `On-chain receipt verification failed: ${err instanceof Error ? err.message : String(err)}` },
      { status: 402 }
    );
  }
}
