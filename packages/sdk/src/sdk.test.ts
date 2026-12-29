import { Address, Keypair, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import {
  AegisContractError,
  CONTRACT_ERRORS,
  InMemoryReplayStore,
  PAID_ENDPOINTS,
  TESTNET_NATIVE_XLM_SAC,
  X402_HEADERS,
  X402_PROTOCOL_VERSION,
  accountUrl,
  bytesToHex,
  contractUrl,
  createChallenge,
  decodeContractError,
  formatXlm,
  generateTaskHash,
  handlePaidResourceRequest,
  hexToBytes32,
  sha256Hex,
  stroopsToXlm,
  txUrl,
  verifyChallengeToken,
  verifyPaymentOnChain,
  x402Fetch,
  xlmToStroops,
  type AegisClient,
  type PaymentReceipt,
  type X402Challenge,
} from "./index.js";

const TEST_SECRET = "aegis-unit-test-hmac-secret-key-2026";
const TEST_CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const TEST_TX_HASH = "a".repeat(64);
const TEST_MERCHANT = Keypair.random().publicKey();
const TEST_AGENT_KP = Keypair.random();

describe("constants & formatting helpers", () => {
  it("converts between XLM and stroops accurately", () => {
    expect(xlmToStroops("1.5")).toBe(15_000_000n);
    expect(xlmToStroops(2)).toBe(20_000_000n);
    expect(xlmToStroops("0.0000001")).toBe(1n);
    expect(stroopsToXlm(15_000_000n)).toBe("1.5");
    expect(stroopsToXlm("20000000")).toBe("2");
    expect(stroopsToXlm(1n)).toBe("0.0000001");
    expect(formatXlm(10_000_000n)).toBe("1 XLM");
    expect(() => xlmToStroops("1.12345678")).toThrow();
    expect(() => xlmToStroops("-1")).toThrow();
  });

  it("matches paid endpoint catalog from CONTRACT_SPEC", () => {
    expect(PAID_ENDPOINTS).toHaveLength(4);
    expect(PAID_ENDPOINTS.map((e) => [e.path, e.amountStroops])).toEqual([
      ["/api/paid/stellar-brief", "15000000"],
      ["/api/paid/contract-risk", "20000000"],
      ["/api/paid/market-pulse", "10000000"],
      ["/api/paid/deep-audit", "45000000"],
    ]);
  });

  it("builds Stellar Expert URLs and converts BytesN<32> hex", () => {
    expect(txUrl(TEST_TX_HASH)).toContain(`/tx/${TEST_TX_HASH}`);
    expect(contractUrl(TEST_CONTRACT)).toContain(`/contract/${TEST_CONTRACT}`);
    expect(accountUrl(TEST_MERCHANT)).toContain(`/account/${TEST_MERCHANT}`);
    const bytes = hexToBytes32(TEST_TX_HASH);
    expect(bytes).toHaveLength(32);
    expect(bytesToHex(bytes)).toBe(TEST_TX_HASH);
    expect(() => hexToBytes32("1234")).toThrow();
  });
});

describe("decodeContractError", () => {
  it("decodes all 12 contract error codes cleanly", () => {
    for (let code = 1; code <= 12; code++) {
      const expected = CONTRACT_ERRORS[code];
      const decoded = decodeContractError(
        `HostError: Error(Contract, #${code}) - simulation failed`,
      );
      expect(decoded.code).toBe(code);
      expect(decoded.name).toBe(expected.name);
      expect(decoded.title).toBe(expected.title);
      expect(decoded.message).toBe(expected.message);
      expect(decoded.raw).toContain(`#${code}`);
    }
  });

  it("decodes wrapped Error objects, AegisContractError, and unknown codes", () => {
    const err = new Error("RPC failed", {
      cause: new Error("Error(Contract, #7)"),
    });
    expect(decodeContractError(err).name).toBe("PerTxCapExceeded");

    const wrapped = new AegisContractError(decodeContractError("Error(Contract, #11)"));
    expect(decodeContractError(wrapped).code).toBe(11);
    expect(wrapped.message).toContain("TaskHashReplayed");

    const unknownCode = decodeContractError("Error(Contract, #99)");
    expect(unknownCode.code).toBe(99);
    expect(unknownCode.name).toBe("UnknownContractError_99");

    const authErr = decodeContractError("Invalid auth signature missing");
    expect(authErr.name).toBe("Unauthorized");
  });
});

describe("SHA-256 taskHash & HMAC-SHA256 x402 challenges", () => {
  it("matches standard SHA-256 vectors and generates 64-char hex hashes", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const h1 = generateTaskHash();
    const h2 = generateTaskHash();
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h2).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).not.toBe(h2);
    expect(generateTaskHash("deterministic-seed")).toBe(
      generateTaskHash("deterministic-seed"),
    );
  });

  it("creates and verifies HMAC-SHA256 challenge tokens", async () => {
    const now = 1_700_000_000;
    const challenge = await createChallenge({
      contractId: TEST_CONTRACT,
      recipient: TEST_MERCHANT,
      amount: "15000000",
      endpoint: "/api/paid/stellar-brief",
      secret: TEST_SECRET,
      ttlSeconds: 120,
      nowSeconds: now,
    });

    expect(challenge.error).toBe("Payment Required");
    expect(challenge.protocol).toBe(X402_PROTOCOL_VERSION);
    expect(challenge.amountFormatted).toBe("1.5 XLM");
    expect(challenge.taskHash).toMatch(/^[0-9a-f]{64}$/);
    expect(challenge.expiresAt).toBe(now + 120);

    const ok = await verifyChallengeToken(challenge.challengeToken, TEST_SECRET, {
      nowSeconds: now + 60,
      expectedEndpoint: "/api/paid/stellar-brief",
      expectedTaskHash: challenge.taskHash,
      expectedContractId: TEST_CONTRACT,
    });
    expect(ok.valid).toBe(true);
    expect(ok.payload?.recipient).toBe(TEST_MERCHANT);
  });

  it("rejects expired, tampered, wrong-secret, and mismatched tokens", async () => {
    const now = 1_700_000_000;
    const challenge = await createChallenge({
      contractId: TEST_CONTRACT,
      recipient: TEST_MERCHANT,
      amount: "15000000",
      endpoint: "/api/paid/stellar-brief",
      secret: TEST_SECRET,
      ttlSeconds: 60,
      nowSeconds: now,
    });

    // Expired
    const expired = await verifyChallengeToken(challenge.challengeToken, TEST_SECRET, {
      nowSeconds: now + 61,
    });
    expect(expired.valid).toBe(false);
    expect(expired.error).toMatch(/expired/i);

    // Wrong secret
    const wrongSecret = await verifyChallengeToken(
      challenge.challengeToken,
      "different-secret-key-9999",
      { nowSeconds: now + 10 },
    );
    expect(wrongSecret.valid).toBe(false);

    // Tampered payload
    const [payloadB64, sigB64] = challenge.challengeToken.split(".");
    const tamperedPayload = Buffer.from(
      Buffer.from(payloadB64, "base64url")
        .toString("utf8")
        .replace("15000000", "1"),
    ).toString("base64url");
    const tampered = await verifyChallengeToken(
      `${tamperedPayload}.${sigB64}`,
      TEST_SECRET,
      { nowSeconds: now + 10 },
    );
    expect(tampered.valid).toBe(false);

    // Endpoint mismatch
    const wrongEndpoint = await verifyChallengeToken(
      challenge.challengeToken,
      TEST_SECRET,
      { nowSeconds: now + 10, expectedEndpoint: "/api/paid/market-pulse" },
    );
    expect(wrongEndpoint.valid).toBe(false);

    // Task hash mismatch
    const wrongHash = await verifyChallengeToken(
      challenge.challengeToken,
      TEST_SECRET,
      { nowSeconds: now + 10, expectedTaskHash: "f".repeat(64) },
    );
    expect(wrongHash.valid).toBe(false);
  });
});

function makeSettlementEvent(
  contractId: string,
  receipt: PaymentReceipt,
  eventName: "agent_pay" | "proposal_approved" | "unrelated_event" = "agent_pay",
): xdr.ContractEvent {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: new xdr.ContractId(Address.fromString(contractId).toBuffer()),
    type: "contract",
    body: xdr.ContractEventBody.v0(
      new xdr.ContractEventV0({
        topics: [
          nativeToScVal(eventName, { type: "symbol" }),
          nativeToScVal(receipt.vaultId, { type: "u64" }),
          Address.fromString(receipt.agent).toScVal(),
        ],
        data: xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("agent"),
            val: Address.fromString(receipt.agent).toScVal(),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("amount"),
            val: nativeToScVal(receipt.amount, { type: "i128" }),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("recipient"),
            val: Address.fromString(receipt.recipient).toScVal(),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("task_hash"),
            val: xdr.ScVal.scvBytes(Buffer.from(receipt.taskHash, "hex")),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("timestamp"),
            val: nativeToScVal(receipt.timestamp, { type: "u64" }),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("token"),
            val: Address.fromString(receipt.token).toScVal(),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol("vault_id"),
            val: nativeToScVal(receipt.vaultId, { type: "u64" }),
          }),
        ]),
      }),
    ),
  });
}

function makeAgentPayEvent(contractId: string, receipt: PaymentReceipt): xdr.ContractEvent {
  return makeSettlementEvent(contractId, receipt, "agent_pay");
}

describe("verifyPaymentOnChain & replay guard", () => {
  function makeMockClient(
    receipt: PaymentReceipt | null,
    txStatus = rpc.Api.GetTransactionStatus.SUCCESS,
    overrideEvents?: xdr.ContractEvent[],
  ) {
    const contractEvents = overrideEvents ?? (receipt ? [makeAgentPayEvent(TEST_CONTRACT, receipt)] : []);
    return {
      server: {
        getTransaction: vi.fn().mockResolvedValue({
          status: txStatus,
          ledger: 555_123,
          events: { contractEventsXdr: [contractEvents] },
        }),
      } as unknown as rpc.Server,
      getReceipt: vi.fn().mockResolvedValue(receipt),
    } satisfies Pick<AegisClient, "getReceipt" | "server">;
  }

  it("verifies a matching on-chain receipt and rejects replay attempts", async () => {
    const taskHash = generateTaskHash("receipt-test");
    const receipt: PaymentReceipt = {
      vaultId: 1n,
      agent: TEST_AGENT_KP.publicKey(),
      recipient: TEST_MERCHANT,
      token: TESTNET_NATIVE_XLM_SAC,
      amount: 15_000_000n,
      taskHash,
      timestamp: 1_700_000_010n,
    };
    const replayStore = new InMemoryReplayStore();
    const client = makeMockClient(receipt);

    const first = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      replayStore,
      client,
    });
    expect(first.valid).toBe(true);
    if (first.valid) {
      expect(first.ledger).toBe(555_123);
      expect(first.proof.amountFormatted).toBe("1.5 XLM");
      expect(first.proof.explorerUrl).toContain(TEST_TX_HASH);
    }

    // Replaying same (vaultId, taskHash) or txHash fails immediately
    const replay = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      replayStore,
      client,
    });
    expect(replay.valid).toBe(false);
    if (!replay.valid) {
      expect(replay.code).toBe("REPLAY_DETECTED");
    }
    // Replay guard short-circuits before hitting RPC a second time
    expect(client.server.getTransaction).toHaveBeenCalledTimes(1);
  });

  it("rejects failed tx, missing receipt, recipient/token/amount/hash mismatches", async () => {
    const taskHash = generateTaskHash("mismatch-test");
    const baseReceipt: PaymentReceipt = {
      vaultId: 1n,
      agent: TEST_AGENT_KP.publicKey(),
      recipient: TEST_MERCHANT,
      token: TESTNET_NATIVE_XLM_SAC,
      amount: 15_000_000n,
      taskHash,
      timestamp: 1_700_000_010n,
    };

    const badTx = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(baseReceipt, rpc.Api.GetTransactionStatus.FAILED),
    });
    expect(badTx.valid).toBe(false);
    if (!badTx.valid) expect(badTx.code).toBe("TX_FAILED");

    const missingReceipt = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(null, rpc.Api.GetTransactionStatus.SUCCESS, [
        makeAgentPayEvent(TEST_CONTRACT, baseReceipt),
      ]),
    });
    expect(missingReceipt.valid).toBe(false);
    if (!missingReceipt.valid) expect(missingReceipt.code).toBe("RECEIPT_NOT_FOUND");

    const wrongRecipient = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(
        {
          ...baseReceipt,
          recipient: Keypair.random().publicKey(),
        },
        rpc.Api.GetTransactionStatus.SUCCESS,
        [makeAgentPayEvent(TEST_CONTRACT, baseReceipt)],
      ),
    });
    expect(wrongRecipient.valid).toBe(false);
    if (!wrongRecipient.valid) expect(wrongRecipient.code).toBe("RECIPIENT_MISMATCH");

    const lowAmount = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(
        { ...baseReceipt, amount: 14_999_999n },
        rpc.Api.GetTransactionStatus.SUCCESS,
        [makeAgentPayEvent(TEST_CONTRACT, baseReceipt)],
      ),
    });
    expect(lowAmount.valid).toBe(false);
    if (!lowAmount.valid) expect(lowAmount.code).toBe("AMOUNT_TOO_LOW");

    const wrongHash = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(
        { ...baseReceipt, taskHash: "b".repeat(64) },
        rpc.Api.GetTransactionStatus.SUCCESS,
        [makeAgentPayEvent(TEST_CONTRACT, baseReceipt)],
      ),
    });
    expect(wrongHash.valid).toBe(false);
    if (!wrongHash.valid) expect(wrongHash.code).toBe("TASK_HASH_MISMATCH");

    const invalidTxHash = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: "not-a-hex-hash",
      vaultId: 1,
      taskHash,
      client: makeMockClient(baseReceipt),
    });
    expect(invalidTxHash.valid).toBe(false);
    if (!invalidTxHash.valid) expect(invalidTxHash.code).toBe("INVALID_TX_HASH");

    // Unrelated successful txHash with no matching agent_pay event MUST be rejected
    const unboundTx = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(baseReceipt, rpc.Api.GetTransactionStatus.SUCCESS, []),
    });
    expect(unboundTx.valid).toBe(false);
    if (!unboundTx.valid) expect(unboundTx.code).toBe("TX_EVENT_MISMATCH");

    // Unrelated event topic MUST be rejected
    const wrongEvent = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 15_000_000n,
      txHash: TEST_TX_HASH,
      vaultId: 1,
      taskHash,
      client: makeMockClient(baseReceipt, rpc.Api.GetTransactionStatus.SUCCESS, [
        makeSettlementEvent(TEST_CONTRACT, baseReceipt, "unrelated_event"),
      ]),
    });
    expect(wrongEvent.valid).toBe(false);
    if (!wrongEvent.valid) expect(wrongEvent.code).toBe("TX_EVENT_MISMATCH");

    // Owner-approved proposal_approved event MUST be accepted
    const approvedTx = await verifyPaymentOnChain({
      contractId: TEST_CONTRACT,
      expectedRecipient: TEST_MERCHANT,
      requiredAmount: 45_000_000n,
      txHash: "c".repeat(64),
      vaultId: 1,
      taskHash,
      client: makeMockClient(
        { ...baseReceipt, amount: 45_000_000n },
        rpc.Api.GetTransactionStatus.SUCCESS,
        [makeSettlementEvent(TEST_CONTRACT, { ...baseReceipt, amount: 45_000_000n }, "proposal_approved")],
      ),
    });
    expect(approvedTx.valid).toBe(true);
  });
});

describe("x402Fetch & handlePaidResourceRequest end-to-end flow", () => {
  it("completes the 402 -> agent_pay -> retry -> 200 loop with replay protection", async () => {
    const replayStore = new InMemoryReplayStore();
    const settledReceipts = new Map<string, PaymentReceipt>();
    const config = {
      contractId: TEST_CONTRACT,
      merchantAddress: TEST_MERCHANT,
      challengeSecret: TEST_SECRET,
    };

    const mockClient = {
      server: {
        getTransaction: vi.fn(async () => {
          const receipts = Array.from(settledReceipts.values());
          return {
            status: rpc.Api.GetTransactionStatus.SUCCESS,
            ledger: 777_001,
            events: {
              contractEventsXdr: [
                receipts.map((r) => makeAgentPayEvent(TEST_CONTRACT, r)),
              ],
            },
          };
        }),
      } as unknown as rpc.Server,
      getReceipt: vi.fn(async (vaultId: bigint, taskHash: string) => {
        return settledReceipts.get(`${vaultId}:${taskHash.toLowerCase()}`) ?? null;
      }),
      agentPay: vi.fn(async (_kp: Keypair, params: { vaultId: bigint | number | string; recipient: string; amount: bigint | number | string; taskHash: string }) => {
        const receipt: PaymentReceipt = {
          vaultId: BigInt(params.vaultId),
          agent: TEST_AGENT_KP.publicKey(),
          recipient: params.recipient,
          token: TESTNET_NATIVE_XLM_SAC,
          amount: BigInt(params.amount),
          taskHash: params.taskHash.toLowerCase(),
          timestamp: BigInt(Math.floor(Date.now() / 1000)),
        };
        settledReceipts.set(`${receipt.vaultId}:${receipt.taskHash}`, receipt);
        return { receipt, txHash: TEST_TX_HASH };
      }),
    };

    const mockUpstreamFetch = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("/ledgers")) {
        return new Response(
          JSON.stringify({
            _embedded: {
              records: [
                {
                  sequence: 900_123,
                  closed_at: "2026-12-28T23:00:00Z",
                  protocol_version: 22,
                  successful_transaction_count: 14,
                  failed_transaction_count: 0,
                  operation_count: 29,
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          last_ledger: "900123",
          last_ledger_base_fee: "100",
          ledger_capacity_usage: "0.12",
          fee_charged: { p50: "100", p95: "300", max: "1000" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const mockGatewayFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
      const res = await handlePaidResourceRequest({
        endpointPath: "/api/paid/stellar-brief",
        headers: rawHeaders,
        config,
        replayStore,
        client: mockClient,
        fetchFn: mockUpstreamFetch,
      });
      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const steps: string[] = [];
    const result = await x402Fetch<{
      data: { source: string; latestLedger: { sequence: number } };
      verification: { verified: boolean; txHash: string };
    }>("https://gateway.local/api/paid/stellar-brief", {
      client: mockClient as unknown as AegisClient,
      vaultId: 7n,
      agentKeypair: TEST_AGENT_KP,
      fetchFn: mockGatewayFetch,
      onStep: (ev) => steps.push(ev.step),
    });

    expect(steps).toEqual([
      "request",
      "challenge",
      "paying",
      "paid",
      "retrying",
      "verified",
    ]);
    expect(result.status).toBe(200);
    expect(result.challenge?.amount).toBe("15000000");
    expect(result.payment?.txHash).toBe(TEST_TX_HASH);
    expect(result.verification?.verified).toBe(true);
    expect(result.data.data.source).toBe("live");
    expect(result.data.data.latestLedger.sequence).toBe(900_123);

    // Verify retry sent exact protocol headers
    const retryCallHeaders = mockGatewayFetch.mock.calls[1][1]?.headers as Record<string, string>;
    expect(retryCallHeaders[X402_HEADERS.txHash]).toBe(TEST_TX_HASH);
    expect(retryCallHeaders[X402_HEADERS.vaultId]).toBe("7");
    expect(retryCallHeaders[X402_HEADERS.taskHash]).toBe(result.challenge?.taskHash);
    expect(retryCallHeaders[X402_HEADERS.challenge]).toBe(result.challenge?.challengeToken);

    // Replaying the exact same proof headers returns 409 Conflict
    const replayRes = await handlePaidResourceRequest({
      endpointPath: "/api/paid/stellar-brief",
      headers: retryCallHeaders,
      config,
      replayStore,
      client: mockClient,
      fetchFn: mockUpstreamFetch,
    });
    expect(replayRes.status).toBe(409);
  });

  it("enforces client maxAmountStroops safety guard before calling agent_pay", async () => {
    const challenge: X402Challenge = await createChallenge({
      contractId: TEST_CONTRACT,
      recipient: TEST_MERCHANT,
      amount: "20000000",
      endpoint: "/api/paid/contract-risk",
      secret: TEST_SECRET,
    });
    const mockClient = { agentPay: vi.fn() };
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(challenge), { status: 402 }),
    ) as typeof fetch;

    await expect(
      x402Fetch("https://gateway.local/api/paid/contract-risk", {
        client: mockClient as unknown as AegisClient,
        vaultId: 1n,
        agentKeypair: TEST_AGENT_KP,
        fetchFn,
        maxAmountStroops: 10_000_000n,
      }),
    ).rejects.toThrow(/safety limit/i);

    expect(mockClient.agentPay).not.toHaveBeenCalled();
  });
});
