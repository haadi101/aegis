"use client";

import React from "react";
import {
  AlertOctagon,
  Bot,
  CheckCircle2,
  ExternalLink,
  Flame,
  Loader2,
  Lock,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Terminal,
  UserX,
  XCircle,
  Zap,
} from "lucide-react";
import {
  PAID_ENDPOINTS,
  explorerTxUrl,
  shortenAddress,
  type PaidEndpointSpec,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { TraceStep, UnlockedPayload, WalletMode } from "./types";

interface AgentConsolePanelProps {
  walletMode: WalletMode;
  isFrozen: boolean;
  hasLastTaskHash: boolean;
  lastTaskHash: string | null;
  busyAction: string | null;
  traceSteps: TraceStep[];
  unlockedPayload: UnlockedPayload | null;
  explorerBaseUrl: string;
  onExecutePaidEndpoint: (endpoint: PaidEndpointSpec) => void;
  onAttackOverLimit: () => void;
  onAttackRogueRecipient: () => void;
  onAttackPostFreeze: () => void;
  onAttackReplay: () => void;
  onClearTrace: () => void;
}

export function AgentConsolePanel({
  walletMode,
  isFrozen,
  hasLastTaskHash,
  lastTaskHash,
  busyAction,
  traceSteps,
  unlockedPayload,
  explorerBaseUrl,
  onExecutePaidEndpoint,
  onAttackOverLimit,
  onAttackRogueRecipient,
  onAttackPostFreeze,
  onAttackReplay,
  onClearTrace,
}: AgentConsolePanelProps) {
  const isReadOnly = walletMode === "readonly";

  return (
    <div className="flex flex-col gap-4">
      {/* Paid Resource Catalog (x402) */}
      <section className="panel-surface-cyan rounded-lg p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-cyan-400" />
            <h2 className="font-mono text-xs font-semibold tracking-wider text-[#E8EEF8] uppercase">
              Autonomous Agent · x402 Console
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
            <Radio className="h-3 w-3" />
            aegis-x402-v1 LIVE
          </span>
        </div>

        <p className="mb-3 text-xs text-[#8B9BB4]">
          Agent requests return real <code className="font-mono text-amber-300">HTTP 402</code> challenges → delegated Agent key signs Soroban <code className="font-mono text-[#E8EEF8]">agent_pay</code> → server verifies receipt directly on Testnet RPC before returning <code className="font-mono text-emerald-300">200 OK</code>.
        </p>

        <div className="grid grid-cols-1 gap-2.5">
          {PAID_ENDPOINTS.map((ep) => {
            const isActive = busyAction === `x402:${ep.id}`;
            return (
              <div
                key={ep.id}
                className="flex flex-col justify-between gap-3 rounded-md border border-[#1B2537] bg-[#06090F] p-3 transition hover:border-cyan-500/40 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#E8EEF8]">
                      {ep.title}
                    </span>
                    <span
                      className={cn(
                        "rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider",
                        ep.accent === "cyan" &&
                          "border-cyan-500/35 bg-cyan-500/10 text-cyan-300",
                        ep.accent === "amber" &&
                          "border-amber-500/35 bg-amber-500/10 text-amber-300",
                        ep.accent === "emerald" &&
                          "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                      )}
                    >
                      {ep.badge}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-cyan-400">
                    GET {ep.path}
                  </div>
                  <p className="mt-1 text-xs text-[#8B9BB4]">{ep.subtitle}</p>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                  <div className="font-mono text-sm font-bold text-[#E8EEF8]">
                    {ep.priceXlm}{" "}
                    <span className="text-[11px] font-medium text-cyan-400">XLM</span>
                  </div>
                  <button
                    type="button"
                    disabled={isReadOnly || busyAction !== null}
                    onClick={() => onExecutePaidEndpoint(ep)}
                    className="inline-flex items-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isActive ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Settling…
                      </>
                    ) : (
                      <>
                        <Zap className="h-3.5 w-3.5" />
                        Pay &amp; Fetch (x402)
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live x402 Protocol Terminal Trace */}
      <section className="panel-surface overflow-hidden rounded-lg">
        <div className="flex items-center justify-between border-b border-[#1B2537] bg-[#080C14] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono text-[11px] font-semibold tracking-wider text-[#E8EEF8] uppercase">
              Protocol Execution Trace
            </span>
          </div>
          {traceSteps.length > 0 && (
            <button
              type="button"
              onClick={onClearTrace}
              className="font-mono text-[10px] text-[#556580] hover:text-[#E8EEF8]"
            >
              Clear
            </button>
          )}
        </div>

        <div className="terminal-scroll max-h-[260px] overflow-y-auto bg-[#06090F] p-3.5 font-mono text-[11px]">
          {traceSteps.length === 0 ? (
            <div className="py-5 text-center text-[#556580]">
              &gt; Waiting for x402 agent request or adversarial simulation…
            </div>
          ) : (
            <div className="space-y-2.5">
              {traceSteps.map((step) => (
                <div
                  key={step.id}
                  className={cn(
                    "rounded border p-2.5",
                    step.status === "ok" &&
                      "border-emerald-500/25 bg-emerald-500/[0.04]",
                    step.status === "active" &&
                      "border-cyan-500/35 bg-cyan-500/[0.06]",
                    step.status === "error" &&
                      "border-red-500/45 bg-red-500/[0.08]",
                    step.status === "pending" &&
                      "border-[#1B2537] bg-[#0C121D]"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {step.status === "ok" && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                      {step.status === "active" && (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
                      )}
                      {step.status === "error" && (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                      )}
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wider",
                          step.phase === "402" && "bg-amber-500/20 text-amber-300",
                          step.phase === "SIGN" && "bg-cyan-500/20 text-cyan-300",
                          step.phase === "VERIFY" && "bg-cyan-500/20 text-cyan-200",
                          step.phase === "200" && "bg-emerald-500/20 text-emerald-300",
                          step.phase === "ATTACK" && "bg-red-500/20 text-red-300",
                          step.phase === "REJECT" && "bg-red-500/30 text-red-200"
                        )}
                      >
                        {step.phase}
                      </span>
                      <span className="font-sans text-xs font-medium text-[#E8EEF8]">
                        {step.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-[#556580]">
                      {step.txHash && (
                        <a
                          href={explorerTxUrl(step.txHash, explorerBaseUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 text-cyan-400 hover:underline"
                        >
                          {shortenAddress(step.txHash, 5, 4)}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                      <span>{step.timestamp}</span>
                    </div>
                  </div>
                  {step.detail && (
                    <p
                      className={cn(
                        "mt-1.5 break-words text-[11px]",
                        step.status === "error" ? "text-red-200" : "text-[#8B9BB4]"
                      )}
                    >
                      {step.detail}
                    </p>
                  )}
                  {step.json !== undefined && (
                    <pre className="terminal-scroll mt-2 max-h-28 overflow-auto rounded bg-[#04060A] p-2 text-[10px] leading-relaxed text-cyan-200/90">
                      {JSON.stringify(step.json, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Unlocked Payload Card */}
      {unlockedPayload && (
        <section className="rounded-lg border border-emerald-500/40 bg-emerald-500/[0.04] p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span className="font-mono text-xs font-bold tracking-wider text-emerald-300 uppercase">
                Unlocked Payload · HTTP 200 Verified
              </span>
            </div>
            <a
              href={unlockedPayload.verification.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-200 hover:bg-emerald-500/20"
            >
              Ledger #{unlockedPayload.verification.ledger}
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </div>

          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-[#8B9BB4]">
            <span>Endpoint: <span className="text-[#E8EEF8]">{unlockedPayload.endpoint}</span></span>
            <span>Paid: <span className="text-emerald-300">{unlockedPayload.verification.amountFormatted}</span></span>
            <span>TaskHash: <span className="text-cyan-300">{shortenAddress(unlockedPayload.verification.taskHash, 8, 6)}</span></span>
          </div>

          <pre className="terminal-scroll max-h-56 overflow-auto rounded border border-emerald-500/20 bg-[#06090F] p-3 font-mono text-[11px] leading-relaxed text-emerald-100/90">
            {JSON.stringify(unlockedPayload.data, null, 2)}
          </pre>
        </section>
      )}

      {/* Rogue Agent / Prompt-Injection Attack Lab */}
      <section className="panel-surface-crimson rounded-lg p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Skull className="h-4 w-4 text-red-400" />
            <h2 className="font-mono text-xs font-semibold tracking-wider text-red-200 uppercase">
              Rogue Agent / Prompt-Injection Lab
            </h2>
          </div>
          <span className="rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 font-mono text-[10px] text-red-300">
            REAL SOROBAN HOST REJECTIONS
          </span>
        </div>

        <p className="mb-3 text-xs text-[#8B9BB4]">
          Simulate a compromised AI agent attempting unauthorized drains directly against Soroban RPC. Watch exact on-chain <code className="font-mono text-red-300">Error(Contract, #N)</code> rejections fire in real time:
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={isReadOnly || busyAction !== null}
            onClick={onAttackOverLimit}
            className="group flex items-start gap-2.5 rounded-md border border-red-500/40 bg-[#140A0D] p-3 text-left transition hover:border-red-400 hover:bg-red-500/15 disabled:opacity-45"
          >
            <Flame className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-red-200">
                Over-Limit Drain
                <span className="rounded bg-red-500/25 px-1 text-[9px]">#7</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#8B9BB4]">
                Tries to spend 5.0 XLM (&gt; per_tx_cap). Expects <span className="font-mono text-red-300">PerTxCapExceeded</span>.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isReadOnly || busyAction !== null}
            onClick={onAttackRogueRecipient}
            className="group flex items-start gap-2.5 rounded-md border border-red-500/40 bg-[#140A0D] p-3 text-left transition hover:border-red-400 hover:bg-red-500/15 disabled:opacity-45"
          >
            <UserX className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-red-200">
                Rogue Recipient
                <span className="rounded bg-red-500/25 px-1 text-[9px]">#8</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#8B9BB4]">
                Fresh attacker address outside whitelist. Expects <span className="font-mono text-red-300">RecipientNotAllowed</span>.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isReadOnly || busyAction !== null}
            onClick={onAttackPostFreeze}
            className="group flex items-start gap-2.5 rounded-md border border-red-500/40 bg-[#140A0D] p-3 text-left transition hover:border-red-400 hover:bg-red-500/15 disabled:opacity-45"
          >
            {isFrozen ? (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            ) : (
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-red-200">
                {isFrozen ? "Post-Freeze Spend" : "Freeze & Attack"}
                <span className="rounded bg-red-500/25 px-1 text-[9px]">#2</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#8B9BB4]">
                {isFrozen
                  ? "Vault is frozen! Try 1.0 XLM spend → VaultFrozen."
                  : "Auto-freezes vault then attacks with 1.0 XLM → VaultFrozen."}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isReadOnly || busyAction !== null || !hasLastTaskHash}
            onClick={onAttackReplay}
            className="group flex items-start gap-2.5 rounded-md border border-red-500/40 bg-[#140A0D] p-3 text-left transition hover:border-red-400 hover:bg-red-500/15 disabled:opacity-45"
            title={
              hasLastTaskHash
                ? `Replay task_hash ${lastTaskHash}`
                : "Execute at least one x402 payment first to capture a real task_hash"
            }
          >
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-red-200">
                Replay Attack
                <span className="rounded bg-red-500/25 px-1 text-[9px]">#11</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#8B9BB4]">
                {hasLastTaskHash
                  ? `Re-uses ${shortenAddress(lastTaskHash, 5, 4)} → TaskHashReplayed.`
                  : "Run an x402 call first to capture a real task_hash to replay."}
              </p>
            </div>
          </button>
        </div>

        {busyAction?.startsWith("attack:") && (
          <div className="mt-3 flex items-center gap-2 font-mono text-[11px] text-red-300">
            <AlertOctagon className="h-3.5 w-3.5 animate-pulse" />
            <span>Executing live adversarial call against Stellar Testnet Soroban RPC…</span>
          </div>
        )}
      </section>
    </div>
  );
}
