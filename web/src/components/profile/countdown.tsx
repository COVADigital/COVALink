"use client";

import { useEffect, useState } from "react";

/** The time now, `offset` milliseconds from this device's clock, updated every second. Only mounted after a press or on load, never drawn by the server. */
export function useNow(offset: number): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(timer);
  }, [offset]);
  return now;
}

const UNITS = [
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
] as const;

export function countdownParts(milliseconds: number) {
  let rest = Math.max(0, Math.ceil(milliseconds / 1000));
  return UNITS.map(([unit, size]) => {
    const value = Math.floor(rest / size);
    rest -= value * size;
    return { unit, value };
  });
}

/**
 * Days, hours, minutes and seconds to `target`. The digits are hidden from screen readers, which get one sentence
 * without the seconds; nothing is a live region, so nothing is read out on every tick.
 */
export function Countdown({ target, offset }: { target: number; offset: number }) {
  const parts = countdownParts(target - useNow(offset));
  const spoken = parts.slice(0, 3).map(({ unit, value }) => `${value} ${unit}${value === 1 ? "" : "s"}`);
  return (
    <div className="pp-countdown">
      <p className="sr-only">Releases in {spoken.join(", ")}.</p>
      <ul aria-hidden="true">
        {parts.map(({ unit, value }) => (
          <li key={unit}>
            <span>{value}</span>
            {unit}s
          </li>
        ))}
      </ul>
    </div>
  );
}
