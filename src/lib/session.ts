import 'server-only';

import crypto from 'crypto';
import { cookies } from 'next/headers';

const COOKIE_NAME = 'guddy_session';
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

// A device that has entered the correct PIN once stays recognised for 90 days,
// refreshed on every successful login — so the gym's own tablet effectively
// never falls out of the trusted set. See src/lib/pinGuard.ts for why that
// matters: unknown devices get a far stricter attempt budget.
const DEVICE_COOKIE_NAME = 'guddy_device';
const DEVICE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

export type StaffRole = 'owner' | 'admin';

export interface AppSession {
  role: StaffRole;
  profileId: number;
  name: string;
}

// v2 carries WHO is logged in and their role. v1 tokens (shared PIN, no
// identity) are rejected, so everyone logs in once more after this ships.
type SessionPayload = {
  v: 2;
  iat: number;
  exp: number;
  nonce: string;
  role: StaffRole;
  pid: number;
  name: string;
};

type DevicePayload = {
  v: 1;
  exp: number;
  /** device_trust_version at issue time — "Forget all devices" bumps it. */
  tv: number;
  nonce: string;
};

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function getSessionSecret(): string {
  const secret = process.env.APP_SESSION_SECRET;
  if (!secret) {
    throw new Error('APP_SESSION_SECRET is not set. Add a strong secret to your environment.');
  }
  return secret;
}

function sign(payload: string): string {
  return base64Url(crypto.createHmac('sha256', getSessionSecret()).update(payload).digest());
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function createSessionToken(session: AppSession): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    v: 2,
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS,
    nonce: crypto.randomBytes(16).toString('hex'),
    role: session.role,
    pid: session.profileId,
    name: session.name,
  };
  const encodedPayload = base64Url(JSON.stringify(payload));
  return `${encodedPayload}.${sign(encodedPayload)}`;
}

export function parseSessionToken(token: string | undefined): AppSession | null {
  if (!token) return null;

  const [encodedPayload, signature, extra] = token.split('.');
  if (!encodedPayload || !signature || extra) return null;
  if (!safeEqual(signature, sign(encodedPayload))) return null;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SessionPayload;
    if (payload.v !== 2) return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    if (payload.role !== 'owner' && payload.role !== 'admin') return null;
    return { role: payload.role, profileId: Number(payload.pid), name: String(payload.name) };
  } catch {
    return null;
  }
}

export function isValidSessionToken(token: string | undefined): boolean {
  return parseSessionToken(token) !== null;
}

export async function setSessionCookie(session: AppSession): Promise<void> {
  (await cookies()).set(COOKIE_NAME, createSessionToken(session), {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export async function getAppSession(): Promise<AppSession | null> {
  return parseSessionToken((await cookies()).get(COOKIE_NAME)?.value);
}

export async function hasAppSession(): Promise<boolean> {
  return (await getAppSession()) !== null;
}

export async function assertAppSession(): Promise<AppSession> {
  const session = await getAppSession();
  if (!session) {
    throw new Error('Unauthorized');
  }
  return session;
}

/**
 * Money and admin-only controls. The role comes from the signed cookie, never
 * from the browser, so hiding a menu item is not what keeps staff out — this is.
 */
export async function assertOwner(): Promise<AppSession> {
  const session = await assertAppSession();
  if (session.role !== 'owner') {
    throw new Error('Forbidden');
  }
  return session;
}

export async function isOwnerSession(): Promise<boolean> {
  return (await getAppSession())?.role === 'owner';
}

/* -------------------------------------------------------------------------- */
/* Trusted devices                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Device tokens are signed over a 'device|' prefix so a session token can never
 * be replayed as a device token (or the reverse) even though both use the same
 * secret.
 */
function signDevice(payload: string): string {
  return base64Url(
    crypto.createHmac('sha256', getSessionSecret()).update(`device|${payload}`).digest()
  );
}

export async function setDeviceCookie(trustVersion: number): Promise<void> {
  const payload: DevicePayload = {
    v: 1,
    exp: Math.floor(Date.now() / 1000) + DEVICE_MAX_AGE_SECONDS,
    tv: trustVersion,
    nonce: crypto.randomBytes(16).toString('hex'),
  };
  const encodedPayload = base64Url(JSON.stringify(payload));

  (await cookies()).set(DEVICE_COOKIE_NAME, `${encodedPayload}.${signDevice(encodedPayload)}`, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: DEVICE_MAX_AGE_SECONDS,
  });
}

/**
 * The trust version this browser was last recognised under, or null if it
 * carries no valid device cookie. The caller compares it against the current
 * version in the database — a mismatch means "Forget all devices" has been used
 * since, so the device counts as unknown again.
 */
export async function readDeviceTrustVersion(): Promise<number | null> {
  const token = (await cookies()).get(DEVICE_COOKIE_NAME)?.value;
  if (!token) return null;

  const [encodedPayload, signature, extra] = token.split('.');
  if (!encodedPayload || !signature || extra) return null;
  if (!safeEqual(signature, signDevice(encodedPayload))) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as DevicePayload;
    if (payload.v !== 1) return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return typeof payload.tv === 'number' ? payload.tv : null;
  } catch {
    return null;
  }
}
