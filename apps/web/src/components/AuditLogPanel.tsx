"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { explorerTxUrl, shortenAddress } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { AuditEntry } from "./types";

interface AuditLogPanelProps {
  entries: AuditEntry[];
  explorerBaseUrl: string;
}

const DOT_STYLES: Record<AuditEntry["badge"], string> = {
  VERIFIED: "bg-emerald-500",
  INIT: "bg-white/70",
  DEPOSIT: "bg-emerald-500",
  WITHDRAW: "bg-amber-400",
  POLICY: "bg-white/70",
  "KILL SWITCH": "bg-red-500",
  REVOKED: "bg-red-500",
  UNFROZEN: "bg-emerald-500",
  REJECTED: "bg-red-500",
};

const LABEL_MAP: Record<AuditEntry["badge"], string> = {
  VERIFIED: "Verified",
  INIT: "Initialized",
  DEPOSIT: "Deposit",
  WITHDRAW: "Withdraw",
  POLICY: "Policy",
  "KILL SWITCH": "Kill switch",
  REVOKED: "Revoked",
  UNFROZEN: "Unfrozen",
  REJECTED: "Blocked",
};

export function AuditLogPanel({ entries, explorerBaseUrl }: AuditLogPanelProps) {
  return (
    <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111113]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <h3 className="text-sm font-medium text-white">Activity ledger</h3>
          <span className="font-mono text-xs tabular-nums text-[#71717A]">
            {entries.length}
          </span>
        </div>
        <span className="hidden text-xs text-[#71717A] sm:inline">
          On-chain transactions and Soroban host rejections
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-[#71717A]">
          No vault activity recorded in this session yet.
        </div>
      ) : (
        <div className="clean-scroll max-h-[320px] overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead className="sticky top-0 border-b border-white/[0.06] bg-[#111113] text-[11px] font-medium text-[#71717A]">
              <tr>
                <th className="py-2.5 pr-3 pl-5 font-medium sm:pl-6">Time</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Event</th>
                <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                <th className="py-2.5 pr-5 pl-3 text-right font-medium sm:pr-6">Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              <AnimatePresence initial={false}>
                {entries.map((entry) => (
                  <motion.tr
                    key={entry.id}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className={cn(
                      "transition-colors hover:bg-white/[0.02]",
                      entry.badge === "REJECTED" && "bg-red-500/[0.03]"
                    )}
                  >
                    <td className="whitespace-nowrap py-3 pr-3 pl-5 font-mono text-[11px] tabular-nums text-[#71717A] sm:pl-6">
                      {entry.timestamp}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className="inline-flex items-center gap-2 text-xs text-[#E4E4E7]">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            DOT_STYLES[entry.badge]
                          )}
                        />
                        <span
                          className={cn(
                            entry.badge === "REJECTED" && "text-red-300"
                          )}
                        >
                          {LABEL_MAP[entry.badge]}
                          {entry.badge === "REJECTED" &&
                          entry.errorCode !== undefined &&
                          entry.errorCode !== null
                            ? ` #${entry.errorCode}`
                            : ""}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-white">{entry.action}</div>
                      <div className="mt-0.5 max-w-[440px] truncate font-mono text-[11px] text-[#71717A]">
                        {entry.detail}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-white">
                      {entry.amountXlm ?? "—"}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-5 pl-3 text-right font-mono text-[11px] sm:pr-6">
                      {entry.txHash ? (
                        <a
                          href={explorerTxUrl(entry.txHash, explorerBaseUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#A1A1AA] transition hover:text-white"
                        >
                          {shortenAddress(entry.txHash, 5, 4)}
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-[#52525B]">RPC Simulation</span>
                      )}
                    </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
