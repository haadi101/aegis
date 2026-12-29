"use client";

import React from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, RefreshCw } from "lucide-react";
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

export function AegisMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 2.25L20 5.6V11.8C20 16.95 16.55 20.85 12 22.25C7.45 20.85 4 16.95 4 11.8V5.6L12 2.25Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M9.25 12.1L11.15 14L15 9.85"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const MODES: Array<{ id: WalletMode; label: string }> = [
  { id: "sandbox", label: "Sandbox" },
  { id: "freighter", label: "Freighter" },
  { id: "readonly", label: "Inspect" },
];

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
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#09090B]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-6">
        {/* Brand */}
        <button
          type="button"
          onClick={onResetToOnboarding}
          className="group flex items-center gap-2.5 text-left focus:outline-none"
          title="Return to overview"
        >
          <AegisMark className="h-5 w-5 text-white transition-opacity group-hover:opacity-80" />
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-white">
            Aegis
          </span>
        </button>

        {/* Right Controls & Telemetry */}
        <div className="flex items-center gap-3 sm:gap-4">
          {/* Quiet Live Network Indicator */}
          <div className="hidden items-center gap-2 text-xs text-[#A1A1AA] md:flex">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                isFrozen ? "bg-red-500" : "bg-emerald-500"
              )}
            />
            <span className="font-medium text-[#FAFAFA]">Testnet</span>
            <span className="text-white/20">/</span>
            <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
              {ledgerInfo
                ? `#${ledgerInfo.sequence.toLocaleString()} · P${ledgerInfo.protocolVersion}`
                : "Syncing…"}
            </span>
          </div>

          {/* Contract Link */}
          {config.contractId && (
            <a
              href={contractUrl ?? "#"}
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 font-mono text-[11px] text-[#A1A1AA] transition hover:border-white/[0.16] hover:text-white lg:inline-flex"
              title={`View contract ${config.contractId} on Stellar Expert`}
            >
              <span>{shortenAddress(config.contractId, 6, 4)}</span>
              <ArrowUpRight className="h-3 w-3 text-[#71717A]" />
            </a>
          )}

          {/* Segmented Mode Switcher */}
          <div className="relative flex items-center rounded-lg border border-white/[0.08] bg-[#111113] p-0.5 text-xs">
            {MODES.map((m) => {
              const active = walletMode === m.id;
              const label =
                m.id === "freighter" && freighterAddress
                  ? shortenAddress(freighterAddress, 4, 3)
                  : m.label;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMode(m.id)}
                  className={cn(
                    "relative z-10 rounded-md px-2.5 py-1 font-medium transition-colors",
                    active ? "text-white" : "text-[#71717A] hover:text-[#A1A1AA]"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="topbar-mode-pill"
                      transition={{ type: "spring", stiffness: 460, damping: 36 }}
                      className="absolute inset-0 -z-10 rounded-md bg-white/[0.1]"
                    />
                  )}
                  {label}
                </button>
              );
            })}
          </div>

          {hasSession && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onRefreshState}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#111113] text-[#A1A1AA] transition hover:border-white/[0.16] hover:text-white disabled:opacity-40"
              title="Sync on-chain state"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isBusy && "animate-spin")} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
