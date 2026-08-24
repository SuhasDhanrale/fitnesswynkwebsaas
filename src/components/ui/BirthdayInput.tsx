'use client';

import React from 'react';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { MONTH_NAMES } from '@/types';
import { birthdayCountdown, daysInMonth, turningAge } from '@/lib/dateUtils';
import styles from './BirthdayInput.module.css';

interface BirthdayInputProps {
  day: number | null;
  month: number | null;
  year: number | null;
  onChange: (next: { day: number | null; month: number | null; year: number | null }) => void;
}

const BLANK = '';

/**
 * Day + Month + an optional Year, rather than one date picker.
 *
 * A native date input opens on the current year and makes staff scroll back
 * three decades, and it cannot hold "14th March, year not given" — which is
 * what a good half of members will actually offer. Two dropdowns and a free
 * year box are faster to fill and lossless.
 *
 * 29 February stays selectable: the birthday card rolls it to 1 March in
 * non-leap years rather than skipping the member.
 */
export const BirthdayInput: React.FC<BirthdayInputProps> = ({ day, month, year, onChange }) => {
  const maxDay = month ? daysInMonth(month) : 31;
  const currentYear = new Date().getFullYear();

  const dayOptions = [
    { value: BLANK, label: '—' },
    ...Array.from({ length: maxDay }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
  ];
  const monthOptions = [
    { value: BLANK, label: '—' },
    ...MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: name })),
  ];

  const setMonth = (value: string) => {
    const nextMonth = value ? Number(value) : null;
    // 31 Mar → February would be an impossible date, so clamp the day with it.
    const clamped = nextMonth && day && day > daysInMonth(nextMonth) ? daysInMonth(nextMonth) : day;
    onChange({ day: clamped, month: nextMonth, year });
  };

  const halfFilled = (day && !month) || (month && !day);
  const age = day && month ? turningAge(day, month, year) : null;

  return (
    <div className={styles.container}>
      <div className={styles.row}>
        <Select
          label="Day"
          options={dayOptions}
          value={day ? String(day) : BLANK}
          onChange={e => onChange({ day: e.target.value ? Number(e.target.value) : null, month, year })}
        />
        <Select
          label="Month"
          options={monthOptions}
          value={month ? String(month) : BLANK}
          onChange={e => setMonth(e.target.value)}
        />
        <Input
          label="Year"
          type="number"
          inputMode="numeric"
          min={1900}
          max={currentYear}
          value={year ?? BLANK}
          onChange={e => onChange({ day, month, year: e.target.value ? Number(e.target.value) : null })}
        />
      </div>

      {/* One line of live feedback: proof it landed, and the reason to bother. */}
      {halfFilled ? (
        <p className={`${styles.feedback} ${styles.warn}`}>Pick both a day and a month to save a birthday.</p>
      ) : day && month ? (
        <p className={styles.feedback}>
          🎂 Birthday {birthdayCountdown(day, month)}
          {age ? ` · turning ${age}` : ' · year not set, so no age is shown'}
        </p>
      ) : (
        <p className={styles.feedback}>Year is optional — day and month are enough to send a wish.</p>
      )}
    </div>
  );
};
