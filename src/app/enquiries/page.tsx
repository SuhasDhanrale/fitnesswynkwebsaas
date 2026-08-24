'use client';

import React, { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { PhoneOff } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useEnquiries } from '@/hooks/useEnquiries';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { AddEnquiryModal } from '@/components/modals/AddEnquiryModal';
import { EnquiryUpdateModal } from '@/components/modals/EnquiryUpdateModal';
import { StatusPill, QualityPill, QUALITY_DOT } from '@/components/enquiries/EnquiryPills';
import { buildEnquiryWhatsApp, buildCallLink } from '@/lib/whatsapp';
import { markEnquiryConverted } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import {
  isOverdue,
  isDueToday,
  isDueTodayOrOverdue,
  relativeDayLabel,
  formatTrialTime,
  getTodayMidnight,
} from '@/lib/dateUtils';
import {
  Enquiry,
  EnquiryStatus,
  LeadQuality,
  ENQUIRY_STATUS_LABELS,
  LEAD_QUALITY_LABELS,
} from '@/types';
import styles from './page.module.css';

type StatusFilter = 'All' | 'Due' | EnquiryStatus;

const STATUS_CHIPS: { value: StatusFilter; label: string }[] = [
  { value: 'All', label: 'All' },
  { value: 'new', label: ENQUIRY_STATUS_LABELS.new },
  { value: 'contacted', label: ENQUIRY_STATUS_LABELS.contacted },
  { value: 'followup', label: ENQUIRY_STATUS_LABELS.followup },
  { value: 'trial_booked', label: ENQUIRY_STATUS_LABELS.trial_booked },
  { value: 'trial_attended', label: ENQUIRY_STATUS_LABELS.trial_attended },
  { value: 'converted', label: ENQUIRY_STATUS_LABELS.converted },
  { value: 'lost', label: ENQUIRY_STATUS_LABELS.lost },
];

const isOpenLead = (e: Enquiry) => e.status !== 'converted' && e.status !== 'lost';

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

  if (e.trialBooked && e.trialDate && e.trialDate >= getTodayMidnight()) {
    return {
      text: `Trial ${relativeDayLabel(e.trialDate)}${e.trialTime ? ` at ${formatTrialTime(e.trialTime)}` : ''}`,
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
  const { state } = useApp();
  const { data: enquiries = [], isLoading } = useEnquiries();

  const [addOpen, setAddOpen] = useState(false);
  const [updating, setUpdating] = useState<Enquiry | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [qualityFilter, setQualityFilter] = useState<'All' | LeadQuality>('All');
  const [planFilter, setPlanFilter] = useState('All');

  // ── Summary counts. Definitions are fixed so a number always means one thing.
  const stats = useMemo(() => ({
    total: enquiries.length,
    newLeads: enquiries.filter(e => e.status === 'new').length,
    followupDue: enquiries.filter(e => isOpenLead(e) && isDueTodayOrOverdue(e.nextFollowupDate)).length,
    trials: enquiries.filter(e =>
      isOpenLead(e) && e.trialBooked && e.trialDate && e.trialDate >= getTodayMidnight()
    ).length,
    hot: enquiries.filter(e => isOpenLead(e) && e.leadQuality === 'hot').length,
    converted: enquiries.filter(e => e.status === 'converted').length,
  }), [enquiries]);

  // Overdue first, oldest overdue at the very top — that is the call order.
  // Quality and Program still apply here, so filtering to "Hot" narrows the
  // pinned call list too rather than leaving it contradicting the list below.
  const needsFollowup = useMemo(
    () => enquiries
      .filter(e =>
        isOpenLead(e) &&
        isDueTodayOrOverdue(e.nextFollowupDate) &&
        (qualityFilter === 'All' || e.leadQuality === qualityFilter) &&
        (planFilter === 'All' || e.planOfInterest === planFilter)
      )
      .sort((a, b) => (a.nextFollowupDate as number) - (b.nextFollowupDate as number)),
    [enquiries, qualityFilter, planFilter]
  );

  const filtered = useMemo(() => {
    const pinnedIds = new Set(statusFilter === 'All' ? needsFollowup.map(e => e.id) : []);

    return enquiries.filter(e => {
      if (pinnedIds.has(e.id)) return false; // already shown in the pinned block

      if (statusFilter === 'Due') {
        if (!isOpenLead(e) || !isDueTodayOrOverdue(e.nextFollowupDate)) return false;
      } else if (statusFilter === 'All') {
        // Closed leads stay out of the working list until asked for by name.
        if (!isOpenLead(e)) return false;
      } else if (e.status !== statusFilter) {
        return false;
      }

      if (qualityFilter !== 'All' && e.leadQuality !== qualityFilter) return false;
      if (planFilter !== 'All' && e.planOfInterest !== planFilter) return false;
      return true;
    });
  }, [enquiries, needsFollowup, statusFilter, qualityFilter, planFilter]);

  const filtersApplied = statusFilter !== 'All' || qualityFilter !== 'All' || planFilter !== 'All';
  const showPinned = statusFilter === 'All' && needsFollowup.length > 0;

  const handleConvert = async (id: string) => {
    await markEnquiryConverted(id);
    queryClient.invalidateQueries({ queryKey: ['enquiries'] });
  };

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
        <div className={styles.cardTop}>
          <div className={styles.identity}>
            <div className={styles.nameRow}>
              <span className={styles.memberName}>{enquiry.name}</span>
              <QualityPill quality={enquiry.leadQuality} />
              <StatusPill status={enquiry.status} />
            </div>
            <div className={styles.memberPhone}>
              {enquiry.phoneNumber}
              {enquiry.source && <> · {enquiry.source}</>}
              {enquiry.referredByName && <> · via {enquiry.referredByName}</>}
            </div>
          </div>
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
          {enquiry.status !== 'lost' && enquiry.status !== 'converted' && (
            <>
              <Button variant="ghost" icon="Phone" onClick={() => window.open(buildCallLink(enquiry.phoneNumber), '_blank')}>
                Call
              </Button>
              <Button variant="whatsapp" icon="MessageCircle" onClick={() => window.open(buildEnquiryWhatsApp(enquiry.phoneNumber, enquiry.name), '_blank')}>
                WhatsApp
              </Button>
            </>
          )}

          {/* One step from joining — offer the close right on the card. */}
          {enquiry.status === 'trial_attended' && (
            <Button variant="primary" onClick={() => handleConvert(enquiry.id)}>Mark Converted</Button>
          )}

          <Button variant="ghost" onClick={() => setUpdating(enquiry)}>Update</Button>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className={styles.container}>
        <div className={styles.header}>
          <Button variant="primary" icon="UserPlus" onClick={() => setAddOpen(true)}>Add Enquiry</Button>
        </div>

        {/* ── Summary: what needs doing, before any scrolling ─────────────── */}
        <div className={styles.statGrid}>
          <button type="button" className={styles.statCard} onClick={() => setStatusFilter('All')}>
            <span className={styles.statValue}>{stats.total}</span>
            <span className={styles.statLabel}>Total</span>
          </button>
          <button type="button" className={styles.statCard} onClick={() => setStatusFilter('new')}>
            <span className={styles.statValue}>{stats.newLeads}</span>
            <span className={styles.statLabel}>New</span>
          </button>
          <button
            type="button"
            className={`${styles.statCard} ${stats.followupDue > 0 ? styles.statAlert : ''}`}
            onClick={() => setStatusFilter('Due')}
          >
            <span className={styles.statValue}>{stats.followupDue}</span>
            <span className={styles.statLabel}>Follow-up Due</span>
          </button>
          <button type="button" className={styles.statCard} onClick={() => setStatusFilter('trial_booked')}>
            <span className={styles.statValue}>{stats.trials}</span>
            <span className={styles.statLabel}>Trials</span>
          </button>
          <button
            type="button"
            className={`${styles.statCard} ${stats.hot > 0 ? styles.statHot : ''}`}
            onClick={() => { setStatusFilter('All'); setQualityFilter('hot'); }}
          >
            <span className={styles.statValue}>{stats.hot}</span>
            <span className={styles.statLabel}>Hot Leads</span>
          </button>
          <button type="button" className={`${styles.statCard} ${styles.statGood}`} onClick={() => setStatusFilter('converted')}>
            <span className={styles.statValue}>{stats.converted}</span>
            <span className={styles.statLabel}>Converted</span>
          </button>
        </div>

        {/* ── Filters: same chip rows as the Members tab ──────────────────── */}
        <div className={styles.filterStrip}>
          <div className={styles.filterRow}>
            <span className={styles.filterRowLabel}>Status</span>
            <div className={styles.chipRow}>
              {stats.followupDue > 0 && (
                <FilterChip
                  label={`Due / Overdue · ${stats.followupDue}`}
                  selected={statusFilter === 'Due'}
                  onClick={() => setStatusFilter('Due')}
                  dotColor="#C62828"
                />
              )}
              {STATUS_CHIPS.map(chip => (
                <FilterChip
                  key={chip.value}
                  label={chip.label}
                  selected={statusFilter === chip.value}
                  onClick={() => setStatusFilter(chip.value)}
                />
              ))}
            </div>
          </div>

          <div className={styles.filterRow}>
            <span className={styles.filterRowLabel}>Quality</span>
            <div className={styles.chipRow}>
              <FilterChip label="All" selected={qualityFilter === 'All'} onClick={() => setQualityFilter('All')} />
              {(Object.keys(LEAD_QUALITY_LABELS) as LeadQuality[]).map(q => (
                <FilterChip
                  key={q}
                  label={LEAD_QUALITY_LABELS[q]}
                  selected={qualityFilter === q}
                  onClick={() => setQualityFilter(q)}
                  dotColor={QUALITY_DOT[q]}
                />
              ))}
            </div>
          </div>

          <div className={styles.filterRow}>
            <span className={styles.filterRowLabel}>Program</span>
            <div className={styles.chipRow}>
              <FilterChip label="All Programs" selected={planFilter === 'All'} onClick={() => setPlanFilter('All')} />
              {state.settings.availablePlans.map(plan => (
                <FilterChip key={plan} label={plan} selected={planFilter === plan} onClick={() => setPlanFilter(plan)} />
              ))}
            </div>
            {filtersApplied && (
              <button
                type="button"
                className={styles.clearFilters}
                onClick={() => { setStatusFilter('All'); setQualityFilter('All'); setPlanFilter('All'); }}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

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
                <div className={styles.cardList}>
                  {needsFollowup.map(renderCard)}
                </div>
              </div>
            )}

            {filtered.length === 0 && !showPinned ? (
              <EmptyState
                icon={PhoneOff}
                title={enquiries.length === 0 ? 'No enquiries yet' : 'No enquiries match these filters'}
                description={
                  enquiries.length === 0
                    ? 'Add your first lead using the button above.'
                    : 'Try clearing a filter to see more leads.'
                }
              />
            ) : (
              <div className={styles.cardList}>
                {filtered.map(renderCard)}
              </div>
            )}
          </>
        )}
      </div>

      <AddEnquiryModal isOpen={addOpen} onClose={() => setAddOpen(false)} />
      <EnquiryUpdateModal enquiry={updating} onClose={() => setUpdating(null)} />
    </>
  );
}
