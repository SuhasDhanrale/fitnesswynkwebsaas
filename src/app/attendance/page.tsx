'use client';

import React, { useState } from 'react';
import { format } from 'date-fns';
import { CheckSquare, Search, X } from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { Badge } from '@/components/ui/Badge';
import { useApp } from '@/context/AppContext';
import { useMembers } from '@/hooks/useMembers';
import { useTodayAttendance } from '@/hooks/useAttendance';
import { markAttendance, unmarkAttendance } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { getTodayMidnight, isExpired } from '@/lib/dateUtils';
import type { Attendance, Member } from '@/types';
import styles from './page.module.css';

export default function Attendance() {
  const { state } = useApp();
  const todayMidnight = getTodayMidnight();
  const [batchFilter, setBatchFilter] = useState('All');
  const [search, setSearch] = useState('');

  // The whole live roster: active AND expired. Only active members are listed
  // by default; expired ones turn up when searched for, so someone who trains
  // on the day their plan lapsed can still be marked without cluttering the list.
  const { data: membersData, isLoading: membersLoading } = useMembers();
  const roster = membersData?.data ?? [];

  // Today's attendance from Supabase (now persisted!)
  const { data: todayAttendance = [], isLoading: attendanceLoading } = useTodayAttendance();

  const batches = state.settings.batches ?? [];
  const inBatch = (m: Member) => batchFilter === 'All' || m.batch === batchFilter;

  const query = search.trim().toLowerCase();
  const matchesSearch = (m: Member) =>
    m.name.toLowerCase().includes(query) || (m.phoneNumber ?? '').includes(query);

  const byName = (a: Member, b: Member) => a.name.localeCompare(b.name);
  const activeMembers = roster.filter(m => !isExpired(m)).sort(byName);
  const batchActive = activeMembers.filter(inBatch);

  // Searching widens the list to expired members, active ones first.
  const filteredMembers = query
    ? [
        ...batchActive.filter(matchesSearch),
        ...roster.filter(m => isExpired(m) && inBatch(m) && matchesSearch(m)).sort(byName),
      ]
    : batchActive;

  const isPresent = (memberId: string) => todayAttendance.some(a => a.memberId === memberId);
  // The counter is about the active roster only, whatever is typed in search.
  const presentCount = batchActive.filter(m => isPresent(m.id)).length;
  const expiredPresentCount = roster.filter(m => isExpired(m) && inBatch(m) && isPresent(m.id)).length;
  const progressPct = batchActive.length > 0 ? (presentCount / batchActive.length) * 100 : 0;

  const toggleAttendance = async (memberId: string) => {
    const wasPresent = isPresent(memberId);
    const queryKey = ['attendance_today', todayMidnight];

    // Optimistic update — tick the checkbox instantly instead of waiting on
    // the round trip + refetch, which is what made tapping feel unresponsive.
    queryClient.setQueryData(queryKey, (old: Attendance[] | undefined) => {
      if (wasPresent) return (old ?? []).filter(a => a.memberId !== memberId);
      const member = roster.find(m => m.id === memberId);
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
          Present: <strong>{presentCount}</strong> / {batchActive.length} {batchFilter === 'All' ? 'Active Members' : `in ${batchFilter}`}
          {expiredPresentCount > 0 && (
            <span className={styles.expiredNote}> · +{expiredPresentCount} expired</span>
          )}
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

      {/* Search — also the way to reach expired members */}
      <div className={styles.searchBox}>
        <Search size={16} className={styles.searchBoxIcon} aria-hidden />
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search by name or phone (includes expired)"
          value={search}
          onChange={e => setSearch(e.target.value)}
          aria-label="Search members"
        />
        {search && (
          <button type="button" className={styles.searchClear} onClick={() => setSearch('')} aria-label="Clear search">
            <X size={14} />
          </button>
        )}
      </div>

      {/* Member List */}
      {isLoading ? (
        <div className={styles.memberList}>
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} height="64px" borderRadius="8px" style={{ marginBottom: '8px' }} />
          ))}
        </div>
      ) : query && filteredMembers.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="No member found"
          description={batchFilter === 'All' ? 'Check the spelling or phone number.' : `No match in ${batchFilter}. Try All Batches.`}
          action={<Button variant="primary" onClick={() => setSearch('')}>Clear Search</Button>}
        />
      ) : !query && activeMembers.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="No active members"
          description="All members have expired plans. Search above to mark an expired member."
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
            const expired = isExpired(member);
            return (
              <div
                key={member.id}
                className={`${styles.memberRow} ${present ? styles.present : ''}`}
                onClick={() => toggleAttendance(member.id)}
              >
                <div className={styles.memberInfo}>
                  <div className={styles.memberName}>
                    {member.name}
                    {expired && <Badge status="expired" />}
                  </div>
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
