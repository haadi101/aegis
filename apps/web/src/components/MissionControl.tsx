"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import {
  getNetwork as freighterGetNetwork,
  isConnected as freighterIsConnected,
  requestAccess as freighterRequestAccess,
  signTransaction as freighterSignTransaction,
} from "@stellar/freighter-api";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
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
  explorerTxUrl,
  shortenAddress,
  stroopsToXlm,
  xlmToStroops,
  type PaidEndpointSpec,
  type PublicAppConfig,
} from "@/lib/config";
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

  const showToast = useCallback((type: "ok" | "error" | "info", text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5500);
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

  // Poll /api/config once on mount if contractId was initially empty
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

  // Poll latest ledger status every 12s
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
        // Leave last known ledger info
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
      { id: "fund", label: "Fund 3 accounts via Stellar Friendbot (Testnet)", status: "pending" },
      { id: "init", label: "Create smart vault on Soroban (init)", status: "pending" },
      { id: "deposit", label: "Deposit 10.00 XLM into vault (deposit)", status: "pending" },
      { id: "policy", label: "Register Agent policy (2 XLM/tx, 5 XLM/1h)", status: "pending" },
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

      patchStep("fund", { status: "active", detail: "Calling friendbot.stellar.org in parallel…" });
      await Promise.all([
        fundWithFriendbot(owner.publicKey()),
        fundWithFriendbot(agent.publicKey()),
        fundWithFriendbot(merchant.publicKey()),
      ]);
      patchStep("fund", { status: "done", detail: "All 3 Testnet accounts funded" });

      const ownerSigner = keypairSigner(owner);

      patchStep("init", { status: "active", detail: "Submitting init(owner, XLM_SAC)…" });
      const initRes = await client.initVault(owner.publicKey(), config.nativeXlmSac, ownerSigner);
      const newVaultId = initRes.returnValue;
      patchStep("init", {
        status: "done",
        detail: `Vault #${newVaultId.toString()} created`,
        txHash: initRes.txHash,
      });

      patchStep("deposit", { status: "active", detail: "Depositing 10.00 XLM (100,000,000 stroops)…" });
      const depAmount = xlmToStroops(10);
      const depRes = await client.deposit(newVaultId, owner.publicKey(), depAmount, ownerSigner);
      patchStep("deposit", {
        status: "done",
        detail: "10.00 XLM locked in smart vault",
        txHash: depRes.txHash,
      });

      patchStep("policy", { status: "active", detail: "Calling register_agent with whitelist=[Merchant]…" });
      const expiresAt = Math.floor(Date.now() / 1000) + 86_400; // 24h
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
        detail: "Agent armed (2 XLM/tx · 5 XLM/hr · 24h TTL)",
        txHash: regRes.txHash,
      });

      setOwnerAddress(owner.publicKey());
      setAgentAddress(agent.publicKey());
      setMerchantAddress(merchant.publicKey());
      setWalletMode("sandbox");

      appendAudit({
        badge: "INIT",
        actor: "owner",
        action: `Vault #${newVaultId.toString()} Initialized`,
        detail: `Contract ${shortenAddress(client.contractId, 6, 5)} · Owner ${shortenAddress(owner.publicKey(), 5, 4)}`,
        txHash: initRes.txHash,
      });
      appendAudit({
        badge: "DEPOSIT",
        actor: "owner",
        action: "Initial Vault Deposit",
        amountXlm: "+10.00 XLM",
        detail: "Native XLM SAC transferred into Aegis vault",
        txHash: depRes.txHash,
      });
      appendAudit({
        badge: "POLICY",
        actor: "owner",
        action: "Agent Policy Registered",
        detail: `per_tx=2 XLM · window=5 XLM/3600s · whitelist=[${shortenAddress(merchant.publicKey(), 5, 4)}]`,
        txHash: regRes.txHash,
      });

      await refreshOnChainState(newVaultId, agent.publicKey(), client);
      showToast("ok", `Live Sandbox Vault #${newVaultId.toString()} armed on Stellar Testnet!`);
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
        throw new Error("Freighter extension not detected. Install Freighter or use the 1-Click Testnet Sandbox.");
      }
      const access = await freighterRequestAccess();
      if (access.error || !access.address) {
        throw new Error("Freighter access was denied.");
      }
      const net = await freighterGetNetwork();
      if (net.network && net.network.toUpperCase() !== "TESTNET") {
        throw new Error(`Freighter is on ${net.network}. Please switch Freighter to Stellar Testnet.`);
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

      // Check if user already has a vault; otherwise initialize a fresh one
      const existing = await client.getOwnerVaults(ownerAddr);
      let vid: bigint;
      if (existing.length > 0) {
        vid = existing[existing.length - 1];
        appendAudit({
          badge: "INIT",
          actor: "owner",
          action: `Attached Freighter Vault #${vid.toString()}`,
          detail: `Loaded existing vault owned by ${shortenAddress(ownerAddr, 6, 5)}`,
        });
      } else {
        const initRes = await client.initVault(ownerAddr, config.nativeXlmSac, signer);
        vid = initRes.returnValue;
        await client.deposit(vid, ownerAddr, xlmToStroops(10), signer);
        appendAudit({
          badge: "INIT",
          actor: "owner",
          action: `Freighter Vault #${vid.toString()} Initialized`,
          detail: "Funded with 10.00 XLM on Testnet",
          txHash: initRes.txHash,
        });
      }

      // Create fresh ephemeral agent + merchant keys in browser for x402 execution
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
        action: "Delegated Browser Agent Registered",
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
          action: `Attached Vault #${vid.toString()} (Read-Only)`,
          detail: `Balance ${stroopsToXlm(loadedVault.balance, 2)} XLM · Frozen=${String(loadedVault.frozen)}`,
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
          action: "Vault Top-Up",
          amountXlm: `+${stroopsToXlm(amount, 2)} XLM`,
          detail: `Confirmed on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast("ok", `Deposited ${stroopsToXlm(amount, 2)} XLM into Vault #${vault.id}`);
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
          action: vault.frozen ? "Emergency Withdraw (While Frozen)" : "Owner Withdraw",
          amountXlm: `-${stroopsToXlm(amount, 2)} XLM`,
          detail: `Confirmed on ledger #${res.ledger} · Returned to owner`,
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
          action: `Withdraw Rejected (${decoded.name})`,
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
          action: "Policy Updated On-Chain",
          detail: `per_tx=${stroopsToXlm(params.perTxCap, 2)} · window=${stroopsToXlm(params.windowCap, 2)}/${params.windowSeconds}s · wl=${params.allowedRecipients.length || "ANY"}`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast("ok", "Updated on-chain agent policy!");
      } catch (err) {
        const decoded = decodeContractError(err);
        appendAudit({
          badge: "REJECTED",
          actor: "owner",
          errorCode: decoded.code,
          action: `Policy Update Rejected (${decoded.name})`,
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
          action: freeze ? "Kill Switch Armed — Vault FROZEN" : "Vault Unfrozen — Agent Re-Armed",
          detail: `set_frozen(${String(freeze)}) confirmed on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        await refreshOnChainState();
        showToast(freeze ? "info" : "ok", freeze ? "KILL SWITCH ARMED: All agent spends blocked." : "Vault unfrozen.");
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
        action: "Agent Key Revoked",
        detail: `Agent ${shortenAddress(agentAddress, 6, 5)} blocked on-chain (#4 AgentRevoked)`,
        txHash: res.txHash,
      });
      await refreshOnChainState();
      showToast("info", "Agent revoked. Update policy to re-enable.");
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
          detail: "Requesting paid resource without proof to trigger HTTP 402 challenge…",
        });

        const challengeRes = await fetch(reqUrl, { cache: "no-store" });
        const challengeBody = (await challengeRes.json()) as X402Challenge & { error?: string };

        if (challengeRes.status !== 402) {
          throw new Error(challengeBody.error || `Expected HTTP 402 challenge, got ${challengeRes.status}`);
        }

        updateTrace(s1, {
          status: "ok",
          title: `HTTP 402 Payment Required (${challengeBody.amountFormatted})`,
          detail: `Challenge issued · taskHash=${shortenAddress(challengeBody.taskHash, 10, 6)}`,
          json: {
            protocol: challengeBody.protocol,
            amount: challengeBody.amountFormatted,
            recipient: challengeBody.recipient,
            taskHash: challengeBody.taskHash,
            expiresAt: challengeBody.expiresAt,
          },
        });

        // Step 2: Autonomous agent signs Soroban agent_pay
        pushTrace({
          id: s2,
          phase: "SIGN",
          title: `Soroban agent_pay(${challengeBody.amountFormatted})`,
          status: "active",
          detail: `Signing with delegated Agent key (${shortenAddress(agentAddress, 5, 4)}) — Owner key NOT touched!`,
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
          title: `On-Chain Settlement Confirmed (Ledger #${payRes.ledger})`,
          detail: `PaymentReceipt stored under (vault=${vault.id.toString()}, task_hash=${shortenAddress(challengeBody.taskHash, 6, 4)})`,
          txHash: payRes.txHash,
        });

        setLastTaskHash(challengeBody.taskHash);

        // Step 3: Retry HTTP request with proof headers
        pushTrace({
          id: s3,
          phase: "VERIFY",
          title: `Retry GET ${endpoint.path} with x402 Proof Headers`,
          status: "active",
          detail: "Server independently querying Soroban RPC getTransaction + get_receipt…",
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
          title: "Server RPC Verification Passed",
          detail: `Matched recipient, XLM SAC token, amount (${verifyBody.verification.amountFormatted}) & task_hash`,
          txHash: payRes.txHash,
        });

        pushTrace({
          id: s4,
          phase: "200",
          title: `HTTP 200 OK — Unlocked ${endpoint.title}`,
          status: "ok",
          detail: `Live payload delivered and proof bound to tx ${shortenAddress(payRes.txHash, 6, 5)}`,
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
          detail: `GET ${endpoint.path} → 200 OK · task=${shortenAddress(challengeBody.taskHash, 6, 4)}`,
          txHash: payRes.txHash,
          taskHash: challengeBody.taskHash,
        });

        await refreshOnChainState();
        showToast("ok", `x402 unlocked ${endpoint.title} for ${challengeBody.amountFormatted}`);
      } catch (err) {
        const decoded = decodeContractError(err);
        const failTitle =
          decoded.code !== null
            ? `Soroban Rejected: Error(Contract, #${decoded.code}) ${decoded.name}`
            : `Execution Halted: ${decoded.title}`;

        pushTrace({
          id: makeId("err"),
          phase: "REJECT",
          title: failTitle,
          status: "error",
          detail: decoded.message,
          json: decoded.code !== null ? { code: decoded.code, name: decoded.name } : undefined,
        });

        // Mark any active trace step as error
        setTraceSteps((prev) =>
          prev.map((step) => (step.status === "active" ? { ...step, status: "error" } : step))
        );

        appendAudit({
          badge: "REJECTED",
          actor: "agent",
          errorCode: decoded.code,
          action: `x402 Blocked: ${decoded.name}`,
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

  // ---- Adversarial Rogue Agent Attacks (Real Soroban RPC Calls) ----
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
            title: "Pre-step: Arming Owner Kill Switch (set_frozen(true))",
            status: "active",
            detail: "Freezing vault on-chain before simulating rogue agent spend…",
          });
          const frzRes = await client.setFrozen(vault.id, ownerAddress, true, getOwnerSigner());
          updateTrace(freezeStep, {
            status: "ok",
            title: "Vault FROZEN on Stellar Testnet",
            detail: `Confirmed on ledger #${frzRes.ledger}`,
            txHash: frzRes.txHash,
          });
          appendAudit({
            badge: "KILL SWITCH",
            actor: "owner",
            action: "Kill Switch Armed (Freeze & Attack)",
            detail: `set_frozen(true) on ledger #${frzRes.ledger}`,
            txHash: frzRes.txHash,
          });
          await refreshOnChainState();
        }

        const atkStep = makeId("atk");
        pushTrace({
          id: atkStep,
          phase: "ATTACK",
          title: `Rogue Agent Attack: ${opts.label}`,
          status: "active",
          detail: `Calling Soroban RPC agent_pay(${stroopsToXlm(opts.amountStroops, 2)} XLM → ${shortenAddress(opts.recipient, 6, 4)})`,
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
            title: "Simulation unexpectedly passed (check current policy caps/whitelist)",
            detail: "Current on-chain policy permits this transfer.",
          });
          showToast("info", "Policy currently allows that transfer — tighten caps or whitelist.");
        } else if (sim.error) {
          const e = sim.error;
          updateTrace(atkStep, {
            status: "error",
            title: `BLOCKED BY SOROBAN · Error(Contract, #${e.code ?? "?"}) ${e.name}`,
            detail: e.message,
            json: {
              sorobanError: e.code !== null ? `HostError: Error(Contract, #${e.code})` : e.raw.slice(0, 200),
              variant: e.name,
              fundsMoved: "0 XLM",
              vaultId: vault.id.toString(),
              taskHash: opts.taskHash,
            },
          });

          appendAudit({
            badge: "REJECTED",
            actor: "agent",
            errorCode: e.code,
            action: `Attack Blocked: ${opts.label}`,
            amountXlm: `${stroopsToXlm(opts.amountStroops, 2)} XLM`,
            detail: `Soroban Error(Contract, #${e.code ?? "?"}) ${e.name} — 0 XLM moved`,
            taskHash: opts.taskHash,
          });
          showToast("ok", `Blocked on-chain! Error(Contract, #${e.code ?? "?"}) ${e.name}`);
        }
      } catch (err) {
        const decoded = decodeContractError(err);
        pushTrace({
          id: makeId("atk-err"),
          phase: "REJECT",
          title: `Attack Rejected: ${decoded.name}`,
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
      label: "Over-Limit Drain (5.0 XLM)",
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
      label: `Rogue Recipient (${shortenAddress(attacker, 5, 4)})`,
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
      label: "Post-Freeze Spend (1.0 XLM)",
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
      label: `Replay Task Hash (${shortenAddress(lastTaskHash, 5, 4)})`,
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

      {/* Toast Notification */}
      {toast && (
        <div className="fixed right-4 bottom-5 z-50 max-w-md">
          <div
            className={cn(
              "flex items-center gap-2.5 rounded-md border px-4 py-3 font-mono text-xs shadow-2xl backdrop-blur-md",
              toast.type === "ok" &&
                "border-emerald-500/50 bg-[#071813]/95 text-emerald-200",
              toast.type === "error" &&
                "border-red-500/55 bg-[#1B0A0E]/95 text-red-200",
              toast.type === "info" &&
                "border-cyan-500/50 bg-[#07151C]/95 text-cyan-200"
            )}
          >
            {toast.type === "ok" && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
            {toast.type === "error" && <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />}
            {toast.type === "info" && <RefreshCw className="h-4 w-4 shrink-0 text-cyan-400" />}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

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
        <main className="mx-auto max-w-[1520px] space-y-5 px-4 py-5 sm:px-6">
          {/* Frozen Global Banner */}
          {vault.frozen && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/60 bg-red-500/12 px-4 py-2.5 font-mono text-xs text-red-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-400" />
                <span className="font-bold tracking-wider uppercase">
                  KILL SWITCH ACTIVE:
                </span>
                <span>
                  All delegated agent spends are blocked on-chain (#2 VaultFrozen). Owner emergency withdraw remains unlocked.
                </span>
              </div>
              {walletMode !== "readonly" && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleToggleFreeze(false)}
                  className="rounded border border-emerald-500/50 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                >
                  Unfreeze Vault
                </button>
              )}
            </div>
          )}

          {/* Split-Screen Mission Control */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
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
                onToggleFreeze={handleToggleFreeze}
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

          {/* Full-width Audit Log */}
          <AuditLogPanel
            entries={auditEntries}
            explorerBaseUrl={config.explorerBaseUrl}
          />

          {/* Footer metadata */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1B2537] pt-4 pb-6 font-mono text-[10px] text-[#556580]">
            <span>
              AEGIS · Stellar Hacks: Full Orbit · Source:{" "}
              {config.contractSource === "env"
                ? "ENV"
                : config.contractSource === "manifest"
                  ? "deployments/testnet.json"
                  : "UNSET"}
            </span>
            {activeContractId && (
              <a
                href={explorerTxUrl("", config.explorerBaseUrl).replace(/\/tx\/$/, `/contract/${activeContractId}`)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-cyan-400/80 hover:text-cyan-300"
              >
                Contract {activeContractId}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </footer>
        </main>
      )}
    </div>
  );
}

// Local helper alias avoiding extra import noise in MissionControl
function cn(...inputs: Array<string | false | null | undefined>): string {
  return inputs.filter(Boolean).join(" ");
}
