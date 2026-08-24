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

type SessionPayload = {
  v: 1;
  iat: number;
  exp: number;
  nonce: string;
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

export function createSessionToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    v: 1,
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS,
    nonce: crypto.randomBytes(16).toString('hex'),
  };
  const encodedPayload = base64Url(JSON.stringify(payload));
  return `${encodedPayload}.${sign(encodedPayload)}`;
}

export function isValidSessionToken(token: string | undefined): boolean {
  if (!token) return false;

  const [encodedPayload, signature, extra] = token.split('.');
  if (!encodedPayload || !signature || extra) return false;
  if (!safeEqual(signature, sign(encodedPayload))) return false;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SessionPayload;
    return payload.v === 1 && payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function setSessionCookie(): void {
  cookies().set(COOKIE_NAME, createSessionToken(), {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(): void {
  cookies().set(COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export function hasAppSession(): boolean {
  return isValidSessionToken(cookies().get(COOKIE_NAME)?.value);
}

export function assertAppSession(): void {
  if (!hasAppSession()) {
    throw new Error('Unauthorized');
  }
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

export function setDeviceCookie(trustVersion: number): void {
  const payload: DevicePayload = {
    v: 1,
    exp: Math.floor(Date.now() / 1000) + DEVICE_MAX_AGE_SECONDS,
    tv: trustVersion,
    nonce: crypto.randomBytes(16).toString('hex'),
  };
  const encodedPayload = base64Url(JSON.stringify(payload));

  cookies().set(DEVICE_COOKIE_NAME, `${encodedPayload}.${signDevice(encodedPayload)}`, {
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
export function readDeviceTrustVersion(): number | null {
  const token = cookies().get(DEVICE_COOKIE_NAME)?.value;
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
