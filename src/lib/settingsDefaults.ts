/**
 * The factory lists the Danger Zone reset falls back to.
 *
 * These live here rather than in the Settings page because the reset now runs
 * server-side (see resetPlansAndBatches in actions.ts) — the page proposes the
 * reset, the server performs it, and both need to agree on what "default"
 * means. Plain constants, no 'server-only': the page imports them too, to show
 * the owner exactly what they are about to overwrite.
 */
export const DEFAULT_PLANS = ['Monthly Cardio', 'Weight Training', 'CrossFit', 'Yearly Pro'];
export const DEFAULT_BATCHES = ['6-7 AM', '7-8 AM', '5-6 PM', '6-7 PM', '7-8 PM'];
export const DEFAULT_DURATIONS = ['1 Month', '3 Months', '6 Months', '1 Year'];
