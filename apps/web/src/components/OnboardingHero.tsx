"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Loader2,
  X,
} from "lucide-react";
import {
  explorerContractUrl,
  explorerTxUrl,
  shortenAddress,
  type PublicAppConfig,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { InitStep, WalletMode } from "./types";

interface OnboardingHeroProps {
  config: PublicAppConfig;
  walletMode: WalletMode;
  isInitializing: boolean;
  initSteps: InitStep[];
  initError: string | null;
  onLaunchSandbox: () => void;
  onConnectFreighter: () => void;
  onAttachVault: (vaultId: string, contractId: string, agentAddress?: string) => void;
  onSelectMode: (mode: WalletMode) => void;
}

const MODES: Array<{ id: WalletMode; label: string }> = [
  { id: "sandbox", label: "Testnet Sandbox" },
  { id: "freighter", label: "Freighter Wallet" },
  { id: "readonly", label: "Inspect Vault" },
];

export function OnboardingHero({
  config,
  walletMode,
  isInitializing,
  initSteps,
  initError,
  onLaunchSandbox,
  onConnectFreighter,
  onAttachVault,
  onSelectMode,
}: OnboardingHeroProps) {
  const [attachVaultId, setAttachVaultId] = useState(config.demoVaultId ?? "1");
  const [attachContractId, setAttachContractId] = useState(config.contractId ?? "");
  const [attachAgent, setAttachAgent] = useState("");

  const handleAttachSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachVaultId.trim() || !attachContractId.trim()) return;
    onAttachVault(attachVaultId.trim(), attachContractId.trim(), attachAgent.trim() || undefined);
  };

  return (
    <div className="mx-auto max-w-[960px] px-4 pt-14 pb-20 sm:px-6 sm:pt-20">
      {/* Centered Architectural Hero */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="mx-auto max-w-[680px] text-center"
      >
        <div className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-[#A1A1AA]">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span>Live on Stellar Testnet</span>
          {config.contractId && (
            <>
              <span className="text-white/20">·</span>
              <a
                href={explorerContractUrl(config.contractId, config.explorerBaseUrl)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-mono text-[11px] text-[#71717A] transition hover:text-white"
              >
                {shortenAddress(config.contractId, 6, 5)}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </>
          )}
        </div>

        <h1 className="text-4xl font-semibold tracking-[-0.04em] text-white sm:text-[54px] sm:leading-[1.06]">
          Financial guardrails for{" "}
          <span className="text-[#A1A1AA]">autonomous AI agents.</span>
        </h1>

        <p className="mx-auto mt-5 max-w-[540px] text-[15px] leading-relaxed text-[#A1A1AA] sm:text-base">
          Isolate treasury funds in a Soroban smart vault, delegate scoped session
          keys with hard spend caps and an instant kill switch, and settle real
          HTTP 402 micropayments verified on-chain.
        </p>
      </motion.div>

      {/* Primary Launch Card */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
        className="mx-auto mt-10 max-w-[540px]"
      >
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111113] shadow-[0_24px_64px_rgba(0,0,0,0.45)]">
          {/* Segmented Mode Header */}
          <div className="grid grid-cols-3 border-b border-white/[0.06] bg-white/[0.015] p-1">
            {MODES.map((m) => {
              const active = walletMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMode(m.id)}
                  className={cn(
                    "relative z-10 rounded-xl py-2 text-xs font-medium transition-colors",
                    active ? "text-white" : "text-[#71717A] hover:text-[#A1A1AA]"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="hero-mode-pill"
                      transition={{ type: "spring", stiffness: 460, damping: 36 }}
                      className="absolute inset-0 -z-10 rounded-xl bg-white/[0.08]"
                    />
                  )}
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="p-6">
            <AnimatePresence mode="wait">
              {walletMode === "sandbox" && (
                <motion.div
                  key="sandbox"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                  <p className="text-sm leading-relaxed text-[#A1A1AA]">
                    Provisions ephemeral Owner, Agent, and Merchant keys in browser
                    memory, funds them via Friendbot, initializes a live Soroban
                    vault with <span className="font-medium text-white">10.00 XLM</span>,
                    and registers default policy bounds.
                  </p>

                  {/* Crisp Parameter Strip */}
                  <div className="my-5 grid grid-cols-4 divide-x divide-white/[0.06] rounded-xl border border-white/[0.06] bg-[#09090B]">
                    <div className="px-3 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Per-tx</div>
                      <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-white">
                        2.00 XLM
                      </div>
                    </div>
                    <div className="px-3 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Hourly</div>
                      <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-white">
                        5.00 XLM
                      </div>
                    </div>
                    <div className="px-3 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Whitelist</div>
                      <div className="mt-0.5 font-mono text-xs font-medium text-white">
                        Merchant
                      </div>
                    </div>
                    <div className="px-3 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Session</div>
                      <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-white">
                        24 hours
                      </div>
                    </div>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.99 }}
                    disabled={isInitializing || !config.contractId}
                    onClick={onLaunchSandbox}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isInitializing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Provisioning live Testnet vault…</span>
                      </>
                    ) : (
                      <>
                        <span>Launch Testnet Sandbox</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </motion.button>

                  {!config.contractId && (
                    <p className="mt-3 text-xs text-amber-400">
                      Contract ID is not configured. Set{" "}
                      <code className="font-mono">NEXT_PUBLIC_AEGIS_CONTRACT_ID</code> or
                      deploy <code className="font-mono">deployments/testnet.json</code>.
                    </p>
                  )}

                  {/* Live Provisioning Steps */}
                  <AnimatePresence>
                    {initSteps.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="mt-5 overflow-hidden border-t border-white/[0.06] pt-4"
                      >
                        <div className="space-y-2.5">
                          {initSteps.map((step) => (
                            <div
                              key={step.id}
                              className="flex items-start justify-between gap-3 text-xs"
                            >
                              <div className="flex items-start gap-2.5">
                                <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                                  {step.status === "done" && (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  )}
                                  {step.status === "active" && (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                                  )}
                                  {step.status === "pending" && (
                                    <span className="h-1.5 w-1.5 rounded-full bg-white/20" />
                                  )}
                                  {step.status === "error" && (
                                    <X className="h-3.5 w-3.5 text-red-500" />
                                  )}
                                </div>
                                <div>
                                  <div
                                    className={cn(
                                      "font-medium",
                                      step.status === "done" && "text-white",
                                      step.status === "active" && "text-white",
                                      step.status === "pending" && "text-[#71717A]",
                                      step.status === "error" && "text-red-400"
                                    )}
                                  >
                                    {step.label}
                                  </div>
                                  {step.detail && (
                                    <div className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                                      {step.detail}
                                    </div>
                                  )}
                                </div>
                              </div>
                              {step.txHash && (
                                <a
                                  href={explorerTxUrl(step.txHash, config.explorerBaseUrl)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-[#A1A1AA] transition hover:text-white"
                                >
                                  {shortenAddress(step.txHash, 4, 4)}
                                  <ArrowUpRight className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {initError && (
                    <div className="mt-4 rounded-xl border border-red-500/25 bg-red-500/[0.08] p-3 font-mono text-xs text-red-300">
                      {initError}
                    </div>
                  )}
                </motion.div>
              )}

              {walletMode === "freighter" && (
                <motion.div
                  key="freighter"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                  <p className="mb-5 text-sm leading-relaxed text-[#A1A1AA]">
                    Sign owner operations directly through Freighter on Stellar
                    Testnet while delegating x402 execution to an ephemeral browser
                    agent key.
                  </p>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.99 }}
                    disabled={isInitializing || !config.contractId}
                    onClick={onConnectFreighter}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:opacity-40"
                  >
                    {isInitializing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <span>Connect Freighter</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </motion.button>
                  {initError && (
                    <div className="mt-4 rounded-xl border border-red-500/25 bg-red-500/[0.08] p-3 font-mono text-xs text-red-300">
                      {initError}
                    </div>
                  )}
                </motion.div>
              )}

              {walletMode === "readonly" && (
                <motion.form
                  key="readonly"
                  onSubmit={handleAttachSubmit}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-3.5"
                >
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                      Contract ID
                    </label>
                    <input
                      value={attachContractId}
                      onChange={(e) => setAttachContractId(e.target.value)}
                      placeholder="C..."
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                        Vault ID
                      </label>
                      <input
                        value={attachVaultId}
                        onChange={(e) => setAttachVaultId(e.target.value)}
                        placeholder="1"
                        className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                        Agent Address <span className="text-[#71717A]">(optional)</span>
                      </label>
                      <input
                        value={attachAgent}
                        onChange={(e) => setAttachAgent(e.target.value)}
                        placeholder="G..."
                        className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                      />
                    </div>
                  </div>
                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.99 }}
                    disabled={isInitializing}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:opacity-40"
                  >
                    {isInitializing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <span>Inspect Vault</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </motion.button>
                  {initError && (
                    <div className="rounded-xl border border-red-500/25 bg-red-500/[0.08] p-3 font-mono text-xs text-red-300">
                      {initError}
                    </div>
                  )}
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>

        <p className="mt-3 text-center text-xs text-[#71717A]">
          Ephemeral keys remain strictly in client memory and are never sent to any server.
        </p>
      </motion.div>

      {/* Architectural Specs Strip — clean hairline grid, zero boxed cards */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: 0.18 }}
        className="mt-16 grid grid-cols-1 gap-8 border-t border-white/[0.06] pt-10 sm:grid-cols-3"
      >
        <div>
          <div className="font-mono text-[11px] text-[#71717A]">01</div>
          <h2 className="mt-2 text-sm font-medium text-white">Delegated signing</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            Agents only sign <code className="font-mono text-white/80">agent_pay</code>.
            The owner treasury key never touches the LLM runtime.
          </p>
        </div>
        <div>
          <div className="font-mono text-[11px] text-[#71717A]">02</div>
          <h2 className="mt-2 text-sm font-medium text-white">On-chain firewall</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            Soroban enforces per-tx caps, rolling budgets, whitelists, anti-replay
            receipts, and an instant kill switch.
          </p>
        </div>
        <div>
          <div className="font-mono text-[11px] text-[#71717A]">03</div>
          <h2 className="mt-2 text-sm font-medium text-white">Verified HTTP 402</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            Paid endpoints issue 402 challenges and verify Soroban receipts directly
            on Testnet RPC before releasing data.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
