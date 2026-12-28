import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TESTNET_EXPLORER_BASE_URL,
  TESTNET_HORIZON_URL,
  TESTNET_NATIVE_XLM_SAC,
  TESTNET_NETWORK_PASSPHRASE,
  TESTNET_RPC_URL,
} from "@aegis/sdk";

export interface DeploymentManifest {
  network?: string;
  rpcUrl?: string;
  horizonUrl?: string;
  explorerBaseUrl?: string;
  contractId?: string;
  nativeXlmSac?: string;
  deployerPublicKey?: string;
  demoRecipientPublicKey?: string;
  demoAgentPublicKey?: string;
  demoVaultId?: string | number;
}

export interface GatewayConfig {
  port: number;
  contractId: string;
  merchantAddress: string;
  challengeSecret: string;
  usedDevSecret: boolean;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  network: string;
  token: string;
  explorerBaseUrl: string;
  deploymentManifestPath?: string;
}

export function loadDeploymentManifest(
  startDir: string = process.cwd(),
): { manifest: DeploymentManifest; path: string } | null {
  const candidates = [
    startDir,
    dirname(fileURLToPath(import.meta.url)),
  ];

  const visited = new Set<string>();
  for (const base of candidates) {
    let dir = resolve(base);
    for (let depth = 0; depth < 6; depth++) {
      if (visited.has(dir)) break;
      visited.add(dir);
      const manifestPath = resolve(dir, "deployments", "testnet.json");
      if (existsSync(manifestPath)) {
        try {
          const raw = readFileSync(manifestPath, "utf8");
          const parsed = JSON.parse(raw) as DeploymentManifest;
          return { manifest: parsed, path: manifestPath };
        } catch {
          return null;
        }
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export function loadGatewayConfig(
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  const loaded = loadDeploymentManifest();
  const manifest = loaded?.manifest ?? {};

  const port =
    overrides.port ??
    (process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 4020);

  const contractId =
    overrides.contractId ??
    process.env.AEGIS_CONTRACT_ID ??
    manifest.contractId ??
    "";

  const merchantAddress =
    overrides.merchantAddress ??
    process.env.AEGIS_MERCHANT_ADDRESS ??
    manifest.demoRecipientPublicKey ??
    manifest.deployerPublicKey ??
    "";

  const envSecret = process.env.AEGIS_CHALLENGE_SECRET;
  const usedDevSecret = !overrides.challengeSecret && !envSecret;
  const challengeSecret =
    overrides.challengeSecret ??
    envSecret ??
    randomBytes(32).toString("hex");

  return {
    port: Number.isFinite(port) && port > 0 ? port : 4020,
    contractId,
    merchantAddress,
    challengeSecret,
    usedDevSecret,
    rpcUrl:
      overrides.rpcUrl ??
      process.env.AEGIS_RPC_URL ??
      manifest.rpcUrl ??
      TESTNET_RPC_URL,
    horizonUrl:
      overrides.horizonUrl ??
      process.env.AEGIS_HORIZON_URL ??
      manifest.horizonUrl ??
      TESTNET_HORIZON_URL,
    networkPassphrase:
      overrides.networkPassphrase ??
      process.env.AEGIS_NETWORK_PASSPHRASE ??
      TESTNET_NETWORK_PASSPHRASE,
    network: overrides.network ?? manifest.network ?? "testnet",
    token:
      overrides.token ??
      process.env.AEGIS_TOKEN_ID ??
      manifest.nativeXlmSac ??
      TESTNET_NATIVE_XLM_SAC,
    explorerBaseUrl:
      overrides.explorerBaseUrl ??
      manifest.explorerBaseUrl ??
      TESTNET_EXPLORER_BASE_URL,
    deploymentManifestPath: loaded?.path,
  };
}
