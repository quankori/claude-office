import { useEffect, useRef, useState } from 'react';

/** Returns value but shows each value for at least minMs, so animations do not flicker on bursts of tool calls. */
export function useHeldValue<T>(value: T, minMs: number): T {
  const [shown, setShown] = useState(value);
  const changedAt = useRef(performance.now());
  useEffect(() => {
    if (Object.is(value, shown)) return;
    const wait = Math.max(0, minMs - (performance.now() - changedAt.current));
    const timer = setTimeout(() => {
      changedAt.current = performance.now();
      setShown(value);
    }, wait);
    return () => clearTimeout(timer);
  }, [value, shown, minMs]);
  return shown;
}

/** A clock that ticks every intervalMs (used for "time in this state"). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
