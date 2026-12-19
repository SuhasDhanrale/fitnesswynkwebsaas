import 'server-only';

import { sql } from './db';
import { readDeviceTrustVersion, type StaffRole } from './session';

/**
 * PIN door policy.
 *
 * A 4-digit PIN has 10,000 combinations, which is plenty *provided* the number
 * of guesses anyone can make is small. The counter is what makes that true, so
 * it lives in Postgres (shared by every serverless instance) rather than in
 * process memory, and it is counted globally rather than per-IP — there is one
 * gym and one shared PIN, and rotating IP addresses costs an attacker nothing.
 *
 * Devices that have entered the correct PIN before get a generous hourly
 * allowance so staff are never locked out of their own app. Everyone else —
 * which is to say the open internet — gets 5 tries a day. At that rate working
 * through 10,000 PINs takes roughly five and a half years.
 */
const POLICY = {
  // Deliberately roomy. This bucket is shared by every trusted device, so a
  // tight limit would let one person fumbling the PIN on the front desk tablet
  // lock the whole team out. It only bites after N failures with no successful
  // login in between — a correct PIN wipes the count — and the real answer to a
  // stolen device is "Forget all other devices", which drops it to `unknown`.
  trusted: { max: 10, windowMs: 60 * 60 * 1000 },
  // Global on purpose: rotating IP addresses or browsers costs an attacker
  // nothing, so every unrecognised device shares one counter.
  unknown: { max: 5, windowMs: 24 * 60 * 60 * 1000 },
  // The Danger Zone reset code. Whoever is typing it is already past the PIN,
  // so this is not a door — it is a brake on the accidental tap, and on anyone
  // idly guessing at an unlocked front-desk tablet. Tight on purpose: nobody
  // needs six tries to type a code they were told, and a wrong one costs
  // nothing but a wait.
  reset: { max: 5, windowMs: 60 * 60 * 1000 },
} as const;

type Bucket = keyof typeof POLICY;

export interface PinAttemptState {
  bucket: Bucket;
  /** Failures recorded in the current window, including this attempt. */
  count: number;
  max: number;
  remaining: number;
  allowed: boolean;
  resetInSeconds: number;
}

export interface PinRecord {
  /** Owner PIN (bcrypt). */
  hash: string;
  /** Admin PIN (bcrypt), or null until an owner sets one — admins cannot log in then. */
  adminHash: string | null;
  trustVersion: number;
}

export interface StaffLoginProfile {
  id: number;
  name: string;
  role: StaffRole;
}

/**
 * The stored PIN hash and the current device-trust version, in one round trip.
 * Returns null when the app_pin row is missing.
 */
export async function fetchPinRecord(): Promise<PinRecord | null> {
  const rows = await sql`
    select pin, admin_pin, device_trust_version
    from public.app_pin
    where id = 1
    limit 1
  `;
  const row = rows[0];
  if (!row?.pin) return null;

  return {
    hash: row.pin as string,
    adminHash: (row.admin_pin as string | null) ?? null,
    trustVersion: Number(row.device_trust_version ?? 1),
  };
}

/** The PIN hash a given role logs in with. */
export function hashForRole(record: PinRecord, role: StaffRole): string | null {
  return role === 'owner' ? record.hash : record.adminHash;
}

export async function fetchLoginProfile(profileId: number): Promise<StaffLoginProfile | null> {
  const rows = await sql`
    select id, name, role
    from public.staff_profiles
    where id = ${profileId}
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    name: String(row.name),
    role: row.role === 'admin' ? 'admin' : 'owner',
  };
}

/**
 * Whether this browser carries a device cookie that still matches the current
 * trust version. A "Forget all devices" bump makes every existing cookie stale,
 * which drops those devices back to the unknown-device budget.
 */
export async function isDeviceTrusted(record: PinRecord): Promise<boolean> {
  const cookieVersion = await readDeviceTrustVersion();
  return cookieVersion !== null && cookieVersion === record.trustVersion;
}

/**
 * Atomically record one attempt against a bucket and return the resulting
 * state.
 *
 * Counting happens BEFORE the PIN is checked, deliberately. Reading the counter
 * first and incrementing only on failure leaves a gap where a burst of parallel
 * requests all read the same low count and all get through; consuming up front
 * closes it. A correct PIN clears the bucket immediately afterwards, so honest
 * logins never accumulate.
 *
 * The single INSERT ... ON CONFLICT also rolls the window over, so an expired
 * window resets to 1 rather than piling onto a stale count.
 */
export async function consumeAttempt(bucket: Bucket): Promise<PinAttemptState> {
  const { max, windowMs } = POLICY[bucket];
  const now = Date.now();

  const rows = await sql`
    insert into public.pin_attempts (bucket, fail_count, window_start)
    values (${bucket}, 1, ${now})
    on conflict (bucket) do update
      set fail_count = case
            when public.pin_attempts.window_start + ${windowMs} <= ${now} then 1
            else public.pin_attempts.fail_count + 1
          end,
          window_start = case
            when public.pin_attempts.window_start + ${windowMs} <= ${now} then ${now}
            else public.pin_attempts.window_start
          end,
          updated_at = now()
    returning fail_count, window_start
  `;

  const count = Number(rows[0]?.fail_count ?? 1);
  const windowStart = Number(rows[0]?.window_start ?? now);

  return {
    bucket,
    count,
    max,
    remaining: Math.max(0, max - count),
    allowed: count <= max,
    resetInSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
  };
}

/** Wipe a bucket after a correct PIN. */
export async function clearAttempts(bucket: Bucket): Promise<void> {
  await sql`delete from public.pin_attempts where bucket = ${bucket}`;
}

/**
 * A pause that doubles with each failure in the window, capped at 4 seconds.
 * Invisible to someone typing the right PIN; a heavy tax on a script working
 * through the keyspace. Defence in depth — the counter above is the real limit.
 */
export async function progressiveDelay(failCount: number): Promise<void> {
  const ms = Math.min(250 * 2 ** Math.max(0, failCount - 1), 4000);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Invalidate every trusted device cookie at once — the "Forget all devices"
 * button, for when a tablet or phone goes missing.
 */
export async function bumpDeviceTrustVersion(): Promise<void> {
  await sql`
    update public.app_pin
    set device_trust_version = device_trust_version + 1
    where id = 1
  `;
}

export function bucketFor(trusted: boolean): Bucket {
  return trusted ? 'trusted' : 'unknown';
}
