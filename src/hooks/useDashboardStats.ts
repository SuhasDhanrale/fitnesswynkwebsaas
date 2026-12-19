import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchDashboardStats, fetchExpiringMembers, DashboardStats } from '@/lib/queries';
import { useAttendanceTrend } from './useAttendance';
import { useFinanceSummary } from './useFinanceData';
import { getTodayMidnight } from '@/lib/dateUtils';

export type { DashboardStats };

export function useDashboardStats() {
  // Browser's midnight, so Present Today matches what Attendance wrote.
  const todayMidnight = getTodayMidnight();
  return useQuery({
    queryKey: ['dashboard_stats', todayMidnight],
    queryFn: () => fetchDashboardStats(todayMidnight),
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
}

/** Renewal chase list for the dashboard — short page, full count. */
export function useExpiringMembers(withinDays = 7, limit = 20) {
  return useQuery({
    queryKey: ['expiring_members', withinDays, limit],
    queryFn: () => fetchExpiringMembers(withinDays, limit),
    staleTime: 60 * 1000,
  });
}

export interface Trend {
  label: string;
  direction: 'up' | 'down' | 'neutral';
}

export interface DashboardTrends {
  collection?: Trend;
  attendance?: Trend;
}

/** Rounded percentage change, or null when there is no baseline to divide by. */
function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Context for the stat cards, derived from series /insights already fetches —
 * so this costs nothing extra once either page has been opened, and needs no
 * change to get_dashboard_stats.
 *
 * Both comparisons are deliberately like-for-like against a baseline the gym
 * recognises: last month's takings, and how busy an average day has been.
 */
export function useDashboardTrends(presentToday: number | undefined): DashboardTrends {
  // 90 days is what /insights defaults to, so the two share one cache entry.
  const { data: financeSummary } = useFinanceSummary(90);
  const { data: attendance } = useAttendanceTrend(14);

  return useMemo(() => {
    const trends: DashboardTrends = {};

    // Newest month first. The series is self-consistent, so the percentage is
    // computed entirely within it rather than against the stats RPC.
    const months = [...(financeSummary ?? [])].sort((a, b) => b.month_start - a.month_start);
    if (months.length >= 2) {
      const change = pctChange(months[0].income, months[1].income);
      if (change !== null) {
        trends.collection = {
          label: `${change >= 0 ? '+' : ''}${change}% vs last month`,
          direction: change > 0 ? 'up' : change < 0 ? 'down' : 'neutral',
        };
      }
    }

    // Today is excluded from its own baseline by date, not by position — the
    // trend only contains days that had check-ins, so on a quiet morning the
    // last entry is yesterday's. Left in, today would drag the average down at
    // 7am and then be compared against it.
    const todayMidnight = getTodayMidnight();
    const previousDays = (attendance ?? []).filter(d => d.date < todayMidnight).slice(-7);
    if (presentToday !== undefined && previousDays.length >= 3) {
      const average = previousDays.reduce((sum, d) => sum + d.count, 0) / previousDays.length;
      const change = pctChange(presentToday, average);
      if (change !== null) {
        trends.attendance = {
          label: `${change >= 0 ? '+' : ''}${change}% vs ${Math.round(average)}/day avg`,
          direction: change > 0 ? 'up' : change < 0 ? 'down' : 'neutral',
        };
      }
    }

    return trends;
  }, [financeSummary, attendance, presentToday]);
}
