"use client";

import React from "react";
import {
  Activity,
  ExternalLink,
  Eye,
  FlaskConical,
  RefreshCw,
  Wallet,
} from "lucide-react";
import {
  explorerContractUrl,
  shortenAddress,
  type PublicAppConfig,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { WalletMode } from "./types";

interface TopStatusBarProps {
  config: PublicAppConfig;
  ledgerInfo: { sequence: number; protocolVersion: number } | null;
  walletMode: WalletMode;
  hasSession: boolean;
  isFrozen: boolean;
  isBusy: boolean;
  freighterAddress: string | null;
  onSelectMode: (mode: WalletMode) => void;
  onRefreshState: () => void;
  onResetToOnboarding: () => void;
}

export function AegisShieldMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.5L27 7V15.5C27 22.4 22.2 27.6 16 29.8C9.8 27.6 5 22.4 5 15.5V7L16 2.5Z"
        fill="rgba(6,182,212,0.12)"
        stroke="#06B6D4"
        strokeWidth="1.75"
      />
      <path
        d="M16 7.5L22.5 10.2V15.2C22.5 19.3 19.7 22.6 16 24.1C12.3 22.6 9.5 19.3 9.5 15.2V10.2L16 7.5Z"
        fill="rgba(16,185,129,0.16)"
        stroke="#10B981"
        strokeWidth="1.35"
      />
      <path
        d="M13 16.2L15.1 18.3L19.4 13.6"
        stroke="#E8EEF8"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function TopStatusBar({
  config,
  ledgerInfo,
  walletMode,
  hasSession,
  isFrozen,
  isBusy,
  freighterAddress,
  onSelectMode,
  onRefreshState,
  onResetToOnboarding,
}: TopStatusBarProps) {
  const contractUrl = config.contractId
    ? explorerContractUrl(config.contractId, config.explorerBaseUrl)
    : null;

  return (
    <header className="sticky top-0 z-40 border-b border-[#1B2537] bg-[#06090F]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <button
          type="button"
          onClick={onResetToOnboarding}
          className="group flex items-center gap-3 text-left focus:outline-none"
          title="Return to Vault Onboarding"
        >
          <AegisShieldMark className="h-8 w-8 shrink-0 transition-transform group-hover:scale-105" />
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold tracking-[0.14em] text-[#E8EEF8]">
                AEGIS
              </span>
              <span className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-cyan-300">
                x402 v1
              </span>
            </div>
            <p className="font-mono text-[10px] tracking-[0.08em] text-[#556580] uppercase">
              Soroban Policy Vault Terminal
            </p>
          </div>
        </button>

        {/* Live Telemetry Badges */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Network + Ledger */}
          <div className="flex items-center gap-2 rounded border border-[#1B2537] bg-[#0C121D] px-2.5 py-1.5 font-mono text-[11px]">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                isFrozen
                  ? "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)]"
                  : "bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.75)]"
              )}
            />
            <span className="font-semibold text-[#E8EEF8]">TESTNET</span>
            <span className="text-[#27344C]">|</span>
            <Activity className="h-3 w-3 text-cyan-400" />
            <span className="text-[#8B9BB4]">
              {ledgerInfo
                ? `#${ledgerInfo.sequence.toLocaleString()} · P${ledgerInfo.protocolVersion}`
                : "SYNCING…"}
            </span>
          </div>

          {/* Contract ID link */}
          {config.contractId ? (
            <a
              href={contractUrl ?? "#"}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded border border-cyan-500/30 bg-cyan-500/8 px-2.5 py-1.5 font-mono text-[11px] text-cyan-300 transition hover:border-cyan-400/60 hover:bg-cyan-500/15"
              title={`Open Aegis Contract ${config.contractId} on Stellar Expert`}
            >
              <span className="text-[#8B9BB4]">CONTRACT:</span>
              <span className="font-semibold">
                {shortenAddress(config.contractId, 5, 5)}
              </span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
          ) : (
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[11px] text-amber-300">
              CONTRACT UNSET
            </span>
          )}

          {/* Wallet Mode Switcher */}
          <div className="flex items-center rounded border border-[#1B2537] bg-[#0C121D] p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => onSelectMode("sandbox")}
              className={cn(
                "flex items-center gap-1.5 rounded px-2.5 py-1 transition",
                walletMode === "sandbox"
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "text-[#8B9BB4] hover:text-[#E8EEF8]"
              )}
            >
              <FlaskConical className="h-3 w-3" />
              <span className="hidden sm:inline">Sandbox</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectMode("freighter")}
              className={cn(
                "flex items-center gap-1.5 rounded px-2.5 py-1 transition",
                walletMode === "freighter"
                  ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40"
                  : "text-[#8B9BB4] hover:text-[#E8EEF8]"
              )}
            >
              <Wallet className="h-3 w-3" />
              <span className="hidden sm:inline">
                {freighterAddress ? shortenAddress(freighterAddress, 4, 3) : "Freighter"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectMode("readonly")}
              className={cn(
                "flex items-center gap-1.5 rounded px-2.5 py-1 transition",
                walletMode === "readonly"
                  ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                  : "text-[#8B9BB4] hover:text-[#E8EEF8]"
              )}
            >
              <Eye className="h-3 w-3" />
              <span className="hidden sm:inline">Inspect</span>
            </button>
          </div>

          {hasSession && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onRefreshState}
              className="flex h-8 w-8 items-center justify-center rounded border border-[#1B2537] bg-[#0C121D] text-[#8B9BB4] transition hover:border-cyan-500/40 hover:text-cyan-300 disabled:opacity-40"
              title="Refresh vault & policy from Soroban RPC"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isBusy && "animate-spin")} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
