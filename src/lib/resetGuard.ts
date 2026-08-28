import 'server-only';

import bcrypt from 'bcryptjs';
import { clearAttempts, consumeAttempt, progressiveDelay } from './pinGuard';

/**
 * The Danger Zone reset code.
 *
 * WHY THIS EXISTS: the reset button used to fire on a single tap and silently
 * overwrite the plan, batch and duration lists. Those lists have no history —
 * one row in gym_settings, overwritten in place — so a stray tap was
 * unrecoverable except by rebuilding the lists from member records by hand.
 * That happened. This is the brake.
 *
 * WHAT IT IS NOT: whoever reaches this screen has already passed the login PIN,
 * so the code is not an authentication boundary — it is a deliberate second
 * step, and a stop on anyone poking at an unlocked front-desk tablet.
 *
 * WHY A HASH AND NOT THE NUMBER: this module is server-only, but a bare
 * "913291" sitting in the repo is a number people copy into screenshots, chat
 * messages and support threads. Storing the bcrypt hash means the code itself
 * exists only in the owner's head and in whatever they typed. Changing it means
 * generating a new hash:
 *
 *   node -e "console.log(require('bcryptjs').hashSync('NEWCODE', 10))"
 *
 * It is deliberately NOT in the database: keeping it out means restoring or
 * branching the database can never quietly change what unlocks a destructive
 * button, and the guard works identically on every machine with no migration.
 */
const RESET_CODE_HASH = '$2b$10$6YNZJmWq8yE.mmfesi0YL.edcgxyZ0PQpPEiX4XqbB/kOeaSeCBrK';

export type ResetGuardResult = { ok: true } | { ok: false; error: string };

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Check a typed reset code, consuming one attempt from the shared `reset`
 * bucket. Consumes before comparing, for the same reason the login does — see
 * consumeAttempt in pinGuard.ts.
 */
export async function verifyResetCode(code: unknown): Promise<ResetGuardResult> {
  // A malformed code costs no attempt. The length of the code is not a secret,
  // and burning the budget on typos would just lock the owner out of their own
  // settings.
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return { ok: false, error: 'Enter the 6-digit reset code.' };
  }

  const attempt = await consumeAttempt('reset');
  if (!attempt.allowed) {
    const minutes = Math.ceil(attempt.resetInSeconds / 60);
    return {
      ok: false,
      error: `Too many wrong codes. Try again in ${plural(minutes, 'minute', 'minutes')}.`,
    };
  }

  const correct = await bcrypt.compare(code, RESET_CODE_HASH);
  if (!correct) {
    await progressiveDelay(attempt.count);
    return {
      ok: false,
      error: `Incorrect code. ${plural(attempt.remaining, 'try', 'tries')} left.`,
    };
  }

  await clearAttempts('reset');
  return { ok: true };
}
