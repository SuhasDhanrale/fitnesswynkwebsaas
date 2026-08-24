import { useQuery } from '@tanstack/react-query';
import { fetchAttendanceTrend, fetchTodayAttendance } from '@/lib/queries';
import { getTodayMidnight } from '@/lib/dateUtils';

export function useTodayAttendance() {
  // Computed client-side so it always lines up with the value markAttendance/
  // unmarkAttendance wrote, regardless of what timezone the server runs in.
  const todayMidnight = getTodayMidnight();
  return useQuery({
    queryKey: ['attendance_today', todayMidnight],
    queryFn: () => fetchTodayAttendance(todayMidnight),
    staleTime: 10 * 1000,
    refetchInterval: 30 * 1000,
  });
}

export function useAttendanceTrend(daysBack: number) {
  return useQuery({
    queryKey: ['attendance_trend', daysBack],
    queryFn: () => fetchAttendanceTrend(daysBack),
  });
}
