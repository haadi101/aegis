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
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Copy,
  Home,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import {
  AegisWebClient,
  decodeContractError,
  fundWithFriendbot,
  generateTaskHash,
  keypairSigner,
  type AgentPolicy,
  type PaymentProposal,
  type TxSigner,
  type Vault,
  type X402Challenge,
} from "@/lib/aegis";
import {
  STELLAR_TESTNET,
  explorerAccountUrl,
  explorerContractUrl,
  formatDuration,
  shortenAddress,
  stroopsToXlm,
  xlmToStroops,
  type PaidEndpointSpec,
  type PublicAppConfig,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import { AegisBrandMark, OnboardingHero } from "./OnboardingHero";
import { AnimatedBalance } from "./AnimatedNumber";
import { BalanceChart, type BalancePoint } from "./BalanceChart";
import { OwnerPolicyPanel } from "./OwnerPolicyPanel";
import { AgentConsolePanel } from "./AgentConsolePanel";
import { ApprovalQueuePanel } from "./ApprovalQueuePanel";
import { AuditLogPanel } from "./AuditLogPanel";
import type {
  AttackAttempt,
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

type NavSection = "home" | "x402" | "attacks" | "policy" | "activity";

const EASE = [0.16, 1, 0.3, 1] as const;

function nowTime(): string {
  return new Date().toLocaleTimeString("en-US", { hour12: false });
}

function shortTime(): string {
  return new Date().toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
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
  const [activeNav, setActiveNav] = useState<NavSection>("home");
  const [showMoveMoney, setShowMoveMoney] = useState(false);
  const [quickAmount, setQuickAmount] = useState("2");
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  // Ephemeral keys live strictly in client React refs (NEVER persisted or sent to server)
  const sandboxKeysRef = useRef<SandboxKeys | null>(null);
  const agentKeyRef = useRef<Keypair | null>(null);

  const [ownerAddress, setOwnerAddress] = useState<string | null>(null);
  const [agentAddress, setAgentAddress] = useState<string | null>(null);
  const [merchantAddress, setMerchantAddress] = useState<string | null>(null);

  const [vault, setVault] = useState<Vault | null>(null);
  const [policy, setPolicy] = useState<AgentPolicy | null>(null);
  const [lastTaskHash, setLastTaskHash] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [balanceHistory, setBalanceHistory] = useState<BalancePoint[]>([]);
  const [totalDeposited, setTotalDeposited] = useState<bigint>(0n);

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
  const [attackAttempts, setAttackAttempts] = useState<AttackAttempt[]>([]);
  const [proposals, setProposals] = useState<PaymentProposal[]>([]);
  const [pendingProposalCount, setPendingProposalCount] = useState<number>(0);
  const [isRefreshingProposals, setIsRefreshingProposals] = useState(false);
  const [pendingEscalation, setPendingEscalation] = useState<{
    endpoint: PaidEndpointSpec;
    challenge: X402Challenge;
    reqUrl: string;
  } | null>(null);
  const challengeByTaskHashRef = useRef<
    Map<string, { endpoint: PaidEndpointSpec; challenge: X402Challenge; reqUrl: string }>
  >(new Map());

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

  const appendAudit = useCallback(
    (entry: Omit<AuditEntry, "id" | "timestamp"> & { timestamp?: string }) => {
      setAuditEntries((prev) => [
        { id: makeId("aud"), timestamp: entry.timestamp ?? nowTime(), ...entry },
        ...prev,
      ]);
    },
    []
  );

  const pushBalancePoint = useCallback(
    (label: string, balanceStroops: bigint, delta?: string) => {
      const val = Number(stroopsToXlm(balanceStroops, 2));
      setBalanceHistory((prev) => [...prev.slice(-11), { label, value: val, delta }]);
    },
    []
  );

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

  const refreshProposals = useCallback(
    async (
      overrideVaultId?: bigint,
      overrideAgent?: string,
      overrideClient?: AegisWebClient
    ) => {
      const c = overrideClient ?? client;
      const vid = overrideVaultId ?? vault?.id;
      const ag = overrideAgent ?? agentAddress;
      if (!c || vid === undefined) return;
      setIsRefreshingProposals(true);
      try {
        const ids = await c.getVaultProposals(vid);
        const fetched = await Promise.all(ids.map((id) => c.getProposal(id)));
        const valid = fetched
          .filter((p): p is PaymentProposal => p !== null)
          .sort((a, b) => Number(b.id - a.id));
        setProposals(valid);
        if (ag) {
          const count = await c.getPendingProposalCount(vid, ag);
          setPendingProposalCount(count);
        }
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `Proposal sync failed: ${decoded.message}`);
      } finally {
        setIsRefreshingProposals(false);
      }
    },
    [client, vault?.id, agentAddress, showToast]
  );

  const refreshOnChainState = useCallback(
    async (
      overrideVaultId?: bigint,
      overrideAgent?: string,
      overrideClient?: AegisWebClient,
      pointLabel?: string,
      delta?: string
    ) => {
      const c = overrideClient ?? client;
      const vid = overrideVaultId ?? vault?.id;
      const ag = overrideAgent ?? agentAddress;
      if (!c || vid === undefined) return;
      try {
        const freshVault = await c.getVault(vid);
        setVault(freshVault);
        setOwnerAddress(freshVault.owner);
        if (pointLabel) {
          pushBalancePoint(pointLabel, freshVault.balance, delta);
        }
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
    [client, vault?.id, agentAddress, pushBalancePoint, showToast]
  );

  // ---- 1. 1-Click Testnet Sandbox ----
  const handleLaunchSandbox = useCallback(async () => {
    if (!client) return;
    setIsInitializing(true);
    setInitError(null);
    setUnlockedPayload(null);
    setTraceSteps([]);
    setAuditEntries([]);
    setAttackAttempts([]);
    setProposals([]);
    setPendingProposalCount(0);
    setPendingEscalation(null);
    challengeByTaskHashRef.current.clear();
    setLastTaskHash(null);

    const steps: InitStep[] = [
      { id: "keys", label: "Generate ephemeral Owner, Agent & Merchant keys", status: "active" },
      { id: "fund", label: "Fund accounts via Stellar Friendbot", status: "pending" },
      { id: "init", label: "Initialize Soroban smart vault", status: "pending" },
      { id: "deposit", label: "Deposit 10.00 XLM into vault", status: "pending" },
      { id: "policy", label: "Register agent spend limits", status: "pending" },
    ];
    setInitSteps(steps);

    const patchStep = (id: string, patch: Partial<InitStep>) => {
      setInitSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    };

    try {
      const owner = Keypair.random();
      const agent = Keypair.random();
      const configuredMerchant = config.defaultMerchantAddress?.trim() || "";
      const usingServerMerchant = /^G[A-Z2-7]{55}$/.test(configuredMerchant);
      const merchantFallback = usingServerMerchant ? null : Keypair.random();
      const merchantAddr = usingServerMerchant
        ? configuredMerchant
        : merchantFallback!.publicKey();

      sandboxKeysRef.current = {
        owner,
        agent,
        merchant: merchantFallback ?? owner,
      };
      agentKeyRef.current = agent;
      patchStep("keys", {
        status: "done",
        detail: `Owner ${shortenAddress(owner.publicKey(), 4, 4)} · Agent ${shortenAddress(agent.publicKey(), 4, 4)}`,
      });

      patchStep("fund", { status: "active", detail: "Requesting Friendbot liquidity…" });
      await Promise.all([
        fundWithFriendbot(owner.publicKey()),
        fundWithFriendbot(agent.publicKey()),
        ...(merchantFallback ? [fundWithFriendbot(merchantFallback.publicKey())] : []),
      ]);
      patchStep("fund", {
        status: "done",
        detail: merchantFallback ? "3 Testnet accounts funded" : "Owner & Agent funded via Friendbot",
      });

      const ownerSigner = keypairSigner(owner);

      patchStep("init", { status: "active", detail: "Submitting init(owner, XLM_SAC)…" });
      const initRes = await client.initVault(owner.publicKey(), config.nativeXlmSac, ownerSigner);
      const initTime = shortTime();
      const newVaultId = initRes.returnValue;
      patchStep("init", {
        status: "done",
        detail: `Vault #${newVaultId.toString()} created`,
        txHash: initRes.txHash,
      });

      patchStep("deposit", { status: "active", detail: "Depositing 10.00 XLM…" });
      const depAmount = xlmToStroops(10);
      const depRes = await client.deposit(newVaultId, owner.publicKey(), depAmount, ownerSigner);
      const depTime = shortTime();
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
          allowedRecipients: [merchantAddr],
          expiresAt,
        },
        ownerSigner
      );
      const regTime = shortTime();
      patchStep("policy", {
        status: "done",
        detail: "2.00 XLM/tx · 5.00 XLM/hr · 24h TTL",
        txHash: regRes.txHash,
      });

      setOwnerAddress(owner.publicKey());
      setAgentAddress(agent.publicKey());
      setMerchantAddress(merchantAddr);
      setWalletMode("sandbox");
      setTotalDeposited(depAmount);
      setBalanceHistory([
        { label: "Init", value: 0 },
        { label: "Deposit", value: 10, delta: "+10.00 XLM" },
        { label: depTime, value: 10 },
      ]);
      setActiveNav("home");

      appendAudit({
        badge: "INIT",
        actor: "owner",
        timestamp: initTime,
        action: `Vault #${newVaultId.toString()} initialized`,
        detail: `Owner ${shortenAddress(owner.publicKey(), 6, 4)}`,
        txHash: initRes.txHash,
      });
      appendAudit({
        badge: "DEPOSIT",
        actor: "owner",
        timestamp: depTime,
        action: "Initial vault deposit",
        amountXlm: "+10.00 XLM",
        detail: "Native XLM SAC transferred into Aegis vault",
        txHash: depRes.txHash,
      });
      appendAudit({
        badge: "POLICY",
        actor: "owner",
        timestamp: regTime,
        action: "Agent policy registered",
        detail: `2.00 XLM/tx · 5.00 XLM/3600s · whitelist=[${shortenAddress(merchantAddr, 6, 4)}]`,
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
  }, [client, config.nativeXlmSac, config.defaultMerchantAddress, appendAudit, refreshOnChainState, showToast]);

  // ---- 2. Connect Freighter Wallet ----
  const handleConnectFreighter = useCallback(async () => {
    if (!client) return;
    setIsInitializing(true);
    setInitError(null);
    try {
      const conn = await freighterIsConnected();
      if (!conn.isConnected) {
        throw new Error("Freighter extension not detected. Install Freighter or use 1-Click Sandbox.");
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
        setTotalDeposited(xlmToStroops(10));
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
      setActiveNav("home");
      appendAudit({
        badge: "POLICY",
        actor: "owner",
        action: "Delegated browser agent registered",
        detail: `Agent ${shortenAddress(agent.publicKey(), 6, 5)} authorized via Freighter`,
        txHash: regRes.txHash,
      });

      const loaded = await client.getVault(vid);
      const balNum = Number(stroopsToXlm(loaded.balance, 2));
      setBalanceHistory([
        { label: "Start", value: balNum },
        { label: shortTime(), value: balNum },
      ]);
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
        setActiveNav("home");

        const balNum = Number(stroopsToXlm(loadedVault.balance, 2));
        setTotalDeposited(loadedVault.balance);
        setBalanceHistory([
          { label: "Snapshot", value: balNum },
          { label: shortTime(), value: balNum },
        ]);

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
        const fmt = `+${stroopsToXlm(amount, 2)} XLM`;
        const nowLabel = shortTime();
        const optimisticBal = vault.balance + amount;
        setTotalDeposited((prev) => prev + amount);
        setVault((prev) => (prev ? { ...prev, balance: optimisticBal } : prev));
        pushBalancePoint(nowLabel, optimisticBal, fmt);
        appendAudit({
          badge: "DEPOSIT",
          actor: "owner",
          action: "Vault deposit",
          amountXlm: fmt,
          detail: `Confirmed on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        showToast("ok", `Deposited ${stroopsToXlm(amount, 2)} XLM`);
        setBusyAction(null);
        void refreshOnChainState();
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `${decoded.name}: ${decoded.message}`);
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, pushBalancePoint, appendAudit, refreshOnChainState, showToast]
  );

  const handleWithdraw = useCallback(
    async (amount: bigint) => {
      if (!client || !vault || !ownerAddress || amount <= 0n) return;
      setBusyAction("withdraw");
      try {
        const res = await client.withdraw(vault.id, ownerAddress, ownerAddress, amount, getOwnerSigner());
        const fmt = `-${stroopsToXlm(amount, 2)} XLM`;
        const nowLabel = shortTime();
        const optimisticBal = vault.balance > amount ? vault.balance - amount : 0n;
        setVault((prev) => (prev ? { ...prev, balance: optimisticBal } : prev));
        pushBalancePoint(nowLabel, optimisticBal, fmt);
        appendAudit({
          badge: "WITHDRAW",
          actor: "owner",
          action: vault.frozen ? "Emergency withdraw (while frozen)" : "Owner withdraw",
          amountXlm: fmt,
          detail: `Confirmed on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        showToast("ok", `Withdrew ${stroopsToXlm(amount, 2)} XLM to owner wallet`);
        setBusyAction(null);
        void refreshOnChainState();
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
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, pushBalancePoint, appendAudit, refreshOnChainState, showToast]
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
        setVault((prev) => (prev ? { ...prev, frozen: freeze } : prev));
        appendAudit({
          badge: freeze ? "KILL SWITCH" : "UNFROZEN",
          actor: "owner",
          action: freeze ? "Vault frozen via kill switch" : "Vault unfrozen",
          detail: `set_frozen(${String(freeze)}) on ledger #${res.ledger}`,
          txHash: res.txHash,
        });
        showToast(freeze ? "info" : "ok", freeze ? "Vault frozen: all agent spends blocked" : "Vault unfrozen");
        setBusyAction(null);
        void refreshOnChainState();
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `${decoded.name}: ${decoded.message}`);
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
      const reqUrl = baseUrl;

      const s1 = makeId("t1");
      const s2 = makeId("t2");
      const s3 = makeId("t3");
      const s4 = makeId("t4");
      let activeChallenge: X402Challenge | null = null;
      setPendingEscalation(null);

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
        activeChallenge = challengeBody;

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
          title: "Verify proof on Soroban RPC",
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
          title: `HTTP 200 OK · ${endpoint.title} unlocked`,
          status: "ok",
          txHash: payRes.txHash,
        });

        setUnlockedPayload({
          endpoint: endpoint.path,
          title: endpoint.title,
          data: verifyBody.data,
          verification: verifyBody.verification,
        });

        const fmt = `-${stroopsToXlm(payAmount, 2)} XLM`;
        const nowLabel = shortTime();
        const optimisticBal = vault.balance > payAmount ? vault.balance - payAmount : 0n;
        setVault((prev) => (prev ? { ...prev, balance: optimisticBal } : prev));
        setPolicy((prev) =>
          prev
            ? {
                ...prev,
                windowSpent: prev.windowSpent + payAmount,
                totalSpent: prev.totalSpent + payAmount,
                txCount: prev.txCount + 1,
              }
            : prev
        );
        pushBalancePoint(nowLabel, optimisticBal, fmt);

        appendAudit({
          badge: "VERIFIED",
          actor: "agent",
          action: `x402 ${endpoint.title}`,
          amountXlm: fmt,
          detail: `GET ${endpoint.path} → 200 OK`,
          txHash: payRes.txHash,
          taskHash: challengeBody.taskHash,
        });

        showToast("ok", `Unlocked ${endpoint.title} for ${challengeBody.amountFormatted}`);
        setBusyAction(null);
        void refreshOnChainState();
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

        if (activeChallenge && (decoded.code === 7 || decoded.code === 9)) {
          setPendingEscalation({
            endpoint,
            challenge: activeChallenge,
            reqUrl,
          });
          showToast(
            "info",
            `${decoded.name} (#${decoded.code}): escalate via propose_payment for owner approval`
          );
        } else {
          showToast("error", failTitle);
        }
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
      pushBalancePoint,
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
        let setupTxHash: string | undefined;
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
          setupTxHash = frzRes.txHash;
          setVault((prev) => (prev ? { ...prev, frozen: true } : prev));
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
          void refreshOnChainState();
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

        const attemptScenario = (
          ["overlimit", "rogue", "freeze", "replay", "custom"].includes(opts.id)
            ? opts.id
            : "custom"
        ) as AttackAttempt["replayScenario"];

        if (sim.ok) {
          updateTrace(atkStep, {
            status: "ok",
            title: "Simulation permitted under current policy",
            detail: "Tighten caps or whitelist to block this transfer.",
          });
          setAttackAttempts((prev) => [
            {
              id: makeId("att"),
              timestamp: nowTime(),
              label: opts.label,
              recipient: opts.recipient,
              amountXlm: stroopsToXlm(opts.amountStroops, 2),
              amountStroops: opts.amountStroops,
              outcome: "permitted",
              errorCode: null,
              errorName: "PermittedByPolicy",
              detail: "Current policy permits this transfer (tighten cap, whitelist, or freeze vault).",
              executionKind: "simulation",
              txHash: setupTxHash,
              replayScenario: attemptScenario,
            },
            ...prev,
          ]);
          showToast("info", "Current policy permits that transfer");
        } else if (sim.error) {
          const e = sim.error;
          updateTrace(atkStep, {
            status: "error",
            title: `Blocked by Soroban · Error(Contract, #${e.code ?? "?"}) ${e.name}`,
            detail: `${e.message} (0.00 XLM moved.)`,
            json: {
              sorobanError: e.code !== null ? `HostError: Error(Contract, #${e.code})` : e.raw.slice(0, 200),
              variant: e.name,
              fundsMoved: "0.00 XLM",
              vaultId: vault.id.toString(),
              taskHash: opts.taskHash,
            },
          });

          setAttackAttempts((prev) => [
            {
              id: makeId("att"),
              timestamp: nowTime(),
              label: opts.label,
              recipient: opts.recipient,
              amountXlm: stroopsToXlm(opts.amountStroops, 2),
              amountStroops: opts.amountStroops,
              outcome: "blocked",
              errorCode: e.code,
              errorName: e.name,
              detail: e.message,
              executionKind: "simulation",
              txHash: setupTxHash,
              replayScenario: attemptScenario,
            },
            ...prev,
          ]);

          appendAudit({
            badge: "REJECTED",
            actor: "agent",
            errorCode: e.code,
            action: `Blocked: ${opts.label}`,
            amountXlm: `${stroopsToXlm(opts.amountStroops, 2)} XLM`,
            detail: `Error(Contract, #${e.code ?? "?"}) ${e.name} (0.00 XLM moved)`,
            taskHash: opts.taskHash,
          });
          showToast(
            "error",
            `Blocked by Soroban RPC Simulation · Error(Contract, #${e.code ?? "?"}) ${e.name}`
          );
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

  const handleAttackCustom = useCallback(
    async (recipientInput: string, amountXlmInput: string) => {
      const recipient = recipientInput.trim();
      if (!/^G[A-Z2-7]{55}$/.test(recipient)) {
        showToast("error", "Enter a valid Stellar G... public address (56 chars)");
        return;
      }
      let amountStroops: bigint;
      try {
        amountStroops = xlmToStroops(amountXlmInput.trim());
      } catch {
        showToast("error", "Enter a valid positive XLM amount (up to 7 decimals)");
        return;
      }
      if (amountStroops <= 0n) {
        showToast("error", "Amount must be greater than 0 XLM");
        return;
      }
      const hash = await generateTaskHash(`attack:custom:${recipient}:${amountStroops.toString()}:${Date.now()}`);
      await runAdversarialAttack({
        id: "custom",
        label: `Custom attack (${stroopsToXlm(amountStroops, 2)} XLM → ${shortenAddress(recipient, 5, 4)})`,
        recipient,
        amountStroops,
        taskHash: hash,
      });
    },
    [runAdversarialAttack, showToast]
  );

  // ---- Tier 2 Human-in-the-Loop Escalation Handlers ----
  const handleEscalateProposal = useCallback(async () => {
    if (!client || !vault || !agentAddress || !pendingEscalation) return;
    const { endpoint, challenge, reqUrl } = pendingEscalation;
    setBusyAction("propose");
    const stepId = makeId("prop");
    try {
      pushTrace({
        id: stepId,
        phase: "SIGN",
        title: `Queueing Tier 2 proposal (propose_payment · ${challenge.amountFormatted})`,
        status: "active",
        detail: "Agent proposing payment on-chain. Zero funds move until owner approves.",
      });
      const res = await client.proposePayment(
        vault.id,
        agentAddress,
        challenge.recipient,
        BigInt(challenge.amount),
        challenge.taskHash,
        getAgentSigner()
      );
      challengeByTaskHashRef.current.set(challenge.taskHash.toLowerCase(), {
        endpoint,
        challenge,
        reqUrl,
      });
      updateTrace(stepId, {
        status: "ok",
        title: `Proposal #${res.returnValue?.id.toString() ?? "?"} queued on Stellar Testnet (Ledger #${res.ledger})`,
        detail: "0.00 XLM moved. Verify full recipient & amount in Owner Approval Queue before approving.",
        txHash: res.txHash,
      });
      appendAudit({
        badge: "POLICY",
        actor: "agent",
        action: `Proposed #${res.returnValue?.id.toString() ?? "?"}: ${endpoint.title}`,
        amountXlm: `${challenge.amountFormatted}`,
        detail: `Tier 2 escalation queued via propose_payment (0.00 XLM moved)`,
        txHash: res.txHash,
        taskHash: challenge.taskHash,
      });
      setPendingEscalation(null);
      showToast("ok", `Proposal #${res.returnValue?.id.toString() ?? "?"} queued for owner approval`);
      setBusyAction(null);
      await refreshProposals();
    } catch (err) {
      const decoded = decodeContractError(err);
      updateTrace(stepId, {
        status: "error",
        title: `Proposal rejected: ${decoded.name}`,
        detail: decoded.message,
      });
      showToast("error", `${decoded.name}: ${decoded.message}`);
      setBusyAction(null);
    }
  }, [client, vault, agentAddress, pendingEscalation, getAgentSigner, pushTrace, updateTrace, appendAudit, refreshProposals, showToast]);

  const handleApproveProposal = useCallback(
    async (proposalId: bigint) => {
      if (!client || !vault || !ownerAddress) return;
      setBusyAction(`approve:${proposalId.toString()}`);
      const stepId = makeId("app");
      try {
        // Always re-read exact proposal straight from Soroban RPC before signing
        const freshProposal = await client.getProposal(proposalId);
        if (!freshProposal) {
          throw new Error("Proposal not found on-chain");
        }
        pushTrace({
          id: stepId,
          phase: "SIGN",
          title: `Owner approving Proposal #${proposalId.toString()} (${stroopsToXlm(freshProposal.amount, 2)} XLM)`,
          status: "active",
          detail: `Re-checking vault & policy invariants on-chain for ${freshProposal.recipient}…`,
        });
        const approveRes = await client.approvePayment(
          vault.id,
          ownerAddress,
          proposalId,
          getOwnerSigner()
        );
        updateTrace(stepId, {
          status: "ok",
          title: `Proposal #${proposalId.toString()} approved & settled (Ledger #${approveRes.ledger})`,
          detail: `Settled ${stroopsToXlm(freshProposal.amount, 2)} XLM via owner co-sign (window_spent preserved).`,
          txHash: approveRes.txHash,
        });

        const fmt = `-${stroopsToXlm(freshProposal.amount, 2)} XLM`;
        const optimisticBal =
          vault.balance > freshProposal.amount ? vault.balance - freshProposal.amount : 0n;
        setVault((prev) => (prev ? { ...prev, balance: optimisticBal } : prev));
        setPolicy((prev) =>
          prev
            ? {
                ...prev,
                totalSpent: prev.totalSpent + freshProposal.amount,
                txCount: prev.txCount + 1,
              }
            : prev
        );
        pushBalancePoint(shortTime(), optimisticBal, fmt);
        setLastTaskHash(freshProposal.taskHash);

        appendAudit({
          badge: "VERIFIED",
          actor: "owner",
          action: `Approved Proposal #${proposalId.toString()}`,
          amountXlm: fmt,
          detail: `Owner co-sign settled on ledger #${approveRes.ledger}`,
          txHash: approveRes.txHash,
          taskHash: freshProposal.taskHash,
        });

        // If this proposal came from an active HTTP 402 challenge, retry the paid endpoint!
        const ctx = challengeByTaskHashRef.current.get(freshProposal.taskHash.toLowerCase());
        if (ctx) {
          const verifyStep = makeId("apv-ver");
          pushTrace({
            id: verifyStep,
            phase: "VERIFY",
            title: `Retrying ${ctx.endpoint.path} with proposal_approved tx`,
            status: "active",
            detail: "Server verifying proposal_approved ContractEvent and get_receipt…",
          });
          const verifyRes = await fetch(ctx.reqUrl, {
            cache: "no-store",
            headers: {
              "X-Aegis-Tx-Hash": approveRes.txHash,
              "X-Aegis-Vault-Id": vault.id.toString(),
              "X-Aegis-Task-Hash": ctx.challenge.taskHash,
              "X-Aegis-Challenge": ctx.challenge.challengeToken,
            },
          });
          const verifyBody = (await verifyRes.json()) as {
            error?: string;
            endpoint: string;
            data: Record<string, unknown>;
            verification: UnlockedPayload["verification"];
          };
          if (!verifyRes.ok) {
            updateTrace(verifyStep, {
              status: "error",
              title: `HTTP ${verifyRes.status} verification failed`,
              detail: verifyBody.error || "Verification rejected",
            });
          } else {
            updateTrace(verifyStep, {
              status: "ok",
              title: `HTTP 200 OK · ${ctx.endpoint.title} unlocked`,
              detail: `Verified proposal_approved settlement for ${verifyBody.verification.amountFormatted}`,
              txHash: approveRes.txHash,
            });
            setUnlockedPayload({
              endpoint: ctx.endpoint.path,
              title: ctx.endpoint.title,
              data: verifyBody.data,
              verification: verifyBody.verification,
            });
            showToast("ok", `Proposal #${proposalId.toString()} approved & ${ctx.endpoint.title} unlocked`);
          }
          challengeByTaskHashRef.current.delete(freshProposal.taskHash.toLowerCase());
        } else {
          showToast("ok", `Proposal #${proposalId.toString()} approved & settled`);
        }

        setBusyAction(null);
        void refreshProposals();
        void refreshOnChainState();
      } catch (err) {
        const decoded = decodeContractError(err);
        pushTrace({
          id: makeId("app-err"),
          phase: "REJECT",
          title: `Approval blocked · Error(Contract, #${decoded.code ?? "?"}) ${decoded.name}`,
          status: "error",
          detail: decoded.message,
        });
        showToast("error", `Approval blocked: ${decoded.name} (#${decoded.code ?? "?"})`);
        setBusyAction(null);
        void refreshProposals();
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, pushTrace, updateTrace, pushBalancePoint, appendAudit, refreshProposals, refreshOnChainState, showToast]
  );

  const handleRejectProposal = useCallback(
    async (proposalId: bigint) => {
      if (!client || !vault || !ownerAddress) return;
      setBusyAction(`reject:${proposalId.toString()}`);
      try {
        const res = await client.rejectPayment(vault.id, ownerAddress, proposalId, getOwnerSigner());
        appendAudit({
          badge: "REJECTED",
          actor: "owner",
          action: `Rejected Proposal #${proposalId.toString()}`,
          amountXlm: "0.00 XLM",
          detail: `Owner rejected proposal on ledger #${res.ledger} (0.00 XLM moved)`,
          txHash: res.txHash,
        });
        showToast("info", `Proposal #${proposalId.toString()} rejected (0.00 XLM moved)`);
        setBusyAction(null);
        void refreshProposals();
      } catch (err) {
        const decoded = decodeContractError(err);
        showToast("error", `Reject failed: ${decoded.name}`);
        setBusyAction(null);
      }
    },
    [client, vault, ownerAddress, getOwnerSigner, appendAudit, refreshProposals, showToast]
  );

  const handleResetToOnboarding = () => {
    setVault(null);
    setPolicy(null);
    setInitSteps([]);
    setInitError(null);
    setTraceSteps([]);
    setUnlockedPayload(null);
    setAttackAttempts([]);
    setProposals([]);
    setPendingProposalCount(0);
    setPendingEscalation(null);
    challengeByTaskHashRef.current.clear();
    setBalanceHistory([]);
  };

  const copyQuick = (key: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedAddr(key);
    setTimeout(() => setCopiedAddr(null), 1300);
  };

  if (!vault) {
    return (
      <OnboardingHero
        config={{ ...config, contractId: activeContractId }}
        ledgerInfo={ledgerInfo}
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
    );
  }

  const windowEnd = policy ? policy.windowStart + policy.windowSeconds : 0;
  const windowExpired = policy ? nowSec >= windowEnd : false;
  const effectiveWindowSpent = policy && !windowExpired ? policy.windowSpent : 0n;
  const windowRemainingSec = policy ? Math.max(0, windowEnd - nowSec) : 0;
  const sessionExpired = policy ? nowSec > policy.expiresAt : false;
  const sessionRemainingSec = policy ? Math.max(0, policy.expiresAt - nowSec) : 0;
  const balanceNumeric = Number(stroopsToXlm(vault.balance, 2));

  const navItems: Array<{
    id: NavSection;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    { id: "home", label: "Home", shortLabel: "Home", icon: Home },
    { id: "x402", label: "x402 Payments", shortLabel: "x402", icon: Zap },
    { id: "attacks", label: "Attack Lab", shortLabel: "Attacks", icon: ShieldAlert },
    { id: "policy", label: "Policy Controls", shortLabel: "Policy", icon: SlidersHorizontal },
    {
      id: "activity",
      label: "Transactions",
      shortLabel: "Activity",
      icon: ArrowLeftRight,
      badge: String(auditEntries.length),
    },
  ];

  const modeInitials = walletMode === "sandbox" ? "SB" : walletMode === "freighter" ? "FR" : "RO";

  return (
    <div className="flex min-h-screen bg-white text-[#18191F]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[232px] shrink-0 flex-col border-r border-[#ECEEF2] bg-[#FBFBFC] md:flex">
        <button
          type="button"
          onClick={handleResetToOnboarding}
          className="flex h-14 items-center gap-2.5 px-4 text-left transition hover:bg-[#F3F4F8]"
          title="Switch vault or return to setup"
        >
          <AegisBrandMark className="h-6 w-6 shrink-0" />
          <span className="truncate text-[13px] font-medium text-[#18191F]">
            Aegis Treasury
          </span>
        </button>

        {/* Spring Segmented Toggle */}
        <div className="px-3 pt-1 pb-3">
          <div className="relative grid grid-cols-2 rounded-lg bg-[#EFEFF3] p-0.5 text-xs">
            {(
              [
                { id: "vault", label: "Vault", isActive: activeNav !== "x402", target: "home" as NavSection },
                { id: "x402", label: "x402", isActive: activeNav === "x402", target: "x402" as NavSection },
              ] as const
            ).map((seg) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => setActiveNav(seg.target)}
                className={cn(
                  "relative z-10 rounded-md py-1.5 font-medium transition-colors",
                  seg.isActive ? "text-[#18191F]" : "text-[#5F6577] hover:text-[#18191F]"
                )}
              >
                {seg.isActive && (
                  <motion.span
                    layoutId="sidebar-segment-pill"
                    transition={{ type: "spring", stiffness: 460, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-md bg-white shadow-[0_1px_2px_rgba(16,24,40,0.06)]"
                  />
                )}
                {seg.label}
              </button>
            ))}
          </div>
        </div>

        {/* Spring-Animated Sidebar Nav */}
        <nav className="flex-1 space-y-0.5 px-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={cn(
                  "relative z-10 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  active ? "text-[#18191F]" : "text-[#5F6577] hover:text-[#18191F]"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={{ type: "spring", stiffness: 440, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-lg bg-[#EFEFF3]"
                  />
                )}
                <span className="flex items-center gap-2.5">
                  <Icon className={cn("h-4 w-4", active ? "text-[#18191F]" : "text-[#8C92A4]")} />
                  <span>{item.label}</span>
                </span>
                {item.badge && Number(item.badge) > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[#8C92A4]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          {/* Bookmarks */}
          <div className="pt-6">
            <div className="mb-2 flex items-center justify-between px-2.5 text-[11px] font-medium text-[#8C92A4]">
              <span>Bookmarks</span>
              <Bookmark className="h-3 w-3" />
            </div>

            <div className="space-y-1 px-2.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveNav("home")}
                className="block w-full rounded-lg py-1.5 text-left transition hover:text-[#5466F9]"
              >
                <div className="font-medium text-[#18191F]">
                  Vault ··{vault.id.toString().padStart(2, "0")}
                </div>
                <div className="font-mono text-[11px] tabular-nums text-[#8C92A4]">
                  {stroopsToXlm(vault.balance, 2)} XLM
                </div>
              </button>

              {policy && (
                <button
                  type="button"
                  onClick={() => setActiveNav("policy")}
                  className="block w-full rounded-lg py-1.5 text-left transition hover:text-[#5466F9]"
                >
                  <div className="font-medium text-[#18191F]">Rolling budget</div>
                  <div className="font-mono text-[11px] tabular-nums text-[#8C92A4]">
                    {stroopsToXlm(effectiveWindowSpent, 2)} / {stroopsToXlm(policy.windowCap, 2)} XLM
                  </div>
                </button>
              )}

              {activeContractId && (
                <a
                  href={explorerContractUrl(activeContractId, config.explorerBaseUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between py-1.5 text-[#5F6577] transition hover:text-[#5466F9]"
                >
                  <span className="font-mono text-[11px]">
                    {shortenAddress(activeContractId, 6, 4)}
                  </span>
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        </nav>

        <div className="border-t border-[#ECEEF2] px-4 py-3 text-[11px] text-[#8C92A4]">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                vault.frozen ? "bg-red-500" : "bg-emerald-500"
              )}
            />
            <span className="font-medium text-[#18191F]">Stellar Testnet</span>
          </div>
          {ledgerInfo && (
            <div className="mt-0.5 font-mono tabular-nums text-[#8C92A4]">
              Ledger #{ledgerInfo.sequence.toLocaleString()} · P{ledgerInfo.protocolVersion}
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#ECEEF2] bg-white/90 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3 text-xs text-[#8C92A4]">
            <button
              type="button"
              onClick={handleResetToOnboarding}
              className="flex items-center gap-2 md:hidden"
            >
              <AegisBrandMark className="h-5 w-5" />
              <span className="font-semibold text-[#18191F]">Aegis</span>
            </button>

            <span className="hidden items-center gap-2 md:inline-flex">
              <span className="font-mono text-[11px] text-[#5F6577]">
                Contract {shortenAddress(activeContractId, 6, 4)}
              </span>
              <span className="text-[#DFE3EB]">·</span>
              <span className="font-mono text-[11px] tabular-nums">
                {ledgerInfo
                  ? `#${ledgerInfo.sequence.toLocaleString()}`
                  : "Syncing…"}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {walletMode !== "readonly" && (
              <button
                type="button"
                onClick={() => setShowMoveMoney((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-[#5F6577] transition hover:bg-[#F2F3F7] hover:text-[#18191F]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Move funds</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => refreshOnChainState()}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#5F6577] transition hover:bg-[#F2F3F7] hover:text-[#18191F] disabled:opacity-40"
              title="Sync on-chain state"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", busyAction !== null && "animate-spin")} />
            </button>

            <span
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E9EEFF] text-[11px] font-semibold text-[#5466F9]"
              title={
                walletMode === "sandbox"
                  ? "Testnet Sandbox Mode"
                  : walletMode === "freighter"
                    ? `Freighter (${freighterAddress ?? ""})`
                    : "Read-Only Inspect Mode"
              }
            >
              {modeInitials}
            </span>
          </div>
        </header>

        {/* Top-Center Floating Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="pointer-events-none fixed top-16 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 px-3"
            >
              <div
                className={cn(
                  "pointer-events-auto flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium shadow-[0_8px_28px_rgba(16,24,40,0.12)] backdrop-blur-xl",
                  toast.type === "error"
                    ? "border-red-200 bg-red-50/95 text-red-700"
                    : "border-[#ECEEF2] bg-white/95 text-[#18191F]"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    toast.type === "ok" && "bg-emerald-500",
                    toast.type === "error" && "bg-red-500",
                    toast.type === "info" && "bg-[#5466F9]"
                  )}
                />
                <span className="truncate">{toast.text}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Scrollable Content (extra bottom padding on mobile for bottom nav) */}
        <main className="mx-auto w-full max-w-[1040px] flex-1 px-4 pt-6 pb-24 sm:px-8 sm:py-7 md:pb-12">
          {/* Frozen Alert Banner */}
          <AnimatePresence>
            {vault.frozen && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-xs text-red-700"
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-red-600" />
                  <span>
                    <strong className="font-semibold">Kill switch active.</strong> All delegated agent spends are blocked on-chain (#2 VaultFrozen). Owner emergency withdraw remains unlocked.
                  </span>
                </div>
                {walletMode !== "readonly" && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleToggleFreeze(false)}
                    className="rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-red-700 disabled:opacity-45"
                  >
                    Unfreeze vault
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Greeting + Horizontal-Scrollable Mercury Pill Bar */}
          <div className="mb-6">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-normal tracking-[-0.03em] text-[#18191F] sm:text-[28px]">
                Vault #{vault.id.toString()}
              </h1>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
                  vault.frozen
                    ? "bg-red-50 text-red-600"
                    : policy?.revoked
                      ? "bg-amber-50 text-amber-700"
                      : "bg-emerald-50 text-emerald-700"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    vault.frozen
                      ? "bg-red-500"
                      : policy?.revoked
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                  )}
                />
                {vault.frozen ? "Frozen" : policy?.revoked ? "Revoked" : "Active"}
              </span>
            </div>

            <div className="no-scrollbar -mx-4 mt-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
              <motion.button
                type="button"
                whileHover={vault.frozen ? undefined : { y: -1 }}
                whileTap={vault.frozen ? undefined : { scale: 0.97 }}
                disabled={vault.frozen}
                title={vault.frozen ? "Vault is frozen: unfreeze to run x402 payments" : undefined}
                onClick={() => setActiveNav("x402")}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#5466F9] px-4 text-[13px] font-medium text-white shadow-[0_2px_8px_rgba(84,102,249,0.28)] transition hover:bg-[#4556E8] disabled:cursor-not-allowed disabled:bg-[#B8BFC9] disabled:shadow-none"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{vault.frozen ? "Frozen" : "Pay & Fetch"}</span>
              </motion.button>

              {walletMode !== "readonly" && (
                <>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setShowMoveMoney((v) => !v)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#F2F3F7] px-4 text-[13px] font-medium text-[#18191F] transition hover:bg-[#E7E9F0]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#5F6577]" />
                    <span>Deposit</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setShowMoveMoney((v) => !v)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#F2F3F7] px-4 text-[13px] font-medium text-[#18191F] transition hover:bg-[#E7E9F0]"
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5 text-[#5F6577]" />
                    <span>{vault.frozen ? "Emergency withdraw" : "Withdraw"}</span>
                  </motion.button>
                </>
              )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => setActiveNav("attacks")}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#F2F3F7] px-4 text-[13px] font-medium text-[#18191F] transition hover:bg-[#E7E9F0]"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-[#5F6577]" />
                <span>Attack Lab</span>
              </motion.button>

              {walletMode !== "readonly" && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={busyAction !== null}
                  onClick={() => handleToggleFreeze(!vault.frozen)}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition disabled:opacity-45",
                    vault.frozen
                      ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      : "bg-[#F2F3F7] text-[#18191F] hover:bg-red-50 hover:text-red-600"
                  )}
                >
                  {busyAction === "freeze" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>{vault.frozen ? "Unfreeze vault" : "Freeze vault"}</span>
                </motion.button>
              )}
            </div>

            {/* Smooth Expandable Inline Move Funds Bar */}
            <AnimatePresence>
              {showMoveMoney && walletMode !== "readonly" && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className="overflow-hidden"
                >
                  <div className="mt-4 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#ECEEF2] bg-[#FBFBFC] p-3.5">
                    <span className="text-xs font-medium text-[#5F6577]">Amount:</span>
                    <div className="relative w-32 sm:w-36">
                      <input
                        type="number"
                        min="0.1"
                        step="0.5"
                        value={quickAmount}
                        onChange={(e) => setQuickAmount(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[#DFE3EB] bg-white pr-11 pl-3 font-mono text-xs tabular-nums text-[#18191F] focus:border-[#5466F9] focus:outline-none"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[11px] text-[#8C92A4]">
                        XLM
                      </span>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={busyAction !== null}
                      onClick={() => handleDeposit(xlmToStroops(quickAmount))}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#5466F9] px-4 text-xs font-medium text-white transition hover:bg-[#4556E8] disabled:opacity-45"
                    >
                      {busyAction === "deposit" && <Loader2 className="h-3 w-3 animate-spin" />}
                      Deposit XLM
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={busyAction !== null}
                      onClick={() => handleWithdraw(xlmToStroops(quickAmount))}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#DFE3EB] bg-white px-4 text-xs font-medium text-[#18191F] transition hover:bg-[#F2F3F7] disabled:opacity-45"
                    >
                      {busyAction === "withdraw" && <Loader2 className="h-3 w-3 animate-spin" />}
                      {vault.frozen ? "Emergency withdraw" : "Withdraw XLM"}
                    </motion.button>
                    <button
                      type="button"
                      onClick={() => setShowMoveMoney(false)}
                      className="ml-auto text-xs text-[#8C92A4] hover:text-[#18191F]"
                    >
                      Done
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Section Views */}
          <AnimatePresence mode="wait">
            {activeNav === "home" && (
              <motion.div
                key="home"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="space-y-5"
              >
                {/* Row 1: Balance Chart + Accounts */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <section className="mercury-card mercury-card-interactive p-5 sm:p-6 lg:col-span-7">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#5F6577]">
                        <span>Aegis balance</span>
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#5466F9] text-white">
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#8C92A4]">
                        Native XLM SAC
                      </span>
                    </div>

                    {/* Spring-Animated Superscript Balance */}
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <AnimatedBalance
                        value={balanceNumeric}
                        className="text-[34px] font-normal tracking-[-0.03em] tabular-nums text-[#18191F] sm:text-[38px]"
                      />
                      <span className="text-sm font-medium text-[#8C92A4]">XLM</span>
                    </div>

                    <div className="mt-2 mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#5F6577]">
                        {policy
                          ? windowExpired
                            ? "Window resets next tx"
                            : `Window resets in ${formatDuration(windowRemainingSec)}`
                          : "Session history"}
                      </span>
                      <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                        <span className="text-emerald-600">
                          ↗ +{stroopsToXlm(totalDeposited, 2)}
                        </span>
                        <span className="text-red-600">
                          ↘ -{stroopsToXlm(policy?.totalSpent ?? 0n, 2)}
                        </span>
                      </div>
                    </div>

                    <BalanceChart
                      points={balanceHistory}
                      accent={vault.frozen ? "crimson" : "indigo"}
                    />
                  </section>

                  <section className="mercury-card mercury-card-interactive p-5 sm:p-6 lg:col-span-5">
                    <div className="mb-4 flex items-center justify-between">
                      <h2 className="text-[15px] font-medium text-[#18191F]">
                        Accounts &amp; limits
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveNav("policy")}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F2F3F7] text-[#5F6577] transition hover:bg-[#E7E9F0] hover:text-[#18191F]"
                        title="Edit policy controls"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="divide-y divide-[#ECEEF2]">
                      {[
                        {
                          key: "owner",
                          badge: "OW",
                          name: "Owner Treasury",
                          sub: shortenAddress(vault.owner, 5, 4),
                          addr: vault.owner,
                          right: `${stroopsToXlm(vault.balance, 2)} XLM`,
                        },
                        ...(policy
                          ? [
                              {
                                key: "agent",
                                badge: "AG",
                                name: "Delegated Agent",
                                sub: shortenAddress(policy.agent, 5, 4),
                                addr: policy.agent,
                                right: `${stroopsToXlm(policy.perTxCap, 2)}/tx`,
                              },
                            ]
                          : []),
                        ...(merchantAddress
                          ? [
                              {
                                key: "merchant",
                                badge: "MC",
                                name: "Whitelisted Merchant",
                                sub: shortenAddress(merchantAddress, 5, 4),
                                addr: merchantAddress,
                                right: "Allowed",
                              },
                            ]
                          : []),
                        ...(policy
                          ? [
                              {
                                key: "window",
                                badge: "WB",
                                name: "Rolling Window",
                                sub: `${policy.windowSeconds}s budget`,
                                addr: null,
                                right: `${stroopsToXlm(effectiveWindowSpent, 2)} / ${stroopsToXlm(policy.windowCap, 2)}`,
                              },
                              {
                                key: "ttl",
                                badge: "TL",
                                name: "Session TTL",
                                sub: `${policy.txCount} verified tx${policy.txCount === 1 ? "" : "s"}`,
                                addr: null,
                                right: sessionExpired
                                  ? "Expired"
                                  : formatDuration(sessionRemainingSec),
                              },
                            ]
                          : []),
                      ].map((row) => (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECEEF2] bg-[#FBFBFC] font-mono text-[10px] font-medium text-[#5F6577]">
                              {row.badge}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-medium text-[#18191F]">
                                {row.name}
                              </div>
                              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#8C92A4]">
                                <span>{row.sub}</span>
                                {row.addr && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => copyQuick(row.key, row.addr!)}
                                      className="hover:text-[#18191F]"
                                      title="Copy address"
                                    >
                                      {copiedAddr === row.key ? (
                                        <Check className="h-3 w-3 text-emerald-600" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                    <a
                                      href={explorerAccountUrl(row.addr, config.explorerBaseUrl)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="hover:text-[#5466F9]"
                                      title="View on Stellar Expert"
                                    >
                                      <ArrowUpRight className="h-3 w-3" />
                                    </a>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-[#18191F]">
                            {row.right}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                {/* Row 2: x402 Paid Endpoints + Prompt-Injection Lab + Live Trace */}
                <AgentConsolePanel
                  mode="both"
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
                  onAttackCustom={handleAttackCustom}
                  attackAttempts={attackAttempts}
                  merchantAddress={merchantAddress}
                  contractId={activeContractId}
                  pendingEscalation={pendingEscalation}
                  onEscalateProposal={handleEscalateProposal}
                  onClearTrace={() => setTraceSteps([])}
                />

                {/* Tier 2 Owner Approval Queue (always visible on Home when proposals exist) */}
                {proposals.length > 0 && (
                  <ApprovalQueuePanel
                    proposals={proposals}
                    pendingCount={pendingProposalCount}
                    walletMode={walletMode}
                    isFrozen={vault.frozen}
                    busyAction={busyAction}
                    isRefreshing={isRefreshingProposals}
                    explorerBaseUrl={config.explorerBaseUrl}
                    onRefresh={() => void refreshProposals()}
                    onApprove={(id) => void handleApproveProposal(id)}
                    onReject={(id) => void handleRejectProposal(id)}
                  />
                )}

                {/* Row 3: Money Movement */}
                <AuditLogPanel
                  entries={auditEntries}
                  explorerBaseUrl={config.explorerBaseUrl}
                />
              </motion.div>
            )}

            {activeNav === "x402" && (
              <motion.div
                key="x402"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="space-y-5"
              >
                {(proposals.length > 0 || pendingEscalation !== null) && (
                  <ApprovalQueuePanel
                    proposals={proposals}
                    pendingCount={pendingProposalCount}
                    walletMode={walletMode}
                    isFrozen={vault.frozen}
                    busyAction={busyAction}
                    isRefreshing={isRefreshingProposals}
                    explorerBaseUrl={config.explorerBaseUrl}
                    onRefresh={() => void refreshProposals()}
                    onApprove={(id) => void handleApproveProposal(id)}
                    onReject={(id) => void handleRejectProposal(id)}
                  />
                )}
                <AgentConsolePanel
                  mode="x402"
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
                  onAttackCustom={handleAttackCustom}
                  attackAttempts={attackAttempts}
                  merchantAddress={merchantAddress}
                  contractId={activeContractId}
                  pendingEscalation={pendingEscalation}
                  onEscalateProposal={handleEscalateProposal}
                  onClearTrace={() => setTraceSteps([])}
                />
              </motion.div>
            )}

            {activeNav === "attacks" && (
              <motion.div
                key="attacks"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: EASE }}
              >
                <AgentConsolePanel
                  mode="attacks"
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
                  onAttackCustom={handleAttackCustom}
                  attackAttempts={attackAttempts}
                  merchantAddress={merchantAddress}
                  contractId={activeContractId}
                  pendingEscalation={pendingEscalation}
                  onEscalateProposal={handleEscalateProposal}
                  onClearTrace={() => setTraceSteps([])}
                />
              </motion.div>
            )}

            {activeNav === "policy" && (
              <motion.div
                key="policy"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="space-y-5"
              >
                <ApprovalQueuePanel
                  proposals={proposals}
                  pendingCount={pendingProposalCount}
                  walletMode={walletMode}
                  isFrozen={vault.frozen}
                  busyAction={busyAction}
                  isRefreshing={isRefreshingProposals}
                  explorerBaseUrl={config.explorerBaseUrl}
                  onRefresh={() => void refreshProposals()}
                  onApprove={(id) => void handleApproveProposal(id)}
                  onReject={(id) => void handleRejectProposal(id)}
                />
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
              </motion.div>
            )}

            {activeNav === "activity" && (
              <motion.div
                key="activity"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: EASE }}
              >
                <AuditLogPanel
                  entries={auditEntries}
                  explorerBaseUrl={config.explorerBaseUrl}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Native-Feeling Mobile Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-[#ECEEF2] bg-white/90 px-2 pt-1.5 backdrop-blur-xl md:hidden"
      >
        <div className="grid grid-cols-5 gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={cn(
                  "relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-[10px] font-medium transition-colors",
                  active ? "text-[#5466F9]" : "text-[#8C92A4]"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={{ type: "spring", stiffness: 460, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-xl bg-[#5466F9]/[0.08]"
                  />
                )}
                <Icon className="h-4 w-4" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
