'use server';

import { sql } from './db';
import { assertAppSession, assertOwner, isOwnerSession } from './session';
import { daysUntilBirthday, turningAge } from './dateUtils';
import {
  Attendance,
  Enquiry,
  EnquiryRemark,
  EnquiryStatus,
  Expense,
  GymSettings,
  Member,
  MemberBirthday,
  Payment,
  ScheduledExpense,
  Task,
} from '@/types';

type Row = Record<string, unknown>;

export interface DashboardStats {
  active_members: number;
  present_today: number;
  expiring_soon: number;
  expired_members: number;
  monthly_collection: number;
}

export interface FinanceStats {
  this_month_income: number;
  last_month_income: number;
  all_time_income: number;
  this_month_expenses: number;
  last_month_expenses: number;
  all_time_expenses: number;
}

export interface FinanceSummaryMonth {
  month_label: string;
  month_start: number;
  income: number;
  expenses: number;
}

export interface StaffProfile {
  id: number;
  name: string;
  avatar_color: string;
  role: 'owner' | 'admin';
}

export interface MemberRenewalDetails {
  plan_name: string;
  batch: string;
  duration_label: string;
  expiry_date: number;
}

interface UseMembersOptions {
  search?: string;
  status?: 'All' | 'Active' | 'OnHold' | 'Expired' | 'Cancelled' | 'Inactive' | 'ConsentPending';
  plan?: string;
  page?: number;
  /** Omit to get every matching member. No screen pages through members, so a
   *  default cap silently hid the oldest members from Attendance and the list. */
  pageSize?: number;
}

async function requireSession(): Promise<void> {
  await assertAppSession();
}

/**
 * Earnings and spending are for owners only. Throwing here (not just hiding a
 * menu link) is what keeps an admin who types /finances from seeing anything.
 */
async function requireOwner(): Promise<void> {
  await assertOwner();
}

function mapMember(m: Row): Member {
  return {
    id: m.id as string,
    name: m.name as string,
    phoneNumber: m.phone_number as string,
    planName: m.plan_name as string,
    batch: m.batch as string,
    startDate: Number(m.start_date),
    expiryDate: Number(m.expiry_date),
    durationLabel: m.duration_label as string,
    notes: (m.notes as string) || '',
    dueAmount: Number(m.due_amount || 0),
    status: (m.status as Member['status']) || 'active',
    cancellationNote: (m.cancellation_note as string) || null,
    cancellationDate: m.cancellation_date ? Number(m.cancellation_date) : null,
    birthDay: m.birth_day != null ? Number(m.birth_day) : null,
    birthMonth: m.birth_month != null ? Number(m.birth_month) : null,
    birthYear: m.birth_year != null ? Number(m.birth_year) : null,
    instagramHandle: (m.instagram_handle as string) || null,
    referredByMemberId: (m.referred_by_member_id as string) || null,
    referredByName: (m.referred_by_name as string) || null,
    consentFormSigned: Boolean(m.consent_form_signed),
    consentSignedAt: m.consent_signed_at ? Number(m.consent_signed_at) : null,
  };
}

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
  };
}

function mapExpense(e: Row): Expense {
  return {
    id: e.id as string,
    title: e.title as string,
    amount: Number(e.amount),
    date: Number(e.date),
    notes: (e.notes as string) || '',
    category: (e.category as string) || 'General',
  };
}

const num = (v: unknown): number | undefined =>
  v === null || v === undefined ? undefined : Number(v);

function mapEnquiry(e: Row): Enquiry {
  const status = ((e.status as EnquiryStatus) || 'new') as EnquiryStatus;

  return {
    id: e.id as string,
    name: e.name as string,
    phoneNumber: e.phone_number as string,
    planOfInterest: (e.plan_of_interest as string) || '',
    notes: (e.notes as string) || '',
    isConverted: status === 'converted',
    timestamp: Number(e.timestamp),
    location: (e.location as string) || undefined,
    source: (e.source as string) || undefined,

    status,
    leadQuality: (e.lead_quality as Enquiry['leadQuality']) || undefined,
    enquiryDate: num(e.enquiry_date) ?? Number(e.timestamp),

    referredByMemberId: (e.referred_by_member_id as string) || undefined,
    referredByName: (e.referred_by_name as string) || undefined,

    trialBooked: (e.trial_booked as boolean) ?? false,
    trialDate: num(e.trial_date),
    trialTime: (e.trial_time as string) || undefined,
    trialAttended: e.trial_attended === null || e.trial_attended === undefined
      ? undefined
      : (e.trial_attended as boolean),

    lastContactDate: num(e.last_contact_date),
    nextFollowupDate: num(e.next_followup_date),
    expectedJoiningDate: num(e.expected_joining_date),
    convertedDate: num(e.converted_date),

    lostReason: (e.lost_reason as string) || undefined,
    lostNote: (e.lost_note as string) || undefined,
    lostDate: num(e.lost_date),

    latestRemark: (e.latest_remark as string) || undefined,
    latestRemarkDate: num(e.latest_remark_date),
    remarkCount: Number(e.remark_count ?? 0),
  };
}

function mapTask(t: Row): Task {
  return {
    id: t.id as string,
    title: t.title as string,
    description: (t.description as string) || '',
    assignee: (t.assignee as string) || 'Admin',
    status: t.status as Task['status'],
    priority: t.priority as Task['priority'],
    dueDate: t.due_date ? Number(t.due_date) : null,
    timestamp: Number(t.timestamp),
  };
}

export async function fetchMembers(opts: UseMembersOptions = {}): Promise<{ data: Member[]; count: number }> {
  await requireSession();

  const { search = '', status = 'All', plan = 'All', page = 0, pageSize } = opts;
  const where: string[] = [];
  const params: unknown[] = [];

  if (search) {
    params.push(`%${search}%`);
    where.push(`(name ilike $${params.length} or phone_number ilike $${params.length})`);
  }

  if (status === 'Active') {
    params.push(Date.now());
    where.push(`status = 'active' AND expiry_date > $${params.length}`);
  } else if (status === 'Expired') {
    params.push(Date.now());
    where.push(`status = 'active' AND expiry_date <= $${params.length}`);
  } else if (status === 'OnHold') {
    where.push(`status = 'on_hold'`);
  } else if (status === 'Cancelled') {
    where.push(`status = 'cancelled'`);
  } else if (status === 'Inactive') {
    where.push(`status = 'inactive'`);
  } else if (status === 'ConsentPending') {
    // Paperwork chase list — only worth showing for people still on the roster.
    where.push(`status = 'active' AND consent_form_signed = false`);
  } else {
    // 'All' means the live roster: active + expired. Ended memberships
    // (on hold / cancelled / inactive) surface only under their own filter.
    where.push(`status = 'active'`);
  }

  if (plan !== 'All') {
    params.push(plan);
    where.push(`plan_name = $${params.length}`);
  }

  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const countRows = await sql.query(
    `select count(*)::int as count from public.members ${whereSql}`,
    params
  ) as Row[];

  const dataRows = (pageSize === undefined
    ? await sql.query(`select * from public.members ${whereSql} order by created_at desc`, params)
    : await sql.query(
        `select * from public.members ${whereSql} order by created_at desc limit $${params.length + 1} offset $${params.length + 2}`,
        [...params, pageSize, page * pageSize]
      )) as Row[];

  return { data: dataRows.map(mapMember), count: Number(countRows[0]?.count ?? 0) };
}

/**
 * The renewal chase list: everyone already lapsed plus everyone expiring inside
 * `withinDays`, soonest first.
 *
 * /renewals pulls the whole roster and filters it in the browser, which is fine
 * for a page whose entire job is that list. The dashboard only ever shows the
 * top few, so it asks for a short page and takes the total separately rather
 * than shipping 500 members to render three rows.
 */
export async function fetchExpiringMembers(
  withinDays = 7,
  limit = 20
): Promise<{ data: Member[]; count: number }> {
  await requireSession();

  // Matches /renewals: already expired and expiring inside the window are one
  // list, because both need the same phone call.
  const cutoff = Date.now() + withinDays * 86400000;

  const countRows = await sql`
    select count(*)::int as count from public.members
     where status = 'active' and expiry_date < ${cutoff}
  ` as Row[];

  const dataRows = await sql`
    select * from public.members
     where status = 'active' and expiry_date < ${cutoff}
     order by expiry_date asc
     limit ${limit}
  ` as Row[];

  return { data: dataRows.map(mapMember), count: Number(countRows[0]?.count ?? 0) };
}

export async function fetchMembersList(): Promise<Pick<Member, 'id' | 'name' | 'phoneNumber'>[]> {
  await requireSession();

  const rows = await sql`select id, name, phone_number from public.members order by name` as Row[];
  return rows.map((m) => ({
    id: m.id as string,
    name: m.name as string,
    phoneNumber: m.phone_number as string,
  }));
}

export async function fetchMemberById(memberId: string | null): Promise<Member | null> {
  await requireSession();

  if (!memberId) return null;
  const rows = await sql`select * from public.members where id = ${memberId}::uuid limit 1` as Row[];
  return rows[0] ? mapMember(rows[0]) : null;
}

export async function fetchMemberRenewalDetails(memberId: string): Promise<MemberRenewalDetails | null> {
  await requireSession();

  const rows = await sql`
    select plan_name, batch, duration_label, expiry_date
    from public.members
    where id = ${memberId}::uuid
    limit 1
  ` as Row[];

  if (!rows[0]) return null;
  return {
    plan_name: rows[0].plan_name as string,
    batch: rows[0].batch as string,
    duration_label: rows[0].duration_label as string,
    expiry_date: Number(rows[0].expiry_date),
  };
}

export async function fetchPayments(
  page = 0,
  pageSize = 50,
  search = ''
): Promise<{ data: Payment[]; count: number }> {
  await requireOwner();

  // Cancelled payments (double entries) are left out: this feeds the
  // dashboard's recent list. The Finances page shows them via financeQueries.
  const params: unknown[] = [];
  const where = search
    ? 'where cancelled_at is null and member_name ilike $1'
    : 'where cancelled_at is null';
  if (search) params.push(`%${search}%`);

  const countRows = await sql.query(
    `select count(*)::int as count from public.payments ${where}`,
    params
  ) as Row[];

  const rows = await sql.query(
    `select * from public.payments ${where} order by timestamp desc limit $${params.length + 1} offset $${params.length + 2}`,
    [...params, pageSize, page * pageSize]
  ) as Row[];

  return { data: rows.map(mapPayment), count: Number(countRows[0]?.count ?? 0) };
}

export async function fetchMemberPayments(memberId: string | null): Promise<Payment[]> {
  await requireSession();

  if (!memberId) return [];
  const rows = await sql`
    select * from public.payments
    where member_id = ${memberId}::uuid
    order by timestamp desc
  ` as Row[];
  return rows.map(mapPayment);
}

export async function fetchExpenses(
  page = 0,
  pageSize = 50,
  search = ''
): Promise<{ data: Expense[]; count: number }> {
  await requireOwner();

  const params: unknown[] = [];
  const where = search ? 'where title ilike $1 or notes ilike $1' : '';
  if (search) params.push(`%${search}%`);

  const countRows = await sql.query(
    `select count(*)::int as count from public.expenses ${where}`,
    params
  ) as Row[];

  const rows = await sql.query(
    `select * from public.expenses ${where} order by date desc limit $${params.length + 1} offset $${params.length + 2}`,
    [...params, pageSize, page * pageSize]
  ) as Row[];

  return { data: rows.map(mapExpense), count: Number(countRows[0]?.count ?? 0) };
}

export async function fetchScheduledExpenses(): Promise<ScheduledExpense[]> {
  await requireOwner();

  const rows = await sql`
    select * from public.scheduled_expenses
    order by next_due_date asc
  ` as Row[];
  return rows.map((e) => ({
    id: e.id as string,
    title: e.title as string,
    amount: Number(e.amount),
    category: e.category as string,
    frequency: e.frequency as string,
    notes: e.notes as string,
    next_due_date: Number(e.next_due_date),
    active: e.active as boolean,
  }));
}

export async function fetchEnquiries(): Promise<Enquiry[]> {
  await requireSession();

  // The latest remark is joined in so a card can show "what did we last discuss"
  // without a per-enquiry round trip. Full history comes from fetchEnquiryRemarks.
  const rows = await sql`
    select
      e.*,
      r.note        as latest_remark,
      r.created_at  as latest_remark_date,
      coalesce(rc.remark_count, 0) as remark_count
    from public.enquiries e
    left join lateral (
      select note, created_at
        from public.enquiry_remarks
       where enquiry_id = e.id
       order by created_at desc
       limit 1
    ) r on true
    left join lateral (
      select count(*)::int as remark_count
        from public.enquiry_remarks
       where enquiry_id = e.id
    ) rc on true
    order by coalesce(e.enquiry_date, e.timestamp) desc
  ` as Row[];

  return rows.map(mapEnquiry);
}

export async function fetchEnquiryRemarks(enquiryId: string): Promise<EnquiryRemark[]> {
  await requireSession();

  const rows = await sql`
    select * from public.enquiry_remarks
     where enquiry_id = ${enquiryId}::uuid
     order by created_at desc
  ` as Row[];

  return rows.map((r) => ({
    id: r.id as string,
    enquiryId: r.enquiry_id as string,
    note: r.note as string,
    createdAt: Number(r.created_at),
  }));
}

export async function fetchTodayAttendance(todayMidnight: number): Promise<Attendance[]> {
  await requireSession();

  // `todayMidnight` is computed client-side (getTodayMidnight) and passed in so the
  // read always matches the exact value markAttendance/unmarkAttendance wrote — the
  // server process's own timezone (e.g. UTC on Vercel) can differ from the gym's
  // local timezone, so re-deriving "today" here would silently never match.
  const rows = await sql`
    select a.id, a.member_id, a.date, m.name as member_name
    from public.attendance a
    join public.members m on m.id = a.member_id
    where a.date = ${todayMidnight}
  ` as Row[];

  return rows.map((a) => ({
    id: a.id as string,
    memberId: a.member_id as string,
    memberName: (a.member_name as string) || '',
    date: Number(a.date),
    isPresent: true,
  }));
}

export async function fetchMemberAttendance(memberId: string | null): Promise<Attendance[]> {
  await requireSession();

  if (!memberId) return [];
  const rows = await sql`
    select a.id, a.member_id, a.date, m.name as member_name
    from public.attendance a
    left join public.members m on m.id = a.member_id
    where a.member_id = ${memberId}::uuid
    order by a.date desc
  ` as Row[];

  return rows.map((a) => ({
    id: a.id as string,
    memberId: a.member_id as string,
    memberName: (a.member_name as string) || '',
    date: Number(a.date),
    isPresent: true,
  }));
}

export async function fetchAttendanceTrend(daysBack: number): Promise<{ date: number; count: number }[]> {
  await requireSession();

  const since = Date.now() - daysBack * 24 * 60 * 60 * 1000;
  const rows = await sql`
    select date, count(*)::int as count
    from public.attendance
    where date >= ${since}
    group by date
    order by date asc
  ` as Row[];

  return rows.map((row) => ({ date: Number(row.date), count: Number(row.count) }));
}

/**
 * Counted here rather than by the old get_dashboard_stats() database function,
 * which (a) counted cancelled / inactive / on-hold members as active or expired,
 * and (b) worked out "today" 5h30m off IST midnight, so Present Today never
 * matched a single attendance row and always read 0.
 *
 * `todayMidnight` comes from the browser, exactly as fetchTodayAttendance does,
 * so the count lines up with the rows markAttendance writes.
 */
export async function fetchDashboardStats(todayMidnight: number): Promise<DashboardStats> {
  await requireSession();

  const now = Date.now();
  const weekAhead = now + 7 * 86400000;
  const rows = await sql`
    select
      (select count(*)::int from public.members
        where status = 'active' and expiry_date > ${now})                                   as active_members,
      (select count(*)::int from public.attendance where date = ${todayMidnight})          as present_today,
      (select count(*)::int from public.members
        where status = 'active' and expiry_date > ${now} and expiry_date <= ${weekAhead})   as expiring_soon,
      (select count(*)::int from public.members
        where status = 'active' and expiry_date <= ${now})                                  as expired_members,
      (select coalesce(sum(amount), 0)::bigint from public.payments
        where timestamp >= (extract(epoch from date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') * 1000)::bigint
          and timestamp <  (extract(epoch from (date_trunc('month', now() at time zone 'Asia/Kolkata') + interval '1 month') at time zone 'Asia/Kolkata') * 1000)::bigint
      )                                                                                     as monthly_collection
  ` as Row[];
  const stats = (rows[0] || {}) as Row;
  return {
    active_members: Number(stats.active_members || 0),
    present_today: Number(stats.present_today || 0),
    expiring_soon: Number(stats.expiring_soon || 0),
    expired_members: Number(stats.expired_members || 0),
    // Admins never receive the monthly takings — zeroed on the server, and
    // the dashboard hides the card for them.
    monthly_collection: (await isOwnerSession()) ? Number(stats.monthly_collection || 0) : 0,
  };
}

export async function fetchFinanceStats(): Promise<FinanceStats> {
  await requireOwner();

  const rows = await sql`select public.get_finance_stats() as stats` as Row[];
  const stats = (rows[0]?.stats || {}) as Row;
  return {
    this_month_income: Number(stats.this_month_income || 0),
    last_month_income: Number(stats.last_month_income || 0),
    all_time_income: Number(stats.all_time_income || 0),
    this_month_expenses: Number(stats.this_month_expenses || 0),
    last_month_expenses: Number(stats.last_month_expenses || 0),
    all_time_expenses: Number(stats.all_time_expenses || 0),
  };
}

export async function fetchFinanceSummary(daysBack: number): Promise<FinanceSummaryMonth[]> {
  await requireOwner();

  const rows = await sql`select public.get_finance_summary(${daysBack}) as summary` as Row[];
  const summary = Array.isArray(rows[0]?.summary) ? rows[0].summary as Row[] : [];
  return summary.map((month) => ({
    month_label: month.month_label as string,
    month_start: Number(month.month_start),
    income: Number(month.income || 0),
    expenses: Number(month.expenses || 0),
  }));
}

export async function fetchMemberRetention(): Promise<{ active: number; expired: number }> {
  await requireSession();

  // Live roster only, like the Members page. The old get_member_retention()
  // function counted every cancelled / inactive / on-hold member as "expired".
  const now = Date.now();
  const rows = await sql`
    select
      count(*) filter (where expiry_date >  ${now})::int as active,
      count(*) filter (where expiry_date <= ${now})::int as expired
    from public.members
    where status = 'active'
  ` as Row[];
  const retention = (rows[0] || {}) as Row;
  return {
    active: Number(retention.active || 0),
    expired: Number(retention.expired || 0),
  };
}

export async function fetchPlanDistribution(): Promise<{ name: string; value: number }[]> {
  await requireSession();

  // Who is on which plan right now — ended and lapsed memberships left out.
  const rows = await sql`
    select plan_name as name, count(*)::int as value
    from public.members
    where btrim(plan_name) <> ''
      and status = 'active'
      and expiry_date > ${Date.now()}
    group by plan_name
    order by value desc
  ` as Row[];
  return rows.map((row) => ({ name: row.name as string, value: Number(row.value) }));
}

export async function fetchGymSettings(): Promise<GymSettings | null> {
  await requireSession();

  const rows = await sql`select * from public.gym_settings where id = 1 limit 1` as Row[];
  const settings = rows[0];
  if (!settings) return null;

  return {
    gymName: settings.gym_name as string,
    upiId: (settings.upi_id as string) || '',
    qrCodeUrl: (settings.qr_code_url as string) || '',
    availablePlans: (settings.available_plans as string[]) || [],
    batches: (settings.batches as string[]) || [],
    durations: (settings.durations as string[]) || [],
    enableSmartEntry: (settings.enable_smart_entry as boolean) ?? false,
  };
}

export async function fetchStaffProfiles(): Promise<StaffProfile[]> {
  const rows = await sql`
    select id, name, avatar_color, role
    from public.staff_profiles
    order by id
  ` as Row[];
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name as string,
    avatar_color: row.avatar_color as string,
    role: row.role === 'admin' ? 'admin' : 'owner',
  }));
}

/**
 * Who the server thinks is logged in. The browser's copy of the role only
 * decides what to draw; this is the one that counts.
 */
export async function fetchCurrentSession(): Promise<{ role: 'owner' | 'admin'; name: string } | null> {
  try {
    const session = await assertAppSession();
    return { role: session.role, name: session.name };
  } catch {
    return null;
  }
}

export async function fetchTasks(): Promise<Task[]> {
  await requireSession();

  const rows = await sql`select * from public.tasks order by timestamp desc` as Row[];
  return rows.map(mapTask);
}

/**
 * Activity inside a window. `untilMs` is the inclusive end of the range
 * (pass an end-of-day timestamp); omit it to count everything up to now.
 */
export async function fetchMemberActivityStats(sinceMs: number, untilMs?: number): Promise<{ newMembers: number; paymentCount: number; paymentTotal: number }> {
  await requireSession();

  const endMs = untilMs ?? Date.now();

  const memberRows = await sql`
    select count(*)::int as count
    from public.members
    where created_at >= to_timestamp(${sinceMs}::bigint / 1000.0)
      and created_at <= to_timestamp(${endMs}::bigint / 1000.0)
  ` as Row[];

  // The count is harmless; the rupee total is owner-only.
  const showTotal = await isOwnerSession();

  const paymentRows = await sql`
    select count(*)::int as count, coalesce(sum(amount), 0)::int as total
    from public.payments
    where timestamp >= ${sinceMs} and timestamp <= ${endMs}
      and cancelled_at is null
  ` as Row[];

  return {
    newMembers: Number(memberRows[0]?.count ?? 0),
    paymentCount: Number(paymentRows[0]?.count ?? 0),
    paymentTotal: showTotal ? Number(paymentRows[0]?.total ?? 0) : 0,
  };
}

export async function fetchMemberReminders(memberId?: string): Promise<{ id: string; memberId: string; reminderDate: number; reminderNote: string; isCompleted: boolean }[]> {
  await requireSession();

  const rows = memberId
    ? await sql`
        select * from public.member_reminders
        where member_id = ${memberId}::uuid
        order by reminder_date asc
      ` as Row[]
    : await sql`
        select * from public.member_reminders
        where is_completed = false
        order by reminder_date asc
      ` as Row[];

  return rows.map((r) => ({
    id: r.id as string,
    memberId: r.member_id as string,
    reminderDate: Number(r.reminder_date),
    reminderNote: (r.reminder_note as string) || '',
    isCompleted: (r.is_completed as boolean) ?? false,
  }));
}

export async function fetchPendingRemindersCount(): Promise<number> {
  await requireSession();

  const rows = await sql`
    select count(*)::int as count
    from public.member_reminders
    where is_completed = false
      and reminder_date <= ${Date.now()}
  ` as Row[];

  return Number(rows[0]?.count ?? 0);
}

// ── Birthdays & referrals ────────────────────────────────────────────────────

/**
 * Members whose birthday falls within the next `windowDays` days, soonest
 * first — today's first of all.
 *
 * "Days away" is worked out in JS rather than SQL on purpose: it has to wrap
 * across the new year (a 3 Jan birthday is 5 days away on 29 Dec), and 29 Feb
 * has to fall back to 1 March. Both are one line in date-fns and a CASE
 * thicket in SQL. The row set is only the members who have a birthday on file,
 * so the cost of filtering in memory is nil.
 */
export async function fetchUpcomingBirthdays(
  todayMidnight: number,
  windowDays = 30
): Promise<MemberBirthday[]> {
  await requireSession();

  const rows = await sql`
    select id, name, phone_number, instagram_handle, birth_day, birth_month, birth_year
      from public.members
     where birth_month is not null
       and birth_day is not null
       and status = 'active'
  ` as Row[];

  return rows
    .map((r) => {
      const birthDay = Number(r.birth_day);
      const birthMonth = Number(r.birth_month);
      const birthYear = r.birth_year != null ? Number(r.birth_year) : null;
      return {
        id: r.id as string,
        name: r.name as string,
        phoneNumber: r.phone_number as string,
        instagramHandle: (r.instagram_handle as string) || null,
        birthDay,
        birthMonth,
        birthYear,
        daysAway: daysUntilBirthday(birthDay, birthMonth, todayMidnight),
        turningAge: turningAge(birthDay, birthMonth, birthYear, todayMidnight),
      };
    })
    .filter((b) => b.daysAway <= windowDays)
    .sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name));
}

/** Everyone with a birthday in the given calendar month (1-12), by date. */
export async function fetchBirthdaysInMonth(
  month: number,
  todayMidnight: number
): Promise<MemberBirthday[]> {
  await requireSession();

  const rows = await sql`
    select id, name, phone_number, instagram_handle, birth_day, birth_month, birth_year
      from public.members
     where birth_month = ${month}
       and status = 'active'
     order by birth_day asc, name asc
  ` as Row[];

  return rows.map((r) => {
    const birthDay = Number(r.birth_day);
    const birthMonth = Number(r.birth_month);
    const birthYear = r.birth_year != null ? Number(r.birth_year) : null;
    return {
      id: r.id as string,
      name: r.name as string,
      phoneNumber: r.phone_number as string,
      instagramHandle: (r.instagram_handle as string) || null,
      birthDay,
      birthMonth,
      birthYear,
      daysAway: daysUntilBirthday(birthDay, birthMonth, todayMidnight),
      turningAge: turningAge(birthDay, birthMonth, birthYear, todayMidnight),
    };
  });
}

/** Members this person brought in — the payoff for filling "Referred By" in. */
export async function fetchMemberReferrals(
  memberId: string | null
): Promise<{ id: string; name: string; startDate: number }[]> {
  await requireSession();

  if (!memberId) return [];
  const rows = await sql`
    select id, name, start_date
      from public.members
     where referred_by_member_id = ${memberId}::uuid
     order by start_date desc
  ` as Row[];

  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    startDate: Number(r.start_date),
  }));
}

/** Active members still missing a signed consent form — drives the nudge. */
export async function fetchConsentPendingCount(): Promise<number> {
  await requireSession();

  const rows = await sql`
    select count(*)::int as count
      from public.members
     where status = 'active'
       and consent_form_signed = false
  ` as Row[];

  return Number(rows[0]?.count ?? 0);
}

export interface ActivityEntry {
  id: number;
  staffName: string;
  action: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

/**
 * Who changed what, newest first. Owners only — the entries carry amounts.
 * `staffName` narrows it to one person; `before` pages back by id.
 */
export async function fetchActivityLog(
  opts: { staffName?: string | null; before?: number | null; limit?: number } = {}
): Promise<ActivityEntry[]> {
  await requireOwner();

  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const staffName = opts.staffName || null;
  const before = opts.before ?? null;

  const rows = await sql`
    select id, staff_name, action, details, created_at
    from public.audit_log
    where (${staffName}::text is null or staff_name = ${staffName})
      and (${before}::bigint is null or id < ${before})
    order by id desc
    limit ${limit}
  ` as Row[];

  return rows.map((row) => ({
    id: Number(row.id),
    staffName: String(row.staff_name ?? ''),
    action: String(row.action ?? ''),
    details: (row.details as Record<string, unknown> | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
  }));
}
