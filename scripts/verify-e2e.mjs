#!/usr/bin/env node
/**
 * Aegis Live Stellar Testnet End-to-End Verification Script
 *
 * Verifies against a deployed Aegis Vault contract on Stellar Testnet:
 *   1. Secret-leak hygiene check across all git-tracked files
 *   2. Fresh Friendbot-funded Owner / Agent / Merchant / Attacker keypairs (in-memory only)
 *   3. init -> deposit -> register_agent
 *   4. Happy path agent_pay + get_receipt verification
 *   5. Adversarial #7  PerTxCapExceeded
 *   6. Adversarial #8  RecipientNotAllowed
 *   7. Adversarial #11 TaskHashReplayed
 *   8. Kill switch set_frozen(true) -> Adversarial #2 VaultFrozen
 *      -> Emergency withdraw while frozen (must succeed)
 *      -> set_frozen(false)
 *   9. revoke_agent -> Adversarial #4 AgentRevoked
 *  10. Optional HTTP 402 challenge probe if AEGIS_GATEWAY_URL is set
 *
 * Usage:
 *   node scripts/verify-e2e.mjs
 *   node scripts/verify-e2e.mjs --secret-scan-only
 *
 * Env overrides:
 *   AEGIS_CONTRACT_ID, AEGIS_TOKEN_ID, AEGIS_RPC_URL,
 *   AEGIS_FRIENDBOT_URL, AEGIS_NETWORK_PASSPHRASE, AEGIS_GATEWAY_URL
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const DEFAULT_FRIENDBOT_URL = "https://friendbot.stellar.org";
const DEFAULT_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const DEFAULT_XLM_SAC =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const EXPLORER_TX_BASE = "https://stellar.expert/explorer/testnet/tx";

const results = [];

function record(name, passed, detail = "", txHash = null) {
  results.push({ name, passed, detail, txHash });
  const icon = passed ? "PASS" : "FAIL";
  const txNote = txHash ? ` | ${EXPLORER_TX_BASE}/${txHash}` : "";
  console.log(`[${icon}] ${name}${detail ? ` - ${detail}` : ""}${txNote}`);
}

function isPlaceholder(val) {
  return !val || /^TBD_/i.test(val) || val.includes("<");
}

function loadDeploymentConfig() {
  const manifestPath = path.join(ROOT, "deployments", "testnet.json");
  let fileCfg = {};
  if (fs.existsSync(manifestPath)) {
    fileCfg = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  }

  return {
    contractId:
      process.env.AEGIS_CONTRACT_ID ||
      fileCfg.contractId ||
      fileCfg.contract_id ||
      "",
    tokenId:
      process.env.AEGIS_TOKEN_ID ||
      fileCfg.tokenId ||
      fileCfg.nativeXlmSac ||
      fileCfg.token ||
      fileCfg.xlmSac ||
      DEFAULT_XLM_SAC,
    rpcUrl:
      process.env.AEGIS_RPC_URL ||
      fileCfg.rpcUrl ||
      fileCfg.rpc_url ||
      DEFAULT_RPC_URL,
    friendbotUrl:
      process.env.AEGIS_FRIENDBOT_URL ||
      fileCfg.friendbotUrl ||
      DEFAULT_FRIENDBOT_URL,
    networkPassphrase:
      process.env.AEGIS_NETWORK_PASSPHRASE ||
      fileCfg.networkPassphrase ||
      fileCfg.network_passphrase ||
      DEFAULT_NETWORK_PASSPHRASE,
    gatewayUrl: process.env.AEGIS_GATEWAY_URL || fileCfg.gatewayUrl || "",
  };
}

function runSecretScan() {
  const secretKeyRe = /\bS[A-Z2-7]{55}\b/g;
  const privateKeyBlockRe = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
  const forbiddenPathRe = /(^|\/)(\.env(\..+)?|\.stellar(\/|$)|.*\.pem$|.*\.key$|.*\.secret$)/;

  let tracked = [];
  try {
    const out = execFileSync("git", ["ls-files", "-z"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    tracked = out.split("\0").filter(Boolean);
  } catch (err) {
    record("Secret-leak check (git ls-files)", false, String(err.message || err));
    return false;
  }

  const findings = [];
  for (const rel of tracked) {
    if (rel.endsWith(".env.example")) continue;
    if (forbiddenPathRe.test(rel)) {
      findings.push(`forbidden tracked file: ${rel}`);
      continue;
    }

    const full = path.join(ROOT, rel);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue;

    let content;
    try {
      content = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }
    if (content.includes("\0")) continue;

    const secretMatches = content.match(secretKeyRe);
    if (secretMatches && secretMatches.length > 0) {
      findings.push(
        `potential Stellar secret key (${secretMatches.length} match) in ${rel}`
      );
    }
    if (privateKeyBlockRe.test(content)) {
      findings.push(`private key header in ${rel}`);
    }
  }

  if (findings.length > 0) {
    record("Secret-leak check", false, findings.join("; "));
    return false;
  }
  record(
    "Secret-leak check",
    true,
    `scanned ${tracked.length} tracked files, 0 leaks`
  );
  return true;
}

function loadStellarSdk() {
  const candidates = [
    path.join(ROOT, "package.json"),
    path.join(ROOT, "packages", "sdk", "package.json"),
    path.join(ROOT, "apps", "gateway", "package.json"),
    path.join(ROOT, "packages", "mcp-server", "package.json"),
    path.join(ROOT, "apps", "web", "package.json"),
  ];

  for (const pkgPath of candidates) {
    if (!fs.existsSync(pkgPath)) continue;
    try {
      const req = createRequire(pkgPath);
      return req("@stellar/stellar-sdk");
    } catch {
      // try next workspace package
    }
  }

  throw new Error(
    "Could not resolve @stellar/stellar-sdk from workspace. Run `pnpm install` first."
  );
}

function getRpcNamespace(sdk) {
  return sdk.rpc || sdk.SorobanRpc;
}

function isSimError(rpcNs, sim) {
  if (rpcNs?.Api?.isSimulationError) {
    return rpcNs.Api.isSimulationError(sim);
  }
  return Boolean(sim?.error);
}

function extractContractErrorCode(message) {
  const match = String(message || "").match(/Error\(Contract,\s*#(\d+)\)/);
  return match ? Number(match[1]) : null;
}

function hexToBuffer32(hex) {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (clean.length !== 64) {
    throw new Error(`Expected 64-char hex hash, got length ${clean.length}`);
  }
  return Buffer.from(clean, "hex");
}

function bufferToHex(val) {
  if (typeof val === "string") return val.toLowerCase();
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return Buffer.from(val).toString("hex").toLowerCase();
  }
  throw new Error(`Cannot convert value to hex: ${typeof val}`);
}

function randomTaskHash(label) {
  return crypto
    .createHash("sha256")
    .update(`${label}:${Date.now()}:${crypto.randomBytes(16).toString("hex")}`)
    .digest("hex");
}

async function fundAccount(friendbotUrl, publicKey) {
  const url = `${friendbotUrl.replace(/\/$/, "")}/?addr=${encodeURIComponent(publicKey)}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url);
    if (res.ok) return;
    if (res.status === 400) {
      const body = await res.text();
      if (body.includes("already funded") || body.includes("createAccountAlreadyExist")) {
        return;
      }
      if (attempt === 3) throw new Error(`Friendbot failed (${res.status}): ${body}`);
    } else if (attempt === 3) {
      const body = await res.text();
      throw new Error(`Friendbot failed (${res.status}): ${body}`);
    }
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function createHelpers(sdk, cfg) {
  const rpcNs = getRpcNamespace(sdk);
  if (!rpcNs?.Server) {
    throw new Error("Loaded @stellar/stellar-sdk does not expose rpc.Server / SorobanRpc.Server");
  }
  const server = new rpcNs.Server(cfg.rpcUrl, {
    allowHttp: cfg.rpcUrl.startsWith("http://"),
  });
  const contract = new sdk.Contract(cfg.contractId);

  function addrScVal(pubkey) {
    return new sdk.Address(pubkey).toScVal();
  }

  function u64ScVal(n) {
    return sdk.nativeToScVal(BigInt(n), { type: "u64" });
  }

  function i128ScVal(n) {
    return sdk.nativeToScVal(BigInt(n), { type: "i128" });
  }

  function boolScVal(b) {
    return sdk.nativeToScVal(Boolean(b), { type: "bool" });
  }

  function bytes32ScVal(hex) {
    return sdk.xdr.ScVal.scvBytes(hexToBuffer32(hex));
  }

  function vecAddrScVal(pubkeys) {
    return sdk.xdr.ScVal.scvVec(pubkeys.map((pk) => addrScVal(pk)));
  }

  async function buildTx(sourcePubkey, method, args) {
    const account = await server.getAccount(sourcePubkey);
    return new sdk.TransactionBuilder(account, {
      fee: String(Number(sdk.BASE_FEE) * 10 || 1000),
      networkPassphrase: cfg.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(60)
      .build();
  }

  async function simulateRead(sourcePubkey, method, args) {
    const tx = await buildTx(sourcePubkey, method, args);
    const sim = await server.simulateTransaction(tx);
    if (isSimError(rpcNs, sim)) {
      throw new Error(`Simulation failed for ${method}: ${sim.error}`);
    }
    const retval = sim.result?.retval;
    if (retval === undefined || retval === null) return null;
    return sdk.scValToNative(retval);
  }

  async function simulateExpectError(sourcePubkey, method, args, expectedCode, label) {
    const tx = await buildTx(sourcePubkey, method, args);
    const sim = await server.simulateTransaction(tx);
    if (!isSimError(rpcNs, sim)) {
      throw new Error(`${label}: expected Contract error #${expectedCode}, but simulation SUCCEEDED`);
    }
    const code = extractContractErrorCode(sim.error);
    if (code !== expectedCode) {
      throw new Error(
        `${label}: expected Contract error #${expectedCode}, got #${code ?? "unknown"} (${sim.error})`
      );
    }
    return { code, error: sim.error };
  }

  async function invoke(signer, method, args) {
    const tx = await buildTx(signer.publicKey(), method, args);
    const sim = await server.simulateTransaction(tx);
    if (isSimError(rpcNs, sim)) {
      throw new Error(`Simulation failed for ${method}: ${sim.error}`);
    }

    const assembled = rpcNs.assembleTransaction(tx, sim).build();
    assembled.sign(signer);

    const sendResp = await server.sendTransaction(assembled);
    if (sendResp.status === "ERROR") {
      throw new Error(
        `sendTransaction ERROR for ${method}: ${JSON.stringify(sendResp.errorResult || sendResp)}`
      );
    }

    const txHash = sendResp.hash;
    let getResp;
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      getResp = await server.getTransaction(txHash);
      if (getResp.status === "SUCCESS" || getResp.status === "FAILED") {
        break;
      }
      await sleep(1500);
    }

    if (!getResp || getResp.status !== "SUCCESS") {
      throw new Error(
        `Transaction ${txHash} for ${method} ended with status ${getResp?.status || "TIMEOUT"}`
      );
    }

    let returnValue = null;
    if (getResp.returnValue) {
      returnValue = sdk.scValToNative(getResp.returnValue);
    }
    return { txHash, returnValue, getResp };
  }

  return {
    server,
    addrScVal,
    u64ScVal,
    i128ScVal,
    boolScVal,
    bytes32ScVal,
    vecAddrScVal,
    simulateRead,
    simulateExpectError,
    invoke,
  };
}

async function probeGateway402(gatewayUrl, expectedContractId) {
  const endpoint = `${gatewayUrl.replace(/\/$/, "")}/api/paid/stellar-brief`;
  const res = await fetch(endpoint);
  if (res.status !== 402) {
    throw new Error(`Expected HTTP 402 from ${endpoint}, got ${res.status}`);
  }
  const body = await res.json();
  if (body.protocol !== "aegis-x402-v1") {
    throw new Error(`Unexpected protocol: ${body.protocol}`);
  }
  if (!body.taskHash || !body.challengeToken || !body.amount || !body.recipient) {
    throw new Error(`402 challenge missing required fields: ${JSON.stringify(Object.keys(body))}`);
  }
  if (expectedContractId && body.contractId && body.contractId !== expectedContractId) {
    throw new Error(
      `Gateway contractId mismatch: got ${body.contractId}, expected ${expectedContractId}`
    );
  }
  return `402 OK (${body.amountFormatted || body.amount}, taskHash=${body.taskHash.slice(0, 12)}...)`;
}

async function main() {
  const secretScanOnly = process.argv.includes("--secret-scan-only");
  console.log("=== Aegis E2E Verification ===");

  const secretsClean = runSecretScan();
  if (secretScanOnly) {
    process.exit(secretsClean ? 0 : 1);
  }

  const cfg = loadDeploymentConfig();
  if (isPlaceholder(cfg.contractId)) {
    record(
      "Load deployment config",
      false,
      "No valid contractId found in deployments/testnet.json or AEGIS_CONTRACT_ID"
    );
    process.exit(1);
  }

  console.log(`Contract ID : ${cfg.contractId}`);
  console.log(`Token SAC   : ${cfg.tokenId}`);
  console.log(`RPC URL     : ${cfg.rpcUrl}`);
  if (cfg.gatewayUrl) {
    console.log(`Gateway URL : ${cfg.gatewayUrl}`);
  }

  const sdk = loadStellarSdk();
  const h = createHelpers(sdk, cfg);

  // Create fresh in-memory keypairs (never persisted or printed as secrets)
  const owner = sdk.Keypair.random();
  const agent = sdk.Keypair.random();
  const merchant = sdk.Keypair.random();
  const attacker = sdk.Keypair.random();

  console.log("Funding fresh ephemeral Testnet accounts via Friendbot...");
  await Promise.all([
    fundAccount(cfg.friendbotUrl, owner.publicKey()),
    fundAccount(cfg.friendbotUrl, agent.publicKey()),
    fundAccount(cfg.friendbotUrl, merchant.publicKey()),
    fundAccount(cfg.friendbotUrl, attacker.publicKey()),
  ]);
  record(
    "Fund ephemeral accounts",
    true,
    `owner=${owner.publicKey().slice(0, 8)}… agent=${agent.publicKey().slice(0, 8)}… merchant=${merchant.publicKey().slice(0, 8)}…`
  );

  // 1. init
  const initRes = await h.invoke(owner, "init", [
    h.addrScVal(owner.publicKey()),
    h.addrScVal(cfg.tokenId),
  ]);
  const vaultId = BigInt(initRes.returnValue);
  if (vaultId < 1n) {
    throw new Error(`Invalid vaultId returned from init: ${initRes.returnValue}`);
  }
  record("init(owner, token)", true, `vaultId=${vaultId}`, initRes.txHash);

  // 2. deposit (20 XLM)
  const depositAmount = 20_0000000n;
  const depositRes = await h.invoke(owner, "deposit", [
    h.u64ScVal(vaultId),
    h.addrScVal(owner.publicKey()),
    h.i128ScVal(depositAmount),
  ]);
  const vaultAfterDeposit = await h.simulateRead(owner.publicKey(), "get_vault", [
    h.u64ScVal(vaultId),
  ]);
  if (BigInt(vaultAfterDeposit.balance) !== depositAmount) {
    throw new Error(
      `Vault balance mismatch after deposit: got ${vaultAfterDeposit.balance}, expected ${depositAmount}`
    );
  }
  record(
    "deposit(20 XLM)",
    true,
    `balance=${vaultAfterDeposit.balance} stroops`,
    depositRes.txHash
  );

  // 3. register_agent (per_tx=2 XLM, window=5 XLM / 1h, allow=[merchant], exp=+1h)
  const perTxCap = 2_0000000n;
  const windowCap = 5_0000000n;
  const windowSeconds = 3600n;
  const ledgerNow = Math.floor(Date.now() / 1000);
  const expiresAt = BigInt(ledgerNow + 3600);
  const regRes = await h.invoke(owner, "register_agent", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
    h.i128ScVal(perTxCap),
    h.i128ScVal(windowCap),
    h.u64ScVal(windowSeconds),
    h.vecAddrScVal([merchant.publicKey()]),
    h.u64ScVal(expiresAt),
  ]);
  const policy = await h.simulateRead(owner.publicKey(), "get_agent_policy", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
  ]);
  if (BigInt(policy.per_tx_cap) !== perTxCap || policy.revoked !== false) {
    throw new Error(`Unexpected registered policy: ${JSON.stringify(policy)}`);
  }
  record(
    "register_agent",
    true,
    `perTxCap=2 XLM, windowCap=5 XLM/3600s, allow=[merchant]`,
    regRes.txHash
  );

  // 4. Happy path agent_pay (1 XLM) + get_receipt verification
  const payAmount = 1_0000000n;
  const taskHash1 = randomTaskHash("happy-path");
  const payRes = await h.invoke(agent, "agent_pay", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
    h.addrScVal(merchant.publicKey()),
    h.i128ScVal(payAmount),
    h.bytes32ScVal(taskHash1),
  ]);
  const receipt = await h.simulateRead(agent.publicKey(), "get_receipt", [
    h.u64ScVal(vaultId),
    h.bytes32ScVal(taskHash1),
  ]);
  if (!receipt) {
    throw new Error("get_receipt returned null after committed agent_pay");
  }
  if (
    BigInt(receipt.vault_id) !== vaultId ||
    receipt.agent !== agent.publicKey() ||
    receipt.recipient !== merchant.publicKey() ||
    receipt.token !== cfg.tokenId ||
    BigInt(receipt.amount) !== payAmount ||
    bufferToHex(receipt.task_hash) !== taskHash1
  ) {
    throw new Error(`Receipt field mismatch: ${JSON.stringify(receipt)}`);
  }
  record(
    "agent_pay happy path + get_receipt",
    true,
    `1 XLM, taskHash=${taskHash1.slice(0, 12)}…`,
    payRes.txHash
  );

  // 5. Adversarial #7 PerTxCapExceeded
  const err7 = await h.simulateExpectError(
    agent.publicKey(),
    "agent_pay",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(3_0000000n),
      h.bytes32ScVal(randomTaskHash("adv-cap")),
    ],
    7,
    "PerTxCapExceeded"
  );
  record("Adversarial #7 PerTxCapExceeded", true, `rejected with Error(Contract, #${err7.code})`);

  // 6. Adversarial #8 RecipientNotAllowed
  const err8 = await h.simulateExpectError(
    agent.publicKey(),
    "agent_pay",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(attacker.publicKey()),
      h.i128ScVal(payAmount),
      h.bytes32ScVal(randomTaskHash("adv-recipient")),
    ],
    8,
    "RecipientNotAllowed"
  );
  record("Adversarial #8 RecipientNotAllowed", true, `rejected with Error(Contract, #${err8.code})`);

  // 7. Adversarial #11 TaskHashReplayed
  const err11 = await h.simulateExpectError(
    agent.publicKey(),
    "agent_pay",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(payAmount),
      h.bytes32ScVal(taskHash1),
    ],
    11,
    "TaskHashReplayed"
  );
  record("Adversarial #11 TaskHashReplayed", true, `rejected with Error(Contract, #${err11.code})`);

  // 8. Kill switch: set_frozen(true) -> #2 VaultFrozen -> emergency withdraw -> set_frozen(false)
  const freezeRes = await h.invoke(owner, "set_frozen", [
    h.u64ScVal(vaultId),
    h.boolScVal(true),
  ]);
  record("set_frozen(true)", true, `vault ${vaultId} frozen`, freezeRes.txHash);

  const err2 = await h.simulateExpectError(
    agent.publicKey(),
    "agent_pay",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(payAmount),
      h.bytes32ScVal(randomTaskHash("adv-frozen")),
    ],
    2,
    "VaultFrozen"
  );
  record("Adversarial #2 VaultFrozen", true, `rejected with Error(Contract, #${err2.code})`);

  const emergencyAmount = 5_0000000n;
  const withdrawRes = await h.invoke(owner, "withdraw", [
    h.u64ScVal(vaultId),
    h.addrScVal(owner.publicKey()),
    h.i128ScVal(emergencyAmount),
  ]);
  const vaultAfterWithdraw = await h.simulateRead(owner.publicKey(), "get_vault", [
    h.u64ScVal(vaultId),
  ]);
  const expectedRemaining = depositAmount - payAmount - emergencyAmount;
  if (BigInt(vaultAfterWithdraw.balance) !== expectedRemaining) {
    throw new Error(
      `Unexpected balance after emergency withdraw: got ${vaultAfterWithdraw.balance}, expected ${expectedRemaining}`
    );
  }
  record(
    "Emergency withdraw while frozen",
    true,
    `withdrew 5 XLM, remaining=${expectedRemaining} stroops`,
    withdrawRes.txHash
  );

  const unfreezeRes = await h.invoke(owner, "set_frozen", [
    h.u64ScVal(vaultId),
    h.boolScVal(false),
  ]);
  record("set_frozen(false)", true, `vault ${vaultId} unfrozen`, unfreezeRes.txHash);

  // 8b. Phase 2 Tier 2 Human-in-the-Loop Escalation (if contract exposes propose_payment)
  const policyBeforeProp = await h.simulateRead(owner.publicKey(), "get_agent_policy", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
  ]);
  const windowSpentBefore = BigInt(policyBeforeProp.window_spent);
  const totalSpentBefore = BigInt(policyBeforeProp.total_spent);

  const rejectHash = randomTaskHash("prop-reject");
  const propRejectRes = await h.invoke(agent, "propose_payment", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
    h.addrScVal(merchant.publicKey()),
    h.i128ScVal(4_5000000n),
    h.bytes32ScVal(rejectHash),
  ]);
  const propRejectId = BigInt(propRejectRes.returnValue.id);
  const rejectRes = await h.invoke(owner, "reject_payment", [
    h.u64ScVal(vaultId),
    h.u64ScVal(propRejectId),
  ]);
  const countAfterReject = Number(
    await h.simulateRead(owner.publicKey(), "get_pending_proposal_count", [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
    ])
  );
  if (countAfterReject !== 0) {
    throw new Error(`Expected pending count 0 after reject, got ${countAfterReject}`);
  }
  record(
    "Tier 2 propose -> reject (0 XLM moved)",
    true,
    `proposal #${propRejectId} rejected, pending=0`,
    rejectRes.txHash
  );

  // Propose -> freeze -> approve MUST fail with #2 VaultFrozen
  const freezePropHash = randomTaskHash("prop-freeze-check");
  const propFreezeRes = await h.invoke(agent, "propose_payment", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
    h.addrScVal(merchant.publicKey()),
    h.i128ScVal(4_5000000n),
    h.bytes32ScVal(freezePropHash),
  ]);
  const propFreezeId = BigInt(propFreezeRes.returnValue.id);
  await h.invoke(owner, "set_frozen", [h.u64ScVal(vaultId), h.boolScVal(true)]);
  const freezeApproveErr = await h.simulateExpectError(
    owner.publicKey(),
    "approve_payment",
    [h.u64ScVal(vaultId), h.u64ScVal(propFreezeId)],
    2,
    "approve_payment while frozen"
  );
  record(
    "Tier 2 freeze blocks approve_payment (#2)",
    true,
    `rejected with Error(Contract, #${freezeApproveErr.code})`
  );
  await h.invoke(owner, "set_frozen", [h.u64ScVal(vaultId), h.boolScVal(false)]);

  // Approve 4.5 XLM (> 2 XLM per_tx_cap), verify receipt + window_spent preserved + total_spent updated
  const approveRes = await h.invoke(owner, "approve_payment", [
    h.u64ScVal(vaultId),
    h.u64ScVal(propFreezeId),
  ]);
  const propReceipt = await h.simulateRead(owner.publicKey(), "get_receipt", [
    h.u64ScVal(vaultId),
    h.bytes32ScVal(freezePropHash),
  ]);
  if (!propReceipt || BigInt(propReceipt.amount) !== 4_5000000n) {
    throw new Error("Approved proposal receipt missing or wrong amount");
  }
  const policyAfterProp = await h.simulateRead(owner.publicKey(), "get_agent_policy", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
  ]);
  if (BigInt(policyAfterProp.window_spent) !== windowSpentBefore) {
    throw new Error(`Expected window_spent=${windowSpentBefore}, got ${policyAfterProp.window_spent}`);
  }
  if (BigInt(policyAfterProp.total_spent) !== totalSpentBefore + 4_5000000n) {
    throw new Error(`Expected total_spent=${totalSpentBefore + 4_5000000n}, got ${policyAfterProp.total_spent}`);
  }
  record(
    "Tier 2 approve_payment (4.5 XLM > 2 XLM cap)",
    true,
    `receipt verified, window_spent preserved (${windowSpentBefore}), total_spent updated`,
    approveRes.txHash
  );

  // Cross-path replay check: both agent_pay and propose_payment MUST reject settled freezePropHash (#11)
  await h.simulateExpectError(
    agent.publicKey(),
    "agent_pay",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(1_0000000n),
      h.bytes32ScVal(freezePropHash),
    ],
    11,
    "Cross-path agent_pay replay"
  );
  await h.simulateExpectError(
    agent.publicKey(),
    "propose_payment",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(1_0000000n),
      h.bytes32ScVal(freezePropHash),
    ],
    11,
    "Cross-path propose_payment replay"
  );
  record("Tier 2 cross-path replay guard (#11)", true, "both agent_pay & propose_payment rejected");

  // MAX_PENDING_PROPOSALS = 5 (queue 5, 6th rejected #13)
  for (let i = 0; i < 5; i++) {
    await h.invoke(agent, "propose_payment", [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(1_0000000n),
      h.bytes32ScVal(randomTaskHash(`spam-${i}`)),
    ]);
  }
  const spamErr = await h.simulateExpectError(
    agent.publicKey(),
    "propose_payment",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(1_0000000n),
      h.bytes32ScVal(randomTaskHash("spam-6")),
    ],
    13,
    "TooManyPendingProposals"
  );
  record(
    "Tier 2 MAX_PENDING_PROPOSALS cap (#13)",
    true,
    `6th pending proposal rejected with Error(Contract, #${spamErr.code})`
  );

  // 9. revoke_agent -> #4 AgentRevoked
  const revokeRes = await h.invoke(owner, "revoke_agent", [
    h.u64ScVal(vaultId),
    h.addrScVal(agent.publicKey()),
  ]);
  record("revoke_agent", true, `agent revoked on vault ${vaultId}`, revokeRes.txHash);

  const err4 = await h.simulateExpectError(
    agent.publicKey(),
    "agent_pay",
    [
      h.u64ScVal(vaultId),
      h.addrScVal(agent.publicKey()),
      h.addrScVal(merchant.publicKey()),
      h.i128ScVal(payAmount),
      h.bytes32ScVal(randomTaskHash("adv-revoked")),
    ],
    4,
    "AgentRevoked"
  );
  record("Adversarial #4 AgentRevoked", true, `rejected with Error(Contract, #${err4.code})`);

  // 10. Optional HTTP 402 Gateway challenge check
  if (cfg.gatewayUrl && !isPlaceholder(cfg.gatewayUrl)) {
    const gwMsg = await probeGateway402(cfg.gatewayUrl, cfg.contractId);
    record("HTTP 402 Gateway challenge", true, gwMsg);
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\n=== Summary: ${results.length - failed.length}/${results.length} checks passed ===`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  record("Unhandled verification error", false, err?.message || String(err));
  const passed = results.filter((r) => r.passed).length;
  console.error(`\n=== Summary: ${passed}/${results.length} checks passed (ABORTED) ===`);
  process.exit(1);
});
