"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import {
  explorerAccountUrl,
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

  const counterparties = [
    { label: "Owner", addr: vault.owner },
    { label: "Agent", addr: policy?.agent ?? null },
    { label: "Merchant", addr: merchantAddress },
  ].filter((row): row is { label: string; addr: string } => Boolean(row.addr));

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111113] divide-y divide-white/[0.06]">
      {/* Liquidity Transfer Section */}
      {!isReadOnly && (
        <section className="p-5 sm:p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium text-white">Vault liquidity</h2>
            {vault.frozen && (
              <span className="text-xs text-amber-400">
                Emergency withdraw active
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <input
                type="number"
                min="0.1"
                step="0.5"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                aria-label="Transfer amount in XLM"
                className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#09090B] pr-12 pl-3.5 font-mono text-sm tabular-nums text-white focus:border-white/25 focus:outline-none"
              />
              <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-mono text-xs text-[#71717A]">
                XLM
              </span>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.985 }}
              disabled={busyAction !== null}
              onClick={() => onDeposit(xlmToStroops(transferAmount))}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:opacity-40"
            >
              {busyAction === "deposit" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Deposit
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.985 }}
              disabled={busyAction !== null}
              onClick={() => onWithdraw(xlmToStroops(transferAmount))}
              className={cn(
                "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-4 text-xs font-medium transition disabled:opacity-40",
                vault.frozen
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15"
                  : "border-white/[0.1] bg-transparent text-[#FAFAFA] hover:border-white/[0.2] hover:bg-white/[0.04]"
              )}
            >
              {busyAction === "withdraw" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {vault.frozen ? "Emergency withdraw" : "Withdraw"}
            </motion.button>
          </div>
        </section>
      )}

      {/* Counterparties */}
      <section className="p-5 sm:p-6">
        <h2 className="mb-3 text-sm font-medium text-white">Accounts</h2>
        <div className="divide-y divide-white/[0.05]">
          {counterparties.map(({ label, addr }) => (
            <div
              key={label}
              className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0 text-xs"
            >
              <span className="text-[#71717A]">{label}</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[#E4E4E7]">
                  {shortenAddress(addr, 6, 5)}
                </span>
                <button
                  type="button"
                  onClick={() => copyAddr(label, addr)}
                  className="text-[#71717A] transition hover:text-white"
                  title={`Copy ${label} address`}
                >
                  {copiedKey === label ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <a
                  href={explorerAccountUrl(addr, explorerBaseUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#71717A] transition hover:text-white"
                  title={`Open ${label} on Stellar Expert`}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Policy Guardrails Form */}
      {policy && (
        <section className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-medium text-white">Policy guardrails</h2>
            <span className="font-mono text-[11px] text-[#71717A]">
              update_policy()
            </span>
          </div>

          <form onSubmit={handlePolicySubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs text-[#A1A1AA]">
                  Per-tx cap (XLM)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={perTxXlm}
                  onChange={(e) => setPerTxXlm(e.target.value)}
                  className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs tabular-nums text-white focus:border-white/25 focus:outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-[#A1A1AA]">
                  Window cap (XLM)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={windowCapXlm}
                  onChange={(e) => setWindowCapXlm(e.target.value)}
                  className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs tabular-nums text-white focus:border-white/25 focus:outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-[#A1A1AA]">
                  Window (seconds)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  min="10"
                  value={windowSeconds}
                  onChange={(e) => setWindowSeconds(e.target.value)}
                  className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs tabular-nums text-white focus:border-white/25 focus:outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-[#A1A1AA]">
                  Session TTL (hours)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  min="1"
                  value={ttlHours}
                  onChange={(e) => setTtlHours(e.target.value)}
                  className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs tabular-nums text-white focus:border-white/25 focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            {/* Recipient Whitelist */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs text-[#A1A1AA]">
                  Allowed recipients
                </label>
                <span className="text-[11px] text-[#71717A]">
                  {whitelist.length === 0 ? "Any address" : `${whitelist.length} whitelisted`}
                </span>
              </div>

              <div className="space-y-2">
                {whitelist.map((addr) => (
                  <div
                    key={addr}
                    className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#09090B] px-3 py-2 font-mono text-xs"
                  >
                    <span className="text-[#E4E4E7]">
                      {shortenAddress(addr, 8, 6)}
                      {merchantAddress === addr && (
                        <span className="ml-2 font-sans text-[11px] text-[#71717A]">
                          Merchant
                        </span>
                      )}
                    </span>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => setWhitelist((prev) => prev.filter((a) => a !== addr))}
                        className="text-[#71717A] transition hover:text-red-400"
                        title="Remove recipient"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}

                {!isReadOnly && (
                  <div className="flex gap-2">
                    <input
                      value={newRecipient}
                      onChange={(e) => setNewRecipient(e.target.value)}
                      placeholder="Add G… Stellar address"
                      className="h-9 flex-1 rounded-xl border border-white/[0.08] bg-[#09090B] px-3 font-mono text-xs text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddRecipient}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/[0.1] px-3 text-xs font-medium text-[#FAFAFA] transition hover:border-white/[0.2] hover:bg-white/[0.04]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                    {merchantAddress && !whitelist.includes(merchantAddress) && (
                      <button
                        type="button"
                        onClick={() => setWhitelist((prev) => [...prev, merchantAddress])}
                        className="h-9 rounded-xl border border-white/[0.1] px-2.5 text-xs text-[#A1A1AA] transition hover:text-white"
                      >
                        + Merchant
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!isReadOnly && (
              <div className="flex items-center gap-2.5 pt-1">
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.99 }}
                  disabled={busyAction !== null}
                  className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-medium text-[#09090B] transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  {busyAction === "policy" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {policy.revoked ? "Apply policy & re-enable" : "Apply policy"}
                </motion.button>

                <button
                  type="button"
                  disabled={busyAction !== null || policy.revoked}
                  onClick={onRevokeAgent}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] px-3.5 text-xs font-medium text-[#A1A1AA] transition hover:border-red-500/40 hover:bg-red-500/[0.08] hover:text-red-300 disabled:opacity-40"
                  title="Revoke delegated agent key on-chain"
                >
                  {busyAction === "revoke" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {policy.revoked ? "Revoked" : "Revoke"}
                </button>
              </div>
            )}
          </form>
        </section>
      )}
    </div>
  );
}
