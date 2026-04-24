import { useEffect, useRef } from "react";

/**
 * Stable requestAnimationFrame loop. The callback receives the delta time in
 * seconds and the current timestamp in seconds. Pass null or omit the
 * callback to pause the loop cleanly.
 */
export function useAnimationFrame(
  callback: ((dt: number, t: number) => void) | null,
) {
  const cbRef = useRef(callback);
  useEffect(() => {
    cbRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!callback) return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const fn = cbRef.current;
      if (fn) fn(dt, now / 1000);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // We intentionally only depend on whether the callback is present, not
    // on its identity: cbRef keeps the latest version fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callback !== null]);
}
