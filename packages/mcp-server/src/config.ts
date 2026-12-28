import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TESTNET_HORIZON_URL,
  TESTNET_NETWORK_PASSPHRASE,
  TESTNET_RPC_URL,
} from "@aegis/sdk";

interface DeploymentManifest {
  contractId?: string;
  rpcUrl?: string;
  horizonUrl?: string;
}

export function loadDefaultContractConfig(): {
  contractId: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
} {
  let manifest: DeploymentManifest = {};
  const bases = [process.cwd(), dirname(fileURLToPath(import.meta.url))];
  const visited = new Set<string>();

  for (const base of bases) {
    let dir = resolve(base);
    for (let depth = 0; depth < 6; depth++) {
      if (visited.has(dir)) break;
      visited.add(dir);
      const file = resolve(dir, "deployments", "testnet.json");
      if (existsSync(file)) {
        try {
          manifest = JSON.parse(readFileSync(file, "utf8")) as DeploymentManifest;
        } catch {
          // ignore malformed manifest
        }
        break;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }

  return {
    contractId: process.env.AEGIS_CONTRACT_ID ?? manifest.contractId ?? "",
    rpcUrl: process.env.AEGIS_RPC_URL ?? manifest.rpcUrl ?? TESTNET_RPC_URL,
    horizonUrl:
      process.env.AEGIS_HORIZON_URL ?? manifest.horizonUrl ?? TESTNET_HORIZON_URL,
    networkPassphrase:
      process.env.AEGIS_NETWORK_PASSPHRASE ?? TESTNET_NETWORK_PASSPHRASE,
  };
}
