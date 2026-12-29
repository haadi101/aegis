"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Check, Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";
import type { PaymentProposal } from "@/lib/aegis";
import { explorerAccountUrl, stroopsToXlm } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { WalletMode } from "./types";

interface ApprovalQueuePanelProps {
  proposals: PaymentProposal[];
  pendingCount: number;
  walletMode: WalletMode;
  isFrozen: boolean;
  busyAction: string | null;
  isRefreshing: boolean;
  explorerBaseUrl: string;
  onRefresh: () => void;
  onApprove: (proposalId: bigint) => void;
  onReject: (proposalId: bigint) => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function ApprovalQueuePanel({
  proposals,
  pendingCount,
  walletMode,
  isFrozen,
  busyAction,
  isRefreshing,
  explorerBaseUrl,
  onRefresh,
  onApprove,
  onReject,
}: ApprovalQueuePanelProps) {
  const isReadOnly = walletMode === "readonly";

  return (
    <section className="mercury-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEEF2] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EEF0FE] text-[#5466F9]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-medium text-[#18191F]">
                Owner Approval Queue
              </h2>
              <span className="rounded-full bg-[#F2F3F7] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#5F6577]">
                {pendingCount} / 5 pending
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                Chain-Verified via get_proposal
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#8C92A4]">
              Tier 2 proposals read directly from Soroban RPC with full untruncated recipient address and exact XLM amount before owner signature.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#DFE3EB] bg-white px-3 text-xs font-medium text-[#18191F] transition hover:border-[#18191F] disabled:opacity-45"
        >
          <RefreshCw className={cn("h-3 w-3", isRefreshing && "animate-spin")} />
          <span>Verify on-chain</span>
        </button>
      </div>

      {proposals.length === 0 ? (
        <div className="px-5 py-6 text-xs text-[#8C92A4] sm:px-6">
          No Tier 2 proposals queued yet. Try paying <strong className="font-medium text-[#18191F]">Deep Audit (4.5 XLM)</strong> to trigger <code className="font-mono">PerTxCapExceeded (#7)</code> and escalate via <code className="font-mono">propose_payment</code>.
        </div>
      ) : (
        <div className="divide-y divide-[#ECEEF2]">
          <AnimatePresence initial={false}>
            {proposals.map((p) => {
              const isPending = p.status === "Pending";
              const isApproving = busyAction === `approve:${p.id.toString()}`;
              const isRejecting = busyAction === `reject:${p.id.toString()}`;

              return (
                <motion.div
                  key={p.id.toString()}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: EASE }}
                  className={cn(
                    "space-y-3 px-5 py-4 sm:px-6",
                    isPending && "bg-[#F9FAFF]"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#18191F]">
                        Proposal #{p.id.toString()}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-medium",
                          p.status === "Pending" && "bg-[#EEF0FE] text-[#5466F9]",
                          p.status === "Approved" && "bg-emerald-50 text-emerald-700",
                          p.status === "Rejected" && "bg-red-50 text-red-600"
                        )}
                      >
                        {p.status}
                      </span>
                    </div>

                    <div className="font-mono text-base font-medium tabular-nums text-[#18191F]">
                      {stroopsToXlm(p.amount, 2)}{" "}
                      <span className="text-xs font-normal text-[#8C92A4]">XLM</span>
                    </div>
                  </div>

                  {/* Full untruncated on-chain fields read directly via get_proposal */}
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#ECEEF2] bg-white p-3 font-mono text-[11px]">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-[#8C92A4]">Recipient (full 56-char):</span>
                      <a
                        href={explorerAccountUrl(p.recipient, explorerBaseUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 break-all text-[#18191F] hover:text-[#5466F9]"
                      >
                        <span>{p.recipient}</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-[#8C92A4]">Agent:</span>
                      <span className="break-all text-[#5F6577]">{p.agent}</span>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-[#8C92A4]">task_hash:</span>
                      <span className="break-all text-[#5F6577]">{p.taskHash}</span>
                    </div>
                  </div>

                  {isPending && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-[#5F6577]">
                        {isFrozen
                          ? "Vault is frozen: approve_payment is blocked on-chain (#2 VaultFrozen)."
                          : "Owner co-sign overrides per_tx_cap & window_cap while re-checking frozen, revoked, expiry, whitelist & balance."}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isReadOnly || busyAction !== null}
                          onClick={() => onReject(p.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#DFE3EB] bg-white px-3.5 text-xs font-medium text-[#18191F] transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-45"
                        >
                          {isRejecting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <X className="h-3.5 w-3.5" />
                          )}
                          <span>Reject</span>
                        </button>

                        <button
                          type="button"
                          disabled={isReadOnly || busyAction !== null}
                          onClick={() => onApprove(p.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#5466F9] px-4 text-xs font-medium text-white shadow-[0_2px_8px_rgba(84,102,249,0.28)] transition hover:bg-[#4556E8] disabled:opacity-45"
                        >
                          {isApproving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Approve &amp; Settle</span>
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}
