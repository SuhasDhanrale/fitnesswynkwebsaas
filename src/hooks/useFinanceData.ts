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
