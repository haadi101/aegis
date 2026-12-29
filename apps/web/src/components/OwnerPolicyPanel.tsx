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
    { label: "Owner Treasury", addr: vault.owner },
    { label: "Delegated Agent", addr: policy?.agent ?? null },
    { label: "Merchant Recipient", addr: merchantAddress },
  ].filter((row): row is { label: string; addr: string } => Boolean(row.addr));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
      {/* Left: Policy Guardrails Form */}
      <div className="mercury-card p-6 lg:col-span-7">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-medium text-[#18191F]">
              Agent spend controls
            </h2>
            <p className="mt-0.5 text-xs text-[#8C92A4]">
              Enforced on-chain by Soroban contract <code className="font-mono">update_policy()</code>
            </p>
          </div>
          {policy?.revoked && (
            <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-600">
              Revoked
            </span>
          )}
        </div>

        {policy ? (
          <form onSubmit={handlePolicySubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#5F6577]">
                  Per-transaction cap (XLM)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={perTxXlm}
                  onChange={(e) => setPerTxXlm(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE3EB] bg-white px-3 font-mono text-sm tabular-nums text-[#18191F] focus:border-[#5466F9] focus:outline-none disabled:bg-[#F7F8FA] disabled:text-[#8C92A4]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#5F6577]">
                  Rolling window cap (XLM)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={windowCapXlm}
                  onChange={(e) => setWindowCapXlm(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE3EB] bg-white px-3 font-mono text-sm tabular-nums text-[#18191F] focus:border-[#5466F9] focus:outline-none disabled:bg-[#F7F8FA] disabled:text-[#8C92A4]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#5F6577]">
                  Window duration (seconds)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  min="10"
                  value={windowSeconds}
                  onChange={(e) => setWindowSeconds(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE3EB] bg-white px-3 font-mono text-sm tabular-nums text-[#18191F] focus:border-[#5466F9] focus:outline-none disabled:bg-[#F7F8FA] disabled:text-[#8C92A4]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#5F6577]">
                  Session expiry (hours)
                </label>
                <input
                  disabled={isReadOnly}
                  type="number"
                  min="1"
                  value={ttlHours}
                  onChange={(e) => setTtlHours(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE3EB] bg-white px-3 font-mono text-sm tabular-nums text-[#18191F] focus:border-[#5466F9] focus:outline-none disabled:bg-[#F7F8FA] disabled:text-[#8C92A4]"
                />
              </div>
            </div>

            {/* Recipient Whitelist */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-[#5F6577]">
                  Allowed recipients
                </label>
                <span className="text-xs text-[#8C92A4]">
                  {whitelist.length === 0 ? "Any address" : `${whitelist.length} whitelisted`}
                </span>
              </div>

              <div className="space-y-2">
                {whitelist.map((addr) => (
                  <div
                    key={addr}
                    className="flex items-center justify-between rounded-lg border border-[#ECEEF2] bg-[#FBFBFC] px-3 py-2 font-mono text-xs text-[#18191F]"
                  >
                    <span>
                      {shortenAddress(addr, 8, 6)}
                      {merchantAddress === addr && (
                        <span className="ml-2 font-sans text-[11px] text-[#8C92A4]">
                          Merchant
                        </span>
                      )}
                    </span>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => setWhitelist((prev) => prev.filter((a) => a !== addr))}
                        className="text-[#8C92A4] transition hover:text-red-600"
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
                      className="h-9 flex-1 rounded-lg border border-[#DFE3EB] bg-white px-3 font-mono text-xs text-[#18191F] placeholder:text-[#A0A6B8] focus:border-[#5466F9] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddRecipient}
                      className="inline-flex h-9 items-center gap-1 rounded-full bg-[#F2F3F7] px-3.5 text-xs font-medium text-[#18191F] transition hover:bg-[#E7E9F0]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                    {merchantAddress && !whitelist.includes(merchantAddress) && (
                      <button
                        type="button"
                        onClick={() => setWhitelist((prev) => [...prev, merchantAddress])}
                        className="h-9 rounded-full bg-[#F2F3F7] px-3 text-xs font-medium text-[#5466F9] transition hover:bg-[#E7E9F0]"
                      >
                        + Merchant
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!isReadOnly && (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.985 }}
                  disabled={busyAction !== null}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#5466F9] px-5 text-xs font-medium text-white transition hover:bg-[#4556E8] disabled:opacity-45"
                >
                  {busyAction === "policy" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {policy.revoked ? "Apply policy & re-enable agent" : "Save on-chain policy"}
                </motion.button>

                <button
                  type="button"
                  disabled={busyAction !== null || policy.revoked}
                  onClick={onRevokeAgent}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-[#F2F3F7] px-4 text-xs font-medium text-[#5F6577] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                >
                  {busyAction === "revoke" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {policy.revoked ? "Agent revoked" : "Revoke agent"}
                </button>
              </div>
            )}
          </form>
        ) : (
          <p className="text-xs text-[#8C92A4]">No agent policy attached to this vault view.</p>
        )}
      </div>

      {/* Right: Liquidity & Connected Accounts */}
      <div className="space-y-5 lg:col-span-5">
        {!isReadOnly && (
          <div className="mercury-card p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#18191F]">
                Move funds
              </h2>
              {vault.frozen && (
                <span className="text-xs font-medium text-amber-600">
                  Emergency withdraw unlocked
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type="number"
                min="0.1"
                step="0.5"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                aria-label="Amount in XLM"
                className="h-10 w-full rounded-lg border border-[#DFE3EB] bg-white pr-12 pl-3 font-mono text-sm tabular-nums text-[#18191F] focus:border-[#5466F9] focus:outline-none"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-xs text-[#8C92A4]">
                XLM
              </span>
            </div>
            <div className="mt-3 flex gap-2.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.985 }}
                disabled={busyAction !== null}
                onClick={() => onDeposit(xlmToStroops(transferAmount))}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#5466F9] px-4 text-xs font-medium text-white transition hover:bg-[#4556E8] disabled:opacity-45"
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
                  "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium transition disabled:opacity-45",
                  vault.frozen
                    ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                    : "bg-[#F2F3F7] text-[#18191F] hover:bg-[#E7E9F0]"
                )}
              >
                {busyAction === "withdraw" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {vault.frozen ? "Emergency withdraw" : "Withdraw"}
              </motion.button>
            </div>
          </div>
        )}

        <div className="mercury-card p-6">
          <h2 className="mb-3 text-[15px] font-medium text-[#18191F]">
            Connected accounts
          </h2>
          <div className="divide-y divide-[#ECEEF2]">
            {counterparties.map(({ label, addr }) => (
              <div
                key={label}
                className="flex items-center justify-between py-3 first:pt-0 last:pb-0 text-xs"
              >
                <span className="text-[#5F6577]">{label}</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[#18191F]">
                    {shortenAddress(addr, 6, 5)}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyAddr(label, addr)}
                    className="text-[#8C92A4] transition hover:text-[#18191F]"
                    title={`Copy ${label} address`}
                  >
                    {copiedKey === label ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <a
                    href={explorerAccountUrl(addr, explorerBaseUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#8C92A4] transition hover:text-[#5466F9]"
                    title={`View ${label} on Stellar Expert`}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
