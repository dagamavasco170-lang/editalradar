/** Create an absolute deadline for a focus session. */
export function createFocusTimerDeadline(remainingSeconds, now = Date.now()) {
  const safeSeconds = Number.isFinite(remainingSeconds)
    ? Math.max(0, Math.ceil(remainingSeconds))
    : 0;
  return now + safeSeconds * 1000;
}

/** Derive remaining whole seconds from the clock, not interval tick counts. */
export function getFocusTimerRemainingSeconds(deadline, now = Date.now()) {
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
