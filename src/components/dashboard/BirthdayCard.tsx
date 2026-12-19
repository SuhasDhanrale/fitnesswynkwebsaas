'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cake, Copy } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/context/AppContext';
import { fetchUpcomingBirthdays } from '@/lib/queries';
import { buildBirthdayWhatsApp } from '@/lib/whatsapp';
import { buildTagString } from '@/lib/instagram';
import { formatBirthday, getTodayMidnight } from '@/lib/dateUtils';
import { MemberBirthday } from '@/types';
import { useOpenContact } from '@/hooks/useOpenContact';
import styles from './BirthdayCard.module.css';

/** Two weeks is far enough to plan a post, near enough to still feel relevant. */
const WINDOW_DAYS = 14;

interface BirthdayCardProps {
  onSelectMember?: (memberId: string) => void;
}

/**
 * Birthdays in the next fortnight, today's first.
 *
 * The card hides itself when there is nothing coming up rather than sitting
 * there empty — a panel that says "nothing today" every day stops being read,
 * and then it is invisible on the one morning it matters.
 */
export const BirthdayCard: React.FC<BirthdayCardProps> = ({ onSelectMember }) => {
  const { state } = useApp();
  const { showToast } = useToast();
  const openContact = useOpenContact();

  const todayMidnight = getTodayMidnight();

  const { data: birthdays = [] } = useQuery({
    queryKey: ['birthdays', todayMidnight, WINDOW_DAYS],
    queryFn: () => fetchUpcomingBirthdays(todayMidnight, WINDOW_DAYS),
    // Birthdays only change at midnight; no point refetching all morning.
    staleTime: 30 * 60 * 1000,
  });

  if (birthdays.length === 0) return null;

  const today = birthdays.filter(b => b.daysAway === 0);
  const upcoming = birthdays.filter(b => b.daysAway > 0);
  const handles = birthdays.map(b => b.instagramHandle).filter(Boolean);

  const wish = (b: MemberBirthday) =>
    openContact(buildBirthdayWhatsApp(b.phoneNumber, b.name, state.settings.gymName), b.phoneNumber);

  const copyHandles = async () => {
    const tags = buildTagString(handles);
    try {
      await navigator.clipboard.writeText(tags);
      showToast(`${handles.length} handles copied — paste them into your post. ✓`);
    } catch {
      showToast('Could not copy to the clipboard.', 'error');
    }
  };

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <h3 className={styles.title}>
          <Cake size={18} aria-hidden /> Birthdays
        </h3>
        {handles.length > 1 && (
          <button type="button" className={styles.copyAll} onClick={copyHandles}>
            <Copy size={14} aria-hidden /> Copy {handles.length} @handles
          </button>
        )}
      </div>

      {today.length > 0 && (
        <div className={styles.todayBlock}>
          {today.map(b => (
            <div key={b.id} className={styles.todayRow}>
              <span className={styles.cake} aria-hidden>🎂</span>
              <button
                type="button"
                className={styles.nameButton}
                onClick={() => onSelectMember?.(b.id)}
              >
                <span className={styles.name}>{b.name}</span>
                <span className={styles.todaySub}>
                  {b.turningAge ? `turns ${b.turningAge} today` : 'birthday today'}
                  {b.instagramHandle ? ` · @${b.instagramHandle}` : ''}
                </span>
              </button>
              <Button variant="whatsapp" icon="MessageCircle" onClick={() => wish(b)}>Wish</Button>
            </div>
          ))}
        </div>
      )}

      {upcoming.length > 0 && (
        <div className={styles.upcoming}>
          {today.length > 0 && <span className={styles.upcomingLabel}>Coming up</span>}
          {upcoming.map(b => (
            <button
              key={b.id}
              type="button"
              className={styles.upcomingRow}
              onClick={() => onSelectMember?.(b.id)}
            >
              <span className={styles.name}>{b.name}</span>
              <span className={styles.date}>
                {formatBirthday(b.birthDay, b.birthMonth)}
                <span className={styles.away}>
                  {b.daysAway === 1 ? 'tomorrow' : `in ${b.daysAway} days`}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
