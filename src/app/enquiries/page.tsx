'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { format, subDays } from 'date-fns';
import { PhoneOff } from 'lucide-react';
import { useEnquiries } from '@/hooks/useEnquiries';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { AddEnquiryModal } from '@/components/modals/AddEnquiryModal';
import { EnquiryUpdateModal } from '@/components/modals/EnquiryUpdateModal';
import { MarkLostModal } from '@/components/modals/MarkLostModal';
import { MarkConvertedModal } from '@/components/modals/MarkConvertedModal';
import { StatusPill, QualityDot } from '@/components/enquiries/EnquiryPills';
import { buildEnquiryWhatsApp, buildCallLink } from '@/lib/whatsapp';
import { useOpenContact } from '@/hooks/useOpenContact';
import {
  isOverdue,
  isDueToday,
  isDueTodayOrOverdue,
  relativeDayLabel,
  formatTrialTime,
  getTodayMidnight,
} from '@/lib/dateUtils';
import { Enquiry } from '@/types';
import styles from './page.module.css';

/**
 * The six summary tiles ARE the filter — there is no separate chip row. They
 * covered the same six cases the chips did, so keeping both meant two competing
 * filter systems on one screen. Tapping a selected tile returns to All.
 *
 * "New" is not its own tile: Total carries a "· N new" badge instead, which
 * freed the slot for Lost as the last tile.
 */
type Filter = 'all' | 'due' | 'trials' | 'hot' | 'converted' | 'lost';

const isOpenLead = (e: Enquiry) => e.status !== 'converted' && e.status !== 'lost';

const isUpcomingTrial = (e: Enquiry) =>
  isOpenLead(e) && e.trialBooked && !!e.trialDate && e.trialDate >= getTodayMidnight();

/**
 * Everyone being followed up: a follow-up date on file, or already spoken to.
 * The tile used to hold only follow-ups due today or overdue, so a call booked
 * for next week vanished from it the moment it was saved.
 */
const isFollowupLead = (e: Enquiry) =>
  isOpenLead(e) &&
  (!!e.nextFollowupDate || e.status === 'followup' || e.status === 'contacted');

/** Everyone with a trial, past or upcoming — not just the ones still to come. */
const isTrialLead = (e: Enquiry) =>
  isOpenLead(e) &&
  (e.trialBooked || e.status === 'trial_booked' || e.status === 'trial_attended');

const byDateAsc = (pick: (e: Enquiry) => number | undefined) =>
  (a: Enquiry, b: Enquiry) => (pick(a) ?? Infinity) - (pick(b) ?? Infinity);
const byDateDesc = (pick: (e: Enquiry) => number | undefined) =>
  (a: Enquiry, b: Enquiry) => (pick(b) ?? 0) - (pick(a) ?? 0);

interface Section {
  title: string;
  items: Enquiry[];
  tone: 'alert' | 'good' | 'neutral';
}

/** The one date that matters right now, and how loudly to say it. */
function timelineNote(e: Enquiry): { text: string; tone: string } | null {
  if (e.status === 'converted') {
    return e.convertedDate
      ? { text: `Joined on ${format(e.convertedDate, 'dd MMM')}`, tone: styles.toneGood }
      : null;
  }

  if (e.status === 'lost') {
    return {
      text: `Lost — ${e.lostReason ?? 'no reason given'}${e.lostDate ? ` · ${format(e.lostDate, 'dd MMM')}` : ''}`,
      tone: styles.toneMuted,
    };
  }

  if (isOverdue(e.nextFollowupDate)) {
    return {
      text: `Follow-up ${relativeDayLabel(e.nextFollowupDate as number)} · ${format(e.nextFollowupDate as number, 'dd MMM')}`,
      tone: styles.toneBad,
    };
  }

  if (isDueToday(e.nextFollowupDate)) {
    const trial = e.trialBooked && e.trialDate
      ? ` · trial ${relativeDayLabel(e.trialDate)}${e.trialTime ? ` ${formatTrialTime(e.trialTime)}` : ''}`
      : '';
    return { text: `Follow-up today${trial}`, tone: styles.toneWarn };
  }

  if (isUpcomingTrial(e)) {
    return {
      text: `Trial ${relativeDayLabel(e.trialDate as number)}${e.trialTime ? ` at ${formatTrialTime(e.trialTime)}` : ''}`,
      tone: styles.toneHold,
    };
  }

  if (e.expectedJoiningDate) {
    return { text: `Expected to join ${format(e.expectedJoiningDate, 'dd MMM')}`, tone: styles.toneGood };
  }

  if (e.nextFollowupDate) {
    return {
      text: `Follow-up ${relativeDayLabel(e.nextFollowupDate)} · ${format(e.nextFollowupDate, 'dd MMM')}`,
      tone: styles.toneNeutral,
    };
  }

  if (e.status === 'new') {
    return { text: `Enquired ${relativeDayLabel(e.enquiryDate)} · not contacted yet`, tone: styles.toneNeutral };
  }

  return e.lastContactDate
    ? { text: `Last contacted ${relativeDayLabel(e.lastContactDate)}`, tone: styles.toneNeutral }
    : null;
}

export default function Enquiries() {
  const { data: enquiries = [], isLoading } = useEnquiries();

  const [addOpen, setAddOpen] = useState(false);
  const [updating, setUpdating] = useState<Enquiry | null>(null);
  const [losing, setLosing] = useState<Enquiry | null>(null);
  const [converting, setConverting] = useState<Enquiry | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  // Add Enquiry lives in the TopBar on desktop, freeing a full page row.
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const openContact = useOpenContact();
  useEffect(() => setPortalTarget(document.getElementById('topbar-portal')), []);

  const stats = useMemo(() => ({
    total: enquiries.length,
    newLeads: enquiries.filter(e => e.status === 'new').length,
    followups: enquiries.filter(isFollowupLead).length,
    followupDue: enquiries.filter(e => isOpenLead(e) && isDueTodayOrOverdue(e.nextFollowupDate)).length,
    trials: enquiries.filter(isTrialLead).length,
    upcomingTrials: enquiries.filter(isUpcomingTrial).length,
    hot: enquiries.filter(e => isOpenLead(e) && e.leadQuality === 'hot').length,
    converted: enquiries.filter(e => e.status === 'converted').length,
    lost: enquiries.filter(e => e.status === 'lost').length,
  }), [enquiries]);

  // Overdue first, oldest overdue at the very top — that is the call order.
  const needsFollowup = useMemo(
    () => enquiries
      .filter(e => isOpenLead(e) && isDueTodayOrOverdue(e.nextFollowupDate))
      .sort((a, b) => (a.nextFollowupDate as number) - (b.nextFollowupDate as number)),
    [enquiries]
  );

  const showPinned = filter === 'all' && needsFollowup.length > 0;

  const mainList = useMemo(() => {
    const pinned = new Set(showPinned ? needsFollowup.map(e => e.id) : []);

    switch (filter) {
      case 'due':       return enquiries.filter(isFollowupLead);
      case 'trials':    return enquiries.filter(isTrialLead);
      case 'hot':       return enquiries.filter(e => isOpenLead(e) && e.leadQuality === 'hot');
      case 'converted': return enquiries.filter(e => e.status === 'converted');
      case 'lost':      return enquiries.filter(e => e.status === 'lost');
      default:
        // All = the working list: open leads only, minus whatever is pinned above.
        return enquiries.filter(e => isOpenLead(e) && !pinned.has(e.id));
    }
  }, [enquiries, needsFollowup, filter, showPinned]);

  // The Follow-ups and Trials tiles split their list by date, so what is due now
  // sits on top and nothing already handled drops out of sight.
  const sections = useMemo((): Section[] | null => {
    const today = getTodayMidnight();

    if (filter === 'due') {
      return [
        {
          title: 'Due now',
          tone: 'alert',
          items: mainList
            .filter(e => isDueTodayOrOverdue(e.nextFollowupDate))
            .sort(byDateAsc(e => e.nextFollowupDate)),
        },
        {
          title: 'Upcoming',
          tone: 'neutral',
          items: mainList
            .filter(e => !!e.nextFollowupDate && e.nextFollowupDate > today)
            .sort(byDateAsc(e => e.nextFollowupDate)),
        },
        {
          title: 'Followed up · no next date',
          tone: 'good',
          items: mainList
            .filter(e => !e.nextFollowupDate)
            .sort(byDateDesc(e => e.lastContactDate)),
        },
      ];
    }

    if (filter === 'trials') {
      return [
        {
          title: 'Upcoming trials',
          tone: 'alert',
          items: mainList
            .filter(e => !!e.trialDate && e.trialDate >= today)
            .sort(byDateAsc(e => e.trialDate)),
        },
        {
          title: 'Trial done or date passed',
          tone: 'good',
          items: mainList
            .filter(e => !e.trialDate || e.trialDate < today)
            .sort(byDateDesc(e => e.trialDate)),
        },
      ];
    }

    return null;
  }, [filter, mainList]);

  // Recent wins, shown under a divider at the bottom of All. Capped at 30 days
  // so the page can't grow without limit as the year goes on — the Converted
  // tile still shows the full history.
  const recentConverted = useMemo(() => {
    if (filter !== 'all') return [];
    const cutoff = subDays(new Date(), 30).getTime();
    return enquiries
      .filter(e => e.status === 'converted' && (e.convertedDate ?? 0) >= cutoff)
      .sort((a, b) => (b.convertedDate ?? 0) - (a.convertedDate ?? 0));
  }, [enquiries, filter]);

  /** Tapping the selected tile clears back to All, like the Members stat tiles. */
  const toggle = (f: Filter) => setFilter(current => (current === f ? 'all' : f));

  const addButton = (
    <Button variant="primary" icon="UserPlus" onClick={() => setAddOpen(true)}>Add Enquiry</Button>
  );

  const topbarTools = <div className={styles.topbarTools}>{addButton}</div>;

  const renderCard = (enquiry: Enquiry) => {
    const note = timelineNote(enquiry);
    const overdue = isOpenLead(enquiry) && isOverdue(enquiry.nextFollowupDate);
    const dueToday = isOpenLead(enquiry) && isDueToday(enquiry.nextFollowupDate);

    const cardClass = [
      styles.enquiryCard,
      overdue ? styles.overdue : '',
      dueToday ? styles.dueToday : '',
      enquiry.status === 'converted' ? styles.converted : '',
      enquiry.status === 'lost' ? styles.lost : '',
    ].filter(Boolean).join(' ');

    return (
      <div key={enquiry.id} className={cardClass}>
        <div className={styles.nameRow}>
          <QualityDot quality={enquiry.leadQuality} />
          <span className={styles.memberName}>{enquiry.name}</span>
          <StatusPill status={enquiry.status} />
        </div>

        <div className={styles.memberPhone}>
          {enquiry.phoneNumber}
          {enquiry.source && <> · {enquiry.source}</>}
          {enquiry.referredByName && <> · via {enquiry.referredByName}</>}
        </div>

        {enquiry.planOfInterest && enquiry.status !== 'lost' && (
          <div className={styles.planRow}>
            Wants <strong>{enquiry.planOfInterest}</strong>
          </div>
        )}

        {note && <div className={`${styles.timeline} ${note.tone}`}>{note.text}</div>}

        {enquiry.latestRemark && enquiry.status !== 'lost' && (
          <div className={styles.remark}>{enquiry.latestRemark}</div>
        )}

        <div className={styles.actions}>
          {isOpenLead(enquiry) && (
            <>
              <Button variant="ghost" icon="Phone" onClick={() => openContact(buildCallLink(enquiry.phoneNumber), enquiry.phoneNumber)}>
                Call
              </Button>
              <Button variant="whatsapp" icon="MessageCircle" onClick={() => openContact(buildEnquiryWhatsApp(enquiry.phoneNumber, enquiry.name), enquiry.phoneNumber)}>
                WhatsApp
              </Button>
            </>
          )}

          <Button variant="ghost" onClick={() => setUpdating(enquiry)}>Update</Button>
        </div>

        {/* Closing the lead — added on top of the buttons above, nothing removed.
            Nothing here deletes: Lost keeps the enquiry and its reason. */}
        {isOpenLead(enquiry) && (
          <div className={styles.closeRow}>
            <Button variant="primary" icon="Check" onClick={() => setConverting(enquiry)}>
              Mark Converted
            </Button>
            <Button variant="ghost" icon="X" onClick={() => setLosing(enquiry)}>
              Mark Lost
            </Button>
          </div>
        )}
      </div>
    );
  };

  const tile = (
    key: Filter,
    value: number,
    label: string,
    extra = '',
    badge?: string
  ) => (
    <button
      type="button"
      className={`${styles.statCard} ${extra} ${filter === key ? styles.statCardOn : ''}`}
      onClick={() => toggle(key)}
    >
      <span className={styles.statTop}>
        <span className={styles.statValue}>{value}</span>
        {badge && <span className={styles.statBadge}>{badge}</span>}
      </span>
      <span className={styles.statLabel}>{label}</span>
    </button>
  );

  return (
    <>
      <div className={styles.container}>
        {portalTarget && createPortal(topbarTools, portalTarget)}

        {/* Mobile-only: the TopBar has no room for this below 768px */}
        <div className={styles.mobileHeader}>{addButton}</div>

        {/* ── Summary tiles double as the filter ──────────────────────────── */}
        <div className={styles.statGrid}>
          {tile('all', stats.total, 'Total', '', stats.newLeads > 0 ? `${stats.newLeads} new` : undefined)}
          {tile('due', stats.followups, 'Follow-ups', stats.followupDue > 0 ? styles.statAlert : '',
            stats.followupDue > 0 ? `${stats.followupDue} due` : undefined)}
          {tile('trials', stats.trials, 'Trials', '',
            stats.upcomingTrials > 0 ? `${stats.upcomingTrials} upcoming` : undefined)}
          {tile('hot', stats.hot, 'Hot Leads', stats.hot > 0 ? styles.statHot : '')}
          {tile('converted', stats.converted, 'Converted', styles.statGood)}
          {tile('lost', stats.lost, 'Lost', styles.statLost)}
        </div>

        {filter !== 'all' && (
          <div className={styles.filterNotice}>
            <span>
              Showing <strong>{mainList.length}</strong>{' '}
              {mainList.length === 1 ? 'enquiry' : 'enquiries'}
            </span>
            <button type="button" className={styles.clearFilters} onClick={() => setFilter('all')}>
              Clear filter
            </button>
          </div>
        )}

        {isLoading ? (
          <div className={styles.cardList}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className={styles.enquiryCard} style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '16px' }}>
                <Skeleton height="18px" width="50%" />
                <Skeleton height="14px" width="35%" />
                <Skeleton height="14px" width="60%" />
                <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                  <Skeleton height="34px" width="80px" borderRadius="8px" />
                  <Skeleton height="34px" width="100px" borderRadius="8px" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {/* ── Needs Follow-up: pinned, so the call list is never hunted for ── */}
            {showPinned && (
              <div className={styles.followupBlock}>
                <div className={styles.blockHead}>
                  <span className={styles.blockTitle}>Needs Follow-up</span>
                  <span className={styles.blockCount}>{needsFollowup.length}</span>
                </div>
                <div className={styles.cardList}>{needsFollowup.map(renderCard)}</div>
              </div>
            )}

            {mainList.length === 0 && !showPinned ? (
              <EmptyState
                icon={PhoneOff}
                title={enquiries.length === 0 ? 'No enquiries yet' : 'Nothing here'}
                description={
                  enquiries.length === 0
                    ? 'Add your first lead using the button above.'
                    : 'Tap the highlighted tile again to see everything.'
                }
              />
            ) : sections ? (
              sections.filter(s => s.items.length > 0).map(s => (
                <div key={s.title} className={styles.followupBlock}>
                  <div className={styles.blockHead}>
                    <span className={styles.blockTitle}>{s.title}</span>
                    <span className={s.tone === 'alert' ? styles.blockCount : s.tone === 'good' ? styles.blockCountGood : styles.statBadge}>
                      {s.items.length}
                    </span>
                  </div>
                  <div className={styles.cardList}>{s.items.map(renderCard)}</div>
                </div>
              ))
            ) : (
              <div className={styles.cardList}>{mainList.map(renderCard)}</div>
            )}

            {/* ── Recent wins, at the bottom of All ─────────────────────────── */}
            {recentConverted.length > 0 && (
              <div className={styles.convertedBlock}>
                <div className={styles.blockHead}>
                  <span className={styles.blockTitle}>Converted recently</span>
                  <span className={styles.blockCountGood}>{recentConverted.length}</span>
                </div>
                <div className={styles.cardList}>{recentConverted.map(renderCard)}</div>
              </div>
            )}

            {/* Lost is kept, never deleted — just out of the way until asked for. */}
            {filter === 'all' && stats.lost > 0 && (
              <button type="button" className={styles.lostLink} onClick={() => setFilter('lost')}>
                View lost leads ({stats.lost})
              </button>
            )}
          </>
        )}
      </div>

      <AddEnquiryModal isOpen={addOpen} onClose={() => setAddOpen(false)} />
      <EnquiryUpdateModal enquiry={updating} onClose={() => setUpdating(null)} />
      <MarkLostModal enquiry={losing} onClose={() => setLosing(null)} />
      <MarkConvertedModal enquiry={converting} onClose={() => setConverting(null)} />
    </>
  );
}
