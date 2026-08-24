import { isSameMonth, addDays, addWeeks, addMonths, addYears, startOfDay, format } from 'date-fns';
import { Member } from '../types';

export const isExpired = (member: Member) => Date.now() > member.expiryDate;

export const daysRemaining = (member: Member) => Math.floor((member.expiryDate - Date.now()) / 86400000);

export const isExpiringSoon = (member: Member) => {
  const now = Date.now();
  return member.expiryDate > now && member.expiryDate < now + 7 * 86400000;
};

export const calcEndDate = (startMs: number, duration?: string): number => {
  if (!duration) return addMonths(new Date(startMs), 1).getTime();
  const parts = duration.trim().split(' ');
  if (parts.length < 2) return addMonths(new Date(startMs), 1).getTime();
  
  const amt = parseInt(parts[0]);
  const unit = parts[1].toLowerCase();
  const d = new Date(startMs);
  
  if (unit.startsWith('day')) return addDays(d, amt).getTime();
  if (unit.startsWith('week')) return addWeeks(d, amt).getTime();
  if (unit.startsWith('year')) return addYears(d, amt).getTime();
  
  return addMonths(d, amt).getTime(); // default months
};

export const getTodayMidnight = () => startOfDay(new Date()).getTime();

export type MemberDisplayStatus = 'active' | 'on_hold' | 'expired' | 'cancelled' | 'inactive';

export const getMemberDisplayStatus = (member: Member): MemberDisplayStatus => {
  if (member.status === 'on_hold') return 'on_hold';
  if (member.status === 'cancelled') return 'cancelled';
  if (member.status === 'inactive') return 'inactive';
  // status === 'active' — check expiry date
  return Date.now() > member.expiryDate ? 'expired' : 'active';
};

export const statusLabel: Record<MemberDisplayStatus, string> = {
  active: 'Active',
  on_hold: 'On Hold',
  expired: 'Expired',
  cancelled: 'Cancelled',
  inactive: 'Inactive',
};

// ── Enquiry follow-up helpers ────────────────────────────────────────────────
// Enquiry dates are day-precision, so every one is stored as start-of-day epoch
// ms — the same convention attendance uses. Comparing against getTodayMidnight()
// then makes "today" and "overdue" exact rather than time-of-day dependent.

/** '2026-08-24' from a date input → start-of-day epoch ms. Blank → null. */
export const dateInputToMs = (value: string): number | null =>
  value ? startOfDay(new Date(`${value}T00:00:00`)).getTime() : null;

/** epoch ms → '2026-08-24' for a date input. Missing → ''. */
export const msToDateInput = (ms?: number | null): string =>
  ms ? format(new Date(ms), 'yyyy-MM-dd') : '';

export const isOverdue = (ms?: number | null): boolean =>
  ms !== undefined && ms !== null && ms < getTodayMidnight();

export const isDueToday = (ms?: number | null): boolean =>
  ms !== undefined && ms !== null && ms === getTodayMidnight();

export const isDueTodayOrOverdue = (ms?: number | null): boolean =>
  ms !== undefined && ms !== null && ms <= getTodayMidnight();

/** Whole days between today and a date — negative when it has passed. */
export const daysFromToday = (ms: number): number =>
  Math.round((startOfDay(new Date(ms)).getTime() - getTodayMidnight()) / 86400000);

/** "today" / "tomorrow" / "3 days ago" / "in 5 days" — for one-glance cards. */
export const relativeDayLabel = (ms: number): string => {
  const d = daysFromToday(ms);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  if (d < 0) return `${Math.abs(d)} days ago`;
  return `in ${d} days`;
};

/** "7:00 AM" from the 'HH:mm' a time input gives us. */
export const formatTrialTime = (time?: string | null): string => {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  const suffix = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
};

export { isSameMonth };
