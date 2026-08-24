'use client';

import React, { useState } from 'react';
import { format } from 'date-fns';
import { CheckSquare } from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { useApp } from '@/context/AppContext';
import { useMembers } from '@/hooks/useMembers';
import { useTodayAttendance } from '@/hooks/useAttendance';
import { markAttendance, unmarkAttendance } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { getTodayMidnight } from '@/lib/dateUtils';
import type { Attendance } from '@/types';
import styles from './page.module.css';

export default function Attendance() {
  const { state } = useApp();
  const todayMidnight = getTodayMidnight();
  const [batchFilter, setBatchFilter] = useState('All');

  // Active members from Supabase
  const { data: membersData, isLoading: membersLoading } = useMembers({ status: 'Active' });
  const activeMembers = (membersData?.data ?? []).sort((a, b) => a.name.localeCompare(b.name));

  // Today's attendance from Supabase (now persisted!)
  const { data: todayAttendance = [], isLoading: attendanceLoading } = useTodayAttendance();

  const batches = state.settings.batches ?? [];
  const filteredMembers = batchFilter === 'All'
    ? activeMembers
    : activeMembers.filter(m => m.batch === batchFilter);

  const isPresent = (memberId: string) => todayAttendance.some(a => a.memberId === memberId);
  const presentCount = filteredMembers.filter(m => isPresent(m.id)).length;
  const progressPct = filteredMembers.length > 0 ? (presentCount / filteredMembers.length) * 100 : 0;

  const toggleAttendance = async (memberId: string) => {
    const wasPresent = isPresent(memberId);
    const queryKey = ['attendance_today', todayMidnight];

    // Optimistic update — tick the checkbox instantly instead of waiting on
    // the round trip + refetch, which is what made tapping feel unresponsive.
    queryClient.setQueryData(queryKey, (old: Attendance[] | undefined) => {
      if (wasPresent) return (old ?? []).filter(a => a.memberId !== memberId);
      const member = activeMembers.find(m => m.id === memberId);
      return [
        ...(old ?? []),
        { id: `optimistic-${memberId}`, memberId, memberName: member?.name ?? '', date: todayMidnight, isPresent: true },
      ];
    });

    if (wasPresent) {
      await unmarkAttendance(memberId, todayMidnight);
    } else {
      await markAttendance(memberId, todayMidnight);
    }
    // Reconcile with the server (also corrects state if the write above failed)
    queryClient.invalidateQueries({ queryKey: ['attendance_today'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard_stats'] });
  };

  const isLoading = membersLoading || attendanceLoading;

  return (
    <div className={styles.container}>
      <div className={styles.dateSubtitle}>{format(new Date(), 'EEEE, dd MMMM yyyy')}</div>

      {/* Summary Counter */}
      <div className={styles.summaryCard}>
        <div className={styles.summaryText}>
          Present: <strong>{presentCount}</strong> / {filteredMembers.length} {batchFilter === 'All' ? 'Active Members' : `in ${batchFilter}`}
        </div>
        <div className={styles.progressTrack}>
          <div className={styles.progressFill} style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Batch filter */}
      {batches.length > 0 && (
        <div className={styles.filterStrip}>
          <div className={styles.filterRow}>
            <span className={styles.filterRowLabel}>Batch</span>
            <div className={styles.chipRow}>
              <FilterChip label="All Batches" selected={batchFilter === 'All'} onClick={() => setBatchFilter('All')} />
              {batches.map(batch => (
                <FilterChip key={batch} label={batch} selected={batchFilter === batch} onClick={() => setBatchFilter(batch)} />
              ))}
            </div>
            {batchFilter !== 'All' && (
              <button type="button" className={styles.clearFilters} onClick={() => setBatchFilter('All')}>
                Clear filter
              </button>
            )}
          </div>
        </div>
      )}

      {/* Member List */}
      {isLoading ? (
        <div className={styles.memberList}>
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} height="64px" borderRadius="8px" style={{ marginBottom: '8px' }} />
          ))}
        </div>
      ) : activeMembers.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="No active members"
          description="All members have expired plans."
        />
      ) : filteredMembers.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="No members in this batch"
          description="Try a different batch filter."
          action={<Button variant="primary" onClick={() => setBatchFilter('All')}>Clear Filter</Button>}
        />
      ) : (
        <div className={styles.memberList}>
          {filteredMembers.map(member => {
            const present = isPresent(member.id);
            return (
              <div
                key={member.id}
                className={`${styles.memberRow} ${present ? styles.present : ''}`}
                onClick={() => toggleAttendance(member.id)}
              >
                <div className={styles.memberInfo}>
                  <div className={styles.memberName}>{member.name}</div>
                  <div className={styles.memberSub}>{member.planName} · {member.batch}</div>
                </div>
                <div className={`${styles.checkbox} ${present ? styles.checkboxChecked : ''}`}>
                  {present && <CheckSquare size={20} color="var(--color-on-primary)" />}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
