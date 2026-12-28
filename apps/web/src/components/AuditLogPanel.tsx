"use client";

import React from "react";
import { ExternalLink, ScrollText, ShieldAlert } from "lucide-react";
import { explorerTxUrl, shortenAddress } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { AuditEntry } from "./types";

interface AuditLogPanelProps {
  entries: AuditEntry[];
  explorerBaseUrl: string;
}

const BADGE_STYLES: Record<AuditEntry["badge"], string> = {
  VERIFIED: "border-emerald-500/40 bg-emerald-500/12 text-emerald-300",
  INIT: "border-cyan-500/40 bg-cyan-500/12 text-cyan-300",
  DEPOSIT: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  WITHDRAW: "border-amber-500/40 bg-amber-500/12 text-amber-300",
  POLICY: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  "KILL SWITCH": "border-red-500/50 bg-red-500/18 text-red-300",
  REVOKED: "border-red-500/50 bg-red-500/18 text-red-300",
  UNFROZEN: "border-emerald-500/40 bg-emerald-500/12 text-emerald-300",
  REJECTED: "border-red-500/55 bg-red-500/20 text-red-200",
};

export function AuditLogPanel({ entries, explorerBaseUrl }: AuditLogPanelProps) {
  return (
    <section className="panel-surface overflow-hidden rounded-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B2537] bg-[#080C14] px-4 py-3">
        <div className="flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-cyan-400" />
          <h3 className="font-mono text-xs font-semibold tracking-wider text-[#E8EEF8] uppercase">
            Live On-Chain Audit Log
          </h3>
          <span className="rounded bg-[#1B2537] px-1.5 py-0.5 font-mono text-[10px] text-[#8B9BB4]">
            {entries.length}
          </span>
        </div>
        <span className="font-mono text-[10px] text-[#556580]">
          Every transaction &amp; Soroban rejection linked to Stellar Expert
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="flex items-center justify-center gap-2 px-4 py-8 font-mono text-xs text-[#556580]">
          <ShieldAlert className="h-4 w-4" />
          <span>No vault events recorded yet in this session.</span>
        </div>
      ) : (
        <div className="terminal-scroll max-h-[300px] overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[680px] border-collapse text-left font-mono text-[11px]">
            <thead className="sticky top-0 bg-[#0A0F1A] text-[10px] tracking-wider text-[#556580] uppercase">
              <tr className="border-b border-[#1B2537]">
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Actor</th>
                <th className="px-3 py-2 font-medium">Action &amp; Proof Detail</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-4 py-2 text-right font-medium">Tx Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141D2C]">
              {entries.map((entry) => (
                <tr
                  key={entry.id}
                  className={cn(
                    "transition hover:bg-[#101827]/70",
                    entry.badge === "REJECTED" && "bg-red-500/[0.04]"
                  )}
                >
                  <td className="whitespace-nowrap px-4 py-2.5 text-[#556580]">
                    {entry.timestamp}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide",
                        BADGE_STYLES[entry.badge]
                      )}
                    >
                      {entry.badge}
                      {entry.badge === "REJECTED" && entry.errorCode !== undefined && entry.errorCode !== null
                        ? ` #${entry.errorCode}`
                        : ""}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      className={cn(
                        "text-[10px] uppercase",
                        entry.actor === "owner" && "text-cyan-300",
                        entry.actor === "agent" && "text-emerald-300",
                        entry.actor === "system" && "text-[#8B9BB4]"
                      )}
                    >
                      {entry.actor ?? "system"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-sans text-xs font-medium text-[#E8EEF8]">
                      {entry.action}
                    </div>
                    <div className="max-w-[460px] truncate text-[10px] text-[#8B9BB4]">
                      {entry.detail}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-[#E8EEF8]">
                    {entry.amountXlm ?? "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    {entry.txHash ? (
                      <a
                        href={explorerTxUrl(entry.txHash, explorerBaseUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 hover:underline"
                      >
                        {shortenAddress(entry.txHash, 5, 4)}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-[#556580]">SIMULATED / RPC</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
