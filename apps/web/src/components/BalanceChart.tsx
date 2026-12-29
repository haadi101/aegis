"use client";

import React from "react";

export interface BalancePoint {
  label: string;
  value: number;
}

interface BalanceChartProps {
  points: BalancePoint[];
}

export function BalanceChart({ points }: BalanceChartProps) {
  const safePoints: BalancePoint[] =
    points.length >= 2
      ? points
      : [
          { label: "Init", value: points[0]?.value ?? 10 },
          { label: "Now", value: points[0]?.value ?? 10 },
        ];

  const width = 520;
  const height = 148;
  const padTop = 14;
  const padBottom = 26;
  const padX = 4;
  const chartH = height - padTop - padBottom;
  const chartW = width - padX * 2;

  const values = safePoints.map((p) => p.value);
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const range = Math.max(maxVal - minVal, maxVal * 0.25, 1);
  const yMin = Math.max(0, minVal - range * 0.15);
  const yMax = maxVal + range * 0.15;

  const coords = safePoints.map((p, i) => {
    const x =
      padX + (safePoints.length === 1 ? chartW : (i / (safePoints.length - 1)) * chartW);
    const ratio = (p.value - yMin) / Math.max(yMax - yMin, 0.001);
    const y = padTop + chartH - ratio * chartH;
    return { x, y, label: p.label, value: p.value };
  });

  // Smooth cubic bezier path
  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cpX = ((prev.x + curr.x) / 2).toFixed(1);
    linePath += ` C ${cpX} ${prev.y.toFixed(1)}, ${cpX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  const baselineY = padTop + chartH;
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY} L ${coords[0].x.toFixed(1)} ${baselineY} Z`;

  // Pick up to 5 evenly spaced x-axis labels
  const labelIndices =
    coords.length <= 5
      ? coords.map((_, i) => i)
      : [0, Math.floor(coords.length * 0.25), Math.floor(coords.length * 0.5), Math.floor(coords.length * 0.75), coords.length - 1];

  return (
    <div className="w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[148px] w-full overflow-visible"
        role="img"
        aria-label="Vault balance history"
      >
        <defs>
          <linearGradient id="aegisMercuryFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5466F9" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#5466F9" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Subtle baseline rule */}
        <line
          x1={padX}
          y1={baselineY}
          x2={width - padX}
          y2={baselineY}
          stroke="#ECEEF2"
          strokeWidth="1"
        />

        {/* Soft gradient fill */}
        <path d={areaPath} fill="url(#aegisMercuryFill)" />

        {/* Crisp Mercury indigo line */}
        <path
          d={linePath}
          fill="none"
          stroke="#5466F9"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Latest point dot */}
        <circle
          cx={coords[coords.length - 1].x}
          cy={coords[coords.length - 1].y}
          r="3.25"
          fill="#5466F9"
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />

        {/* Axis labels */}
        {labelIndices.map((idx) => {
          const pt = coords[idx];
          const anchor =
            idx === 0 ? "start" : idx === coords.length - 1 ? "end" : "middle";
          return (
            <text
              key={`${idx}-${pt.label}`}
              x={pt.x}
              y={height - 4}
              textAnchor={anchor}
              fill="#8C92A4"
              fontSize="11"
              fontFamily="var(--font-inter), sans-serif"
            >
              {pt.label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
