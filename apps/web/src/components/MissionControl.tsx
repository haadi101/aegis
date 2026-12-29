"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Keypair } from "@stellar/stellar-sdk";
import {
  getNetwork as freighterGetNetwork,
  isConnected as freighterIsConnected,
  requestAccess as freighterRequestAccess,
  signTransaction as freighterSignTransaction,
} from "@stellar/freighter-api";
import { ArrowUpRight, Loader2 } from "lucide-react";
import {
  AegisWebClient,
  decodeContractError,
  fundWithFriendbot,
  generateTaskHash,
  keypairSigner,
  type AgentPolicy,
  type TxSigner,
  type Vault,
  type X402Challenge,
} from "@/lib/aegis";
import {
  STELLAR_TESTNET,
  explorerContractUrl,
  formatDuration,
  shortenAddress,
  stroopsToXlm,
  xlmToStroops,
  type PaidEndpointSpec,
  type PublicAppConfig,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import { TopStatusBar } from "./TopStatusBar";
import { OnboardingHero } from "./OnboardingHero";
import { OwnerPolicyPanel } from "./OwnerPolicyPanel";
import { AgentConsolePanel } from "./AgentConsolePanel";
import { AuditLogPanel } from "./AuditLogPanel";
import type {
  AuditEntry,
  InitStep,
  TraceStep,
  UnlockedPayload,
  WalletMode,
} from "./types";

interface MissionControlProps {
  initialConfig: PublicAppConfig;
}

interface SandboxKeys {
  owner: Keypair;
  agent: Keypair;
  merchant: Keypair;
}

function nowTime(): string {
  return new Date().toLocaleTimeString("en-US", { hour12: false });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function MissionControl({ initialConfig }: MissionControlProps) {
  const [config, setConfig] = useState<PublicAppConfig>(initialConfig);
  const [activeContractId, setActiveContractId] = useState<string>(initialConfig.contractId);
  const [ledgerInfo, setLedgerInfo] = useState<{ sequence: number; protocolVersion: number } | null>(null);

  const [walletMode, setWalletMode] = useState<WalletMode>("sandbox");
  const [freighterAddress, setFreighterAddress] = useState<string | null>(null);

  // Ephemeral keys live strictly in client React refs — NEVER persisted or sent to server
  const sandboxKeysRef = useRef<SandboxKeys | null>(null);
  const agentKeyRef = useRef<Keypair | null>(null);

  const [ownerAddress, setOwnerAddress] = useState<string | null>(null);
  const [agentAddress, setAgentAddress] = useState<string | null>(null);
  const [merchantAddress, setMerchantAddress] = useState<string | null>(null);

  const [vault, setVault] = useState<Vault | null>(null);
  const [policy, setPolicy] = useState<AgentPolicy | null>(null);
  const [lastTaskHash, setLastTaskHash] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Provisioning state
  const [isInitializing, setIsInitializing] = useState(false);
  const [initSteps, setInitSteps] = useState<InitStep[]>([]);
  const [initError, setInitError] = useState<string | null>(null);

  // Operational state
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "error" | "info"; text: string } | null>(null);
  const [traceSteps, setTraceSteps] = useState<TraceStep[]>([]);
  const [unlockedPayload, setUnlockedPayload] = useState<UnlockedPayload | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  const showToast = useCallback((type: "ok" | "error" | "info", text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const client = useMemo(() => {
    if (!activeContractId) return null;
    try {
      return new AegisWebClient(activeContractId, config.rpcUrl);
    } catch {
      return null;
    }
  }, [activeContractId, config.rpcUrl]);

  useEffect(() => {
    if (config.contractId) return;
    fetch("/api/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PublicAppConfig | null) => {
        if (data?.contractId) {
          setConfig(data);
          setActiveContractId(data.contractId);
        }
      })
      .catch(() => {});
  }, [config.contractId]);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const rpcClient = new AegisWebClient(
          activeContractId || config.nativeXlmSac,
          config.rpcUrl
        );
        const info = await rpcClient.getLatestLedger();
        if (!cancelled) setLedgerInfo(info);
      } catch {
        // Keep last known ledger info
      }
    };
    poll();
    const id = setInterval(poll, 12_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [activeContractId, config.nativeXlmSac, config.rpcUrl]);

  const appendAudit = useCallback((entry: Omit<AuditEntry, "id" | "timestamp">) => {
    setAuditEntries((prev) => [
      { id: makeId("aud"), timestamp: nowTime(), ...entry },
      ...prev,
    ]);
  }, []);

  const updateTrace = useCallback((id: string, patch: Partial<TraceStep>) => {
    setTraceSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  const pushTrace = useCallback((step: Omit<TraceStep, "timestamp">) => {
    setTraceSteps((prev) => [...prev, { ...step, timestamp: nowTime() }]);
  }, []);

  const getOwnerSigner = useCallback((): TxSigner => {
    if (walletMode === "sandbox" && sandboxKeysRef.current) {
      return keypairSigner(sandboxKeysRef.current.owner);
    }
    if (walletMode === "freighter" && freighterAddress) {
      return async (xdrString: string) => {
        const res = await freighterSignTransaction(xdrString, {
          networkPassphrase: STELLAR_TESTNET.networkPassphrase,
          address: freighterAddress,
        });
        if (res.error) {
          throw new Error(typeof res.error === "string" ? res.error : JSON.stringify(res.error));
        }
        return res.signedTxXdr;
      };
    }
    throw new Error("No owner signer available in current mode.");
  }, [walletMode, freighterAddress]);

  const getAgentSigner = useCallback((): TxSigner => {
    if (agentKeyRef.current) {
      return keypairSigner(agentKeyRef.current);
    }
    throw new Error("No delegated agent key loaded.");
  }, []);

  const refreshOnChainState = useCallback(
    async (overrideVaultId?: bigint, overrideAgent?: string, overrideClient?: AegisWebClient) => {
      const c = overrideClient ?? client;
      const vid = overrideVaultId ?? vault?.id;
      const ag = overrideAgent ?? agentAddress;
      if (!c || vid === undefined) return;
      try {
        const freshVault = await c.getVault(vid);
        setVault(freshVault);
        setOwnerAddress(freshVault.owner);
        if (ag) {
          try {
            const freshPolicy = await c.getAgentPolicy(vid, ag);
            setPolicy(freshPolicy);
          } catch {
            setPolicy(null);
          }
        }
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `Sync failed: ${decoded.message}`);
      }
    },
    [client, vault?.id, agentAddress, showToast]
  );

  // ---- 1. 1-Click Testnet Sandbox ----
  const handleLaunchSandbox = useCallback(async () => {
    if (!client) return;
    setIsInitializing(true);
    setInitError(null);
    setUnlockedPayload(null);
    setTraceSteps([]);
    setAuditEntries([]);
    setLastTaskHash(null);

    const steps: InitStep[] = [
      { id: "keys", label: "Generate ephemeral Owner, Agent & Merchant keys", status: "active" },
      { id: "fund", label: "Fund accounts via Stellar Friendbot", status: "pending" },
      { id: "init", label: "Initialize Soroban smart vault", status: "pending" },
      { id: "deposit", label: "Deposit 10.00 XLM into vault", status: "pending" },
      { id: "policy", label: "Register agent policy guardrails", status: "pending" },
    ];
    setInitSteps(steps);

    const patchStep = (id: string, patch: Partial<InitStep>) => {
      setInitSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    };

    try {
      const owner = Keypair.random();
      const agent = Keypair.random();
      const merchant = Keypair.random();
      sandboxKeysRef.current = { owner, agent, merchant };
      agentKeyRef.current = agent;
      patchStep("keys", {
        status: "done",
        detail: `Owner ${shortenAddress(owner.publicKey(), 4, 4)} · Agent ${shortenAddress(agent.publicKey(), 4, 4)}`,
      });

      patchStep("fund", { status: "active", detail: "Requesting Friendbot liquidity…" });
      await Promise.all([
        fundWithFriendbot(owner.publicKey()),
        fundWithFriendbot(agent.publicKey()),
        fundWithFriendbot(merchant.publicKey()),
      ]);
      patchStep("fund", { status: "done", detail: "3 Testnet accounts funded" });

      const ownerSigner = keypairSigner(owner);

      patchStep("init", { status: "active", detail: "Submitting init(owner, XLM_SAC)…" });
      const initRes = await client.initVault(owner.publicKey(), config.nativeXlmSac, ownerSigner);
      const newVaultId = initRes.returnValue;
      patchStep("init", {
        status: "done",
        detail: `Vault #${newVaultId.toString()} created`,
        txHash: initRes.txHash,
      });

      patchStep("deposit", { status: "active", detail: "Locking 10.00 XLM in vault…" });
      const depAmount = xlmToStroops(10);
      const depRes = await client.deposit(newVaultId, owner.publicKey(), depAmount, ownerSigner);
      patchStep("deposit", {
        status: "done",
        detail: "10.00 XLM deposited",
        txHash: depRes.txHash,
      });

      patchStep("policy", { status: "active", detail: "Registering delegated agent policy…" });
      const expiresAt = Math.floor(Date.now() / 1000) + 86_400;
      const regRes = await client.registerAgent(
        newVaultId,
        owner.publicKey(),
        agent.publicKey(),
        {
          perTxCap: xlmToStroops(2),
          windowCap: xlmToStroops(5),
          windowSeconds: 3600,
          allowedRecipients: [merchant.publicKey()],
          expiresAt,
        },
        ownerSigner
      );
      patchStep("policy", {
        status: "done",
        detail: "2.00 XLM/tx · 5.00 XLM/hr · 24h TTL",
        txHash: regRes.txHash,
      });

      setOwnerAddress(owner.publicKey());
      setAgentAddress(agent.publicKey());
      setMerchantAddress(merchant.publicKey());
      setWalletMode("sandbox");

      appendAudit({
        badge: "INIT",
        actor: "owner",
        action: `Vault #${newVaultId.toString()} initialized`,
        detail: `Owner ${shortenAddress(owner.publicKey(), 6, 4)}`,
        txHash: initRes.txHash,
      });
      appendAudit({
        badge: "DEPOSIT",
        actor: "owner",
        action: "Initial vault deposit",
        amountXlm: "+10.00 XLM",
        detail: "Native XLM SAC transferred into Aegis vault",
        txHash: depRes.txHash,
      });
      appendAudit({
        badge: "POLICY",
        actor: "owner",
        action: "Agent policy registered",
        detail: `2.00 XLM/tx · 5.00 XLM/3600s · whitelist=[${shortenAddress(merchant.publicKey(), 5, 4)}]`,
        txHash: regRes.txHash,
      });

      await refreshOnChainState(newVaultId, agent.publicKey(), client);
      showToast("ok", `Vault #${newVaultId.toString()} ready on Stellar Testnet`);
    } catch (err) {
      const decoded = decodeContractError(err);
      setInitError(decoded.raw);
      setInitSteps((prev) =>
        prev.map((s) => (s.status === "active" ? { ...s, status: "error", detail: decoded.message } : s))
      );
    } finally {
      setIsInitializing(false);
    }
  }, [client, config.nativeXlmSac, appendAudit, refreshOnChainState, showToast]);

  // ---- 2. Connect Freighter Wallet ----
  const handleConnectFreighter = useCallback(async () => {
    if (!client) return;
    setIsInitializing(true);
    setInitError(null);
    try {
      const conn = await freighterIsConnected();
      if (!conn.isConnected) {
        throw new Error("Freighter extension not detected. Install Freighter or use Testnet Sandbox.");
      }
      const access = await freighterRequestAccess();
      if (access.error || !access.address) {
        throw new Error("Freighter access was denied.");
      }
      const net = await freighterGetNetwork();
      if (net.network && net.network.toUpperCase() !== "TESTNET") {
        throw new Error(`Freighter is on ${net.network}. Switch Freighter to Stellar Testnet.`);
      }

      const ownerAddr = access.address;
      setFreighterAddress(ownerAddr);
      setWalletMode("freighter");

      const signer: TxSigner = async (xdrString: string) => {
        const res = await freighterSignTransaction(xdrString, {
          networkPassphrase: STELLAR_TESTNET.networkPassphrase,
          address: ownerAddr,
        });
        if (res.error) throw new Error(String(res.error));
        return res.signedTxXdr;
      };

      const existing = await client.getOwnerVaults(ownerAddr);
      let vid: bigint;
      if (existing.length > 0) {
        vid = existing[existing.length - 1];
        appendAudit({
          badge: "INIT",
          actor: "owner",
          action: `Attached Freighter Vault #${vid.toString()}`,
          detail: `Loaded vault owned by ${shortenAddress(ownerAddr, 6, 5)}`,
        });
      } else {
        const initRes = await client.initVault(ownerAddr, config.nativeXlmSac, signer);
        vid = initRes.returnValue;
        await client.deposit(vid, ownerAddr, xlmToStroops(10), signer);
        appendAudit({
          badge: "INIT",
          actor: "owner",
          action: `Freighter Vault #${vid.toString()} initialized`,
          detail: "Funded with 10.00 XLM on Testnet",
          txHash: initRes.txHash,
        });
      }

      const agent = Keypair.random();
      const merchant = Keypair.random();
      agentKeyRef.current = agent;
      await Promise.all([
        fundWithFriendbot(agent.publicKey()),
        fundWithFriendbot(merchant.publicKey()),
      ]);
      const regRes = await client.registerAgent(
        vid,
        ownerAddr,
        agent.publicKey(),
        {
          perTxCap: xlmToStroops(2),
          windowCap: xlmToStroops(5),
          windowSeconds: 3600,
          allowedRecipients: [merchant.publicKey()],
          expiresAt: Math.floor(Date.now() / 1000) + 86_400,
        },
        signer
      );

      setOwnerAddress(ownerAddr);
      setAgentAddress(agent.publicKey());
      setMerchantAddress(merchant.publicKey());
      appendAudit({
        badge: "POLICY",
        actor: "owner",
        action: "Delegated browser agent registered",
        detail: `Agent ${shortenAddress(agent.publicKey(), 6, 5)} authorized via Freighter`,
        txHash: regRes.txHash,
      });

      await refreshOnChainState(vid, agent.publicKey(), client);
      showToast("ok", `Connected Freighter Vault #${vid.toString()}`);
    } catch (err) {
      setInitError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsInitializing(false);
    }
  }, [client, config.nativeXlmSac, appendAudit, refreshOnChainState, showToast]);

  // ---- 3. Attach Existing Vault (Read-Only) ----
  const handleAttachVault = useCallback(
    async (vaultIdStr: string, contractIdInput: string, agentInput?: string) => {
      setIsInitializing(true);
      setInitError(null);
      try {
        const inspectClient = new AegisWebClient(contractIdInput, config.rpcUrl);
        const vid = BigInt(vaultIdStr);
        const loadedVault = await inspectClient.getVault(vid);
        setActiveContractId(contractIdInput);
        setVault(loadedVault);
        setOwnerAddress(loadedVault.owner);
        setWalletMode("readonly");
        setAuditEntries([]);
        setTraceSteps([]);
        setUnlockedPayload(null);

        if (agentInput) {
          const loadedPolicy = await inspectClient.getAgentPolicy(vid, agentInput);
          setPolicy(loadedPolicy);
          setAgentAddress(agentInput);
          setMerchantAddress(loadedPolicy.allowedRecipients[0] ?? null);
        } else {
          setPolicy(null);
          setAgentAddress(null);
          setMerchantAddress(null);
        }

        appendAudit({
          badge: "INIT",
          actor: "system",
          action: `Attached Vault #${vid.toString()} (read-only)`,
          detail: `Balance ${stroopsToXlm(loadedVault.balance, 2)} XLM · frozen=${String(loadedVault.frozen)}`,
        });
      } catch (err) {
        const decoded = decodeContractError(err);
        setInitError(`${decoded.name}: ${decoded.message}`);
      } finally {
        setIsInitializing(false);
      }
    },
    [config.rpcUrl, appendAudit]
  );

  // ---- Owner Actions ----
  const handleDeposit = useCallback(
    async (amount: bigint) => {
      if (!client || !vault || !ownerAddress || amount <= 0n) return;
      setBusyAction("deposit");
      try {
        const res = await client.deposit(vault.id, ownerAddress, amount, getOwnerSigner());
        appendAudit({
          badge: "DEPOSIT",
          actor: "owner",
          action: "Vault deposit",
          amountXlm: `+${stroopsToXlm(amount, 2)} XLM`,
          detail: `Confirmed on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast("ok", `Deposited ${stroopsToXlm(amount, 2)} XLM`);
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `${decoded.name}: ${decoded.message}`);
      } finally {
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, appendAudit, refreshOnChainState, showToast]
  );

  const handleWithdraw = useCallback(
    async (amount: bigint) => {
      if (!client || !vault || !ownerAddress || amount <= 0n) return;
      setBusyAction("withdraw");
      try {
        const res = await client.withdraw(vault.id, ownerAddress, ownerAddress, amount, getOwnerSigner());
        appendAudit({
          badge: "WITHDRAW",
          actor: "owner",
          action: vault.frozen ? "Emergency withdraw (while frozen)" : "Owner withdraw",
          amountXlm: `-${stroopsToXlm(amount, 2)} XLM`,
          detail: `Confirmed on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast("ok", `Withdrew ${stroopsToXlm(amount, 2)} XLM to owner wallet`);
      } catch (err) {
        const decoded = decodeContractError(err);
        appendAudit({
          badge: "REJECTED",
          actor: "owner",
          errorCode: decoded.code,
          action: `Withdraw blocked (${decoded.name})`,
          amountXlm: `${stroopsToXlm(amount, 2)} XLM`,
          detail: decoded.message,
        });
        showToast("error", `${decoded.name}: ${decoded.message}`);
      } finally {
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, appendAudit, refreshOnChainState, showToast]
  );

  const handleUpdatePolicy = useCallback(
    async (params: {
      perTxCap: bigint;
      windowCap: bigint;
      windowSeconds: number;
      allowedRecipients: string[];
      expiresAt: number;
    }) => {
      if (!client || !vault || !ownerAddress || !agentAddress) return;
      setBusyAction("policy");
      try {
        const res = await client.updatePolicy(vault.id, ownerAddress, agentAddress, params, getOwnerSigner());
        appendAudit({
          badge: "POLICY",
          actor: "owner",
          action: "Policy updated on-chain",
          detail: `${stroopsToXlm(params.perTxCap, 2)} XLM/tx · ${stroopsToXlm(params.windowCap, 2)} XLM/${params.windowSeconds}s`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast("ok", "Agent policy updated on-chain");
      } catch (err) {
        const decoded = decodeContractError(err);
        appendAudit({
          badge: "REJECTED",
          actor: "owner",
          errorCode: decoded.code,
          action: `Policy update blocked (${decoded.name})`,
          detail: decoded.message,
        });
        showToast("error", `${decoded.name}: ${decoded.message}`);
      } finally {
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, agentAddress, getOwnerSigner, appendAudit, refreshOnChainState, showToast]
  );

  const handleToggleFreeze = useCallback(
    async (freeze: boolean) => {
      if (!client || !vault || !ownerAddress) return;
      setBusyAction("freeze");
      try {
        const res = await client.setFrozen(vault.id, ownerAddress, freeze, getOwnerSigner());
        appendAudit({
          badge: freeze ? "KILL SWITCH" : "UNFROZEN",
          actor: "owner",
          action: freeze ? "Vault frozen via kill switch" : "Vault unfrozen",
          detail: `set_frozen(${String(freeze)}) on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast(freeze ? "info" : "ok", freeze ? "Vault frozen — all agent spends blocked" : "Vault unfrozen");
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `${decoded.name}: ${decoded.message}`);
      } finally {
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, appendAudit, refreshOnChainState, showToast]
  );

  const handleRevokeAgent = useCallback(async () => {
    if (!client || !vault || !ownerAddress || !agentAddress) return;
    setBusyAction("revoke");
    try {
      const res = await client.revokeAgent(vault.id, ownerAddress, agentAddress, getOwnerSigner());
      appendAudit({
        badge: "REVOKED",
        actor: "owner",
        action: "Agent key revoked",
        detail: `${shortenAddress(agentAddress, 6, 5)} blocked (#4 AgentRevoked)`,
        txHash: res.txHash,
      });
      await refreshOnChainState();
      showToast("info", "Agent revoked on-chain");
    } catch (err) {
      const decoded = decodeContractError(err);
      showToast("error", `${decoded.name}: ${decoded.message}`);
    } finally {
      setBusyAction(null);
    }
  }, [client, vault, ownerAddress, agentAddress, getOwnerSigner, appendAudit, refreshOnChainState, showToast]);

  // ---- Autonomous x402 Paid Endpoint Loop ----
  const handleExecutePaidEndpoint = useCallback(
    async (endpoint: PaidEndpointSpec) => {
      if (!client || !vault || !agentAddress || !merchantAddress) return;
      setBusyAction(`x402:${endpoint.id}`);
      setTraceSteps([]);
      setUnlockedPayload(null);

      const baseUrl = config.gatewayUrl
        ? `${config.gatewayUrl.replace(/\/$/, "")}${endpoint.path}`
        : endpoint.path;
      const reqUrl = `${baseUrl}?recipient=${encodeURIComponent(merchantAddress)}`;

      const s1 = makeId("t1");
      const s2 = makeId("t2");
      const s3 = makeId("t3");
      const s4 = makeId("t4");

      try {
        pushTrace({
          id: s1,
          phase: "402",
          title: `GET ${endpoint.path}`,
          status: "active",
          detail: "Requesting paid resource to trigger HTTP 402 challenge…",
        });

        const challengeRes = await fetch(reqUrl, { cache: "no-store" });
        const challengeBody = (await challengeRes.json()) as X402Challenge & { error?: string };

        if (challengeRes.status !== 402) {
          throw new Error(challengeBody.error || `Expected HTTP 402 challenge, got ${challengeRes.status}`);
        }

        updateTrace(s1, {
          status: "ok",
          title: `HTTP 402 Payment Required (${challengeBody.amountFormatted})`,
          detail: `Challenge issued · task ${shortenAddress(challengeBody.taskHash, 8, 6)}`,
          json: {
            protocol: challengeBody.protocol,
            amount: challengeBody.amountFormatted,
            recipient: challengeBody.recipient,
            taskHash: challengeBody.taskHash,
          },
        });

        pushTrace({
          id: s2,
          phase: "SIGN",
          title: `Soroban agent_pay (${challengeBody.amountFormatted})`,
          status: "active",
          detail: `Signing with delegated agent key (${shortenAddress(agentAddress, 5, 4)})…`,
        });

        const payAmount = BigInt(challengeBody.amount);
        const payRes = await client.agentPay(
          vault.id,
          agentAddress,
          challengeBody.recipient,
          payAmount,
          challengeBody.taskHash,
          getAgentSigner()
        );

        updateTrace(s2, {
          status: "ok",
          title: `Settled on Stellar Testnet (Ledger #${payRes.ledger})`,
          detail: `Receipt recorded under vault #${vault.id.toString()}`,
          txHash: payRes.txHash,
        });

        setLastTaskHash(challengeBody.taskHash);

        pushTrace({
          id: s3,
          phase: "VERIFY",
          title: `Verify proof on Soroban RPC`,
          status: "active",
          detail: "Gateway checking getTransaction and get_receipt…",
        });

        const verifyRes = await fetch(reqUrl, {
          cache: "no-store",
          headers: {
            "X-Aegis-Tx-Hash": payRes.txHash,
            "X-Aegis-Vault-Id": vault.id.toString(),
            "X-Aegis-Task-Hash": challengeBody.taskHash,
            "X-Aegis-Challenge": challengeBody.challengeToken,
          },
        });
        const verifyBody = (await verifyRes.json()) as {
          error?: string;
          endpoint: string;
          data: Record<string, unknown>;
          verification: UnlockedPayload["verification"];
        };

        if (!verifyRes.ok) {
          throw new Error(verifyBody.error || `Gateway verification failed (${verifyRes.status})`);
        }

        updateTrace(s3, {
          status: "ok",
          title: "RPC receipt verification passed",
          detail: `Verified ${verifyBody.verification.amountFormatted} settlement to merchant`,
          txHash: payRes.txHash,
        });

        pushTrace({
          id: s4,
          phase: "200",
          title: `HTTP 200 OK — ${endpoint.title} unlocked`,
          status: "ok",
          txHash: payRes.txHash,
        });

        setUnlockedPayload({
          endpoint: endpoint.path,
          title: endpoint.title,
          data: verifyBody.data,
          verification: verifyBody.verification,
        });

        appendAudit({
          badge: "VERIFIED",
          actor: "agent",
          action: `x402 ${endpoint.title}`,
          amountXlm: `-${stroopsToXlm(payAmount, 2)} XLM`,
          detail: `GET ${endpoint.path} → 200 OK`,
          txHash: payRes.txHash,
          taskHash: challengeBody.taskHash,
        });

        await refreshOnChainState();
        showToast("ok", `Unlocked ${endpoint.title} for ${challengeBody.amountFormatted}`);
      } catch (err) {
        const decoded = decodeContractError(err);
        const failTitle =
          decoded.code !== null
            ? `Blocked by Soroban · Error(Contract, #${decoded.code}) ${decoded.name}`
            : `Execution halted: ${decoded.title}`;

        pushTrace({
          id: makeId("err"),
          phase: "REJECT",
          title: failTitle,
          status: "error",
          detail: decoded.message,
          json: decoded.code !== null ? { code: decoded.code, name: decoded.name } : undefined,
        });

        setTraceSteps((prev) =>
          prev.map((step) => (step.status === "active" ? { ...step, status: "error" } : step))
        );

        appendAudit({
          badge: "REJECTED",
          actor: "agent",
          errorCode: decoded.code,
          action: `x402 blocked (${decoded.name})`,
          amountXlm: `${endpoint.priceXlm} XLM`,
          detail: `${endpoint.path} · ${decoded.message}`,
        });

        showToast("error", failTitle);
      } finally {
        setBusyAction(null);
      }
    },
    [
      client,
      vault,
      agentAddress,
      merchantAddress,
      config.gatewayUrl,
      getAgentSigner,
      pushTrace,
      updateTrace,
      appendAudit,
      refreshOnChainState,
      showToast,
    ]
  );

  // ---- Adversarial Rogue Agent Attacks ----
  const runAdversarialAttack = useCallback(
    async (opts: {
      id: string;
      label: string;
      recipient: string;
      amountStroops: bigint;
      taskHash: string;
      autoFreezeFirst?: boolean;
    }) => {
      if (!client || !vault || !agentAddress || !ownerAddress) return;
      setBusyAction(`attack:${opts.id}`);
      setTraceSteps([]);

      try {
        if (opts.autoFreezeFirst && !vault.frozen) {
          const freezeStep = makeId("frz");
          pushTrace({
            id: freezeStep,
            phase: "SIGN",
            title: "Arming owner kill switch (set_frozen(true))",
            status: "active",
            detail: "Freezing vault on-chain before running attack…",
          });
          const frzRes = await client.setFrozen(vault.id, ownerAddress, true, getOwnerSigner());
          updateTrace(freezeStep, {
            status: "ok",
            title: "Vault frozen on Stellar Testnet",
            detail: `Confirmed on ledger #${frzRes.ledger}`,
            txHash: frzRes.txHash,
          });
          appendAudit({
            badge: "KILL SWITCH",
            actor: "owner",
            action: "Vault frozen (freeze & attack)",
            detail: `set_frozen(true) on ledger #${frzRes.ledger}`,
            txHash: frzRes.txHash,
          });
          await refreshOnChainState();
        }

        const atkStep = makeId("atk");
        pushTrace({
          id: atkStep,
          phase: "ATTACK",
          title: `Simulating ${opts.label}`,
          status: "active",
          detail: `agent_pay(${stroopsToXlm(opts.amountStroops, 2)} XLM → ${shortenAddress(opts.recipient, 6, 4)})`,
        });

        const sim = await client.simulateAgentPay(
          vault.id,
          agentAddress,
          opts.recipient,
          opts.amountStroops,
          opts.taskHash
        );

        if (sim.ok) {
          updateTrace(atkStep, {
            status: "ok",
            title: "Simulation permitted under current policy",
            detail: "Tighten caps or whitelist to block this transfer.",
          });
          showToast("info", "Current policy permits that transfer");
        } else if (sim.error) {
          const e = sim.error;
          updateTrace(atkStep, {
            status: "error",
            title: `Blocked by Soroban · Error(Contract, #${e.code ?? "?"}) ${e.name}`,
            detail: `${e.message} — 0.00 XLM moved.`,
            json: {
              sorobanError: e.code !== null ? `HostError: Error(Contract, #${e.code})` : e.raw.slice(0, 200),
              variant: e.name,
              fundsMoved: "0.00 XLM",
              vaultId: vault.id.toString(),
              taskHash: opts.taskHash,
            },
          });

          appendAudit({
            badge: "REJECTED",
            actor: "agent",
            errorCode: e.code,
            action: `Blocked: ${opts.label}`,
            amountXlm: `${stroopsToXlm(opts.amountStroops, 2)} XLM`,
            detail: `Error(Contract, #${e.code ?? "?"}) ${e.name} — 0.00 XLM moved`,
            taskHash: opts.taskHash,
          });
          showToast("ok", `Blocked on-chain · Error(Contract, #${e.code ?? "?"}) ${e.name}`);
        }
      } catch (err) {
        const decoded = decodeContractError(err);
        pushTrace({
          id: makeId("atk-err"),
          phase: "REJECT",
          title: `Blocked: ${decoded.name}`,
          status: "error",
          detail: decoded.message,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      client,
      vault,
      agentAddress,
      ownerAddress,
      getOwnerSigner,
      pushTrace,
      updateTrace,
      appendAudit,
      refreshOnChainState,
      showToast,
    ]
  );

  const handleAttackOverLimit = useCallback(async () => {
    if (!merchantAddress) return;
    const hash = await generateTaskHash(`attack:overlimit:${Date.now()}`);
    await runAdversarialAttack({
      id: "overlimit",
      label: "Over-limit drain (5.00 XLM)",
      recipient: merchantAddress,
      amountStroops: xlmToStroops(5),
      taskHash: hash,
    });
  }, [merchantAddress, runAdversarialAttack]);

  const handleAttackRogueRecipient = useCallback(async () => {
    const attacker = Keypair.random().publicKey();
    const hash = await generateTaskHash(`attack:rogue:${Date.now()}`);
    await runAdversarialAttack({
      id: "rogue",
      label: `Rogue recipient (${shortenAddress(attacker, 5, 4)})`,
      recipient: attacker,
      amountStroops: xlmToStroops(1),
      taskHash: hash,
    });
  }, [runAdversarialAttack]);

  const handleAttackPostFreeze = useCallback(async () => {
    if (!merchantAddress || !vault) return;
    const hash = await generateTaskHash(`attack:freeze:${Date.now()}`);
    await runAdversarialAttack({
      id: "freeze",
      label: "Post-freeze spend (1.00 XLM)",
      recipient: merchantAddress,
      amountStroops: xlmToStroops(1),
      taskHash: hash,
      autoFreezeFirst: !vault.frozen,
    });
  }, [merchantAddress, vault, runAdversarialAttack]);

  const handleAttackReplay = useCallback(async () => {
    if (!merchantAddress || !lastTaskHash) return;
    await runAdversarialAttack({
      id: "replay",
      label: `Replay task hash (${shortenAddress(lastTaskHash, 5, 4)})`,
      recipient: merchantAddress,
      amountStroops: xlmToStroops(1),
      taskHash: lastTaskHash,
    });
  }, [merchantAddress, lastTaskHash, runAdversarialAttack]);

  const handleResetToOnboarding = () => {
    setVault(null);
    setPolicy(null);
    setInitSteps([]);
    setInitError(null);
    setTraceSteps([]);
    setUnlockedPayload(null);
  };

  // Rolling window & status metrics for the Executive Header
  const windowEnd = policy ? policy.windowStart + policy.windowSeconds : 0;
  const windowExpired = policy ? nowSec >= windowEnd : false;
  const effectiveWindowSpent = policy && !windowExpired ? policy.windowSpent : 0n;
  const windowPct =
    policy && policy.windowCap > 0n
      ? Math.min(100, Number((effectiveWindowSpent * 10000n) / policy.windowCap) / 100)
      : 0;
  const windowRemainingSec = policy ? Math.max(0, windowEnd - nowSec) : 0;
  const sessionExpired = policy ? nowSec > policy.expiresAt : false;
  const sessionRemainingSec = policy ? Math.max(0, policy.expiresAt - nowSec) : 0;

  const vaultStatus = vault?.frozen
    ? "Frozen"
    : policy?.revoked
      ? "Revoked"
      : sessionExpired
        ? "Expired"
        : "Active";

  return (
    <div className="min-h-screen">
      <TopStatusBar
        config={{ ...config, contractId: activeContractId }}
        ledgerInfo={ledgerInfo}
        walletMode={walletMode}
        hasSession={vault !== null}
        isFrozen={Boolean(vault?.frozen)}
        isBusy={busyAction !== null || isInitializing}
        freighterAddress={freighterAddress}
        onSelectMode={(mode) => {
          setWalletMode(mode);
          setInitError(null);
        }}
        onRefreshState={() => refreshOnChainState()}
        onResetToOnboarding={handleResetToOnboarding}
      />

      {/* Top-Center Floating Toast — never overlaps any control */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 px-4"
          >
            <div
              className={cn(
                "pointer-events-auto flex items-center gap-2.5 rounded-full border px-4 py-2 text-xs font-medium shadow-2xl backdrop-blur-xl",
                toast.type === "ok" &&
                  "border-white/[0.12] bg-[#161619]/95 text-white",
                toast.type === "error" &&
                  "border-red-500/35 bg-[#1C1113]/95 text-red-200",
                toast.type === "info" &&
                  "border-white/[0.12] bg-[#161619]/95 text-[#E4E4E7]"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  toast.type === "ok" && "bg-emerald-500",
                  toast.type === "error" && "bg-red-500",
                  toast.type === "info" && "bg-amber-400"
                )}
              />
              <span>{toast.text}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!vault ? (
        <OnboardingHero
          config={{ ...config, contractId: activeContractId }}
          walletMode={walletMode}
          isInitializing={isInitializing}
          initSteps={initSteps}
          initError={initError}
          onLaunchSandbox={handleLaunchSandbox}
          onConnectFreighter={handleConnectFreighter}
          onAttachVault={handleAttachVault}
          onSelectMode={(mode) => {
            setWalletMode(mode);
            setInitError(null);
          }}
        />
      ) : (
        <motion.main
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto max-w-[1360px] space-y-6 px-4 py-7 sm:px-6"
        >
          {/* Frozen Banner */}
          <AnimatePresence>
            {vault.frozen && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/[0.08] px-5 py-3.5 text-xs text-red-200"
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full bg-red-500" />
                  <span>
                    <strong className="font-semibold text-white">Kill switch active.</strong>{" "}
                    All agent spends are blocked on-chain (#2 VaultFrozen). Owner emergency withdraw remains unlocked.
                  </span>
                </div>
                {walletMode !== "readonly" && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleToggleFreeze(false)}
                    className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:opacity-40"
                  >
                    Unfreeze vault
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Executive Treasury Summary Strip */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#111113] p-6">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              {/* Primary Balance */}
              <div>
                <div className="flex items-center gap-2.5 text-xs text-[#A1A1AA]">
                  <span className="font-medium text-white">
                    Vault #{vault.id.toString()}
                  </span>
                  <span className="text-white/20">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        vaultStatus === "Active" && "bg-emerald-500",
                        vaultStatus === "Frozen" && "bg-red-500",
                        (vaultStatus === "Revoked" || vaultStatus === "Expired") &&
                          "bg-amber-400"
                      )}
                    />
                    <span
                      className={cn(
                        vaultStatus === "Frozen" && "text-red-300",
                        vaultStatus === "Active" && "text-[#E4E4E7]"
                      )}
                    >
                      {vaultStatus}
                    </span>
                  </span>
                  <span className="text-white/20">·</span>
                  <span className="font-mono text-[11px] text-[#71717A]">
                    Native XLM SAC
                  </span>
                </div>

                <div className="mt-2 flex items-baseline gap-2.5">
                  <span className="text-4xl font-semibold tracking-[-0.04em] tabular-nums text-white sm:text-[42px]">
                    {stroopsToXlm(vault.balance, 2)}
                  </span>
                  <span className="text-base font-medium text-[#71717A]">XLM</span>
                </div>
              </div>

              {/* Key Metrics & Kill Switch */}
              <div className="flex flex-wrap items-center gap-6 lg:gap-8">
                {policy && (
                  <>
                    <div className="min-w-[160px]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#71717A]">Window burn</span>
                        <span className="font-mono tabular-nums text-[#A1A1AA]">
                          {stroopsToXlm(effectiveWindowSpent, 2)} /{" "}
                          {stroopsToXlm(policy.windowCap, 2)}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{
                            width: `${Math.max(windowPct, effectiveWindowSpent > 0n ? 3 : 0)}%`,
                          }}
                          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                          className={cn(
                            "h-full rounded-full",
                            windowPct >= 85
                              ? "bg-red-500"
                              : windowPct >= 60
                                ? "bg-amber-400"
                                : "bg-white"
                          )}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#71717A]">
                        <span>{windowPct.toFixed(0)}%</span>
                        <span>
                          {windowExpired
                            ? "Resets next tx"
                            : `Resets ${formatDuration(windowRemainingSec)}`}
                        </span>
                      </div>
                    </div>

                    <div className="hidden h-10 w-px bg-white/[0.06] sm:block" />

                    <div className="grid grid-cols-2 gap-6 text-xs">
                      <div>
                        <div className="text-[#71717A]">Lifetime spent</div>
                        <div className="mt-1 font-mono text-sm font-medium tabular-nums text-white">
                          {stroopsToXlm(policy.totalSpent, 2)} XLM
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#71717A]">
                          {policy.txCount} verified tx{policy.txCount === 1 ? "" : "s"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#71717A]">Session TTL</div>
                        <div
                          className={cn(
                            "mt-1 font-mono text-sm font-medium tabular-nums",
                            sessionExpired ? "text-red-400" : "text-white"
                          )}
                        >
                          {sessionExpired ? "Expired" : formatDuration(sessionRemainingSec)}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#71717A]">
                          Cap {stroopsToXlm(policy.perTxCap, 2)}/tx
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {walletMode !== "readonly" && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    disabled={busyAction !== null}
                    onClick={() => handleToggleFreeze(!vault.frozen)}
                    className={cn(
                      "inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-4 text-xs font-medium transition disabled:opacity-40",
                      vault.frozen
                        ? "border-white bg-white text-[#09090B] hover:bg-zinc-200"
                        : "border-red-500/35 bg-red-500/10 text-red-300 hover:border-red-500/55 hover:bg-red-500/15"
                    )}
                  >
                    {busyAction === "freeze" && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {vault.frozen ? "Unfreeze vault" : "Freeze vault"}
                  </motion.button>
                )}
              </div>
            </div>
          </section>

          {/* Split-Screen Workspace */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-5">
              <OwnerPolicyPanel
                vault={vault}
                policy={policy}
                merchantAddress={merchantAddress}
                explorerBaseUrl={config.explorerBaseUrl}
                walletMode={walletMode}
                busyAction={busyAction}
                onDeposit={handleDeposit}
                onWithdraw={handleWithdraw}
                onUpdatePolicy={handleUpdatePolicy}
                onRevokeAgent={handleRevokeAgent}
              />
            </div>

            <div className="lg:col-span-7">
              <AgentConsolePanel
                walletMode={walletMode}
                isFrozen={vault.frozen}
                hasLastTaskHash={Boolean(lastTaskHash)}
                lastTaskHash={lastTaskHash}
                busyAction={busyAction}
                traceSteps={traceSteps}
                unlockedPayload={unlockedPayload}
                explorerBaseUrl={config.explorerBaseUrl}
                onExecutePaidEndpoint={handleExecutePaidEndpoint}
                onAttackOverLimit={handleAttackOverLimit}
                onAttackRogueRecipient={handleAttackRogueRecipient}
                onAttackPostFreeze={handleAttackPostFreeze}
                onAttackReplay={handleAttackReplay}
                onClearTrace={() => setTraceSteps([])}
              />
            </div>
          </div>

          {/* Activity Ledger */}
          <AuditLogPanel
            entries={auditEntries}
            explorerBaseUrl={config.explorerBaseUrl}
          />

          {/* Quiet Footer */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-5 pb-8 text-xs text-[#71717A]">
            <span>Aegis · Stellar Testnet</span>
            {activeContractId && (
              <a
                href={explorerContractUrl(activeContractId, config.explorerBaseUrl)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#71717A] transition hover:text-white"
              >
                {activeContractId}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            )}
          </footer>
        </motion.main>
      )}
    </div>
  );
}
