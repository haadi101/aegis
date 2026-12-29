"use client";

import React, { useEffect, useState } from "react";
import { useMotionValue, useSpring } from "framer-motion";

interface AnimatedBalanceProps {
  value: number;
  className?: string;
}

/**
 * Spring-interpolated financial balance with Mercury-style superscript decimals.
 */
export function AnimatedBalance({ value, className }: AnimatedBalanceProps) {
  const motionVal = useMotionValue(value);
  const springVal = useSpring(motionVal, {
    stiffness: 140,
    damping: 24,
    mass: 0.7,
  });
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    motionVal.set(value);
  }, [value, motionVal]);

  useEffect(() => {
    const unsub = springVal.on("change", (latest) => {
      setDisplay(latest);
    });
    return unsub;
  }, [springVal]);

  const fixed = Math.max(0, display).toFixed(2);
  const [wholeRaw, frac = "00"] = fixed.split(".");
  const whole = Number(wholeRaw).toLocaleString("en-US");

  return (
    <span className={className}>
      {whole}
      <sup className="ml-0.5 text-[0.54em] font-normal align-super">
        .{frac}
      </sup>
    </span>
  );
}
