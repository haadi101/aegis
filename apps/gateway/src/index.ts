import { pathToFileURL } from "node:url";
import {
  InMemoryReplayStore,
  PAID_ENDPOINTS,
  X402_HEADERS,
  X402_PROTOCOL_VERSION,
  contractUrl,
  handlePaidResourceRequest,
  type ReplayStore,
} from "@aegis/sdk";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import { type GatewayConfig, loadGatewayConfig } from "./config.js";

export interface GatewayAppOptions extends Partial<GatewayConfig> {
  replayStore?: ReplayStore;
  fetchFn?: typeof fetch;
}

export interface GatewayAppContext {
  app: Express;
  config: GatewayConfig;
  replayStore: ReplayStore;
}

function normalizeHeaders(
  headers: Request["headers"],
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (Array.isArray(value)) {
      out[key.toLowerCase()] = value[0];
    } else if (typeof value === "string") {
      out[key.toLowerCase()] = value;
    }
  }
  return out;
}

export function createGatewayApp(
  options: GatewayAppOptions = {},
): GatewayAppContext {
  const { replayStore: customReplayStore, fetchFn, ...configOverrides } =
    options;
  const config = loadGatewayConfig(configOverrides);
  const replayStore = customReplayStore ?? new InMemoryReplayStore();

  const app = express();
  app.use(
    cors({
      origin: true,
      allowedHeaders: [
        "Content-Type",
        "Accept",
        X402_HEADERS.txHash,
        X402_HEADERS.vaultId,
        X402_HEADERS.taskHash,
        X402_HEADERS.challenge,
      ],
      exposedHeaders: ["X-Aegis-Protocol"],
    }),
  );
  app.use(express.json());

  app.use((_req, res, next) => {
    res.setHeader("X-Aegis-Protocol", X402_PROTOCOL_VERSION);
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      service: "aegis-gateway",
      protocol: X402_PROTOCOL_VERSION,
      network: config.network,
      contractId: config.contractId || null,
      contractExplorerUrl: config.contractId
        ? contractUrl(config.contractId, config.explorerBaseUrl)
        : null,
      merchantAddress: config.merchantAddress || null,
      token: config.token,
      rpcUrl: config.rpcUrl,
      horizonUrl: config.horizonUrl,
      configured: Boolean(config.contractId && config.merchantAddress),
      endpoints: PAID_ENDPOINTS.map((ep) => ep.path),
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/endpoints", (_req: Request, res: Response) => {
    res.json({
      protocol: X402_PROTOCOL_VERSION,
      network: config.network,
      contractId: config.contractId || null,
      recipient: config.merchantAddress || null,
      token: config.token,
      assetSymbol: "XLM",
      endpoints: PAID_ENDPOINTS,
    });
  });

  for (const endpoint of PAID_ENDPOINTS) {
    app.get(endpoint.path, async (req: Request, res: Response) => {
      try {
        const result = await handlePaidResourceRequest({
          endpointPath: endpoint.path,
          headers: normalizeHeaders(req.headers),
          query: req.query as Record<string, string | undefined>,
          config: {
            contractId: config.contractId,
            merchantAddress: config.merchantAddress,
            challengeSecret: config.challengeSecret,
            rpcUrl: config.rpcUrl,
            horizonUrl: config.horizonUrl,
            networkPassphrase: config.networkPassphrase,
            network: config.network,
            token: config.token,
            explorerBaseUrl: config.explorerBaseUrl,
          },
          replayStore,
          fetchFn,
        });
        res.status(result.status).json(result.body);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({
          error: "Gateway internal error",
          message,
        });
      }
    });
  }

  return { app, config, replayStore };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(entry).href;
}

if (isMainModule()) {
  const { app, config } = createGatewayApp();

  if (config.usedDevSecret) {
    console.warn(
      "[aegis-gateway] WARNING: AEGIS_CHALLENGE_SECRET is not set. Using an ephemeral dev secret (challenges invalidate on restart).",
    );
  }
  if (!config.contractId) {
    console.warn(
      "[aegis-gateway] WARNING: AEGIS_CONTRACT_ID is not set and deployments/testnet.json was not found with a contractId.",
    );
  }
  if (!config.merchantAddress) {
    console.warn(
      "[aegis-gateway] WARNING: AEGIS_MERCHANT_ADDRESS is not set and no merchant/deployer address found in deployments/testnet.json.",
    );
  }

  app.listen(config.port, () => {
    console.log(
      `[aegis-gateway] Listening on http://localhost:${config.port} (${config.network})`,
    );
    if (config.contractId) {
      console.log(`[aegis-gateway] Contract: ${config.contractId}`);
    }
    if (config.merchantAddress) {
      console.log(`[aegis-gateway] Merchant: ${config.merchantAddress}`);
    }
    if (config.deploymentManifestPath) {
      console.log(
        `[aegis-gateway] Loaded defaults from ${config.deploymentManifestPath}`,
      );
    }
  });
}
