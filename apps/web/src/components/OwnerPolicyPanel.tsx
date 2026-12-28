"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  Check,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  Plus,
  Power,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  explorerAccountUrl,
  formatDuration,
  shortenAddress,
  stroopsToXlm,
  xlmToStroops,
} from "@/lib/config";
import type { AgentPolicy, Vault } from "@/lib/aegis";
import { cn } from "@/lib/utils";
import type { WalletMode } from "./types";

interface OwnerPolicyPanelProps {
  vault: Vault;
  policy: AgentPolicy | null;
  merchantAddress: string | null;
  explorerBaseUrl: string;
  walletMode: WalletMode;
  busyAction: string | null;
  onDeposit: (amountStroops: bigint) => void;
  onWithdraw: (amountStroops: bigint) => void;
  onUpdatePolicy: (params: {
    perTxCap: bigint;
    windowCap: bigint;
    windowSeconds: number;
    allowedRecipients: string[];
    expiresAt: number;
  }) => void;
  onToggleFreeze: (freeze: boolean) => void;
  onRevokeAgent: () => void;
}

export function OwnerPolicyPanel({
  vault,
  policy,
  merchantAddress,
  explorerBaseUrl,
  walletMode,
  busyAction,
  onDeposit,
  onWithdraw,
  onUpdatePolicy,
  onToggleFreeze,
  onRevokeAgent,
}: OwnerPolicyPanelProps) {
  const isReadOnly = walletMode === "readonly";

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [transferAmount, setTransferAmount] = useState("2");

  // Policy form state
  const [perTxXlm, setPerTxXlm] = useState("2");
  const [windowCapXlm, setWindowCapXlm] = useState("5");
  const [windowSeconds, setWindowSeconds] = useState("3600");
  const [ttlHours, setTtlHours] = useState("24");
  const [whitelist, setWhitelist] = useState<string[]>([]);
  const [newRecipient, setNewRecipient] = useState("");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  // Sync form fields from on-chain policy when loaded/updated
  useEffect(() => {
    if (!policy) return;
    setPerTxXlm(stroopsToXlm(policy.perTxCap, 4));
    setWindowCapXlm(stroopsToXlm(policy.windowCap, 4));
    setWindowSeconds(String(policy.windowSeconds));
    setWhitelist(policy.allowedRecipients);
    const remainingSec = Math.max(60, policy.expiresAt - Math.floor(Date.now() / 1000));
    setTtlHours(String(Math.max(1, Math.round(remainingSec / 3600))));
  }, [
    policy?.vaultId,
    policy?.perTxCap,
    policy?.windowCap,
    policy?.windowSeconds,
    policy?.expiresAt,
    policy?.allowedRecipients.join(","),
  ]);

  const copyAddr = (label: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(null), 1400);
  };

  // Rolling window calculations
  const windowEnd = policy ? policy.windowStart + policy.windowSeconds : 0;
  const windowExpired = policy ? nowSec >= windowEnd : false;
  const effectiveWindowSpent = policy && !windowExpired ? policy.windowSpent : 0n;
  const windowPct =
    policy && policy.windowCap > 0n
      ? Math.min(100, Number((effectiveWindowSpent * 10000n) / policy.windowCap) / 100)
      : 0;
  const windowRemainingSec = policy ? Math.max(0, windowEnd - nowSec) : 0;
  const sessionExpired = policy ? nowSec > policy.expiresAt : false;
  const sessionRemainingSec = policy ? Math.max(0, policy.expiresAt - nowSec) : 0;

  const statusLabel = vault.frozen
    ? "FROZEN"
    : policy?.revoked
      ? "REVOKED"
      : sessionExpired
        ? "EXPIRED"
        : "ACTIVE";

  const handleAddRecipient = () => {
    const trimmed = newRecipient.trim();
    if (!trimmed.startsWith("G") || whitelist.includes(trimmed)) return;
    setWhitelist((prev) => [...prev, trimmed]);
    setNewRecipient("");
  };

  const handlePolicySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const perTx = xlmToStroops(perTxXlm);
    const winCap = xlmToStroops(windowCapXlm);
    const winSec = Math.max(1, Math.floor(Number(windowSeconds) || 3600));
    const ttlSec = Math.max(60, Math.floor((Number(ttlHours) || 24) * 3600));
    onUpdatePolicy({
      perTxCap: perTx,
      windowCap: winCap,
      windowSeconds: winSec,
      allowedRecipients: whitelist,
      expiresAt: Math.floor(Date.now() / 1000) + ttlSec,
    });
  };

  const renderAddrRow = (label: string, addr: string | null, accent?: string) => {
    if (!addr) return null;
    return (
      <div className="flex items-center justify-between gap-2 rounded border border-[#141D2C] bg-[#06090F] px-2.5 py-1.5 font-mono text-[11px]">
        <span className="text-[10px] tracking-wider text-[#556580] uppercase">{label}</span>
        <div className="flex items-center gap-1.5">
          <span className={cn("text-[#E8EEF8]", accent)}>{shortenAddress(addr, 6, 5)}</span>
          <button
            type="button"
            onClick={() => copyAddr(label, addr)}
            className="text-[#556580] transition hover:text-[#E8EEF8]"
            title={`Copy ${label} address`}
          >
            {copiedKey === label ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </button>
          <a
            href={explorerAccountUrl(addr, explorerBaseUrl)}
            target="_blank"
            rel="noreferrer"
            className="text-[#556580] transition hover:text-cyan-400"
            title={`Open ${label} on Stellar Expert`}
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Vault Overview Card */}
      <section
        className={cn(
          "rounded-lg p-4 transition-colors",
          vault.frozen ? "panel-surface-crimson" : "panel-surface"
        )}
      >
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Shield
                className={cn(
                  "h-4 w-4",
                  vault.frozen ? "text-red-400" : "text-emerald-400"
                )}
              />
              <span className="font-mono text-xs font-semibold tracking-wider text-[#E8EEF8] uppercase">
                Owner Treasury · Vault #{vault.id.toString()}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-[#556580]">
              Token: Native XLM SAC ({shortenAddress(vault.token, 5, 4)})
            </p>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider",
              statusLabel === "ACTIVE" &&
                "border-emerald-500/45 bg-emerald-500/15 text-emerald-300",
              statusLabel === "FROZEN" &&
                "frozen-ring border-red-500/70 bg-red-500/20 text-red-200",
              (statusLabel === "REVOKED" || statusLabel === "EXPIRED") &&
                "border-amber-500/50 bg-amber-500/15 text-amber-200"
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                statusLabel === "ACTIVE" && "bg-emerald-400",
                statusLabel === "FROZEN" && "bg-red-400",
                (statusLabel === "REVOKED" || statusLabel === "EXPIRED") && "bg-amber-400"
              )}
            />
            {statusLabel}
          </span>
        </div>

        {/* Balance Hero */}
        <div className="mb-4 flex items-end justify-between rounded-md border border-[#1B2537] bg-[#06090F] px-3.5 py-3">
          <div>
            <div className="font-mono text-[10px] tracking-wider text-[#556580] uppercase">
              On-Chain Vault Balance
            </div>
            <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-[#E8EEF8] sm:text-3xl">
              {stroopsToXlm(vault.balance, 2)}{" "}
              <span className="text-sm font-medium text-cyan-400">XLM</span>
            </div>
          </div>
          {policy && (
            <div className="text-right font-mono text-[11px]">
              <div className="text-[#556580]">LIFETIME SPENT</div>
              <div className="font-semibold text-emerald-300">
                {stroopsToXlm(policy.totalSpent, 2)} XLM
              </div>
              <div className="text-[10px] text-[#556580]">
                {policy.txCount} verified tx{policy.txCount === 1 ? "" : "s"}
              </div>
            </div>
          )}
        </div>

        {/* Addresses */}
        <div className="space-y-1.5">
          {renderAddrRow("Owner", vault.owner, "text-cyan-300")}
          {policy && renderAddrRow("Agent", policy.agent, "text-emerald-300")}
          {renderAddrRow("Merchant", merchantAddress, "text-amber-300")}
        </div>

        {/* Quick Deposit / Emergency Withdraw */}
        {!isReadOnly && (
          <div className="mt-4 border-t border-[#1B2537] pt-3.5">
            <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-wider text-[#8B9BB4] uppercase">
              <span>Vault Liquidity</span>
              {vault.frozen && (
                <span className="text-amber-300">
                  Withdraw works even while FROZEN
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-full rounded border border-[#1B2537] bg-[#06090F] py-2 pr-12 pl-3 font-mono text-xs text-[#E8EEF8] focus:border-cyan-500/60 focus:outline-none"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[10px] text-[#556580]">
                  XLM
                </span>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => onDeposit(xlmToStroops(transferAmount))}
                className="flex items-center justify-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 font-mono text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-45"
              >
                {busyAction === "deposit" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                )}
                Deposit
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => onWithdraw(xlmToStroops(transferAmount))}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded border px-3 py-2 font-mono text-[11px] font-semibold transition disabled:opacity-45",
                  vault.frozen
                    ? "border-amber-500/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                    : "border-[#27344C] bg-[#101827] text-[#E8EEF8] hover:border-amber-500/45 hover:text-amber-300"
                )}
              >
                {busyAction === "withdraw" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowUpFromLine className="h-3.5 w-3.5" />
                )}
                {vault.frozen ? "Emergency Withdraw" : "Withdraw"}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Rolling Window Burn Bar */}
      {policy && (
        <section className="panel-surface rounded-lg p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame
                className={cn(
                  "h-4 w-4",
                  windowPct >= 85
                    ? "text-red-400"
                    : windowPct >= 60
                      ? "text-amber-400"
                      : "text-cyan-400"
                )}
              />
              <span className="font-mono text-xs font-semibold tracking-wider text-[#E8EEF8] uppercase">
                Rolling Window Burn
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#8B9BB4]">
              {windowExpired
                ? "Window resets next tx"
                : `Resets in ${formatDuration(windowRemainingSec)}`}
            </span>
          </div>

          <div className="mb-2 flex items-baseline justify-between font-mono text-xs">
            <span className="font-semibold text-[#E8EEF8]">
              {stroopsToXlm(effectiveWindowSpent, 2)}{" "}
              <span className="text-[#556580]">
                / {stroopsToXlm(policy.windowCap, 2)} XLM
              </span>
            </span>
            <span
              className={cn(
                "text-[11px] font-semibold",
                windowPct >= 85
                  ? "text-red-400"
                  : windowPct >= 60
                    ? "text-amber-400"
                    : "text-emerald-400"
              )}
            >
              {windowPct.toFixed(1)}% utilized
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#06090F] ring-1 ring-[#1B2537]">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                windowPct >= 85
                  ? "bg-gradient-to-r from-amber-500 to-red-500"
                  : windowPct >= 60
                    ? "bg-gradient-to-r from-cyan-500 to-amber-400"
                    : "bg-gradient-to-r from-emerald-500 to-cyan-400"
              )}
              style={{ width: `${Math.max(windowPct, effectiveWindowSpent > 0n ? 3 : 0)}%` }}
            />
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-[10px]">
            <div className="rounded bg-[#06090F] px-2.5 py-1.5">
              <div className="text-[#556580]">PER-TX CAP</div>
              <div className="font-semibold text-[#E8EEF8]">
                {stroopsToXlm(policy.perTxCap, 2)} XLM
              </div>
            </div>
            <div className="rounded bg-[#06090F] px-2.5 py-1.5">
              <div className="text-[#556580]">WINDOW</div>
              <div className="font-semibold text-[#E8EEF8]">
                {policy.windowSeconds}s
              </div>
            </div>
            <div className="rounded bg-[#06090F] px-2.5 py-1.5">
              <div className="text-[#556580]">SESSION TTL</div>
              <div
                className={cn(
                  "font-semibold",
                  sessionExpired ? "text-red-400" : "text-emerald-300"
                )}
              >
                {sessionExpired ? "EXPIRED" : formatDuration(sessionRemainingSec)}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* KILL SWITCH & REVOKE */}
      {!isReadOnly && (
        <section
          className={cn(
            "rounded-lg p-4",
            vault.frozen ? "panel-surface-crimson" : "panel-surface"
          )}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              {vault.frozen ? (
                <ShieldAlert className="h-4 w-4 text-red-400" />
              ) : (
                <Power className="h-4 w-4 text-red-400" />
              )}
              <span className="font-mono text-xs font-semibold tracking-wider text-[#E8EEF8] uppercase">
                Emergency Kill Switch
              </span>
            </div>
            <span className="font-mono text-[10px] text-[#556580]">
              set_frozen({vault.frozen ? "false" : "true"})
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onToggleFreeze(!vault.frozen)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-md px-4 py-3 font-mono text-xs font-bold tracking-wider uppercase transition disabled:opacity-50 sm:col-span-2",
                vault.frozen
                  ? "border border-emerald-500/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                  : "border border-red-500/70 bg-red-500/18 text-red-200 shadow-[0_0_24px_rgba(239,68,68,0.2)] hover:bg-red-500/30"
              )}
            >
              {busyAction === "freeze" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : vault.frozen ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <ShieldAlert className="h-4 w-4" />
              )}
              {vault.frozen ? "Unfreeze Vault" : "Freeze Vault Now"}
            </button>

            <button
              type="button"
              disabled={busyAction !== null || !policy || policy.revoked}
              onClick={onRevokeAgent}
              className="flex items-center justify-center gap-1.5 rounded-md border border-[#27344C] bg-[#06090F] px-3 py-3 font-mono text-[11px] font-semibold text-red-300 transition hover:border-red-500/50 hover:bg-red-500/10 disabled:opacity-40"
              title="Permanently block agent until owner re-enables via update_policy"
            >
              {busyAction === "revoke" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Ban className="h-3.5 w-3.5" />
              )}
              {policy?.revoked ? "Revoked" : "Revoke Agent"}
            </button>
          </div>
        </section>
      )}

      {/* Editable Policy Form */}
      {policy && (
        <section className="panel-surface rounded-lg p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-mono text-xs font-semibold tracking-wider text-[#E8EEF8] uppercase">
              On-Chain Agent Policy
            </span>
            <span className="font-mono text-[10px] text-cyan-400">
              update_policy()
            </span>
          </div>

          <form onSubmit={handlePolicySubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#8B9BB4] uppercase">
                  Per-Tx Cap (XLM)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={perTxXlm}
                  onChange={(e) => setPerTxXlm(e.target.value)}
                  className="w-full rounded border border-[#1B2537] bg-[#06090F] px-2.5 py-2 font-mono text-xs text-[#E8EEF8] focus:border-cyan-500/60 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#8B9BB4] uppercase">
                  Window Cap (XLM)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={windowCapXlm}
                  onChange={(e) => setWindowCapXlm(e.target.value)}
                  className="w-full rounded border border-[#1B2537] bg-[#06090F] px-2.5 py-2 font-mono text-xs text-[#E8EEF8] focus:border-cyan-500/60 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#8B9BB4] uppercase">
                  Window (seconds)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  min="10"
                  value={windowSeconds}
                  onChange={(e) => setWindowSeconds(e.target.value)}
                  className="w-full rounded border border-[#1B2537] bg-[#06090F] px-2.5 py-2 font-mono text-xs text-[#E8EEF8] focus:border-cyan-500/60 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#8B9BB4] uppercase">
                  Session TTL (hrs)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  min="1"
                  value={ttlHours}
                  onChange={(e) => setTtlHours(e.target.value)}
                  className="w-full rounded border border-[#1B2537] bg-[#06090F] px-2.5 py-2 font-mono text-xs text-[#E8EEF8] focus:border-cyan-500/60 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            {/* Whitelisted Recipients */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-mono text-[10px] text-[#8B9BB4] uppercase">
                  Whitelisted Recipients
                </label>
                <span className="font-mono text-[10px] text-[#556580]">
                  {whitelist.length === 0 ? "Empty = allow any" : `${whitelist.length} allowed`}
                </span>
              </div>
              <div className="space-y-1.5">
                {whitelist.map((addr) => (
                  <div
                    key={addr}
                    className="flex items-center justify-between rounded border border-[#1B2537] bg-[#06090F] px-2.5 py-1.5 font-mono text-[11px]"
                  >
                    <span className="text-emerald-300">
                      {shortenAddress(addr, 8, 6)}
                      {merchantAddress === addr && (
                        <span className="ml-2 text-[9px] text-[#556580]">(MERCHANT)</span>
                      )}
                    </span>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => setWhitelist((prev) => prev.filter((a) => a !== addr))}
                        className="text-[#556580] transition hover:text-red-400"
                        title="Remove recipient"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                {!isReadOnly && (
                  <div className="flex gap-1.5">
                    <input
                      value={newRecipient}
                      onChange={(e) => setNewRecipient(e.target.value)}
                      placeholder="Add G... address"
                      className="flex-1 rounded border border-[#1B2537] bg-[#06090F] px-2.5 py-1.5 font-mono text-[11px] text-[#E8EEF8] focus:border-cyan-500/60 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddRecipient}
                      className="flex items-center gap-1 rounded border border-[#27344C] bg-[#101827] px-2.5 py-1.5 font-mono text-[10px] text-[#E8EEF8] hover:border-cyan-500/50"
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </button>
                    {merchantAddress && !whitelist.includes(merchantAddress) && (
                      <button
                        type="button"
                        onClick={() => setWhitelist((prev) => [...prev, merchantAddress])}
                        className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1.5 font-mono text-[10px] text-emerald-300"
                        title="Re-add Merchant"
                      >
                        <X className="hidden" />
                        +Merchant
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!isReadOnly && (
              <button
                type="submit"
                disabled={busyAction !== null}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-4 py-2.5 font-mono text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
              >
                {busyAction === "policy" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {policy.revoked ? "Apply Policy & Re-Enable Agent" : "Apply On-Chain Policy"}
              </button>
            )}
          </form>
        </section>
      )}
    </div>
  );
}
