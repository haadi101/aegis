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
  INIT: "bg-[#5466F9]",
  DEPOSIT: "bg-emerald-500",
  WITHDRAW: "bg-amber-500",
  POLICY: "bg-[#5466F9]",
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
  "KILL SWITCH": "Frozen",
  REVOKED: "Revoked",
  UNFROZEN: "Unfrozen",
  REJECTED: "Blocked",
};

export function AuditLogPanel({ entries, explorerBaseUrl }: AuditLogPanelProps) {
  return (
    <section className="mercury-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          <h3 className="text-[15px] font-medium text-[#18191F]">Money movement</h3>
          <span className="rounded-full bg-[#F2F3F7] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#5F6577]">
            {entries.length}
          </span>
        </div>
        <span className="hidden text-xs text-[#8C92A4] sm:inline">
          Every settlement and Soroban rejection verified on Stellar Testnet
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-[#8C92A4]">
          No vault activity recorded in this session yet.
        </div>
      ) : (
        <>
          {/* Mobile Native Card List (< sm) */}
          <div className="divide-y divide-[#ECEEF2] sm:hidden">
            <AnimatePresence initial={false}>
              {entries.map((entry) => {
                const isPositive = entry.amountXlm?.startsWith("+");
                const isBlocked = entry.badge === "REJECTED";
                return (
                  <motion.div
                    key={entry.id}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className={cn("px-5 py-3.5", isBlocked && "bg-red-50/40")}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              DOT_STYLES[entry.badge]
                            )}
                          />
                          <span
                            className={cn(
                              "font-medium",
                              isBlocked ? "text-red-600" : "text-[#5F6577]"
                            )}
                          >
                            {LABEL_MAP[entry.badge]}
                            {isBlocked &&
                            entry.errorCode !== undefined &&
                            entry.errorCode !== null
                              ? ` #${entry.errorCode}`
                              : ""}
                          </span>
                          <span className="text-[#DFE3EB]">·</span>
                          <span className="font-mono tabular-nums text-[#8C92A4]">
                            {entry.timestamp}
                          </span>
                        </div>
                        <div className="mt-1 text-[13px] font-medium text-[#18191F]">
                          {entry.action}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-[#8C92A4]">
                          {entry.detail}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div
                          className={cn(
                            "font-mono text-xs font-medium tabular-nums",
                            isPositive
                              ? "text-emerald-600"
                              : isBlocked
                                ? "text-red-500 line-through decoration-red-300"
                                : "text-[#18191F]"
                          )}
                        >
                          {entry.amountXlm ?? "-"}
                        </div>
                        {isBlocked && (
                          <div className="font-mono text-[10px] text-red-600">
                            0.00 moved
                          </div>
                        )}
                        {entry.txHash ? (
                          <a
                            href={explorerTxUrl(entry.txHash, explorerBaseUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-flex items-center gap-0.5 font-mono text-[11px] text-[#5466F9]"
                          >
                            {shortenAddress(entry.txHash, 4, 4)}
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : (
                          <div className="mt-1 font-mono text-[10px] text-[#8C92A4]">
                            RPC Sim
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>

          {/* Desktop Clean Ledger Table (sm+) */}
          <div className="clean-scroll hidden max-h-[340px] overflow-x-auto overflow-y-auto sm:block">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs">
              <thead className="sticky top-0 border-b border-[#ECEEF2] bg-[#FBFBFC] text-[11px] font-medium text-[#8C92A4]">
                <tr>
                  <th className="py-2.5 pr-3 pl-6 font-medium">Time</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Description</th>
                  <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                  <th className="py-2.5 pr-6 pl-3 text-right font-medium">Stellar Expert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF2]">
                <AnimatePresence initial={false}>
                  {entries.map((entry) => {
                    const isPositive = entry.amountXlm?.startsWith("+");
                    const isBlocked = entry.badge === "REJECTED";
                    return (
                      <motion.tr
                        key={entry.id}
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className={cn(
                          "transition-colors hover:bg-[#FBFBFC]",
                          isBlocked && "bg-red-50/40"
                        )}
                      >
                        <td className="whitespace-nowrap py-3 pr-3 pl-6 font-mono text-[11px] tabular-nums text-[#8C92A4]">
                          {entry.timestamp}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="inline-flex items-center gap-2 text-xs font-medium text-[#18191F]">
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                DOT_STYLES[entry.badge]
                              )}
                            />
                            <span className={cn(isBlocked && "text-red-600")}>
                              {LABEL_MAP[entry.badge]}
                              {isBlocked &&
                              entry.errorCode !== undefined &&
                              entry.errorCode !== null
                                ? ` #${entry.errorCode}`
                                : ""}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-[#18191F]">{entry.action}</div>
                          <div className="mt-0.5 max-w-[420px] truncate font-mono text-[11px] text-[#8C92A4]">
                            {entry.detail}
                          </div>
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-3 py-3 text-right font-mono font-medium tabular-nums",
                            isPositive
                              ? "text-emerald-600"
                              : isBlocked
                                ? "text-red-500"
                                : "text-[#18191F]"
                          )}
                        >
                          <span className={cn(isBlocked && "line-through decoration-red-300")}>
                            {entry.amountXlm ?? "-"}
                          </span>
                          {isBlocked && (
                            <span className="block font-mono text-[10px] font-normal text-red-600">
                              0.00 moved
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-6 pl-3 text-right font-mono text-[11px]">
                          {entry.txHash ? (
                            <a
                              href={explorerTxUrl(entry.txHash, explorerBaseUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[#5466F9] hover:underline"
                            >
                              {shortenAddress(entry.txHash, 5, 4)}
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-[#8C92A4]">RPC Simulation</span>
                          )}
                        </td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
