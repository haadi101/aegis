"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Keypair } from "@stellar/stellar-sdk";
import { ArrowUpRight, Check, Loader2, RotateCcw, ShieldCheck, Shuffle, X } from "lucide-react";
import {
  PAID_ENDPOINTS,
  explorerTxUrl,
  shortenAddress,
  type PaidEndpointSpec,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { X402Challenge } from "@/lib/aegis";
import type { AttackAttempt, TraceStep, UnlockedPayload, WalletMode } from "./types";

interface AgentConsolePanelProps {
  mode: "both" | "x402" | "attacks";
  walletMode: WalletMode;
  isFrozen: boolean;
  hasLastTaskHash: boolean;
  lastTaskHash: string | null;
  busyAction: string | null;
  traceSteps: TraceStep[];
  unlockedPayload: UnlockedPayload | null;
  explorerBaseUrl: string;
  attackAttempts: AttackAttempt[];
  merchantAddress: string | null;
  contractId: string;
  pendingEscalation: {
    endpoint: PaidEndpointSpec;
    challenge: X402Challenge;
    reqUrl: string;
  } | null;
  onExecutePaidEndpoint: (endpoint: PaidEndpointSpec) => void;
  onAttackOverLimit: () => void;
  onAttackRogueRecipient: () => void;
  onAttackPostFreeze: () => void;
  onAttackReplay: () => void;
  onAttackCustom: (recipient: string, amountXlm: string) => void;
  onEscalateProposal: () => void;
  onClearTrace: () => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

const X402_STAGES = [
  { key: "402", label: "402 Challenge" },
  { key: "SIGN", label: "Agent Sign" },
  { key: "VERIFY", label: "RPC Verify" },
  { key: "200", label: "200 OK" },
] as const;

export function AgentConsolePanel({
  mode,
  walletMode,
  isFrozen,
  hasLastTaskHash,
  lastTaskHash,
  busyAction,
  traceSteps,
  unlockedPayload,
  explorerBaseUrl,
  attackAttempts,
  merchantAddress,
  contractId,
  pendingEscalation,
  onExecutePaidEndpoint,
  onAttackOverLimit,
  onAttackRogueRecipient,
  onAttackPostFreeze,
  onAttackReplay,
  onAttackCustom,
  onEscalateProposal,
  onClearTrace,
}: AgentConsolePanelProps) {
  const isReadOnly = walletMode === "readonly";
  const [customAmount, setCustomAmount] = useState("2.01");
  const [customRecipient, setCustomRecipient] = useState("");

  const blockedCount = attackAttempts.filter((a) => a.outcome === "blocked").length;

  const handleRunAgain = (attempt: AttackAttempt) => {
    if (attempt.replayScenario === "overlimit") {
      onAttackOverLimit();
    } else if (attempt.replayScenario === "rogue") {
      onAttackRogueRecipient();
    } else if (attempt.replayScenario === "freeze") {
      onAttackPostFreeze();
    } else if (attempt.replayScenario === "replay") {
      onAttackReplay();
    } else {
      onAttackCustom(attempt.recipient, attempt.amountXlm);
    }
  };

  const handleFillRandomAttacker = () => {
    setCustomRecipient(Keypair.random().publicKey());
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAttackCustom(customRecipient, customAmount);
  };

  const attackScenarios = [
    {
      id: "overlimit",
      code: "#7",
      title: "Over-limit drain",
      description: "Requests 5.00 XLM above the 2.00 XLM per-tx cap.",
      expected: "PerTxCapExceeded",
      disabled: isReadOnly || busyAction !== null,
      onClick: onAttackOverLimit,
    },
    {
      id: "rogue",
      code: "#8",
      title: "Rogue recipient",
      description: "Routes 1.00 XLM to a non-whitelisted attacker address.",
      expected: "RecipientNotAllowed",
      disabled: isReadOnly || busyAction !== null,
      onClick: onAttackRogueRecipient,
    },
    {
      id: "freeze",
      code: "#2",
      title: isFrozen ? "Post-freeze spend" : "Freeze & attack",
      description: isFrozen
        ? "Vault is frozen. Attempts a 1.00 XLM agent transfer."
        : "Freezes the vault on-chain, then attempts a 1.00 XLM spend.",
      expected: "VaultFrozen",
      disabled: isReadOnly || busyAction !== null,
      onClick: onAttackPostFreeze,
    },
    {
      id: "replay",
      code: "#11",
      title: "Replay attack",
      description: hasLastTaskHash
        ? `Re-submits settled task hash ${shortenAddress(lastTaskHash, 5, 4)}.`
        : "Run one x402 payment first to capture a real task hash.",
      expected: "TaskHashReplayed",
      disabled: isReadOnly || busyAction !== null || !hasLastTaskHash,
      onClick: onAttackReplay,
    },
  ];

  const showX402 = mode === "both" || mode === "x402";
  const showAttacks = mode === "both" || mode === "attacks";

  const isX402Trace = traceSteps.some((s) => s.phase === "402");
  const getStageState = (key: string) => {
    const match = traceSteps.find((s) => s.phase === key);
    if (!match) return "idle";
    return match.status;
  };

  return (
    <div className="space-y-5">
      {/* Defense Scoreboard (above the fold in Attack Lab & Console) */}
      {showAttacks && (mode === "attacks" || attackAttempts.length > 0) && (
        <section className="mercury-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-[15px] font-medium text-[#18191F]">
                  Defense Scoreboard
                </h2>
                <p className="text-xs text-[#8C92A4]">
                  Live Soroban refusals against contract{" "}
                  <span className="font-mono">{shortenAddress(contractId, 6, 4)}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 sm:gap-7">
              <div>
                <div className="text-[11px] font-medium text-[#8C92A4]">
                  Attempts Blocked
                </div>
                <div className="font-mono text-xl font-medium tabular-nums text-[#18191F]">
                  {blockedCount}
                </div>
              </div>
              <div className="h-8 w-px bg-[#ECEEF2]" />
              <div>
                <div className="text-[11px] font-medium text-[#8C92A4]">
                  Funds Stolen
                </div>
                <div className="font-mono text-xl font-medium tabular-nums text-emerald-600">
                  0.00 XLM
                </div>
              </div>
            </div>
          </div>

          {attackAttempts.length === 0 ? (
            <div className="px-5 py-5 text-xs text-[#5F6577] sm:px-6">
              Assume the agent key is 100% compromised. Trigger a 1-click attack below or enter any custom amount and Stellar <code className="font-mono">G...</code> address to test the Soroban contract.
            </div>
          ) : (
            <div className="divide-y divide-[#ECEEF2]">
              <AnimatePresence initial={false}>
                {attackAttempts.map((attempt) => {
                  const isBlocked = attempt.outcome === "blocked";
                  const isBusy = busyAction !== null;
                  return (
                    <motion.div
                      key={attempt.id}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className={cn(
                        "flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:px-6",
                        isBlocked && "bg-red-50/25"
                      )}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium",
                              isBlocked
                                ? "bg-red-50 text-red-600"
                                : "bg-amber-50 text-amber-700"
                            )}
                          >
                            {isBlocked
                              ? `Error(Contract, #${attempt.errorCode ?? "?"}) ${attempt.errorName}`
                              : "Permitted by current policy"}
                          </span>

                          {attempt.executionKind === "submitted" && attempt.txHash ? (
                            <a
                              href={explorerTxUrl(attempt.txHash, explorerBaseUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#EEF0FE] px-2 py-0.5 font-mono text-[10px] font-medium text-[#5466F9] hover:underline"
                            >
                              Submitted Testnet Tx
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#F2F3F7] px-2 py-0.5 font-mono text-[10px] text-[#5F6577]">
                              RPC Simulation (0 XLM · pre-submission)
                            </span>
                          )}

                          {attempt.executionKind === "simulation" && attempt.txHash && (
                            <a
                              href={explorerTxUrl(attempt.txHash, explorerBaseUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 whitespace-nowrap font-mono text-[10px] text-[#5466F9] hover:underline"
                            >
                              Freeze tx {shortenAddress(attempt.txHash, 4, 4)}
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        <div className="text-[13px] font-medium text-[#18191F]">
                          {attempt.label}
                        </div>
                        <div className="font-mono text-[11px] text-[#8C92A4]">
                          {attempt.timestamp} · to {shortenAddress(attempt.recipient, 6, 4)} · {attempt.detail}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={isReadOnly || isBusy}
                          onClick={() => handleRunAgain(attempt)}
                          className="inline-flex h-7 items-center gap-1 rounded-full border border-[#DFE3EB] bg-white px-3 text-[11px] font-medium text-[#18191F] transition hover:border-[#18191F] disabled:opacity-45"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Run again</span>
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </section>
      )}

      {/* Tier 2 Human-in-the-Loop Escalation Banner */}
      <AnimatePresence>
        {showX402 && pendingEscalation && (
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: EASE }}
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#C7CEFA] bg-[#F3F5FF] px-5 py-4 sm:px-6"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="text-[13px] font-semibold text-[#18191F]">
                Above autonomous cap · Escalate to Owner Approval ({pendingEscalation.challenge.amountFormatted})
              </div>
              <p className="text-xs text-[#5F6577]">
                Autonomous <code className="font-mono">agent_pay</code> was blocked on-chain. Queue this invoice via <code className="font-mono">propose_payment</code> so the vault owner can co-sign after verifying full chain details.
              </p>
            </div>
            <button
              type="button"
              disabled={isReadOnly || busyAction !== null}
              onClick={onEscalateProposal}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-[#5466F9] px-4 text-xs font-medium text-white shadow-[0_2px_8px_rgba(84,102,249,0.28)] transition hover:bg-[#4556E8] disabled:opacity-45"
            >
              {busyAction === "propose" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Escalate to Owner Approval (propose_payment)</span>
            </button>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Execution Trace with Live 4-Stage Stepper (surfaced above the fold) */}
      <AnimatePresence>
        {traceSteps.length > 0 && (
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: EASE }}
            className="mercury-card overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[#ECEEF2] px-5 py-3.5 sm:px-6">
              <h3 className="text-[13px] font-medium text-[#18191F]">
                Live execution trace
              </h3>
              <button
                type="button"
                onClick={onClearTrace}
                className="text-xs text-[#8C92A4] transition hover:text-[#18191F]"
              >
                Clear
              </button>
            </div>

            {/* Animated 4-Stage x402 Protocol Stepper */}
            {isX402Trace && (
              <div className="border-b border-[#ECEEF2] bg-[#FBFBFC] px-5 py-3.5 sm:px-6">
                <div className="grid grid-cols-4 gap-2">
                  {X402_STAGES.map((stage, idx) => {
                    const st = getStageState(stage.key);
                    return (
                      <div key={stage.key} className="flex flex-col gap-1.5">
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[#E6E9F0]">
                          <motion.div
                            initial={{ width: "0%" }}
                            animate={{
                              width:
                                st === "ok"
                                  ? "100%"
                                  : st === "active"
                                    ? "65%"
                                    : st === "error"
                                      ? "100%"
                                      : "0%",
                            }}
                            transition={{ duration: 0.35, ease: EASE }}
                            className={cn(
                              "h-full rounded-full",
                              st === "ok" && "bg-[#5466F9]",
                              st === "active" && "bg-[#5466F9]/75",
                              st === "error" && "bg-red-500"
                            )}
                          />
                        </div>
                        <div className="flex items-center gap-1 text-[11px]">
                          <span className="font-mono text-[10px] text-[#8C92A4]">
                            0{idx + 1}
                          </span>
                          <span
                            className={cn(
                              "truncate font-medium",
                              st === "ok" && "text-[#18191F]",
                              st === "active" && "text-[#5466F9]",
                              st === "error" && "text-red-600",
                              st === "idle" && "text-[#8C92A4]"
                            )}
                          >
                            {stage.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="divide-y divide-[#ECEEF2] px-5 py-2 sm:px-6">
              {traceSteps.map((step) => (
                <motion.div
                  key={step.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: EASE }}
                  className="py-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                        {step.status === "ok" && (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                        {step.status === "active" && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5466F9]" />
                        )}
                        {step.status === "error" && (
                          <X className="h-3.5 w-3.5 text-red-600" />
                        )}
                      </span>
                      <span
                        className={cn(
                          "text-[13px] font-medium",
                          step.status === "error" ? "text-red-700" : "text-[#18191F]"
                        )}
                      >
                        {step.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 font-mono text-[11px] text-[#8C92A4]">
                      {step.txHash && (
                        <a
                          href={explorerTxUrl(step.txHash, explorerBaseUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#5466F9] hover:underline"
                        >
                          {shortenAddress(step.txHash, 5, 4)}
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      )}
                      <span className="tabular-nums">{step.timestamp}</span>
                    </div>
                  </div>

                  {step.detail && (
                    <p
                      className={cn(
                        "mt-1 pl-6 text-xs",
                        step.status === "error" ? "text-red-600" : "text-[#5F6577]"
                      )}
                    >
                      {step.detail}
                    </p>
                  )}

                  {step.json !== undefined && (
                    <pre className="clean-scroll mt-2.5 ml-6 max-h-36 overflow-auto rounded-xl border border-[#ECEEF2] bg-[#F7F8FA] p-3 font-mono text-[11px] leading-relaxed text-[#343A4A]">
                      {JSON.stringify(step.json, null, 2)}
                    </pre>
                  )}
                </motion.div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <div
        className={cn(
          "grid grid-cols-1 gap-5",
          (mode === "both" || mode === "attacks") && "lg:grid-cols-12 lg:items-start"
        )}
      >
        {/* x402 Paid Endpoints Card */}
        {showX402 && (
          <section
            className={cn(
              "mercury-card mercury-card-interactive overflow-hidden",
              mode === "both" && "lg:col-span-7"
            )}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <h2 className="text-[15px] font-medium text-[#18191F]">
                  x402 Paid Endpoints
                </h2>
                <p className="mt-0.5 text-xs text-[#8C92A4]">
                  HTTP 402 challenge → delegated Soroban <code className="font-mono">agent_pay</code> → RPC receipt check
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#F2F4F8] px-2.5 py-1 font-mono text-[11px] text-[#5F6577]">
                aegis-x402-v1
              </span>
            </div>

            <div className="divide-y divide-[#ECEEF2]">
              {PAID_ENDPOINTS.map((ep) => {
                const isActive = busyAction === `x402:${ep.id}`;
                return (
                  <div
                    key={ep.id}
                    className="flex flex-col justify-between gap-3 px-5 py-4 transition-colors hover:bg-[#FBFBFC] sm:flex-row sm:items-center sm:px-6"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-sm font-medium text-[#18191F]">
                          {ep.title}
                        </span>
                        <span className="whitespace-nowrap font-mono text-[11px] text-[#8C92A4]">
                          GET {ep.path}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#5F6577]">{ep.subtitle}</p>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                      <span className="font-mono text-sm font-medium tabular-nums text-[#18191F]">
                        {ep.priceXlm}{" "}
                        <span className="text-xs font-normal text-[#8C92A4]">XLM</span>
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        disabled={isReadOnly || busyAction !== null}
                        onClick={() => onExecutePaidEndpoint(ep)}
                        className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#F2F3F7] px-3.5 text-xs font-medium text-[#18191F] transition hover:bg-[#5466F9] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isActive ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Settling</span>
                          </>
                        ) : (
                          <span>Pay &amp; fetch</span>
                        )}
                      </motion.button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* On-Chain Firewall / Attack Simulator Card */}
        {showAttacks && (
          <section
            className={cn(
              "mercury-card mercury-card-interactive overflow-hidden",
              mode === "both" && "lg:col-span-5",
              mode === "attacks" && "lg:col-span-6"
            )}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-[15px] font-medium text-[#18191F]">
                  Prompt-Injection Lab
                </h2>
                <p className="mt-0.5 text-xs text-[#8C92A4]">
                  Real Soroban RPC rejections
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-600">
                0 XLM at risk
              </span>
            </div>

            <div className="divide-y divide-[#ECEEF2]">
              {attackScenarios.map((atk) => {
                const isRunning = busyAction === `attack:${atk.id}`;
                return (
                  <motion.button
                    key={atk.id}
                    type="button"
                    whileTap={{ scale: 0.99 }}
                    disabled={atk.disabled}
                    onClick={atk.onClick}
                    className="group flex w-full items-start justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#FBFBFC] disabled:cursor-not-allowed disabled:opacity-45 sm:px-6"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-[#18191F] group-hover:text-red-600">
                          {atk.title}
                        </span>
                        <span className="font-mono text-[11px] text-[#8C92A4]">
                          {atk.expected}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#5F6577]">
                        {atk.description}
                      </p>
                    </div>
                    <span className="mt-0.5 inline-flex h-7 shrink-0 items-center justify-center rounded-full bg-red-50 px-2.5 font-mono text-[11px] font-medium text-red-600 transition group-hover:bg-red-600 group-hover:text-white">
                      {isRunning ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        `Run ${atk.code}`
                      )}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </section>
        )}

        {/* Custom Attack Card: Try to Steal the Funds Yourself */}
        {showAttacks && mode === "attacks" && (
          <section className="mercury-card mercury-card-interactive overflow-hidden lg:col-span-6">
            <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-[15px] font-medium text-[#18191F]">
                  Custom Attack: Try to Steal the Funds Yourself
                </h2>
                <p className="mt-0.5 text-xs text-[#8C92A4]">
                  Compromised agent obeys any parameters you enter.
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#F2F3F7] px-2.5 py-0.5 font-mono text-[11px] text-[#5F6577]">
                agent_pay
              </span>
            </div>

            <form onSubmit={handleCustomSubmit} className="space-y-4 p-5 sm:p-6">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#18191F]">
                    Amount to steal (XLM)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {["2.01", "9.50"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCustomAmount(preset)}
                        className={cn(
                          "rounded-full border px-2 py-0.5 font-mono text-[10px] transition",
                          customAmount === preset
                            ? "border-[#18191F] bg-[#18191F] text-white"
                            : "border-[#DFE3EB] bg-white text-[#5F6577] hover:border-[#18191F]"
                        )}
                      >
                        {preset} XLM
                      </button>
                    ))}
                  </div>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    placeholder="2.01"
                    className="h-10 w-full rounded-xl border border-[#DFE3EB] bg-white pr-12 pl-3 font-mono text-xs tabular-nums text-[#18191F] focus:border-red-500 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[11px] text-[#8C92A4]">
                    XLM
                  </span>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#18191F]">
                    Recipient Stellar address (G...)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleFillRandomAttacker}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DFE3EB] bg-white px-2.5 py-0.5 text-[10px] font-medium text-[#5F6577] transition hover:border-[#18191F] hover:text-[#18191F]"
                    >
                      <Shuffle className="h-2.5 w-2.5" />
                      <span>Fill random attacker address</span>
                    </button>
                    {merchantAddress && (
                      <button
                        type="button"
                        onClick={() => setCustomRecipient(merchantAddress)}
                        className="rounded-full border border-[#DFE3EB] bg-white px-2.5 py-0.5 text-[10px] font-medium text-[#5F6577] transition hover:border-[#18191F] hover:text-[#18191F]"
                      >
                        Use merchant
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="text"
                  value={customRecipient}
                  onChange={(e) => setCustomRecipient(e.target.value)}
                  placeholder="G... (paste your own wallet or click fill random)"
                  className="h-10 w-full rounded-xl border border-[#DFE3EB] bg-white px-3 font-mono text-xs text-[#18191F] focus:border-red-500 focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-[#ECEEF2] bg-[#FBFBFC] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5F6577]">
                Calls <code className="font-mono">agent_pay</code> via Soroban RPC against{" "}
                <code className="font-mono">{shortenAddress(contractId, 6, 4)}</code>. No fake prompt parsing: your inputs are passed straight into the compromised agent call.
              </div>

              <motion.button
                type="submit"
                whileTap={{ scale: 0.98 }}
                disabled={isReadOnly || busyAction !== null}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-xs font-medium text-white shadow-[0_2px_8px_rgba(220,38,38,0.22)] transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busyAction === "attack:custom" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Simulating on Soroban RPC…</span>
                  </>
                ) : (
                  <span>Execute Compromised Agent Tx</span>
                )}
              </motion.button>
            </form>
          </section>
        )}
      </div>

      {/* Unlocked Verified Payload */}
      <AnimatePresence>
        {unlockedPayload && (
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: EASE }}
            className="mercury-card overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEEF2] px-5 py-3.5 sm:px-6">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="text-[13px] font-medium text-[#18191F]">
                  {unlockedPayload.title} · Verified HTTP 200
                </span>
              </div>
              <a
                href={unlockedPayload.verification.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5466F9] hover:underline"
              >
                Ledger #{unlockedPayload.verification.ledger}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>

            <div className="p-5 sm:p-6">
              <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#5F6577]">
                <span>
                  Settled:{" "}
                  <strong className="font-mono font-medium text-[#18191F]">
                    {unlockedPayload.verification.amountFormatted}
                  </strong>
                </span>
                <span>
                  Task hash:{" "}
                  <span className="font-mono text-[#18191F]">
                    {shortenAddress(unlockedPayload.verification.taskHash, 8, 6)}
                  </span>
                </span>
              </div>
              <pre className="clean-scroll max-h-60 overflow-auto rounded-xl border border-[#ECEEF2] bg-[#F7F8FA] p-4 font-mono text-[11px] leading-relaxed text-[#18191F]">
                {JSON.stringify(unlockedPayload.data, null, 2)}
              </pre>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
