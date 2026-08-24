'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cake } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/context/AppContext';
import { fetchBirthdaysInMonth } from '@/lib/queries';
import { buildTagString } from '@/lib/instagram';
import { getTodayMidnight } from '@/lib/dateUtils';
import { MONTH_NAMES } from '@/types';
import styles from './BirthdayShoutout.module.css';

const monthOptions = MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: name }));

/**
 * The other half of "wish them": the group birthday post.
 *
 * Everything here is copy-to-clipboard rather than send. Instagram has no way
 * for us to post on the gym's behalf, and the real job is smaller than that
 * anyway — getting the right handles typed correctly into a caption, which is
 * exactly the bit that goes wrong by hand.
 */
export const BirthdayShoutout: React.FC = () => {
  const { state } = useApp();
  const { showToast } = useToast();
  const [month, setMonth] = useState(new Date().getMonth() + 1);

  const todayMidnight = getTodayMidnight();

  const { data: birthdays = [], isLoading } = useQuery({
    queryKey: ['birthdays_month', month, todayMidnight],
    queryFn: () => fetchBirthdaysInMonth(month, todayMidnight),
    staleTime: 30 * 60 * 1000,
  });

  const tagged = birthdays.filter(b => b.instagramHandle);
  const untagged = birthdays.length - tagged.length;
  const tagString = buildTagString(tagged.map(b => b.instagramHandle));

  const defaultCaption = useMemo(
    () =>
      `🎂 ${MONTH_NAMES[month - 1]} birthdays at ${state.settings.gymName}!\n\n` +
      `Wishing a fantastic year ahead to our stars 💪\n\n` +
      (tagString ? `${tagString}\n\n` : '') +
      `#gymfamily #birthday #fitness`,
    [month, state.settings.gymName, tagString]
  );

  const [caption, setCaption] = useState(defaultCaption);
  const [edited, setEdited] = useState(false);

  // Changing month regenerates the caption — unless it has been hand-edited,
  // in which case throwing that away would be rude.
  useEffect(() => {
    if (!edited) setCaption(defaultCaption);
  }, [defaultCaption, edited]);

  const copy = async (text: string, message: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(message);
    } catch {
      showToast('Could not copy to the clipboard.', 'error');
    }
  };

  return (
    <div className={styles.section}>
      <div className={styles.header}>
        <h2 className={styles.sectionTitle}>
          <Cake size={20} aria-hidden /> Birthday Shoutout
        </h2>
        <div className={styles.monthPicker}>
          <Select
            label="Month"
            options={monthOptions}
            value={String(month)}
            onChange={e => { setMonth(Number(e.target.value)); setEdited(false); }}
          />
        </div>
      </div>

      {isLoading ? (
        <p className={styles.muted}>Loading…</p>
      ) : birthdays.length === 0 ? (
        <p className={styles.muted}>
          No birthdays on file for {MONTH_NAMES[month - 1]}. Birthdays are optional on the
          member form — add one from any member&apos;s profile and they will show up here.
        </p>
      ) : (
        <>
          <ul className={styles.list}>
            {birthdays.map(b => (
              <li key={b.id} className={styles.row}>
                <span className={styles.day}>{b.birthDay}</span>
                <span className={styles.name}>{b.name}</span>
                {b.instagramHandle ? (
                  <span className={styles.handle}>@{b.instagramHandle}</span>
                ) : (
                  <span className={styles.noHandle}>no handle</span>
                )}
              </li>
            ))}
          </ul>

          <textarea
            className={styles.captionArea}
            rows={7}
            value={caption}
            onChange={e => { setCaption(e.target.value); setEdited(true); }}
            aria-label="Post caption"
          />

          {untagged > 0 && (
            <p className={styles.warn}>
              {untagged} of {birthdays.length} {untagged === 1 ? 'has' : 'have'} no Instagram
              handle on file, so they cannot be tagged. Add a handle from their profile.
            </p>
          )}

          <div className={styles.actions}>
            <Button
              variant="primary"
              icon="Copy"
              onClick={() => copy(caption, 'Caption copied — paste it into your post. ✓')}
            >
              Copy caption
            </Button>
            <Button
              variant="ghost"
              icon="Copy"
              disabled={!tagString}
              onClick={() => copy(tagString, `${tagged.length} handles copied. ✓`)}
            >
              Copy @handles only
            </Button>
          </div>
        </>
      )}
    </div>
  );
};
