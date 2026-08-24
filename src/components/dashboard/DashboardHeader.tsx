'use client';

import React from 'react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/AppContext';
import styles from './DashboardHeader.module.css';

interface DashboardHeaderProps {
  presentToday?: number;
  activeMembers?: number;
  isLoading?: boolean;
  onMarkAttendance: () => void;
}

/** Time-of-day greeting on the gym's clock, not the server's. */
function greeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The one line that answers "how is today going" before any card is read.
 *
 * Attendance is stated as a share of the roster rather than a bare count,
 * because 34 means nothing until you know whether it is out of 40 or 400.
 */
export const DashboardHeader: React.FC<DashboardHeaderProps> = ({
  presentToday,
  activeMembers,
  isLoading,
  onMarkAttendance,
}) => {
  const { state } = useApp();
  const now = new Date();

  const attendanceLine = () => {
    if (isLoading) return 'Loading today…';
    if (!presentToday) return 'Nobody has checked in yet today.';
    const share = activeMembers ? ` of ${activeMembers} active` : '';
    return `${presentToday}${share} checked in today.`;
  };

  return (
    <header className={styles.header}>
      <div className={styles.text}>
        <h1 className={styles.greeting}>
          {greeting(now.getHours())}
          {state.settings.gymName ? ` · ${state.settings.gymName}` : ''}
        </h1>
        <p className={styles.sub}>
          <span className={styles.date}>{format(now, 'EEEE, d MMMM')}</span>
          <span className={styles.dot} aria-hidden>·</span>
          <span>{attendanceLine()}</span>
        </p>
      </div>

      <Button variant="primary" icon="CheckSquare" onClick={onMarkAttendance}>
        Mark Attendance
      </Button>
    </header>
  );
};
