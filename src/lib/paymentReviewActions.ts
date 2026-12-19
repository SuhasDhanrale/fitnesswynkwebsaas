'use server';

import { sql } from './db';
import { assertOwner } from './session';

/**
 * Owner-only fixes for double entries.
 *
 * Nothing here deletes a payment. Cancelling stamps it so every total skips
 * it while the row stays visible, crossed out, with who did it and when. The
 * member's plan, expiry and dues are left alone: a double entry repeated the
 * same plan, so the member record is already right.
 */

type ActionResult = { error?: string };

async function guard(): Promise<{ name: string; error?: undefined } | { name?: undefined; error: string }> {
  try {
    return { name: (await assertOwner()).name };
  } catch (error) {
    const forbidden = error instanceof Error && error.message === 'Forbidden';
    return { error: forbidden ? 'Only an owner can do this.' : 'Unauthorized' };
  }
}

async function audit(staffName: string, action: string, details: Record<string, unknown>) {
  try {
    await sql`
      insert into public.audit_log (staff_name, action, details)
      values (${staffName}, ${action}, ${JSON.stringify(details)}::jsonb)
    `;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[audit_log] Failed to write:', message);
  }
}

export async function cancelPayment(paymentId: string, reason: string): Promise<ActionResult> {
  const who = await guard();
  if (who.error !== undefined) return { error: who.error };

  try {
    const rows = await sql`
      update public.payments
         set cancelled_at = ${Date.now()},
             cancelled_by = ${who.name},
             cancel_reason = ${reason.trim() || 'Double entry'}
       where id = ${paymentId}::uuid
         and cancelled_at is null
      returning member_name, amount, payment_mode, timestamp
    `;
    if (rows.length === 0) return { error: 'This payment was already cancelled.' };

    const r = rows[0];
    await audit(who.name, 'Cancelled Payment', {
      paymentId,
      memberName: r.member_name,
      amount: Number(r.amount),
      mode: r.payment_mode,
      loggedAt: Number(r.timestamp),
      reason: reason.trim() || 'Double entry',
    });
    return {};
  } catch (error) {
    console.error('[cancelPayment] Failed:', error instanceof Error ? error.message : error);
    return { error: 'Something went wrong. Please try again.' };
  }
}

/** "Not a double, keep both": these payments are never flagged against each other again. */
export async function markNotDouble(paymentIds: string[]): Promise<ActionResult> {
  const who = await guard();
  if (who.error !== undefined) return { error: who.error };
  if (paymentIds.length < 2) return { error: 'Nothing to mark.' };

  try {
    await sql`
      update public.payments
         set duplicate_checked_at = ${Date.now()}
       where id = any(${paymentIds}::uuid[])
    `;
    await audit(who.name, 'Marked Payments Not Double', { paymentIds });
    return {};
  } catch (error) {
    console.error('[markNotDouble] Failed:', error instanceof Error ? error.message : error);
    return { error: 'Something went wrong. Please try again.' };
  }
}
