'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ListChecks, MessageCircle, Phone, RefreshCw } from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useOpenContact } from '@/hooks/useOpenContact';
import { QualityDot } from '@/components/enquiries/EnquiryPills';
import { useEnquiries } from '@/hooks/useEnquiries';
import { useExpiringMembers } from '@/hooks/useDashboardStats';
import { fetchTasks } from '@/lib/queries';
import { updateTask } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import {
  daysFromToday,
  isDueTodayOrOverdue,
  isOverdue,
  relativeDayLabel,
} from '@/lib/dateUtils';
import { buildCallLink, buildEnquiryWhatsApp, buildRenewalWhatsApp } from '@/lib/whatsapp';
import { Enquiry, Member, Task } from '@/types';
import styles from './TodayFocus.module.css';

/** How many rows a tab shows before deferring to its full page. */
const PREVIEW_ROWS = 5;

type TabId = 'followups' | 'expiring' | 'tasks';

interface TodayFocusProps {
  onOpenEnquiry: (enquiry: Enquiry) => void;
  onRenewMember: (member: Member) => void;
}

const isOpenLead = (e: Enquiry) => e.status !== 'converted' && e.status !== 'lost';

const TABS: { id: TabId; label: string; href: string }[] = [
  { id: 'followups', label: 'Follow-ups', href: '/enquiries' },
  { id: 'expiring', label: 'Expiring', href: '/renewals' },
  { id: 'tasks', label: 'Tasks', href: '/tasks' },
];

/**
 * Everything that needs a human today, in one card.
 *
 * These three lists used to be three separate signposts — a stat card, an alert
 * banner and an "Action Required" panel — that all pointed somewhere else. Here
 * the WhatsApp and Call buttons sit on the row itself, so the common morning
 * (chase four people, renew one) never has to leave the dashboard.
 */
export const TodayFocus: React.FC<TodayFocusProps> = ({ onOpenEnquiry, onRenewMember }) => {
  const router = useRouter();
  const { showToast } = useToast();
  const open = useOpenContact();
  const [tab, setTab] = useState<TabId | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const { data: enquiries = [], isLoading: enquiriesLoading } = useEnquiries();
  const { data: expiring, isLoading: expiringLoading } = useExpiringMembers(7, PREVIEW_ROWS);
  const { data: tasks = [], isLoading: tasksLoading } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => fetchTasks(),
  });

  const isLoading = enquiriesLoading || expiringLoading || tasksLoading;

  const followups = useMemo(
    () =>
      enquiries
        .filter(e => isOpenLead(e) && isDueTodayOrOverdue(e.nextFollowupDate))
        .sort((a, b) => (a.nextFollowupDate as number) - (b.nextFollowupDate as number)),
    [enquiries]
  );

  const dueTasks = useMemo(
    () =>
      tasks
        .filter(t => t.status !== 'DONE' && isDueTodayOrOverdue(t.dueDate))
        .sort((a, b) => (a.dueDate as number) - (b.dueDate as number)),
    [tasks]
  );

  const expiringMembers = expiring?.data ?? [];
  const expiringCount = expiring?.count ?? 0;

  const counts: Record<TabId, number> = {
    followups: followups.length,
    expiring: expiringCount,
    tasks: dueTasks.length,
  };

  // Overdue is the only thing that earns a red badge — "due today" is ordinary
  // work; "three days late" is the bit worth flinching at.
  const overdue: Record<TabId, number> = {
    followups: followups.filter(e => isOverdue(e.nextFollowupDate)).length,
    expiring: expiringMembers.filter(m => m.expiryDate < Date.now()).length,
    tasks: dueTasks.filter(t => isOverdue(t.dueDate)).length,
  };

  // Land on the first tab that actually has something, so the card opens on
  // work rather than on an empty list the user has to click past. Once they
  // pick a tab by hand that choice sticks.
  const activeTab: TabId =
    tab ?? TABS.map(t => t.id).find(id => counts[id] > 0) ?? 'followups';

  const total = counts.followups + counts.expiring + counts.tasks;

  const completeTask = async (task: Task) => {
    setCompleting(task.id);
    const result = await updateTask(task.id, { status: 'DONE' });
    setCompleting(null);
    if (result?.error) {
      showToast('Could not update the task.', 'error');
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    showToast(`"${task.title}" marked done.`);
  };


  if (isLoading) {
    return (
      <div className={styles.card}>
        <Skeleton height="20px" width="140px" />
        <Skeleton height="34px" borderRadius="999px" />
        {[1, 2, 3].map(i => (
          <Skeleton key={i} height="56px" borderRadius="8px" />
        ))}
      </div>
    );
  }

  return (
    <section className={styles.card} aria-labelledby="today-focus-title">
      <div className={styles.header}>
        <h2 className={styles.title} id="today-focus-title">
          <ListChecks size={18} aria-hidden /> Today&apos;s Focus
        </h2>
        {total > 0 && <span className={styles.total}>{total} to handle</span>}
      </div>

      {total === 0 ? (
        <div className={styles.allClear}>
          <CheckCircle2 size={28} strokeWidth={1.5} aria-hidden />
          <div>
            <div className={styles.allClearTitle}>Nothing needs you right now</div>
            <div className={styles.allClearSub}>
              No follow-ups due, no memberships lapsing this week, no overdue tasks.
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.tabs} role="tablist" aria-label="Today's focus">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={`${styles.tab} ${activeTab === id ? styles.tabActive : ''}`}
                onClick={() => setTab(id)}
                disabled={counts[id] === 0}
              >
                {label}
                <span className={`${styles.count} ${overdue[id] > 0 ? styles.countBad : ''}`}>
                  {counts[id]}
                </span>
              </button>
            ))}
          </div>

          <div className={styles.rows} role="tabpanel">
            {activeTab === 'followups' &&
              followups.slice(0, PREVIEW_ROWS).map(e => {
                const late = isOverdue(e.nextFollowupDate);
                return (
                  <div key={e.id} className={styles.row}>
                    <button type="button" className={styles.rowBody} onClick={() => onOpenEnquiry(e)}>
                      <span className={styles.rowTop}>
                        <QualityDot quality={e.leadQuality} />
                        <span className={styles.name}>{e.name}</span>
                      </span>
                      <span className={`${styles.sub} ${late ? styles.subBad : styles.subWarn}`}>
                        {late
                          ? `Follow-up ${relativeDayLabel(e.nextFollowupDate as number)}`
                          : 'Follow-up due today'}
                        {e.latestRemark && <span className={styles.muted}> · {e.latestRemark}</span>}
                      </span>
                    </button>
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={`${styles.iconAction} ${styles.whatsapp}`}
                        title={`WhatsApp ${e.name}`}
                        aria-label={`WhatsApp ${e.name}`}
                        onClick={() => open(buildEnquiryWhatsApp(e.phoneNumber, e.name), e.phoneNumber)}
                      >
                        <MessageCircle size={16} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        title={`Call ${e.name}`}
                        aria-label={`Call ${e.name}`}
                        onClick={() => open(buildCallLink(e.phoneNumber), e.phoneNumber)}
                      >
                        <Phone size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}

            {activeTab === 'expiring' &&
              expiringMembers.map(m => {
                const expired = m.expiryDate < Date.now();
                return (
                  <div key={m.id} className={styles.row}>
                    <div className={styles.rowBody}>
                      <span className={styles.rowTop}>
                        <span className={styles.name}>{m.name}</span>
                      </span>
                      <span className={`${styles.sub} ${expired ? styles.subBad : styles.subWarn}`}>
                        {expired ? 'Expired ' : 'Expires '}
                        {relativeDayLabel(m.expiryDate)}
                        <span className={styles.muted}> · {m.planName}</span>
                        {m.dueAmount > 0 && (
                          <span className={styles.due}> ₹{m.dueAmount.toLocaleString('en-IN')} due</span>
                        )}
                      </span>
                    </div>
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={`${styles.iconAction} ${styles.whatsapp}`}
                        title={`WhatsApp ${m.name}`}
                        aria-label={`WhatsApp ${m.name}`}
                        onClick={() =>
                          open(
                            buildRenewalWhatsApp(
                              m.phoneNumber,
                              m.name,
                              daysFromToday(m.expiryDate),
                              expired
                            ),
                            m.phoneNumber
                          )
                        }
                      >
                        <MessageCircle size={16} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        title={`Call ${m.name}`}
                        aria-label={`Call ${m.name}`}
                        onClick={() => open(buildCallLink(m.phoneNumber), m.phoneNumber)}
                      >
                        <Phone size={16} />
                      </button>
                      <button type="button" className={styles.textAction} onClick={() => onRenewMember(m)}>
                        <RefreshCw size={14} aria-hidden /> Renew
                      </button>
                    </div>
                  </div>
                );
              })}

            {activeTab === 'tasks' &&
              dueTasks.slice(0, PREVIEW_ROWS).map(t => (
                <div key={t.id} className={styles.row}>
                  <button type="button" className={styles.rowBody} onClick={() => router.push('/tasks')}>
                    <span className={styles.rowTop}>
                      <span
                        className={`${styles.priority} ${styles[`priority_${t.priority}`]}`}
                        aria-hidden
                      />
                      <span className={styles.name}>{t.title}</span>
                    </span>
                    <span className={`${styles.sub} ${isOverdue(t.dueDate) ? styles.subBad : styles.subWarn}`}>
                      Due {relativeDayLabel(t.dueDate as number)}
                      {t.assignee && <span className={styles.muted}> · {t.assignee}</span>}
                    </span>
                  </button>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.textAction}
                      disabled={completing === t.id}
                      onClick={() => completeTask(t)}
                    >
                      <CheckCircle2 size={14} aria-hidden />
                      {completing === t.id ? 'Saving…' : 'Done'}
                    </button>
                  </div>
                </div>
              ))}
          </div>

          {counts[activeTab] > PREVIEW_ROWS && (
            <button
              type="button"
              className={styles.viewAll}
              onClick={() => router.push(TABS.find(t => t.id === activeTab)!.href)}
            >
              View all {counts[activeTab]} →
            </button>
          )}
        </>
      )}
    </section>
  );
};
