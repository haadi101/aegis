"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Check, Loader2, X } from "lucide-react";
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
  ledgerInfo: { sequence: number; protocolVersion: number } | null;
  walletMode: WalletMode;
  isInitializing: boolean;
  initSteps: InitStep[];
  initError: string | null;
  onLaunchSandbox: () => void;
  onConnectFreighter: () => void;
  onAttachVault: (vaultId: string, contractId: string, agentAddress?: string) => void;
  onSelectMode: (mode: WalletMode) => void;
}

export function AegisBrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="14" cy="14" r="12.25" stroke="#18191F" strokeWidth="1.5" />
      <path
        d="M14 6.5L19.5 9V13.8C19.5 17.35 17.15 20.1 14 21.25C10.85 20.1 8.5 17.35 8.5 13.8V9L14 6.5Z"
        stroke="#18191F"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M11.6 14.1L13.2 15.7L16.5 12.2"
        stroke="#5466F9"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function OnboardingHero({
  config,
  ledgerInfo,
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

  const completedCount = initSteps.filter((s) => s.status === "done").length;
  const progressPct =
    initSteps.length > 0 ? Math.round((completedCount / initSteps.length) * 100) : 0;

  return (
    <div className="min-h-screen bg-white">
      {/* Minimal Header */}
      <header className="mx-auto flex h-16 max-w-[1280px] items-center justify-between px-5 sm:px-10">
        <div className="flex items-center gap-2.5">
          <AegisBrandMark className="h-7 w-7" />
          <span className="text-[14px] font-semibold tracking-[0.18em] text-[#18191F]">
            AEGIS
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#5F6577]">
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <span className="font-medium text-[#18191F]">Stellar Testnet</span>
            {ledgerInfo && (
              <span className="font-mono text-[11px] tabular-nums text-[#8C92A4]">
                #{ledgerInfo.sequence.toLocaleString()}
              </span>
            )}
          </span>
          {config.contractId && (
            <a
              href={explorerContractUrl(config.contractId, config.explorerBaseUrl)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[#F4F5F8] px-3 py-1.5 font-mono text-[11px] text-[#5F6577] transition hover:bg-[#ECEEF2] hover:text-[#18191F]"
            >
              {shortenAddress(config.contractId, 6, 5)}
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
        </div>
      </header>

      {/* Centered Mercury Onboarding */}
      <main className="mx-auto max-w-[920px] px-5 pt-6 pb-20 sm:px-8 sm:pt-12">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: EASE }}
        >
          <p className="text-[11px] font-medium tracking-[0.12em] text-[#8C92A4] uppercase">
            Aegis · Soroban Policy Vaults
          </p>
          <h1 className="mt-2 text-[28px] font-normal tracking-[-0.03em] text-[#18191F] sm:text-[38px] sm:leading-[1.12]">
            Launch your agent treasury
          </h1>
          <p className="mt-2.5 max-w-[600px] text-[14px] leading-relaxed text-[#5F6577] sm:text-[15px]">
            Isolate XLM in a Soroban smart vault with delegated spend caps, an instant kill switch, and verified HTTP 402 rails.
          </p>
        </motion.div>

        <div className="mt-8 grid grid-cols-1 gap-7 sm:mt-10 lg:grid-cols-12 lg:items-start">
          {/* Left: Numbered Stepper */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.06, ease: EASE }}
            className="lg:col-span-8"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#5466F9] text-xs font-medium text-white shadow-[0_2px_8px_rgba(84,102,249,0.3)]">
                1
              </span>
              <h2 className="text-[15px] font-medium text-[#18191F]">
                Initialize your smart vault on Stellar Testnet
              </h2>
            </div>

            <div className="mercury-card relative mt-4 overflow-hidden">
              {/* Signature Subtle Contour Waves */}
              <svg
                viewBox="0 0 260 120"
                fill="none"
                className="pointer-events-none absolute right-0 bottom-12 h-28 w-64 opacity-70"
                aria-hidden="true"
              >
                <path d="M20 115 C 120 115, 160 75, 260 20" stroke="#EEF0FA" strokeWidth="1.2" />
                <path d="M55 115 C 145 115, 180 82, 260 40" stroke="#EEF0FA" strokeWidth="1.2" />
                <path d="M90 115 C 165 115, 200 90, 260 60" stroke="#EEF0FA" strokeWidth="1.2" />
                <path d="M125 115 C 185 115, 215 98, 260 80" stroke="#EEF0FA" strokeWidth="1.2" />
              </svg>

              {/* Spring-Animated Mode Tabs */}
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[#ECEEF2] px-4 pt-3.5 pb-3 sm:px-5">
                {(
                  [
                    { id: "sandbox", label: "1-Click Sandbox" },
                    { id: "freighter", label: "Freighter Wallet" },
                    { id: "readonly", label: "Inspect Vault" },
                  ] as const
                ).map((tab) => {
                  const active = walletMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onSelectMode(tab.id)}
                      className={cn(
                        "relative z-10 shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                        active ? "text-[#18191F]" : "text-[#8C92A4] hover:text-[#18191F]"
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="onboard-mode-pill"
                          transition={{ type: "spring", stiffness: 460, damping: 34 }}
                          className="absolute inset-0 -z-10 rounded-full bg-[#F2F4F8]"
                        />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative z-10 p-5 sm:p-6">
                <AnimatePresence mode="wait">
                  {walletMode === "sandbox" && (
                    <motion.div
                      key="sandbox"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: EASE }}
                    >
                      <h3 className="text-[15px] font-medium text-[#18191F]">
                        Provision a live Testnet vault in one click
                      </h3>

                      <ul className="mt-3.5 space-y-2.5 text-[13px] text-[#5F6577]">
                        <li className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5466F9]" />
                          <span>
                            Funds ephemeral Owner, Agent &amp; Merchant keys via Friendbot (10.00 XLM deposit)
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5466F9]" />
                          <span>
                            Arms on-chain policy: 2.00 XLM/tx cap, 5.00 XLM/hr rolling window &amp; merchant whitelist
                          </span>
                        </li>
                      </ul>

                      <div className="mt-6 flex flex-wrap items-center gap-3">
                        <motion.button
                          type="button"
                          whileHover={{ y: -1 }}
                          whileTap={{ scale: 0.98 }}
                          disabled={isInitializing || !config.contractId}
                          onClick={onLaunchSandbox}
                          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#5466F9] px-6 text-[13px] font-medium text-white shadow-[0_2px_10px_rgba(84,102,249,0.28)] transition hover:bg-[#4556E8] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                        >
                          {isInitializing ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Provisioning on Testnet…</span>
                            </>
                          ) : (
                            <span>Launch Testnet Sandbox</span>
                          )}
                        </motion.button>

                        <button
                          type="button"
                          onClick={() => onSelectMode("readonly")}
                          className="mx-auto text-xs font-medium text-[#5F6577] transition hover:text-[#18191F] sm:mx-0"
                        >
                          or inspect Vault #{config.demoVaultId ?? "1"}
                        </button>
                      </div>

                      {/* Animated Live Provisioning Trace */}
                      <AnimatePresence>
                        {initSteps.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.3, ease: EASE }}
                            className="mt-5 overflow-hidden border-t border-[#ECEEF2] pt-4"
                          >
                            {/* Smooth Progress Bar */}
                            <div className="mb-4 h-1 w-full overflow-hidden rounded-full bg-[#EEF0F6]">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.max(progressPct, 8)}%` }}
                                transition={{ duration: 0.4, ease: EASE }}
                                className="h-full rounded-full bg-[#5466F9]"
                              />
                            </div>

                            <div className="space-y-2.5">
                              {initSteps.map((step) => (
                                <motion.div
                                  key={step.id}
                                  initial={{ opacity: 0, x: -4 }}
                                  animate={{ opacity: 1, x: 0 }}
                                  transition={{ duration: 0.2 }}
                                  className="flex items-start justify-between gap-3 text-xs"
                                >
                                  <div className="flex items-start gap-2.5">
                                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                                      {step.status === "done" && (
                                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                                      )}
                                      {step.status === "active" && (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5466F9]" />
                                      )}
                                      {step.status === "pending" && (
                                        <span className="h-1.5 w-1.5 rounded-full bg-[#D0D5E0]" />
                                      )}
                                      {step.status === "error" && (
                                        <X className="h-3.5 w-3.5 text-red-600" />
                                      )}
                                    </span>
                                    <div>
                                      <div
                                        className={cn(
                                          "font-medium",
                                          step.status === "pending"
                                            ? "text-[#8C92A4]"
                                            : step.status === "error"
                                              ? "text-red-600"
                                              : "text-[#18191F]"
                                        )}
                                      >
                                        {step.label}
                                      </div>
                                      {step.detail && (
                                        <div className="mt-0.5 font-mono text-[11px] text-[#8C92A4]">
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
                                      className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-[#5466F9] hover:underline"
                                    >
                                      {shortenAddress(step.txHash, 4, 4)}
                                      <ArrowUpRight className="h-3 w-3" />
                                    </a>
                                  )}
                                </motion.div>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {initError && (
                        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 font-mono text-xs text-red-700">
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
                      transition={{ duration: 0.22, ease: EASE }}
                    >
                      <h3 className="text-[15px] font-medium text-[#18191F]">
                        Connect Freighter on Stellar Testnet
                      </h3>
                      <p className="mt-2 text-[13px] leading-relaxed text-[#5F6577]">
                        Sign owner actions directly with your Freighter browser wallet while delegating HTTP 402 execution to an ephemeral agent session key.
                      </p>
                      <motion.button
                        type="button"
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.98 }}
                        disabled={isInitializing || !config.contractId}
                        onClick={onConnectFreighter}
                        className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#5466F9] px-6 text-[13px] font-medium text-white shadow-[0_2px_10px_rgba(84,102,249,0.28)] transition hover:bg-[#4556E8] disabled:opacity-45 sm:w-auto"
                      >
                        {isInitializing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <span>Connect Freighter</span>
                        )}
                      </motion.button>
                      {initError && (
                        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 font-mono text-xs text-red-700">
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
                      transition={{ duration: 0.22, ease: EASE }}
                      className="space-y-3.5"
                    >
                      <h3 className="text-[15px] font-medium text-[#18191F]">
                        Inspect an existing on-chain vault
                      </h3>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#5F6577]">
                          Contract ID
                        </label>
                        <input
                          value={attachContractId}
                          onChange={(e) => setAttachContractId(e.target.value)}
                          placeholder="C..."
                          className="h-10 w-full rounded-xl border border-[#DFE3EB] bg-white px-3 font-mono text-xs text-[#18191F] focus:border-[#5466F9] focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[#5F6577]">
                            Vault ID
                          </label>
                          <input
                            value={attachVaultId}
                            onChange={(e) => setAttachVaultId(e.target.value)}
                            placeholder="1"
                            className="h-10 w-full rounded-xl border border-[#DFE3EB] bg-white px-3 font-mono text-xs text-[#18191F] focus:border-[#5466F9] focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-[#5F6577]">
                            Agent address <span className="text-[#8C92A4]">(optional)</span>
                          </label>
                          <input
                            value={attachAgent}
                            onChange={(e) => setAttachAgent(e.target.value)}
                            placeholder="G..."
                            className="h-10 w-full rounded-xl border border-[#DFE3EB] bg-white px-3 font-mono text-xs text-[#18191F] focus:border-[#5466F9] focus:outline-none"
                          />
                        </div>
                      </div>
                      <motion.button
                        type="submit"
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.98 }}
                        disabled={isInitializing}
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#5466F9] px-6 text-[13px] font-medium text-white shadow-[0_2px_10px_rgba(84,102,249,0.28)] transition hover:bg-[#4556E8] disabled:opacity-45 sm:w-auto"
                      >
                        {isInitializing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <span>Open Vault</span>
                        )}
                      </motion.button>
                      {initError && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 font-mono text-xs text-red-700">
                          {initError}
                        </div>
                      )}
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>

              <div className="border-t border-[#ECEEF2] bg-[#F7F8FA] px-5 py-3.5 text-xs text-[#5F6577] sm:px-6">
                Ephemeral sandbox keys stay strictly in browser memory and are never transmitted to any server.
              </div>
            </div>

            {/* Upcoming Steps */}
            <div className="mt-4 divide-y divide-[#ECEEF2]">
              {[
                { num: 2, label: "Configure spend limits, rolling window & recipient whitelist" },
                { num: 3, label: "Execute autonomous HTTP 402 micropayments verified on RPC" },
                { num: 4, label: "Simulate prompt-injection attacks & verify Soroban rejections" },
              ].map((item) => (
                <div key={item.num} className="flex items-center gap-3 py-4 text-[13px] text-[#8C92A4] sm:text-sm">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#E2E5EE] text-xs font-medium text-[#8C92A4]">
                    {item.num}
                  </span>
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </motion.div>

          {/* Right: Live Network Deployment Timeline */}
          <motion.aside
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.12, ease: EASE }}
            className="mercury-card p-5 lg:col-span-4"
          >
            <h3 className="text-[13px] font-medium text-[#18191F]">
              Live network deployment
            </h3>

            <div className="mt-4 ml-1.5 space-y-5 border-l border-[#E2E6F3] pl-4">
              <div className="relative">
                <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-[#5466F9]" />
                <div className="text-xs font-medium text-[#18191F]">Soroban contract</div>
                {config.contractId ? (
                  <a
                    href={explorerContractUrl(config.contractId, config.explorerBaseUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-[#5466F9] hover:underline"
                  >
                    {shortenAddress(config.contractId, 6, 5)}
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                ) : (
                  <div className="mt-0.5 text-xs text-[#8C92A4]">Unconfigured</div>
                )}
              </div>

              <div className="relative">
                <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-[#5466F9]" />
                <div className="text-xs font-medium text-[#18191F]">Native XLM SAC</div>
                <div className="mt-0.5 font-mono text-[11px] text-[#8C92A4]">
                  {shortenAddress(config.nativeXlmSac, 6, 5)}
                </div>
              </div>

              <div className="relative">
                <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-[#C7CDD9]" />
                <div className="text-xs font-medium text-[#5F6577]">HTTP 402 verifier</div>
                <div className="mt-0.5 text-xs text-[#8C92A4]">
                  3 live Testnet RPC endpoints
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-[#ECEEF2] pt-4">
              <div className="text-xs font-medium text-[#18191F]">Zero mocked flows</div>
              <p className="mt-1 text-xs leading-relaxed text-[#5F6577]">
                Every deposit, policy update, x402 payment, and rejection runs directly against Stellar Testnet.
              </p>
            </div>
          </motion.aside>
        </div>
      </main>
    </div>
  );
}
