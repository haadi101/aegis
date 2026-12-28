import { describe, expect, it } from "vitest";
import { loadDefaultContractConfig } from "./config.js";

describe("@aegis/mcp-server config", () => {
  it("loads default RPC/Horizon/network passphrase values", () => {
    const cfg = loadDefaultContractConfig();
    expect(cfg.rpcUrl).toContain("soroban-testnet.stellar.org");
    expect(cfg.horizonUrl).toContain("horizon-testnet.stellar.org");
    expect(cfg.networkPassphrase).toBe("Test SDF Network ; September 2015");
  });
});
