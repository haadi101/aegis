"use client";

import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface BalancePoint {
  label: string;
  value: number;
  delta?: string;
}

interface BalanceChartProps {
  points: BalancePoint[];
  accent?: "indigo" | "crimson";
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ value?: number; payload?: BalancePoint }>;
  label?: string;
}

function MercuryChartTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  const val = typeof payload[0]?.value === "number" ? payload[0].value : 0;

  return (
    <div className="rounded-xl border border-[#ECEEF2] bg-white/95 px-3 py-2 shadow-[0_10px_30px_rgba(16,24,40,0.1)] backdrop-blur-md">
      <div className="text-[11px] font-medium text-[#8C92A4]">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className="font-mono text-sm font-semibold tabular-nums text-[#18191F]">
          {val.toFixed(2)} XLM
        </span>
        {pt?.delta && (
          <span
            className={
              pt.delta.startsWith("+")
                ? "font-mono text-[11px] font-medium text-emerald-600"
                : "font-mono text-[11px] font-medium text-red-600"
            }
          >
            {pt.delta}
          </span>
        )}
      </div>
    </div>
  );
}

export function BalanceChart({ points, accent = "indigo" }: BalanceChartProps) {
  const safePoints: BalancePoint[] =
    points.length >= 2
      ? points
      : [
          { label: "Init", value: points[0]?.value ?? 10 },
          { label: "Now", value: points[0]?.value ?? 10 },
        ];

  const strokeColor = accent === "crimson" ? "#DC2626" : "#5466F9";
  const gradientId = accent === "crimson" ? "aegisCrimsonFill" : "aegisIndigoFill";

  const values = safePoints.map((p) => p.value);
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const pad = Math.max((maxVal - minVal) * 0.22, maxVal * 0.12, 0.5);

  return (
    <div className="h-[168px] w-full select-none">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={safePoints}
          margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.22} />
              <stop offset="75%" stopColor={strokeColor} stopOpacity={0.04} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>

          <CartesianGrid
            vertical={false}
            stroke="#F1F3F7"
            strokeDasharray="3 3"
          />

          <XAxis
            dataKey="label"
            axisLine={{ stroke: "#ECEEF2" }}
            tickLine={false}
            tick={{ fill: "#8C92A4", fontSize: 11 }}
            dy={6}
            interval="preserveStartEnd"
          />

          <YAxis
            hide
            domain={[Math.max(0, minVal - pad), maxVal + pad]}
          />

          <Tooltip
            content={<MercuryChartTooltip />}
            cursor={{
              stroke: strokeColor,
              strokeWidth: 1,
              strokeDasharray: "3 3",
              strokeOpacity: 0.45,
            }}
          />

          <Area
            type="monotone"
            dataKey="value"
            stroke={strokeColor}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            animationDuration={650}
            animationEasing="ease-out"
            dot={false}
            activeDot={{
              r: 4.5,
              fill: strokeColor,
              stroke: "#FFFFFF",
              strokeWidth: 2,
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
