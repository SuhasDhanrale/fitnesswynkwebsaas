'use client';

import React, { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { useApp } from '@/context/AppContext';
import { useToast } from '@/components/ui/Toast';
import { useEnquiryRemarks } from '@/hooks/useEnquiries';
import {
  updateEnquiry,
  addEnquiryRemark,
  markEnquiryConverted,
  markEnquiryLost,
  reopenEnquiry,
} from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { dateInputToMs, msToDateInput } from '@/lib/dateUtils';
import {
  Enquiry,
  EnquiryStatus,
  LeadQuality,
  ENQUIRY_STATUS_LABELS,
  LEAD_QUALITY_LABELS,
  LOST_REASONS,
} from '@/types';
import { QUALITY_DOT, StatusPill } from '@/components/enquiries/EnquiryPills';
import styles from './EnquiryUpdateModal.module.css';

interface EnquiryUpdateModalProps {
  enquiry: Enquiry | null;
  onClose: () => void;
}

const STATUS_ORDER: EnquiryStatus[] = [
  'new', 'contacted', 'followup', 'trial_booked', 'trial_attended', 'converted', 'lost',
];

/**
 * Deliberately NOT stepped: Sumeet opens this to change one thing, and steps
 * would make him page past two screens to reach it. Conditional fields keep it
 * short instead — a lead with no trial booked never sees a trial field.
 */
export const EnquiryUpdateModal: React.FC<EnquiryUpdateModalProps> = ({ enquiry, onClose }) => {
  const { state } = useApp();
  const { showToast } = useToast();
  const { data: remarks = [] } = useEnquiryRemarks(enquiry?.id ?? null);

  const [status, setStatus] = useState<EnquiryStatus>('new');
  const [leadQuality, setLeadQuality] = useState<LeadQuality>('warm');
  const [planOfInterest, setPlanOfInterest] = useState('');
  const [trialBooked, setTrialBooked] = useState(false);
  const [trialDate, setTrialDate] = useState('');
  const [trialTime, setTrialTime] = useState('');
  const [trialAttended, setTrialAttended] = useState<boolean | null>(null);
  const [lastContact, setLastContact] = useState('');
  const [nextFollowup, setNextFollowup] = useState('');
  const [expectedJoining, setExpectedJoining] = useState('');
  const [newRemark, setNewRemark] = useState('');

  const [showLost, setShowLost] = useState(false);
  const [lostReason, setLostReason] = useState<string>(LOST_REASONS[0]);
  const [lostNote, setLostNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // Synchronous lock — state can't stop two taps landing before a re-render.
  const savingRef = useRef(false);

  useEffect(() => {
    if (!enquiry) return;
    savingRef.current = false;
    setIsSaving(false);
    setStatus(enquiry.status);
    setLeadQuality(enquiry.leadQuality ?? 'warm');
    setPlanOfInterest(enquiry.planOfInterest || state.settings.availablePlans[0] || '');
    setTrialBooked(enquiry.trialBooked);
    setTrialDate(msToDateInput(enquiry.trialDate));
    setTrialTime(enquiry.trialTime ?? '');
    setTrialAttended(enquiry.trialAttended ?? null);
    setLastContact(msToDateInput(enquiry.lastContactDate));
    setNextFollowup(msToDateInput(enquiry.nextFollowupDate));
    setExpectedJoining(msToDateInput(enquiry.expectedJoiningDate));
    setNewRemark('');
    setShowLost(false);
    setLostReason(enquiry.lostReason ?? LOST_REASONS[0]);
    setLostNote(enquiry.lostNote ?? '');
  }, [enquiry, state.settings.availablePlans]);

  if (!enquiry) return null;

  // Not awaited: once the save is confirmed the modal closes, and the list
  // catches up behind the toast. Awaiting kept the buttons live on a slow
  // connection, and a second tap re-sent the same remark.
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['enquiries'] });
    void queryClient.invalidateQueries({ queryKey: ['enquiry_remarks', enquiry.id] });
  };

  // Trial Attended only makes sense once the trial date has actually passed.
  const trialDateMs = dateInputToMs(trialDate);
  const trialHasPassed = trialDateMs !== null && trialDateMs <= Date.now();

  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);

    const result = await updateEnquiry(enquiry.id, enquiry.status, {
      status,
      lead_quality: leadQuality,
      plan_of_interest: planOfInterest,
      trial_booked: trialBooked,
      trial_date: trialDateMs,
      trial_time: trialTime || null,
      trial_attended: trialAttended,
      last_contact_date: dateInputToMs(lastContact),
      next_followup_date: dateInputToMs(nextFollowup),
      expected_joining_date: dateInputToMs(expectedJoining),
    });

    if (!result.error && newRemark.trim()) {
      await addEnquiryRemark(enquiry.id, newRemark.trim());
    }

    if (result.error) {
      savingRef.current = false;
      setIsSaving(false);
      showToast('Could not save. Please try again.', 'error');
      return;
    }

    refresh();
    showToast(`${enquiry.name} updated ✓`);
    onClose();
  };

  const runAction = async (
    fn: () => Promise<{ error?: string }>,
    successMessage: string
  ) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    const result = await fn();

    if (result.error) {
      savingRef.current = false;
      setIsSaving(false);
      showToast('Could not save. Please try again.', 'error');
      return;
    }
    refresh();
    showToast(successMessage);
    onClose();
  };

  const isClosed = enquiry.status === 'converted' || enquiry.status === 'lost';

  return (
    <Modal
      isOpen={!!enquiry}
      onClose={onClose}
      title={enquiry.name}
      busy={isSaving}
      busyLabel="Saving…"
      titleExtra={
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <StatusPill status={enquiry.status} />
        </div>
      }
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: '8px' }}>
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button variant="primary" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save'}
          </Button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>

        {/* Closed leads show why, and offer the way back. */}
        {isClosed && (
          <div className={styles.closedBanner}>
            <div>
              {enquiry.status === 'converted' ? (
                <>
                  <strong>Converted</strong>
                  {enquiry.convertedDate && ` on ${format(enquiry.convertedDate, 'dd MMM yyyy')}`}
                </>
              ) : (
                <>
                  <strong>Lost</strong> — {enquiry.lostReason}
                  {enquiry.lostNote && <div className={styles.closedNote}>{enquiry.lostNote}</div>}
                </>
              )}
            </div>
            <Button
              variant="ghost"
              onClick={() => runAction(() => reopenEnquiry(enquiry.id), `${enquiry.name} reopened`)}
              disabled={isSaving}
            >
              Reopen
            </Button>
          </div>
        )}

        <Select
          label="Enquiry Status"
          options={STATUS_ORDER.map(s => ({ value: s, label: ENQUIRY_STATUS_LABELS[s] }))}
          value={status}
          onChange={e => {
            const next = e.target.value as EnquiryStatus;
            setStatus(next);
            // Picking a trial stage by hand used to leave "Trial Booked" on No,
            // so there was no date box and the lead never reached the Trials tile.
            if (next === 'trial_booked' || next === 'trial_attended') setTrialBooked(true);
            if (next === 'trial_attended') setTrialAttended(true);
          }}
          helperText="Booking or attending a trial moves this on its own"
        />

        <div style={{ marginTop: '12px' }}>
          <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
            Lead Quality
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {(Object.keys(LEAD_QUALITY_LABELS) as LeadQuality[]).map(q => (
              <FilterChip
                key={q}
                label={LEAD_QUALITY_LABELS[q]}
                selected={leadQuality === q}
                onClick={() => setLeadQuality(q)}
                dotColor={QUALITY_DOT[q]}
              />
            ))}
          </div>
        </div>

        <Select
          label="Interested In"
          options={state.settings.availablePlans}
          value={planOfInterest}
          onChange={e => setPlanOfInterest(e.target.value)}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <Input label="Last Contact" type="date" value={lastContact} onChange={e => setLastContact(e.target.value)} />
          <Input label="Next Follow-up" type="date" value={nextFollowup} onChange={e => setNextFollowup(e.target.value)} />
        </div>

        {/* ── Trial: toggle first, detail only if booked ────────────────── */}
        <div style={{ marginTop: '12px' }}>
          <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
            Trial Booked
          </p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <FilterChip label="No" selected={!trialBooked} onClick={() => setTrialBooked(false)} />
            <FilterChip label="Yes" selected={trialBooked} onClick={() => setTrialBooked(true)} />
          </div>
        </div>

        {trialBooked && (
          <div className={styles.conditional}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <Input label="Trial Date" type="date" value={trialDate} onChange={e => setTrialDate(e.target.value)} />
              <Input label="Trial Time" type="time" value={trialTime} onChange={e => setTrialTime(e.target.value)} />
            </div>

            {trialHasPassed && (
              <div style={{ marginTop: '12px' }}>
                <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
                  Trial Attended
                </p>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <FilterChip label="Not yet" selected={trialAttended === null} onClick={() => setTrialAttended(null)} />
                  <FilterChip label="No" selected={trialAttended === false} onClick={() => setTrialAttended(false)} />
                  <FilterChip label="Yes" selected={trialAttended === true} onClick={() => setTrialAttended(true)} />
                </div>
              </div>
            )}
          </div>
        )}

        <Input
          label="Expected Joining Date"
          type="date"
          value={expectedJoining}
          onChange={e => setExpectedJoining(e.target.value)}
          helperText="When might they join?"
        />

        {/* ── Conversation history ───────────────────────────────────────── */}
        <label htmlFor="enquiry-new-remark" className="text-label" style={{ color: 'var(--color-text-secondary)', marginTop: '16px' }}>
          Add a remark
        </label>
        <textarea
          id="enquiry-new-remark"
          rows={2}
          value={newRemark}
          onChange={e => setNewRemark(e.target.value)}
          placeholder="e.g. Called, asked to ring back after Diwali"
          style={{
            width: '100%', padding: '12px', border: '1.5px solid var(--color-border)',
            borderRadius: 'var(--radius-md)', fontFamily: 'var(--font-body)',
            fontSize: '14px', resize: 'vertical', marginTop: '4px',
          }}
        />
        <span className={styles.hint}>Saving a remark stamps Last Contact with today.</span>

        {remarks.length > 0 && (
          <div className={styles.history}>
            <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
              History
            </p>
            {remarks.map(r => (
              <div key={r.id} className={styles.historyItem}>
                <div className={styles.historyDate}>{format(r.createdAt, 'dd MMM yyyy')}</div>
                <div>{r.note}</div>
              </div>
            ))}
          </div>
        )}

        {/* ── Closing the lead ───────────────────────────────────────────── */}
        {!isClosed && (
          <div className={styles.closeActions}>
            <Button
              variant="primary"
              onClick={() => runAction(() => markEnquiryConverted(enquiry.id), `${enquiry.name} converted! 🎉`)}
              disabled={isSaving}
            >
              Mark Converted
            </Button>
            {!showLost && (
              <Button variant="ghost" onClick={() => setShowLost(true)} disabled={isSaving}>
                Mark Lost
              </Button>
            )}
          </div>
        )}

        {showLost && !isClosed && (
          <div className={styles.lostPanel}>
            <Select
              label="Reason"
              requiredMark
              options={[...LOST_REASONS]}
              value={lostReason}
              onChange={e => setLostReason(e.target.value)}
            />
            <Input label="Note (Optional)" value={lostNote} onChange={e => setLostNote(e.target.value)} />
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <Button
                variant="dark"
                onClick={() => runAction(
                  () => markEnquiryLost(enquiry.id, lostReason, lostNote),
                  `${enquiry.name} marked Lost`
                )}
                disabled={isSaving}
              >
                Confirm Lost
              </Button>
              <Button variant="ghost" onClick={() => setShowLost(false)} disabled={isSaving}>
                Cancel
              </Button>
            </div>
            <span className={styles.hint}>
              The enquiry is kept — nothing is deleted — and can be reopened later.
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
};
