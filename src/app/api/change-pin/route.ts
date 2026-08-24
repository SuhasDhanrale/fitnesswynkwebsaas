import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  bucketFor,
  bumpDeviceTrustVersion,
  clearAttempts,
  consumeAttempt,
  fetchPinRecord,
  isDeviceTrusted,
  progressiveDelay,
} from '@/lib/pinGuard';
import { sql } from '@/lib/db';
import { assertAppSession, setDeviceCookie } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertAppSession();
  } catch {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { currentPin, newPin, forgetDevices } = await req.json();

    if (
      !currentPin || typeof currentPin !== 'string' || !/^\d{4}$/.test(currentPin) ||
      !newPin || typeof newPin !== 'string' || !/^\d{4}$/.test(newPin)
    ) {
      return NextResponse.json({ ok: false, error: 'Invalid PIN format' }, { status: 400 });
    }

    const record = await fetchPinRecord();
    if (!record) {
      return NextResponse.json({ ok: false, error: 'PIN record not found' }, { status: 500 });
    }

    const bucket = bucketFor(isDeviceTrusted(record));

    const attempt = await consumeAttempt(bucket);
    // No delay on an already-blocked attempt: the counter is doing the work, and
    // holding the function open would only burn serverless time at our expense.
    if (!attempt.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many attempts. Try again in a little while.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(attempt.resetInSeconds),
            'X-RateLimit-Remaining': '0',
          },
        }
      );
    }

    const isValid = await bcrypt.compare(currentPin, record.hash);
    if (!isValid) {
      await progressiveDelay(attempt.count);
      return NextResponse.json(
        { ok: false, error: 'Current PIN is incorrect' },
        { headers: { 'X-RateLimit-Remaining': String(attempt.remaining) } }
      );
    }

    const newHashedPin = await bcrypt.hash(newPin, 10);
    await sql`update public.app_pin set pin = ${newHashedPin} where id = 1`;
    await clearAttempts(bucket);

    // Changing the PIN does not un-trust devices on its own — routine PIN
    // rotation shouldn't cost every device its recognition. Opt in when the old
    // PIN may have been seen by someone who shouldn't have it.
    if (forgetDevices === true) {
      await bumpDeviceTrustVersion();
      const updated = await fetchPinRecord();
      // Keep the device doing the change recognised, or whoever just rotated
      // the PIN would immediately land in the unknown-device budget.
      if (updated) setDeviceCookie(updated.trustVersion);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[change-pin] Failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
