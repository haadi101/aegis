"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRight,
  Check,
  Loader2,
  X,
} from "lucide-react";
import {
  PAID_ENDPOINTS,
  explorerTxUrl,
  shortenAddress,
  type PaidEndpointSpec,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { TraceStep, UnlockedPayload, WalletMode } from "./types";

interface AgentConsolePanelProps {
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

type ConsoleTab = "x402" | "attacks";

export function AgentConsolePanel({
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
  const [activeTab, setActiveTab] = useState<ConsoleTab>("x402");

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

  return (
    <div className="flex flex-col gap-5">
      {/* Main Unified Console Card */}
      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111113]">
        {/* Header with Spring Segmented Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4 sm:px-6">
          <div className="relative inline-flex items-center rounded-xl border border-white/[0.08] bg-[#09090B] p-0.5 text-xs">
            {(
              [
                { id: "x402", label: "Autonomous x402" },
                { id: "attacks", label: "Attack simulator" },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative z-10 rounded-lg px-3 py-1.5 font-medium transition-colors",
                    active ? "text-white" : "text-[#71717A] hover:text-[#A1A1AA]"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="console-tab-pill"
                      transition={{ type: "spring", stiffness: 460, damping: 36 }}
                      className="absolute inset-0 -z-10 rounded-lg bg-white/[0.1]"
                    />
                  )}
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="font-mono text-[11px] text-[#71717A]">
            {activeTab === "x402"
              ? "HTTP 402 → Soroban agent_pay → RPC proof"
              : "Direct Soroban RPC host rejections"}
          </span>
        </div>

        {/* Tab Body */}
        <AnimatePresence mode="wait">
          {activeTab === "x402" ? (
            <motion.div
              key="x402"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="divide-y divide-white/[0.06]"
            >
              {PAID_ENDPOINTS.map((ep) => {
                const isActive = busyAction === `x402:${ep.id}`;
                return (
                  <div
                    key={ep.id}
                    className="flex flex-col justify-between gap-4 px-5 py-4 transition-colors hover:bg-white/[0.015] sm:flex-row sm:items-center sm:px-6"
                  >
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-sm font-medium text-white">
                          {ep.title}
                        </span>
                        <span className="font-mono text-[11px] text-[#71717A]">
                          GET {ep.path}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#A1A1AA]">{ep.subtitle}</p>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                      <span className="font-mono text-sm font-medium tabular-nums text-white">
                        {ep.priceXlm}{" "}
                        <span className="text-xs text-[#71717A]">XLM</span>
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        disabled={isReadOnly || busyAction !== null}
                        onClick={() => onExecutePaidEndpoint(ep)}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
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
            </motion.div>
          ) : (
            <motion.div
              key="attacks"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="p-5 sm:p-6"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {attackScenarios.map((atk) => {
                  const isRunning = busyAction === `attack:${atk.id}`;
                  return (
                    <motion.button
                      key={atk.id}
                      type="button"
                      whileTap={{ scale: 0.985 }}
                      disabled={atk.disabled}
                      onClick={atk.onClick}
                      className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#09090B] p-4 text-left transition hover:border-red-500/35 hover:bg-red-500/[0.04] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-sm font-medium text-white group-hover:text-red-100">
                          {atk.title}
                        </span>
                        <span className="font-mono text-[11px] font-medium text-red-400">
                          {isRunning ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            atk.code
                          )}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                        {atk.description}
                      </p>
                      <div className="mt-3 font-mono text-[11px] text-[#71717A]">
                        Expects <span className="text-red-400">{atk.expected}</span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Protocol Execution Trace */}
      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111113]">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5 sm:px-6">
          <h3 className="text-xs font-medium text-[#A1A1AA]">Execution trace</h3>
          {traceSteps.length > 0 && (
            <button
              type="button"
              onClick={onClearTrace}
              className="text-xs text-[#71717A] transition hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        <div className="clean-scroll max-h-[290px] overflow-y-auto p-5 sm:px-6">
          {traceSteps.length === 0 ? (
            <p className="py-4 text-xs text-[#71717A]">
              Run any paid endpoint or attack scenario above to inspect live Soroban RPC execution.
            </p>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {traceSteps.map((step) => (
                  <motion.div
                    key={step.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className={cn(
                      "rounded-xl border p-3.5",
                      step.status === "error"
                        ? "border-red-500/30 bg-red-500/[0.06]"
                        : "border-white/[0.06] bg-[#09090B]"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          {step.status === "ok" && (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          )}
                          {step.status === "active" && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                          )}
                          {step.status === "error" && (
                            <X className="h-3.5 w-3.5 text-red-400" />
                          )}
                        </span>
                        <span
                          className={cn(
                            "text-xs font-medium",
                            step.status === "error" ? "text-red-200" : "text-white"
                          )}
                        >
                          {step.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 font-mono text-[11px] text-[#71717A]">
                        {step.txHash && (
                          <a
                            href={explorerTxUrl(step.txHash, explorerBaseUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#A1A1AA] transition hover:text-white"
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
                          "mt-1.5 pl-6 text-xs leading-relaxed",
                          step.status === "error" ? "text-red-300/90" : "text-[#A1A1AA]"
                        )}
                      >
                        {step.detail}
                      </p>
                    )}

                    {step.json !== undefined && (
                      <pre className="clean-scroll mt-2.5 ml-6 max-h-32 overflow-auto rounded-lg border border-white/[0.06] bg-[#060608] p-2.5 font-mono text-[11px] leading-relaxed text-[#D4D4D8]">
                        {JSON.stringify(step.json, null, 2)}
                      </pre>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </section>

      {/* Unlocked Verified Payload */}
      <AnimatePresence>
        {unlockedPayload && (
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#111113]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5 sm:px-6">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="text-xs font-medium text-white">
                  {unlockedPayload.title} · Verified 200 OK
                </span>
              </div>
              <a
                href={unlockedPayload.verification.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#A1A1AA] transition hover:text-white"
              >
                Ledger #{unlockedPayload.verification.ledger}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>

            <div className="p-5 sm:px-6">
              <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-[#71717A]">
                <span>
                  Paid{" "}
                  <span className="text-white">
                    {unlockedPayload.verification.amountFormatted}
                  </span>
                </span>
                <span>
                  Task{" "}
                  <span className="text-[#A1A1AA]">
                    {shortenAddress(unlockedPayload.verification.taskHash, 8, 6)}
                  </span>
                </span>
              </div>
              <pre className="clean-scroll max-h-56 overflow-auto rounded-xl border border-white/[0.06] bg-[#09090B] p-3.5 font-mono text-[11px] leading-relaxed text-[#E4E4E7]">
                {JSON.stringify(unlockedPayload.data, null, 2)}
              </pre>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
