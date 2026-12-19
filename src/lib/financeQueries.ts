'use server';

import { sql } from './db';
import { assertOwner } from './session';
import { Payment } from '@/types';

/**
 * Reads behind the Finances > Payments screen: a period (a month or a custom
 * range), a year of month totals, pending dues, and double-entry groups.
 *
 * Every function is owner-only — admins never see earnings.
 *
 * Periods arrive as epoch-ms boundaries worked out in the browser, which runs
 * on the gym's own clock (IST). The server runs in UTC, so letting it decide
 * where "December" starts would shift every month by five and a half hours.
 */

type Row = Record<string, unknown>;

/** Two payments logged this close together with a different plan start date
 *  still get a "please check" tag. */
const CHECK_WINDOW_MS = 10 * 60 * 1000;

function mapPayment(p: Row): Payment {
  return {
    id: p.id as string,
    memberId: p.member_id as string,
    memberName: p.member_name as string,
    amount: Number(p.amount),
    paymentMode: p.payment_mode as 'Cash' | 'UPI',
    planName: p.plan_name as string,
    batch: p.batch as string,
    startDate: Number(p.start_date),
    endDate: Number(p.end_date),
    notes: (p.notes as string) || '',
    timestamp: Number(p.timestamp),
    isEdited: (p.is_edited as boolean) ?? false,
    cancelledAt: p.cancelled_at == null ? null : Number(p.cancelled_at),
    cancelledBy: (p.cancelled_by as string) || '',
    cancelReason: (p.cancel_reason as string) || '',
    duplicateCheckedAt: p.duplicate_checked_at == null ? null : Number(p.duplicate_checked_at),
    doubleFlag: (p.double_flag as 'likely' | 'check' | null) ?? null,
  };
}

/*
 * When are two payments `p` and `q` a possible double entry?
 *   - same member and same amount, neither cancelled;
 *   - not both already marked "not a double" by an owner (a NEW repeat of an
 *     old, checked payment is still flagged);
 *   - not one Cash + UPI split saved together (same moment, different mode);
 *   - 'likely': same plan start date — the same plan was logged twice;
 *   - 'check' : logged within CHECK_WINDOW_MS with a different start date.
 * Kept as SQL fragments so the list and the review dialog agree exactly.
 */
const PAIR_SQL = `
  q.id <> p.id
  and q.member_id = p.member_id
  and q.amount = p.amount
  and q.cancelled_at is null
  and not (p.duplicate_checked_at is not null and q.duplicate_checked_at is not null)
  and not (q.timestamp = p.timestamp and q.payment_mode <> p.payment_mode)
`;
const LIKELY_SQL = `q.start_date = p.start_date`;
const CHECK_SQL = `q.start_date <> p.start_date and abs(q.timestamp - p.timestamp) <= ${CHECK_WINDOW_MS}`;

const DOUBLE_FLAG_SQL = `
  case
    when p.cancelled_at is not null then null
    when exists (select 1 from public.payments q where ${PAIR_SQL} and ${LIKELY_SQL}) then 'likely'
    when exists (select 1 from public.payments q where ${PAIR_SQL} and ${CHECK_SQL}) then 'check'
    else null
  end as double_flag
`;

export interface FinancePeriod {
  /** Every payment in the period, newest first, cancelled ones included. */
  payments: Payment[];
  /** Totals below never include cancelled payments. */
  collected: number;
  cash: number;
  upi: number;
  count: number;
  /** Collected in the comparison period, or null when none was asked for. */
  previousCollected: number | null;
}

/** Payments in [fromMs, toMs). Pass a comparison range to get previousCollected. */
export async function fetchFinancePeriod(
  fromMs: number,
  toMs: number,
  prevFromMs?: number,
  prevToMs?: number
): Promise<FinancePeriod> {
  await assertOwner();

  const rows = await sql.query(
    `select p.*, ${DOUBLE_FLAG_SQL}
       from public.payments p
      where p.timestamp >= $1 and p.timestamp < $2
      order by p.timestamp desc`,
    [fromMs, toMs]
  ) as Row[];
  const payments = rows.map(mapPayment);

  let collected = 0, cash = 0, upi = 0, count = 0;
  for (const p of payments) {
    if (p.cancelledAt) continue;
    collected += p.amount;
    if (p.paymentMode === 'Cash') cash += p.amount; else upi += p.amount;
    count += 1;
  }

  let previousCollected: number | null = null;
  if (prevFromMs !== undefined && prevToMs !== undefined) {
    const prev = await sql`
      select coalesce(sum(amount), 0) as total
        from public.payments
       where timestamp >= ${prevFromMs} and timestamp < ${prevToMs}
         and cancelled_at is null
    ` as Row[];
    previousCollected = Number(prev[0]?.total ?? 0);
  }

  return { payments, collected, cash, upi, count, previousCollected };
}

/** Expenses dated in [fromMs, toMs). */
export async function fetchExpenseTotal(fromMs: number, toMs: number): Promise<number> {
  await assertOwner();

  const rows = await sql`
    select coalesce(sum(amount), 0) as total
      from public.expenses
     where date >= ${fromMs} and date < ${toMs}
  ` as Row[];
  return Number(rows[0]?.total ?? 0);
}

/**
 * Collected per month for one year. `boundaries` holds 13 epoch-ms values:
 * the start of each month and the start of the next year.
 */
export async function fetchFinanceYear(boundaries: number[]): Promise<number[]> {
  await assertOwner();
  if (boundaries.length !== 13) throw new Error('Expected 13 month boundaries');

  const rows = await sql`
    select timestamp, amount
      from public.payments
     where timestamp >= ${boundaries[0]} and timestamp < ${boundaries[12]}
       and cancelled_at is null
  ` as Row[];

  const months = new Array(12).fill(0);
  for (const r of rows) {
    const ts = Number(r.timestamp);
    for (let m = 0; m < 12; m++) {
      if (ts >= boundaries[m] && ts < boundaries[m + 1]) {
        months[m] += Number(r.amount);
        break;
      }
    }
  }
  return months;
}

export interface PendingDue {
  memberId: string;
  name: string;
  phone: string;
  planName: string;
  dueAmount: number;
  /** Start of the plan the money is owed on. */
  since: number;
}

/** Everyone who still owes money right now, biggest amount first. */
export async function fetchPendingDues(): Promise<PendingDue[]> {
  await assertOwner();

  const rows = await sql`
    select id, name, phone_number, plan_name, due_amount, start_date
      from public.members
     where due_amount > 0
     order by due_amount desc, name
  ` as Row[];
  return rows.map((m) => ({
    memberId: m.id as string,
    name: m.name as string,
    phone: (m.phone_number as string) || '',
    planName: (m.plan_name as string) || '',
    dueAmount: Number(m.due_amount),
    since: Number(m.start_date),
  }));
}

/**
 * A flagged payment together with the payments it may duplicate, oldest
 * first. Partners can fall outside the month being viewed.
 */
export async function fetchDoubleGroup(paymentId: string): Promise<Payment[]> {
  await assertOwner();

  const rows = await sql.query(
    `select q.*
       from public.payments p
       join public.payments q
         on q.id = p.id
         or ((${PAIR_SQL}) and ((${LIKELY_SQL}) or (${CHECK_SQL})))
      where p.id = $1::uuid
      order by q.timestamp asc`,
    [paymentId]
  ) as Row[];
  return rows.map(mapPayment);
}
