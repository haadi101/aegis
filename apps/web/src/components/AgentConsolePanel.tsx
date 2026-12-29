"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Check, Loader2, X } from "lucide-react";
import {
  PAID_ENDPOINTS,
  explorerTxUrl,
  shortenAddress,
  type PaidEndpointSpec,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { TraceStep, UnlockedPayload, WalletMode } from "./types";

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
  onExecutePaidEndpoint: (endpoint: PaidEndpointSpec) => void;
  onAttackOverLimit: () => void;
  onAttackRogueRecipient: () => void;
  onAttackPostFreeze: () => void;
  onAttackReplay: () => void;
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
  onExecutePaidEndpoint,
  onAttackOverLimit,
  onAttackRogueRecipient,
  onAttackPostFreeze,
  onAttackReplay,
  onClearTrace,
}: AgentConsolePanelProps) {
  const isReadOnly = walletMode === "readonly";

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
          mode === "both" && "lg:grid-cols-12 lg:items-start"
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
              mode === "both" && "lg:col-span-5"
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
