import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  bucketFor,
  clearAttempts,
  consumeAttempt,
  fetchLoginProfile,
  fetchPinRecord,
  hashForRole,
  isDeviceTrusted,
  progressiveDelay,
} from '@/lib/pinGuard';
import { getAppSession, setDeviceCookie, setSessionCookie, type StaffRole } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { pin, profileId, purpose } = await req.json();

    if (!pin || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      return NextResponse.json({ ok: false, error: 'Invalid PIN format' }, { status: 400 });
    }

    // Three uses:
    //  - a profile login: the profile's role decides which PIN it must match;
    //  - purpose 'owner': the owner PIN alone, used by "Add Profile" on the
    //    picker. It grants an owner session with no profile behind it, which
    //    the picker ends as soon as the profile has been added;
    //  - purpose 'confirm': re-check the PIN of whoever is ALREADY logged in
    //    (before deleting a member, correcting a payment, changing a PIN). It
    //    never changes who is logged in.
    const ownerCheck = purpose === 'owner';
    const confirmCheck = purpose === 'confirm';
    const current = confirmCheck ? await getAppSession() : null;
    if (confirmCheck && !current) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (!ownerCheck && !confirmCheck && !(Number.isInteger(profileId) && profileId > 0)) {
      return NextResponse.json({ ok: false, error: 'Choose a profile' }, { status: 400 });
    }

    const record = await fetchPinRecord();
    if (!record) {
      return NextResponse.json({ ok: false, error: 'PIN record not found' }, { status: 500 });
    }

    // Known device (has passed the PIN before) vs the open internet. The two
    // get very different allowances — see POLICY in src/lib/pinGuard.ts.
    const trusted = await isDeviceTrusted(record);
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

    const loginCheck = !ownerCheck && !confirmCheck;
    const profile = loginCheck ? await fetchLoginProfile(profileId) : null;
    if (loginCheck && !profile) {
      return NextResponse.json({ ok: false, error: 'Profile not found' }, { status: 404 });
    }

    const role: StaffRole = current ? current.role : profile ? profile.role : 'owner';
    const expectedHash = hashForRole(record, role);
    // No admin PIN set yet means admin profiles stay locked — fail closed.
    const correct = expectedHash ? await bcrypt.compare(pin, expectedHash) : false;

    if (!correct) {
      await progressiveDelay(attempt.count);
      return NextResponse.json(
        { ok: false },
        { headers: { 'X-RateLimit-Remaining': String(attempt.remaining) } }
      );
    }

    await clearAttempts(bucket);
    const name = current ? current.name : profile ? profile.name : 'Owner';
    if (!confirmCheck) {
      await setSessionCookie({ role, profileId: profile ? profile.id : 0, name });
    }
    // Refresh the 90-day window on every success, so a device in daily use
    // never falls back to the unknown-device budget.
    await setDeviceCookie(record.trustVersion);

    return NextResponse.json(
      { ok: true, role, name },
      { headers: { 'X-RateLimit-Remaining': String(attempt.max) } }
    );
  } catch (error) {
    // Fail closed: a counter we cannot reach must not become an open door.
    console.error('[verify-pin] Failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
