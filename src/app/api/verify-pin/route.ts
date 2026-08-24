import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  bucketFor,
  clearAttempts,
  consumeAttempt,
  fetchPinRecord,
  isDeviceTrusted,
  progressiveDelay,
} from '@/lib/pinGuard';
import { setDeviceCookie, setSessionCookie } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { pin } = await req.json();

    if (!pin || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      return NextResponse.json({ ok: false, error: 'Invalid PIN format' }, { status: 400 });
    }

    const record = await fetchPinRecord();
    if (!record) {
      return NextResponse.json({ ok: false, error: 'PIN record not found' }, { status: 500 });
    }

    // Known device (has passed the PIN before) vs the open internet. The two
    // get very different allowances — see POLICY in src/lib/pinGuard.ts.
    const trusted = isDeviceTrusted(record);
    const bucket = bucketFor(trusted);

    // Consume before checking, so parallel requests cannot slip past the limit.
    const attempt = await consumeAttempt(bucket);
    // No delay on an already-blocked attempt: the counter is doing the work, and
    // holding the function open would only burn serverless time at our expense.
    if (!attempt.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: trusted
            ? 'Too many attempts. Try again in a little while.'
            : 'Too many attempts from unrecognised devices. Try again tomorrow.',
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(attempt.resetInSeconds),
            'X-RateLimit-Remaining': '0',
          },
        }
      );
    }

    const correct = await bcrypt.compare(pin, record.hash);

    if (!correct) {
      await progressiveDelay(attempt.count);
      return NextResponse.json(
        { ok: false },
        { headers: { 'X-RateLimit-Remaining': String(attempt.remaining) } }
      );
    }

    await clearAttempts(bucket);
    setSessionCookie();
    // Refresh the 90-day window on every success, so a device in daily use
    // never falls back to the unknown-device budget.
    setDeviceCookie(record.trustVersion);

    return NextResponse.json(
      { ok: true },
      { headers: { 'X-RateLimit-Remaining': String(attempt.max) } }
    );
  } catch (error) {
    // Fail closed: a counter we cannot reach must not become an open door.
    console.error('[verify-pin] Failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
