'use client';

import React, { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fetchActivityLog, fetchStaffProfiles, type ActivityEntry } from '@/lib/queries';
import { Button } from '@/components/ui/Button';
import styles from './ActivityLog.module.css';

const PAGE_SIZE = 50;

const rupees = (value: unknown) =>
  typeof value === 'number' ? `₹${value.toLocaleString('en-IN')}` : null;

/** The person or thing the change was about: a member, a lead, an expense… */
function subjectOf(details: ActivityEntry['details']): string | null {
  if (!details) return null;
  const subject =
    details.memberName ?? details.enquiryName ?? details.title ?? details.profileName;
  return typeof subject === 'string' && subject.trim() ? subject.trim() : null;
}

/** A short line of what changed, from whatever the entry recorded. */
function extrasOf(details: ActivityEntry['details']): string | null {
  if (!details) return null;
  const parts: string[] = [];

  if (typeof details.oldAmount === 'number' && typeof details.newAmount === 'number') {
    parts.push(`${rupees(details.oldAmount)} → ${rupees(details.newAmount)}`);
  }
  const amount = rupees(details.amount ?? details.totalReceived);
  if (amount && (details.amount ?? details.totalReceived) !== 0) parts.push(amount);
  if (typeof details.dueAmount === 'number' && details.dueAmount > 0) {
    parts.push(`due ${rupees(details.dueAmount)}`);
  }
  if (typeof details.mode === 'string') parts.push(details.mode);
  if (typeof details.plan === 'string' && details.plan) parts.push(details.plan);
  if (typeof details.status === 'string') parts.push(details.status.replace(/_/g, ' '));
  if (typeof details.reason === 'string' && details.reason) parts.push(details.reason);
  if (typeof details.note === 'string' && details.note) parts.push(`“${details.note}”`);

  return parts.length ? parts.join(' · ') : null;
}

export function ActivityLog() {
  const [person, setPerson] = useState<string | null>(null);

  const { data: profiles = [] } = useQuery({
    queryKey: ['staff_profiles'],
    queryFn: () => fetchStaffProfiles(),
  });

  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ['activity_log', person],
      queryFn: ({ pageParam }) =>
        fetchActivityLog({ staffName: person, before: pageParam, limit: PAGE_SIZE }),
      initialPageParam: null as number | null,
      getNextPageParam: (last) =>
        last.length === PAGE_SIZE ? last[last.length - 1].id : undefined,
    });

  const entries = data?.pages.flat() ?? [];

  return (
    <div className={styles.wrap}>
      <div className={styles.filters}>
        <button
          className={`${styles.chip} ${person === null ? styles.chipActive : ''}`}
          onClick={() => setPerson(null)}
        >
          Everyone
        </button>
        {profiles.map((p) => (
          <button
            key={p.id}
            className={`${styles.chip} ${person === p.name ? styles.chipActive : ''}`}
            onClick={() => setPerson(p.name)}
          >
            {p.name}
          </button>
        ))}
      </div>

      {isLoading && <p className={styles.empty}>Loading…</p>}
      {isError && <p className={styles.empty}>Could not load the activity log.</p>}
      {!isLoading && !isError && entries.length === 0 && (
        <p className={styles.empty}>Nothing recorded yet.</p>
      )}

      <ul className={styles.list}>
        {entries.map((entry) => {
          const subject = subjectOf(entry.details);
          const extras = extrasOf(entry.details);
          return (
            <li key={entry.id} className={styles.row}>
              <div className={styles.line}>
                <span className={styles.who}>{entry.staffName || 'Unknown'}</span>
                <span className={styles.what}>{entry.action}</span>
                {subject && <span className={styles.subject}>{subject}</span>}
              </div>
              <div className={styles.meta}>
                <span>{format(new Date(entry.createdAt), 'd MMM yyyy, h:mm a')}</span>
                {extras && <span className={styles.extras}>{extras}</span>}
              </div>
            </li>
          );
        })}
      </ul>

      {hasNextPage && (
        <Button variant="ghost" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
          {isFetchingNextPage ? 'Loading…' : 'Show older'}
        </Button>
      )}
    </div>
  );
}
