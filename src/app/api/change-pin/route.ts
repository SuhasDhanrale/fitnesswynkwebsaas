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
import { assertOwner, setDeviceCookie } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  // Owners only: PINs are the keys to the money.
  let session;
  try {
    session = await assertOwner();
  } catch {
    return NextResponse.json({ ok: false, error: 'Only an owner can change PINs' }, { status: 403 });
  }

  try {
    // `target` picks which PIN changes. Either way `currentPin` is the OWNER
    // PIN — an admin PIN is never enough to change anything.
    const { currentPin, newPin, forgetDevices, target: rawTarget } = await req.json();
    const target: 'owner' | 'admin' = rawTarget === 'admin' ? 'admin' : 'owner';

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

    const bucket = bucketFor(await isDeviceTrusted(record));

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
        { ok: false, error: 'Owner PIN is incorrect' },
        { headers: { 'X-RateLimit-Remaining': String(attempt.remaining) } }
      );
    }

    // The two PINs must differ, or an admin would get into the owner profiles.
    const otherHash = target === 'owner' ? record.adminHash : record.hash;
    if (otherHash && (await bcrypt.compare(newPin, otherHash))) {
      await clearAttempts(bucket);
      return NextResponse.json({
        ok: false,
        error: 'The owner PIN and the admin PIN must be different',
      });
    }

    const newHashedPin = await bcrypt.hash(newPin, 10);
    if (target === 'owner') {
      await sql`update public.app_pin set pin = ${newHashedPin} where id = 1`;
    } else {
      await sql`update public.app_pin set admin_pin = ${newHashedPin} where id = 1`;
    }
    await clearAttempts(bucket);

    // Who changed it — never the PIN itself.
    try {
      await sql`
        insert into public.audit_log (staff_name, action, details)
        values (${session.name}, ${target === 'owner' ? 'Changed Owner PIN' : 'Changed Admin PIN'}, null)
      `;
    } catch (logError) {
      console.error('[audit_log] Failed to write:', logError instanceof Error ? logError.message : logError);
    }

    // Changing the PIN does not un-trust devices on its own — routine PIN
    // rotation shouldn't cost every device its recognition. Opt in when the old
    // PIN may have been seen by someone who shouldn't have it.
    if (forgetDevices === true) {
      await bumpDeviceTrustVersion();
      const updated = await fetchPinRecord();
      // Keep the device doing the change recognised, or whoever just rotated
      // the PIN would immediately land in the unknown-device budget.
      if (updated) await setDeviceCookie(updated.trustVersion);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[change-pin] Failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
