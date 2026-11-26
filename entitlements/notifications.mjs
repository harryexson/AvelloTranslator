// Usage-threshold logic. Pure: decides which percent thresholds (75/90/100) a workspace has now crossed for the
// current period, given consumed+reserved seconds against the plan allowance. Delivery is a separate step (a
// provider is required and none is configured), so this only decides WHAT should be recorded/notified.
export const USAGE_THRESHOLDS = Object.freeze([75, 90, 100]);

/** Percent of allowance committed (used + reserved), capped at 100; unlimited plans (minutes null) never cross. */
export function usagePercent(usedSeconds, reservedSeconds, planMinutes) {
  if (planMinutes == null) return 0;
  const limit = planMinutes * 60;
  if (limit <= 0) return 100;
  return Math.min(100, Math.floor(((usedSeconds + reservedSeconds) / limit) * 100));
}

/** Thresholds crossed at the current percent (ascending). Caller records each idempotently; only the newly
 * recorded ones should actually be delivered. */
export function crossedThresholds(percent) {
  return USAGE_THRESHOLDS.filter((t) => percent >= t);
}
