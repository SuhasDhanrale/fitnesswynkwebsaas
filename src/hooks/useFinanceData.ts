import { useQuery } from '@tanstack/react-query';
import {
  fetchExpenses,
  fetchFinanceStats,
  fetchFinanceSummary,
  fetchPayments,
  fetchScheduledExpenses,
  FinanceStats,
  FinanceSummaryMonth,
} from '@/lib/queries';
import {
  fetchDoubleGroup,
  fetchExpenseTotal,
  fetchFinancePeriod,
  fetchFinanceYear,
  fetchPendingDues,
} from '@/lib/financeQueries';

import { useAuth } from '@/context/AuthContext';

export type { FinanceStats, FinanceSummaryMonth };

// Every hook here reads earnings or spending, which the server refuses to
// admins. Not asking at all keeps admin screens free of failed requests.
function useOwnerOnly(): boolean {
  return useAuth().isOwner;
}

export function useFinanceSummary(daysBack: number) {
  return useQuery({
    queryKey: ['finance_summary', daysBack],
    queryFn: () => fetchFinanceSummary(daysBack),
    enabled: useOwnerOnly(),
  });
}

export function usePayments(page = 0, pageSize = 50, search = '') {
  return useQuery({
    queryKey: ['payments', page, pageSize, search],
    queryFn: () => fetchPayments(page, pageSize, search),
    placeholderData: (prev) => prev,
    enabled: useOwnerOnly(),
  });
}

export function useFinanceStats() {
  return useQuery({
    queryKey: ['finance_stats'],
    queryFn: () => fetchFinanceStats(),
    enabled: useOwnerOnly(),
  });
}

export function useExpenses(page = 0, pageSize = 50, search = '') {
  return useQuery({
    queryKey: ['expenses', page, pageSize, search],
    queryFn: () => fetchExpenses(page, pageSize, search),
    placeholderData: (prev) => prev,
    enabled: useOwnerOnly(),
  });
}

export function useScheduledExpenses() {
  return useQuery({
    queryKey: ['scheduled_expenses'],
    queryFn: () => fetchScheduledExpenses(),
    enabled: useOwnerOnly(),
  });
}

// ── Finances > Payments screen ───────────────────────────────────────────────
// Keys start with 'payments' / 'expenses' / 'members' on purpose: every screen
// that logs a payment, expense or due already refreshes those, so these
// follow along without each modal having to know about them.

export function useFinancePeriod(fromMs: number, toMs: number, prevFromMs?: number, prevToMs?: number) {
  return useQuery({
    queryKey: ['payments', 'period', fromMs, toMs, prevFromMs ?? null, prevToMs ?? null],
    queryFn: () => fetchFinancePeriod(fromMs, toMs, prevFromMs, prevToMs),
    placeholderData: (prev) => prev,
    enabled: useOwnerOnly(),
  });
}

export function useExpenseTotal(fromMs: number, toMs: number) {
  return useQuery({
    queryKey: ['expenses', 'period_total', fromMs, toMs],
    queryFn: () => fetchExpenseTotal(fromMs, toMs),
    placeholderData: (prev) => prev,
    enabled: useOwnerOnly(),
  });
}

/** `boundaries`: 13 epoch-ms values, the start of each month then of next year. */
export function useFinanceYear(year: number, boundaries: number[]) {
  return useQuery({
    queryKey: ['payments', 'year', year],
    queryFn: () => fetchFinanceYear(boundaries),
    placeholderData: (prev) => prev,
    enabled: useOwnerOnly(),
  });
}

export function usePendingDues() {
  return useQuery({
    queryKey: ['members', 'pending_dues'],
    queryFn: () => fetchPendingDues(),
    enabled: useOwnerOnly(),
  });
}

export function useDoubleGroup(paymentId: string | null) {
  return useQuery({
    queryKey: ['payments', 'double_group', paymentId],
    queryFn: () => fetchDoubleGroup(paymentId as string),
    enabled: useOwnerOnly() && !!paymentId,
  });
}
