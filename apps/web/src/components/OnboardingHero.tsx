"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  FlaskConical,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Wallet,
  XCircle,
  Zap,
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
    <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 lg:py-14">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Crisp Institutional Pitch */}
        <div className="lg:col-span-7">
          <div className="mb-5 inline-flex items-center gap-2 rounded border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] font-medium tracking-wider text-emerald-300 uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Stellar Hacks: Full Orbit · Live On Testnet
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-[#E8EEF8] sm:text-5xl sm:leading-[1.08]">
            Policy-Enforced Vaults for{" "}
            <span className="bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-300 bg-clip-text text-transparent">
              Autonomous AI Agents.
            </span>
          </h1>

          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#8B9BB4] sm:text-lg">
            Never hand an LLM your treasury key. Aegis isolates funds inside a{" "}
            <span className="text-[#E8EEF8]">Soroban smart vault</span>, issues a
            delegated session key with hard on-chain spend caps, whitelist, TTL &amp;
            kill switch, and settles real{" "}
            <span className="font-mono text-cyan-300">HTTP 402 (x402)</span>{" "}
            micropayments verified directly on RPC.
          </p>

          {/* 3-Second Pillar Cards */}
          <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="panel-surface rounded-md p-3.5">
              <div className="mb-2 flex items-center gap-2 text-emerald-400">
                <KeyRound className="h-4 w-4" />
                <span className="font-mono text-[11px] font-semibold tracking-wider uppercase">
                  Delegated Auth
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#8B9BB4]">
                Agent signs only <code className="font-mono text-[#E8EEF8]">agent_pay</code>. Owner key never leaves your browser or wallet.
              </p>
            </div>
            <div className="panel-surface rounded-md p-3.5">
              <div className="mb-2 flex items-center gap-2 text-cyan-400">
                <ShieldCheck className="h-4 w-4" />
                <span className="font-mono text-[11px] font-semibold tracking-wider uppercase">
                  On-Chain Firewall
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#8B9BB4]">
                Per-tx cap, rolling window, recipient whitelist, anti-replay hash &amp; instant kill switch.
              </p>
            </div>
            <div className="panel-surface rounded-md p-3.5">
              <div className="mb-2 flex items-center gap-2 text-amber-400">
                <Zap className="h-4 w-4" />
                <span className="font-mono text-[11px] font-semibold tracking-wider uppercase">
                  Live x402 Rails
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#8B9BB4]">
                Pay-per-request API returns 402 challenge → Soroban settlement → server RPC receipt proof.
              </p>
            </div>
          </div>

          {/* Primary Contract Metadata Strip */}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#1B2537] pt-4 font-mono text-[11px] text-[#8B9BB4]">
            <div className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-emerald-400" />
              <span>ZERO MOCKED CORE FLOWS</span>
            </div>
            {config.contractId && (
              <a
                href={explorerContractUrl(config.contractId, config.explorerBaseUrl)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 text-cyan-300 hover:underline"
              >
                <span>Contract: {shortenAddress(config.contractId, 7, 6)}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <span>SAC: {shortenAddress(config.nativeXlmSac, 5, 5)}</span>
          </div>
        </div>

        {/* Right: Mode Action Console */}
        <div className="lg:col-span-5">
          <div className="panel-surface overflow-hidden rounded-lg shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            {/* Tabs */}
            <div className="grid grid-cols-3 border-b border-[#1B2537] bg-[#080C14] font-mono text-[11px]">
              <button
                type="button"
                onClick={() => onSelectMode("sandbox")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-3 transition",
                  walletMode === "sandbox"
                    ? "border-b-2 border-emerald-400 bg-emerald-500/8 font-semibold text-emerald-300"
                    : "text-[#8B9BB4] hover:text-[#E8EEF8]"
                )}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Sandbox
              </button>
              <button
                type="button"
                onClick={() => onSelectMode("freighter")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-3 transition",
                  walletMode === "freighter"
                    ? "border-b-2 border-cyan-400 bg-cyan-500/8 font-semibold text-cyan-300"
                    : "text-[#8B9BB4] hover:text-[#E8EEF8]"
                )}
              >
                <Wallet className="h-3.5 w-3.5" />
                Freighter
              </button>
              <button
                type="button"
                onClick={() => onSelectMode("readonly")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-3 transition",
                  walletMode === "readonly"
                    ? "border-b-2 border-amber-400 bg-amber-500/8 font-semibold text-amber-300"
                    : "text-[#8B9BB4] hover:text-[#E8EEF8]"
                )}
              >
                <Eye className="h-3.5 w-3.5" />
                Inspect
              </button>
            </div>

            <div className="p-5">
              {walletMode === "sandbox" && (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-[#E8EEF8]">
                      1-Click Testnet Sandbox
                    </h2>
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      RECOMMENDED
                    </span>
                  </div>
                  <p className="mb-4 text-xs leading-relaxed text-[#8B9BB4]">
                    Generates ephemeral <span className="text-[#E8EEF8]">Owner, Agent &amp; Merchant</span> keypairs purely in browser memory, funds them via Friendbot, deploys a real vault with <span className="font-mono text-emerald-300">10 XLM</span>, and arms default guardrails:
                  </p>

                  <div className="mb-4 grid grid-cols-2 gap-2 rounded border border-[#1B2537] bg-[#06090F] p-3 font-mono text-[11px]">
                    <div>
                      <div className="text-[#556580]">PER-TX CAP</div>
                      <div className="font-semibold text-[#E8EEF8]">2.00 XLM</div>
                    </div>
                    <div>
                      <div className="text-[#556580]">WINDOW CAP (1H)</div>
                      <div className="font-semibold text-[#E8EEF8]">5.00 XLM</div>
                    </div>
                    <div>
                      <div className="text-[#556580]">WHITELIST</div>
                      <div className="font-semibold text-cyan-300">[Merchant Only]</div>
                    </div>
                    <div>
                      <div className="text-[#556580]">SESSION TTL</div>
                      <div className="font-semibold text-[#E8EEF8]">24 hours</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isInitializing || !config.contractId}
                    onClick={onLaunchSandbox}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 py-3 text-sm font-bold text-[#04120C] shadow-[0_0_24px_rgba(16,185,129,0.28)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isInitializing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Deploying Live Testnet Vault…
                      </>
                    ) : (
                      <>
                        <FlaskConical className="h-4 w-4" />
                        Launch Live Testnet Sandbox
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  {!config.contractId && (
                    <div className="mt-3 flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Contract ID not configured yet. Wait for <code className="font-mono">deployments/testnet.json</code> or set <code className="font-mono">NEXT_PUBLIC_AEGIS_CONTRACT_ID</code>.
                      </span>
                    </div>
                  )}

                  {/* Step-by-step live deployment progress */}
                  {initSteps.length > 0 && (
                    <div className="mt-4 space-y-2 rounded border border-[#1B2537] bg-[#06090F] p-3">
                      <div className="mb-1 flex items-center justify-between font-mono text-[10px] tracking-wider text-[#556580] uppercase">
                        <span>Live Provisioning Trace</span>
                        <span>Stellar Testnet RPC</span>
                      </div>
                      {initSteps.map((step) => (
                        <div
                          key={step.id}
                          className="flex items-start justify-between gap-2 text-xs"
                        >
                          <div className="flex items-start gap-2">
                            {step.status === "done" && (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            )}
                            {step.status === "active" && (
                              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
                            )}
                            {step.status === "pending" && (
                              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#27344C]" />
                            )}
                            {step.status === "error" && (
                              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                            )}
                            <div>
                              <div
                                className={cn(
                                  "font-medium",
                                  step.status === "done" && "text-[#E8EEF8]",
                                  step.status === "active" && "text-cyan-300",
                                  step.status === "pending" && "text-[#556580]",
                                  step.status === "error" && "text-red-300"
                                )}
                              >
                                {step.label}
                              </div>
                              {step.detail && (
                                <div className="font-mono text-[10px] text-[#556580]">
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
                              className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-cyan-400 hover:underline"
                            >
                              {shortenAddress(step.txHash, 4, 4)}
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {initError && (
                    <div className="mt-3 rounded border border-red-500/40 bg-red-500/10 p-3 font-mono text-[11px] text-red-200">
                      {initError}
                    </div>
                  )}
                </div>
              )}

              {walletMode === "freighter" && (
                <div>
                  <h2 className="mb-2 text-base font-semibold text-[#E8EEF8]">
                    Connect Freighter Wallet
                  </h2>
                  <p className="mb-4 text-xs leading-relaxed text-[#8B9BB4]">
                    Sign owner actions (<code className="font-mono text-[#E8EEF8]">init</code>, <code className="font-mono text-[#E8EEF8]">deposit</code>, <code className="font-mono text-[#E8EEF8]">update_policy</code>, <code className="font-mono text-[#E8EEF8]">set_frozen</code>, <code className="font-mono text-[#E8EEF8]">withdraw</code>) directly with Freighter on Stellar Testnet. An ephemeral delegated agent key is created in-browser for autonomous x402 execution.
                  </p>
                  <button
                    type="button"
                    disabled={isInitializing || !config.contractId}
                    onClick={onConnectFreighter}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-cyan-500 px-4 py-3 text-sm font-bold text-[#04141A] transition hover:bg-cyan-400 disabled:opacity-50"
                  >
                    {isInitializing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Wallet className="h-4 w-4" />
                    )}
                    Connect Freighter (Testnet)
                  </button>
                  {initError && (
                    <div className="mt-3 rounded border border-red-500/40 bg-red-500/10 p-3 font-mono text-[11px] text-red-200">
                      {initError}
                    </div>
                  )}
                </div>
              )}

              {walletMode === "readonly" && (
                <form onSubmit={handleAttachSubmit} className="space-y-3">
                  <div>
                    <h2 className="mb-1 text-base font-semibold text-[#E8EEF8]">
                      Attach Existing Vault (Read-Only)
                    </h2>
                    <p className="text-xs text-[#8B9BB4]">
                      Inspect live on-chain vault balance, freeze state, and agent policy on Stellar Testnet.
                    </p>
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] tracking-wider text-[#8B9BB4] uppercase">
                      Contract ID
                    </label>
                    <input
                      value={attachContractId}
                      onChange={(e) => setAttachContractId(e.target.value)}
                      placeholder="C..."
                      className="w-full rounded border border-[#1B2537] bg-[#06090F] px-3 py-2 font-mono text-xs text-[#E8EEF8] focus:border-amber-400/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] tracking-wider text-[#8B9BB4] uppercase">
                      Vault ID
                    </label>
                    <input
                      value={attachVaultId}
                      onChange={(e) => setAttachVaultId(e.target.value)}
                      placeholder="1"
                      className="w-full rounded border border-[#1B2537] bg-[#06090F] px-3 py-2 font-mono text-xs text-[#E8EEF8] focus:border-amber-400/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] tracking-wider text-[#8B9BB4] uppercase">
                      Agent Address (Optional)
                    </label>
                    <input
                      value={attachAgent}
                      onChange={(e) => setAttachAgent(e.target.value)}
                      placeholder="G... (leave blank to inspect vault only)"
                      className="w-full rounded border border-[#1B2537] bg-[#06090F] px-3 py-2 font-mono text-xs text-[#E8EEF8] focus:border-amber-400/60 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isInitializing}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-amber-500 px-4 py-2.5 text-sm font-bold text-[#140E02] transition hover:bg-amber-400 disabled:opacity-50"
                  >
                    {isInitializing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                    Inspect On-Chain Vault
                  </button>
                  {initError && (
                    <div className="rounded border border-red-500/40 bg-red-500/10 p-3 font-mono text-[11px] text-red-200">
                      {initError}
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>

          <p className="mt-3 text-center font-mono text-[10px] text-[#556580]">
            Ephemeral sandbox keys stay strictly in browser RAM · never sent to any server.
          </p>
        </div>
      </div>
    </div>
  );
}
