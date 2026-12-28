import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PAID_ENDPOINTS, X402_HEADERS, X402_PROTOCOL_VERSION } from "@aegis/sdk";
import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGatewayApp } from "./index.js";

const TEST_CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const TEST_MERCHANT = Keypair.random().publicKey();

describe("@aegis/gateway HTTP 402 server", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { app } = createGatewayApp({
      contractId: TEST_CONTRACT,
      merchantAddress: TEST_MERCHANT,
      challengeSecret: "gateway-test-secret-key-2026",
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("serves /health and /api/endpoints with protocol metadata", async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-aegis-protocol")).toBe(X402_PROTOCOL_VERSION);
    const health = (await healthRes.json()) as {
      status: string;
      contractId: string;
      merchantAddress: string;
      configured: boolean;
      endpoints: string[];
    };
    expect(health.status).toBe("ok");
    expect(health.contractId).toBe(TEST_CONTRACT);
    expect(health.merchantAddress).toBe(TEST_MERCHANT);
    expect(health.configured).toBe(true);
    expect(health.endpoints).toHaveLength(3);

    const catalogRes = await fetch(`${baseUrl}/api/endpoints`);
    expect(catalogRes.status).toBe(200);
    const catalog = (await catalogRes.json()) as { endpoints: unknown[] };
    expect(catalog.endpoints).toHaveLength(3);
  });

  it("returns valid aegis-x402-v1 HTTP 402 challenges for all 3 paid endpoints", async () => {
    for (const ep of PAID_ENDPOINTS) {
      const res = await fetch(`${baseUrl}${ep.path}`);
      expect(res.status).toBe(402);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe("Payment Required");
      expect(body.protocol).toBe(X402_PROTOCOL_VERSION);
      expect(body.contractId).toBe(TEST_CONTRACT);
      expect(body.recipient).toBe(TEST_MERCHANT);
      expect(body.amount).toBe(ep.amountStroops);
      expect(body.amountFormatted).toBe(ep.amountFormatted);
      expect(body.endpoint).toBe(ep.path);
      expect(String(body.taskHash)).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof body.challengeToken).toBe("string");
      expect(String(body.challengeToken)).toContain(".");
    }
  });

  it("rejects incomplete proof headers (400) and forged challenge tokens (401)", async () => {
    const partialRes = await fetch(`${baseUrl}/api/paid/stellar-brief`, {
      headers: { [X402_HEADERS.txHash]: "a".repeat(64) },
    });
    expect(partialRes.status).toBe(400);

    const forgedRes = await fetch(`${baseUrl}/api/paid/stellar-brief`, {
      headers: {
        [X402_HEADERS.txHash]: "a".repeat(64),
        [X402_HEADERS.vaultId]: "1",
        [X402_HEADERS.taskHash]: "b".repeat(64),
        [X402_HEADERS.challenge]: "forged.token",
      },
    });
    expect(forgedRes.status).toBe(401);
  });
});
