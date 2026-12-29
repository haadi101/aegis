#!/usr/bin/env node
import {
  AegisClient,
  decodeContractError,
  formatXlm,
  stroopsToXlm,
  x402Fetch,
} from "@aegis/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";
import { loadDefaultContractConfig } from "./config.js";

function serializeBigInts<T>(value: T): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, val) =>
      typeof val === "bigint" ? val.toString() : val,
    ),
  );
}

function jsonText(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(serializeBigInts(payload), null, 2),
      },
    ],
  };
}

function errorText(rawError: unknown, context: string) {
  const decoded = decodeContractError(rawError);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          {
            error: context,
            decoded,
          },
          null,
          2,
        ),
      },
    ],
  };
}

function resolveClient(contractIdOverride?: string): {
  client: AegisClient;
  contractId: string;
} {
  const defaults = loadDefaultContractConfig();
  const contractId = (contractIdOverride ?? defaults.contractId).trim();
  if (!contractId) {
    throw new Error(
      "Missing contract_id. Pass contract_id, set AEGIS_CONTRACT_ID, or ensure deployments/testnet.json exists.",
    );
  }
  const client = new AegisClient({
    contractId,
    rpcUrl: defaults.rpcUrl,
    horizonUrl: defaults.horizonUrl,
    networkPassphrase: defaults.networkPassphrase,
  });
  return { client, contractId };
}

const server = new McpServer({
  name: "aegis-mcp-server",
  version: "0.1.0",
});

server.registerTool(
  "aegis_get_policy",
  {
    title: "Get Aegis Agent Policy",
    description:
      "Read the on-chain Soroban spending policy and vault state for a delegated AI agent key.",
    inputSchema: {
      vault_id: z
        .union([z.string(), z.number()])
        .describe("Numeric vault ID on the Aegis Soroban contract"),
      agent_address: z
        .string()
        .describe("Stellar public key (G...) of the delegated AI agent"),
      contract_id: z
        .string()
        .optional()
        .describe(
          "Optional Aegis contract ID (C...). Defaults to AEGIS_CONTRACT_ID or deployments/testnet.json",
        ),
    },
  },
  async ({ vault_id, agent_address, contract_id }) => {
    try {
      const { client, contractId } = resolveClient(contract_id);
      const vaultId = BigInt(vault_id);
      const [policy, vault] = await Promise.all([
        client.getAgentPolicy(vaultId, agent_address),
        client.getVault(vaultId),
      ]);

      const now = BigInt(Math.floor(Date.now() / 1000));
      const windowEnd = policy.windowStart + policy.windowSeconds;
      const windowExpired = now >= windowEnd;
      const effectiveWindowSpent = windowExpired ? 0n : policy.windowSpent;
      const remainingWindowBudget =
        policy.windowCap > effectiveWindowSpent
          ? policy.windowCap - effectiveWindowSpent
          : 0n;

      return jsonText({
        contractId,
        vault: {
          ...vault,
          balanceXlm: stroopsToXlm(vault.balance),
          balanceFormatted: formatXlm(vault.balance),
        },
        policy: {
          ...policy,
          perTxCapXlm: stroopsToXlm(policy.perTxCap),
          windowCapXlm: stroopsToXlm(policy.windowCap),
          windowSpentXlm: stroopsToXlm(effectiveWindowSpent),
          remainingWindowBudget: remainingWindowBudget.toString(),
          remainingWindowBudgetXlm: stroopsToXlm(remainingWindowBudget),
          totalSpentXlm: stroopsToXlm(policy.totalSpent),
          isExpired: now > policy.expiresAt,
          windowResetAt: windowEnd.toString(),
          windowExpired,
          allowAnyRecipient: policy.allowedRecipients.length === 0,
        },
      });
    } catch (err) {
      return errorText(err, "Failed to read Aegis agent policy");
    }
  },
);

server.registerTool(
  "aegis_pay_and_fetch",
  {
    title: "Pay & Fetch HTTP 402 Resource",
    description:
      "Execute the full autonomous HTTP 402 (aegis-x402-v1) loop: request URL, receive 402 challenge, execute Soroban agent_pay with delegated agent key, and retry with proof headers.",
    inputSchema: {
      url: z
        .string()
        .url()
        .describe("Target HTTP 402 paid resource URL"),
      vault_id: z
        .union([z.string(), z.number()])
        .describe("Numeric vault ID backing this agent"),
      agent_secret: z
        .string()
        .optional()
        .describe(
          "Delegated agent Stellar secret key (S...). Falls back to AEGIS_AGENT_SECRET env var.",
        ),
      contract_id: z
        .string()
        .optional()
        .describe(
          "Optional Aegis contract ID (C...). Defaults to AEGIS_CONTRACT_ID or deployments/testnet.json",
        ),
    },
  },
  async ({ url, vault_id, agent_secret, contract_id }) => {
    try {
      const secret = (agent_secret ?? process.env.AEGIS_AGENT_SECRET ?? "").trim();
      if (!secret) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  error:
                    "Missing delegated agent secret key. Pass agent_secret or set AEGIS_AGENT_SECRET in the MCP server environment.",
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      const agentKeypair = Keypair.fromSecret(secret);
      const { client, contractId } = resolveClient(contract_id);

      const result = await x402Fetch(url, {
        client,
        vaultId: BigInt(vault_id),
        agentKeypair,
      });

      return jsonText({
        contractId,
        agentPublicKey: agentKeypair.publicKey(),
        status: result.status,
        challenge: result.challenge,
        payment: result.payment,
        verification: result.verification,
        data: result.data,
      });
    } catch (err) {
      return errorText(err, "x402 autonomous payment and fetch failed");
    }
  },
);

server.registerTool(
  "aegis_check_receipt",
  {
    title: "Check On-Chain Payment Receipt",
    description:
      "Query the Aegis Soroban contract for a settled PaymentReceipt by vault_id and 64-char hex task_hash.",
    inputSchema: {
      vault_id: z
        .union([z.string(), z.number()])
        .describe("Numeric vault ID"),
      task_hash: z
        .string()
        .regex(/^[0-9a-fA-F]{64}$/, "task_hash must be a 64-character hex SHA-256 string")
        .describe("64-character hex SHA-256 task_hash"),
      contract_id: z
        .string()
        .optional()
        .describe(
          "Optional Aegis contract ID (C...). Defaults to AEGIS_CONTRACT_ID or deployments/testnet.json",
        ),
    },
  },
  async ({ vault_id, task_hash, contract_id }) => {
    try {
      const { client, contractId } = resolveClient(contract_id);
      const receipt = await client.getReceipt(BigInt(vault_id), task_hash);

      if (!receipt) {
        return jsonText({
          contractId,
          vaultId: String(vault_id),
          taskHash: task_hash.toLowerCase(),
          found: false,
          receipt: null,
        });
      }

      return jsonText({
        contractId,
        vaultId: String(vault_id),
        taskHash: task_hash.toLowerCase(),
        found: true,
        receipt: {
          ...receipt,
          amountXlm: stroopsToXlm(receipt.amount),
          amountFormatted: formatXlm(receipt.amount),
        },
      });
    } catch (err) {
      return errorText(err, "Failed to check payment receipt on-chain");
    }
  },
);

server.registerTool(
  "aegis_propose_payment",
  {
    title: "Escalate Above-Cap Payment for Owner Approval",
    description:
      "Queue an on-chain Tier 2 payment proposal via propose_payment when an invoice exceeds per_tx_cap or window_cap. Zero funds move until the vault owner approves on-chain.",
    inputSchema: {
      vault_id: z.union([z.string(), z.number()]).describe("Numeric vault ID"),
      recipient: z.string().regex(/^G[A-Z2-7]{55}$/, "Recipient must be a valid Stellar G... address"),
      amount_stroops: z.string().regex(/^\d+$/, "Amount in integer stroops (1 XLM = 10000000 stroops)"),
      task_hash: z.string().regex(/^[0-9a-fA-F]{64}$/, "64-char hex SHA-256 task_hash"),
      agent_secret: z
        .string()
        .optional()
        .describe("Delegated agent secret key (S...). Falls back to AEGIS_AGENT_SECRET env var."),
      contract_id: z.string().optional(),
    },
  },
  async ({ vault_id, recipient, amount_stroops, task_hash, agent_secret, contract_id }) => {
    try {
      const secret = (agent_secret ?? process.env.AEGIS_AGENT_SECRET ?? "").trim();
      if (!secret) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ error: "Missing delegated agent secret key." }, null, 2),
            },
          ],
        };
      }
      const agentKeypair = Keypair.fromSecret(secret);
      const { client, contractId } = resolveClient(contract_id);
      const { proposal, txHash } = await client.proposePayment(agentKeypair, {
        vaultId: BigInt(vault_id),
        recipient,
        amount: BigInt(amount_stroops),
        taskHash: task_hash.toLowerCase(),
      });
      return jsonText({
        contractId,
        txHash,
        proposal: {
          ...proposal,
          amountXlm: stroopsToXlm(proposal.amount),
          amountFormatted: formatXlm(proposal.amount),
        },
      });
    } catch (err) {
      return errorText(err, "Failed to submit Tier 2 payment proposal");
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[aegis-mcp-server] Running on stdio transport");
}

main().catch((err) => {
  console.error("[aegis-mcp-server] Fatal error:", err);
  process.exit(1);
});
