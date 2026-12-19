'use server';

import { v4 as uuidv4 } from 'uuid';
import { sql } from './db';
import { assertAppSession, assertOwner, setDeviceCookie } from './session';
import { bumpDeviceTrustVersion, fetchPinRecord } from './pinGuard';
import { verifyResetCode } from './resetGuard';
import { DEFAULT_BATCHES, DEFAULT_DURATIONS, DEFAULT_PLANS } from './settingsDefaults';
import { EnquiryStatus, LeadQuality, Member, Payment } from '../types';

type ActionResult = { error?: string };

function err(error: unknown): ActionResult {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[server_action] Failed:', message);
  return { error: 'Something went wrong. Please try again.' };
}

function ok(): ActionResult {
  return {};
}

async function requireSession(): Promise<ActionResult | null> {
  try {
    await assertAppSession();
    return null;
  } catch {
    return { error: 'Unauthorized' };
  }
}

/** Owner-only actions: money corrections, deletions, settings, staff, devices. */
async function requireOwner(): Promise<ActionResult | null> {
  try {
    await assertOwner();
    return null;
  } catch (error) {
    const forbidden = error instanceof Error && error.message === 'Forbidden';
    return { error: forbidden ? 'Only an owner can do this.' : 'Unauthorized' };
  }
}

/**
 * Record who changed what, under the name in the signed session cookie — the
 * browser cannot pick the name, and cannot skip the entry, because every write
 * below calls this itself once it has succeeded. Never exported, so it is not
 * reachable as a server action. A failed log line never fails the change.
 */
async function audit(action: string, details?: Record<string, unknown>): Promise<void> {
  try {
    const session = await assertAppSession();
    await sql`
      insert into public.audit_log (staff_name, action, details)
      values (${session.name}, ${action}, ${details ? JSON.stringify(details) : null}::jsonb)
    `;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[audit_log] Failed to write:', message);
  }
}

/** A row's display name, so the log reads "Ramesh", not an id. */
const NAME_LOOKUP = {
  members: 'select name as n from public.members where id = $1::uuid',
  enquiries: 'select name as n from public.enquiries where id = $1::uuid',
  payments: 'select member_name as n, amount from public.payments where id = $1::uuid',
  expenses: 'select title as n, amount from public.expenses where id = $1::uuid',
  scheduled_expenses: 'select title as n, amount from public.scheduled_expenses where id = $1::uuid',
  tasks: 'select title as n from public.tasks where id = $1::uuid',
  member_reminders:
    'select m.name as n, r.reminder_note as note from public.member_reminders r join public.members m on m.id = r.member_id where r.id = $1::uuid',
} as const;

async function lookup(
  table: keyof typeof NAME_LOOKUP,
  id: string
): Promise<{ n: string | null; amount?: number; note?: string }> {
  try {
    const rows = (await sql.query(NAME_LOOKUP[table], [id])) as Record<string, unknown>[];
    const row = rows[0];
    if (!row) return { n: null };
    return {
      n: (row.n as string | null) ?? null,
      amount: row.amount === undefined ? undefined : Number(row.amount),
      note: row.note === undefined ? undefined : String(row.note),
    };
  } catch {
    return { n: null };
  }
}

export async function addMember(
  data: Omit<Member, 'id'> & { initialPayments: { amount: number; mode: 'Cash' | 'UPI' }[] }
): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  const { initialPayments, ...memberData } = data;
  const member: Member = { id: uuidv4(), ...memberData };
  const payable = initialPayments.filter((p) => p.amount > 0);
  const timestamp = Date.now();

  try {
    const statements = [
      sql`
        insert into public.members (
          id, name, phone_number, plan_name, batch, start_date, expiry_date,
          duration_label, notes, due_amount,
          birth_day, birth_month, birth_year, instagram_handle,
          referred_by_member_id, referred_by_name,
          consent_form_signed, consent_signed_at
        ) values (
          ${member.id}::uuid, ${member.name}, ${member.phoneNumber}, ${member.planName},
          ${member.batch}, ${member.startDate}, ${member.expiryDate}, ${member.durationLabel},
          ${member.notes}, ${member.dueAmount},
          ${member.birthDay}, ${member.birthMonth}, ${member.birthYear}, ${member.instagramHandle},
          ${member.referredByMemberId}::uuid, ${member.referredByName},
          ${member.consentFormSigned}, ${member.consentFormSigned ? timestamp : null}
        )
      `,
      ...payable.map((p) => sql`
        insert into public.payments (
          id, member_id, member_name, amount, payment_mode, plan_name, batch,
          start_date, end_date, notes, timestamp
        ) values (
          ${uuidv4()}::uuid, ${member.id}::uuid, ${member.name}, ${p.amount}, ${p.mode},
          ${member.planName}, ${member.batch}, ${member.startDate}, ${member.expiryDate},
          ${'Initial payment'}, ${timestamp}
        )
      `),
    ];

    await sql.transaction(statements);
    await audit('Added Member', {
      memberName: member.name,
      totalReceived: payable.reduce((sum, p) => sum + p.amount, 0),
    });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function updateMember(
  memberId: string,
  data: {
    name: string;
    phone_number: string;
    plan_name: string;
    batch: string;
    duration_label: string;
    start_date: number;
    expiry_date: number;
    notes: string;
    due_amount: number;
    birth_day: number | null;
    birth_month: number | null;
    birth_year: number | null;
    instagram_handle: string | null;
    referred_by_member_id: string | null;
    referred_by_name: string | null;
  }
): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  // A member cannot refer themselves — the roster picker matches on name, so a
  // rename can otherwise point the row at its own id and orphan the count.
  const referrerId = data.referred_by_member_id === memberId ? null : data.referred_by_member_id;

  try {
    await sql`
      update public.members
      set
        name = ${data.name},
        phone_number = ${data.phone_number},
        plan_name = ${data.plan_name},
        batch = ${data.batch},
        duration_label = ${data.duration_label},
        start_date = ${data.start_date},
        expiry_date = ${data.expiry_date},
        notes = ${data.notes},
        due_amount = ${data.due_amount},
        birth_day = ${data.birth_day},
        birth_month = ${data.birth_month},
        birth_year = ${data.birth_year},
        instagram_handle = ${data.instagram_handle},
        referred_by_member_id = ${referrerId}::uuid,
        referred_by_name = ${data.referred_by_name}
      where id = ${memberId}::uuid
    `;
    await audit('Edited Member', { memberName: data.name });
    return ok();
  } catch (error) {
    return err(error);
  }
}

/**
 * Tick the consent form on or off from the member drawer.
 *
 * Deliberately its own action with no PIN gate, unlike updateMember: this is a
 * front-desk fact ("the signed form is in the folder"), not a change to money
 * or identity, and it gets flipped often enough that a PIN each time would
 * simply stop it being recorded. The signed date is stamped, never typed.
 */
export async function setConsentForm(memberId: string, signed: boolean): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      update public.members
      set consent_form_signed = ${signed},
          consent_signed_at = ${signed ? Date.now() : null}
      where id = ${memberId}::uuid
    `;
    const { n } = await lookup('members', memberId);
    await audit(signed ? 'Marked Consent Form Signed' : 'Unmarked Consent Form', { memberName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function deleteMember(memberId: string): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    // Read the name first — after the delete there is nothing left to read.
    const { n } = await lookup('members', memberId);
    await sql`delete from public.members where id = ${memberId}::uuid`;
    await audit('Deleted Member', { memberName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function processPaymentAndRenewal(
  data: Omit<Payment, 'id' | 'memberName' | 'timestamp'> & { memberName?: string }
): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  const memberName = data.memberName || 'Manual Entry';
  const paymentId = uuidv4();
  const timestamp = Date.now();

  try {
    await sql.transaction([
      sql`
        insert into public.payments (
          id, member_id, member_name, amount, payment_mode, plan_name, batch,
          start_date, end_date, notes, timestamp
        ) values (
          ${paymentId}::uuid, ${data.memberId}::uuid, ${memberName}, ${data.amount},
          ${data.paymentMode}, ${data.planName}, ${data.batch}, ${data.startDate},
          ${data.endDate}, ${data.notes}, ${timestamp}
        )
      `,
      sql`
        update public.members
        set
          plan_name = ${data.planName},
          batch = ${data.batch},
          start_date = ${data.startDate},
          expiry_date = ${data.endDate},
          due_amount = 0,
          status = 'active',
          cancellation_note = null,
          cancellation_date = null
        where id = ${data.memberId}::uuid
      `,
    ]);
    await audit('Recorded Payment', { memberName, amount: data.amount, mode: data.paymentMode });
    return ok();
  } catch (error) {
    return err(error);
  }
}

/** How far back logPaymentAndUpdateMember looks for a possible repeat. */
const REPEAT_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

export async function logPaymentAndUpdateMember(data: {
  memberId: string;
  memberName: string;
  planName: string;
  batch: string;
  durationLabel: string;
  startDate: number;
  endDate: number;
  dueAmount: number;
  notes: string;
  payments: { amount: number; paymentMode: 'Cash' | 'UPI' }[];
  /** Set after the person saw the "already logged" warning and chose to go on. */
  confirmRepeat?: boolean;
}): Promise<ActionResult & { possibleRepeat?: { amount: number; timestamp: number } }> {
  const auth = await requireSession();
  if (auth) return auth;

  const timestamp = Date.now();
  const payable = data.payments.filter((payment) => payment.amount > 0);

  try {
    // Double entries happen when a payment is logged again by someone who did
    // not see the first one. Before saving, look for the same amount from the
    // same member in the last 3 days and ask first. Nothing is saved until the
    // person confirms, and the check is skipped once they have.
    if (!data.confirmRepeat && payable.length > 0) {
      const amounts = payable.map((payment) => payment.amount);
      const recent = await sql`
        select amount, timestamp
          from public.payments
         where member_id = ${data.memberId}::uuid
           and amount = any(${amounts}::numeric[])
           and cancelled_at is null
           and timestamp >= ${timestamp - REPEAT_WINDOW_MS}
         order by timestamp desc
         limit 1
      `;
      if (recent.length > 0) {
        return {
          possibleRepeat: {
            amount: Number(recent[0].amount),
            timestamp: Number(recent[0].timestamp),
          },
        };
      }
    }

    await sql.transaction([
      ...payable.map((payment) => sql`
        insert into public.payments (
          id, member_id, member_name, amount, payment_mode, plan_name, batch,
          start_date, end_date, notes, timestamp
        ) values (
          ${uuidv4()}::uuid, ${data.memberId}::uuid, ${data.memberName}, ${payment.amount},
          ${payment.paymentMode}, ${data.planName}, ${data.batch}, ${data.startDate},
          ${data.endDate}, ${data.notes}, ${timestamp}
        )
      `),
      sql`
        update public.members
        set
          plan_name = ${data.planName},
          batch = ${data.batch},
          duration_label = ${data.durationLabel},
          start_date = ${data.startDate},
          expiry_date = ${data.endDate},
          due_amount = ${data.dueAmount},
          status = 'active',
          cancellation_note = null,
          cancellation_date = null
        where id = ${data.memberId}::uuid
      `,
    ]);
    await audit('Renewed Member', {
      memberName: data.memberName,
      amount: payable.reduce((sum, p) => sum + p.amount, 0),
      dueAmount: data.dueAmount,
      plan: data.planName,
    });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function correctPaymentAmount(
  paymentId: string,
  oldAmount: number,
  newAmount: number,
  reason: string
): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    await sql.transaction([
      sql`
        insert into public.payment_corrections (
          id, payment_id, old_amount, new_amount, reason, corrected_at
        ) values (
          ${uuidv4()}::uuid, ${paymentId}::uuid, ${oldAmount}, ${newAmount},
          ${reason.trim()}, ${Date.now()}
        )
      `,
      sql`
        update public.payments
        set amount = ${newAmount}, is_edited = true
        where id = ${paymentId}::uuid
      `,
    ]);
    const { n } = await lookup('payments', paymentId);
    await audit('Corrected Payment', { memberName: n, oldAmount, newAmount, reason: reason.trim() });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function markAttendance(memberId: string, todayMidnight: number): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      insert into public.attendance (id, member_id, date)
      values (${uuidv4()}::uuid, ${memberId}::uuid, ${todayMidnight})
      on conflict (member_id, date) do nothing
    `;
    const { n } = await lookup('members', memberId);
    await audit('Marked Present', { memberName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function unmarkAttendance(memberId: string, todayMidnight: number): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      delete from public.attendance
      where member_id = ${memberId}::uuid and date = ${todayMidnight}
    `;
    const { n } = await lookup('members', memberId);
    await audit('Unmarked Present', { memberName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function addEnquiry(data: {
  name: string;
  phone_number: string;
  location: string | null;
  source: string;
  referred_by_member_id: string | null;
  referred_by_name: string | null;
  plan_of_interest: string;
  lead_quality: LeadQuality;
  enquiry_date: number;
  next_followup_date: number | null;
  notes: string;
}): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  const id = uuidv4();
  const now = Date.now();
  const remark = data.notes.trim();

  // A lead with a follow-up date already booked is past 'new'.
  const status: EnquiryStatus = data.next_followup_date ? 'followup' : 'new';

  try {
    await sql`
      insert into public.enquiries (
        id, name, phone_number, location, source,
        referred_by_member_id, referred_by_name,
        plan_of_interest, notes, is_converted, timestamp,
        status, lead_quality, enquiry_date, next_followup_date, trial_booked
      ) values (
        ${id}::uuid, ${data.name}, ${data.phone_number}, ${data.location}, ${data.source},
        ${data.referred_by_member_id}::uuid, ${data.referred_by_name},
        ${data.plan_of_interest}, ${data.notes}, false, ${now},
        ${status}, ${data.lead_quality}, ${data.enquiry_date}, ${data.next_followup_date}, false
      )
    `;
  } catch (error) {
    return err(error);
  }

  // Strictly after the enquiry: enquiry_remarks has a foreign key to it. These
  // two used to be sent together, and on a slow network the remark could land
  // first, be rejected, and report "Failed" for a lead that WAS saved — so the
  // retry added it a second time. Once the enquiry exists, a remark failure is
  // not worth failing the save over (the text also lives in enquiries.notes).
  if (remark) {
    try {
      await sql`
        insert into public.enquiry_remarks (enquiry_id, note, created_at)
        values (${id}::uuid, ${remark}, ${now})
      `;
    } catch (error) {
      console.error('addEnquiry: enquiry saved but its first remark was not', error);
    }
  }

  await audit('Added Enquiry', { enquiryName: data.name, source: data.source });
  return ok();
}

/**
 * Derives the pipeline stage from what actually happened, so Sumeet updates one
 * thing rather than two. An explicit status the user picked always wins; this
 * only advances a lead that the events have moved past.
 */
function deriveStatus(current: EnquiryStatus, data: {
  trial_booked: boolean;
  trial_date: number | null;
  trial_attended: boolean | null;
  next_followup_date: number | null;
}): EnquiryStatus {
  // Closed leads stay closed until explicitly reopened.
  if (current === 'converted' || current === 'lost') return current;

  if (data.trial_attended === true) return 'trial_attended';
  if (data.trial_booked && data.trial_date) {
    return current === 'trial_attended' ? current : 'trial_booked';
  }
  if (data.next_followup_date) {
    // Don't drag a lead backwards from a trial stage just because a call is booked.
    return current === 'new' || current === 'contacted' ? 'followup' : current;
  }
  return current;
}

export async function updateEnquiry(
  id: string,
  currentStatus: EnquiryStatus,
  data: {
    status: EnquiryStatus;
    lead_quality: LeadQuality;
    plan_of_interest: string;
    trial_booked: boolean;
    trial_date: number | null;
    trial_time: string | null;
    trial_attended: boolean | null;
    last_contact_date: number | null;
    next_followup_date: number | null;
    expected_joining_date: number | null;
  }
): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  // If the user changed the status by hand, honour it. Otherwise let the trial
  // and follow-up fields move the lead along.
  const status =
    data.status !== currentStatus ? data.status : deriveStatus(currentStatus, data);

  // Clearing the trial toggle clears the trial detail with it, so a card can
  // never show a date for a trial that is no longer booked.
  const trialDate = data.trial_booked ? data.trial_date : null;
  const trialTime = data.trial_booked ? data.trial_time : null;
  const trialAttended = data.trial_booked ? data.trial_attended : null;

  try {
    await sql`
      update public.enquiries set
        status                = ${status},
        lead_quality          = ${data.lead_quality},
        plan_of_interest      = ${data.plan_of_interest},
        trial_booked          = ${data.trial_booked},
        trial_date            = ${trialDate},
        trial_time            = ${trialTime},
        trial_attended        = ${trialAttended},
        last_contact_date     = ${data.last_contact_date},
        next_followup_date    = ${data.next_followup_date},
        expected_joining_date = ${data.expected_joining_date},
        is_converted          = ${status === 'converted'}
      where id = ${id}::uuid
    `;
    const { n } = await lookup('enquiries', id);
    await audit('Updated Enquiry', { enquiryName: n, status });
    return ok();
  } catch (error) {
    return err(error);
  }
}

/** Adds a dated entry to the conversation history and stamps Last Contact. */
export async function addEnquiryRemark(id: string, note: string): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  const text = note.trim();
  if (!text) return ok();

  const now = Date.now();

  try {
    await Promise.all([
      sql`
        insert into public.enquiry_remarks (enquiry_id, note, created_at)
        values (${id}::uuid, ${text}, ${now})
      `,
      // Talking to them IS contact — a lead sitting on 'new' has now been reached.
      sql`
        update public.enquiries
           set last_contact_date = ${now},
               status = case when status = 'new' then 'contacted' else status end
         where id = ${id}::uuid
      `,
    ]);
    const { n } = await lookup('enquiries', id);
    await audit('Added Enquiry Remark', { enquiryName: n, note: text });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function markEnquiryConverted(id: string): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      update public.enquiries
         set status = 'converted',
             is_converted = true,
             converted_date = ${Date.now()},
             next_followup_date = null,
             lost_reason = null,
             lost_note = null,
             lost_date = null
       where id = ${id}::uuid
    `;
    const { n } = await lookup('enquiries', id);
    await audit('Marked Enquiry Converted', { enquiryName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

/** Replaces delete. The enquiry is kept, with a reason, and can be reopened. */
export async function markEnquiryLost(
  id: string,
  reason: string,
  note: string
): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      update public.enquiries
         set status = 'lost',
             is_converted = false,
             lost_reason = ${reason},
             lost_note = ${note.trim() || null},
             lost_date = ${Date.now()},
             next_followup_date = null,
             converted_date = null
       where id = ${id}::uuid
    `;
    const { n } = await lookup('enquiries', id);
    await audit('Marked Enquiry Lost', { enquiryName: n, reason });
    return ok();
  } catch (error) {
    return err(error);
  }
}

/** Puts a closed lead back in the working list. */
export async function reopenEnquiry(id: string): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      update public.enquiries
         set status = case
               when trial_attended = true then 'trial_attended'
               when trial_booked = true and trial_date is not null then 'trial_booked'
               when last_contact_date is not null then 'contacted'
               else 'new'
             end,
             is_converted = false,
             lost_reason = null,
             lost_note = null,
             lost_date = null,
             converted_date = null
       where id = ${id}::uuid
    `;
    const { n } = await lookup('enquiries', id);
    await audit('Reopened Enquiry', { enquiryName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function addExpense(data: {
  title: string;
  amount: number;
  notes: string;
}): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      insert into public.expenses (id, title, amount, date, notes, category)
      values (${uuidv4()}::uuid, ${data.title}, ${data.amount}, ${Date.now()}, ${data.notes}, ${'General'})
    `;
    await audit('Added Expense', { title: data.title, amount: data.amount });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function deleteExpense(id: string): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    const { n, amount } = await lookup('expenses', id);
    await sql`delete from public.expenses where id = ${id}::uuid`;
    await audit('Deleted Expense', { title: n, amount });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function addScheduledExpense(data: {
  title: string;
  amount: number;
  category: string;
  frequency: string;
  notes: string;
  next_due_date: number;
}): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    await sql`
      insert into public.scheduled_expenses (
        id, title, amount, category, frequency, notes, next_due_date, active
      ) values (
        ${uuidv4()}::uuid, ${data.title}, ${data.amount}, ${data.category},
        ${data.frequency}, ${data.notes}, ${data.next_due_date}, true
      )
    `;
    await audit('Added Recurring Expense', { title: data.title, amount: data.amount, frequency: data.frequency });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function deleteScheduledExpense(id: string): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    const { n, amount } = await lookup('scheduled_expenses', id);
    await sql`delete from public.scheduled_expenses where id = ${id}::uuid`;
    await audit('Deleted Recurring Expense', { title: n, amount });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function createTask(data: {
  title: string;
  description: string;
  assignee: string;
  status: string;
  priority: string;
  due_date: number | null;
}): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      insert into public.tasks (
        id, title, description, assignee, status, priority, due_date, timestamp
      ) values (
        ${uuidv4()}::uuid, ${data.title}, ${data.description}, ${data.assignee},
        ${data.status}, ${data.priority}, ${data.due_date}, ${Date.now()}
      )
    `;
    await audit('Added Task', { title: data.title, assignee: data.assignee });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function updateTask(
  taskId: string,
  data: {
    title?: string;
    description?: string;
    assignee?: string;
    status?: string;
    priority?: string;
    due_date?: number | null;
  }
): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  const assignments: string[] = [];
  const params: unknown[] = [];

  ([
    ['title', data.title],
    ['description', data.description],
    ['assignee', data.assignee],
    ['status', data.status],
    ['priority', data.priority],
    ['due_date', data.due_date],
  ] as const).forEach(([column, value]) => {
    if (value !== undefined) {
      params.push(value);
      assignments.push(`${column} = $${params.length}`);
    }
  });

  if (assignments.length === 0) return ok();

  params.push(taskId);

  try {
    await sql.query(
      `update public.tasks set ${assignments.join(', ')} where id = $${params.length}::uuid`,
      params
    );
    const { n } = await lookup('tasks', taskId);
    await audit('Updated Task', { title: n, ...(data.status !== undefined ? { status: data.status } : {}) });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function addStaffProfile(
  name: string,
  avatarColor: string,
  role: 'owner' | 'admin' = 'admin'
): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    await sql`
      insert into public.staff_profiles (name, avatar_color, role)
      values (${name}, ${avatarColor}, ${role === 'owner' ? 'owner' : 'admin'})
    `;
    await audit('Added Staff Profile', { profileName: name, role: role === 'owner' ? 'owner' : 'admin' });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function saveGymSettings(settings: {
  gym_name: string;
  upi_id: string;
  qr_code_url: string;
  enable_smart_entry: boolean;
  available_plans: string[];
  batches: string[];
  durations: string[];
}): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    await sql`
      insert into public.gym_settings (
        id, gym_name, upi_id, qr_code_url, enable_smart_entry,
        available_plans, batches, durations, updated_at
      ) values (
        1, ${settings.gym_name}, ${settings.upi_id}, ${settings.qr_code_url},
        ${settings.enable_smart_entry}, ${settings.available_plans},
        ${settings.batches}, ${settings.durations}, now()
      )
      on conflict (id) do update set
        gym_name = excluded.gym_name,
        upi_id = excluded.upi_id,
        qr_code_url = excluded.qr_code_url,
        enable_smart_entry = excluded.enable_smart_entry,
        available_plans = excluded.available_plans,
        batches = excluded.batches,
        durations = excluded.durations,
        updated_at = now()
    `;
    await audit('Changed Gym Settings');
    return ok();
  } catch (error) {
    return err(error);
  }
}

/**
 * Danger Zone: put the plan, batch and duration lists back to factory defaults.
 *
 * Split out from saveGymSettings deliberately. The reset is the one settings
 * write that destroys information the app cannot reconstruct — the lists have
 * no history, so the previous values are simply gone — and it is guarded by a
 * code the client never sees. Doing the overwrite here rather than in the page
 * means the client cannot skip the check by assembling the write itself.
 *
 * The other fields (gym name, UPI, QR, smart entry) are untouched: "reset the
 * dropdowns" should never quietly clear the payment details.
 */
export async function resetPlansAndBatches(code: string): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  const guard = await verifyResetCode(code);
  if (!guard.ok) return { error: guard.error };

  try {
    await sql`
      update public.gym_settings
      set available_plans = ${DEFAULT_PLANS},
          batches = ${DEFAULT_BATCHES},
          durations = ${DEFAULT_DURATIONS},
          updated_at = now()
      where id = 1
    `;
    await audit('Reset Plans & Batches to Default');
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function endMembership(data: {
  memberId: string;
  status: 'cancelled' | 'inactive' | 'on_hold';
  note: string;
  reminderDate?: number;
  reminderNote?: string;
}): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    const statements = [
      sql`
        update public.members
        set
          status = ${data.status},
          cancellation_note = ${data.note},
          cancellation_date = ${Date.now()}
        where id = ${data.memberId}::uuid
      `,
    ];

    if (data.reminderDate && data.reminderNote) {
      statements.push(
        sql`
          insert into public.member_reminders (
            member_id, reminder_date, reminder_note
          ) values (
            ${data.memberId}::uuid, ${data.reminderDate}, ${data.reminderNote}
          )
        `
      );
    }

    await sql.transaction(statements);
    const { n } = await lookup('members', data.memberId);
    await audit('Ended Membership', { memberName: n, status: data.status, note: data.note });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function reactivateMember(memberId: string): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      update public.members
      set
        status = 'active',
        cancellation_note = null,
        cancellation_date = null
      where id = ${memberId}::uuid
    `;
    const { n } = await lookup('members', memberId);
    await audit('Reactivated Member', { memberName: n });
    return ok();
  } catch (error) {
    return err(error);
  }
}

export async function completeReminder(reminderId: string): Promise<ActionResult> {
  const auth = await requireSession();
  if (auth) return auth;

  try {
    await sql`
      update public.member_reminders
      set is_completed = true
      where id = ${reminderId}::uuid
    `;
    const { n, note } = await lookup('member_reminders', reminderId);
    await audit('Completed Reminder', { memberName: n, note });
    return ok();
  } catch (error) {
    return err(error);
  }
}

/**
 * "Forget all other devices" — for when a tablet or phone goes missing.
 *
 * Bumps the device-trust version, which invalidates every device cookie in
 * existence, then re-issues one for the device doing the forgetting so whoever
 * pressed the button isn't demoted to the unknown-device budget themselves.
 * Every other device must enter the PIN again to be recognised.
 */
export async function forgetOtherDevices(): Promise<ActionResult> {
  const auth = await requireOwner();
  if (auth) return auth;

  try {
    await bumpDeviceTrustVersion();
    const updated = await fetchPinRecord();
    if (updated) await setDeviceCookie(updated.trustVersion);
    await audit('Forgot All Other Devices');
    return ok();
  } catch (error) {
    return err(error);
  }
}
