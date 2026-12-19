'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { useToast } from '@/components/ui/Toast';
import { markEnquiryLost } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { Enquiry, LOST_REASONS } from '@/types';
import styles from './EnquiryCloseModal.module.css';

interface MarkLostModalProps {
  enquiry: Enquiry | null;
  onClose: () => void;
}

type Phase = 'reason' | 'confirm';

/**
 * Mark Lost, straight from the enquiry card, in two deliberate steps:
 *   1. Why? — one tap on a reason, optional note.
 *   2. Are you sure? — shows the reason back before anything is written.
 *
 * Nothing is deleted. The enquiry stays in the Lost list with its reason and
 * can be reopened from Update at any time.
 */
export const MarkLostModal: React.FC<MarkLostModalProps> = ({ enquiry, onClose }) => {
  const { showToast } = useToast();

  const [phase, setPhase] = useState<Phase>('reason');
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // Synchronous lock — state can't stop two taps landing before a re-render.
  const savingRef = useRef(false);

  // Every open starts clean. No reason is pre-selected: a default would let a
  // tap-through record "Too expensive" for a lead that simply went quiet.
  useEffect(() => {
    if (!enquiry) return;
    setPhase('reason');
    setReason(null);
    setNote('');
    savingRef.current = false;
    setIsSaving(false);
  }, [enquiry]);

  if (!enquiry) return null;

  const handleConfirm = async () => {
    if (savingRef.current || !reason) return;
    savingRef.current = true;
    setIsSaving(true);

    const result = await markEnquiryLost(enquiry.id, reason, note);

    if (result.error) {
      savingRef.current = false;
      setIsSaving(false);
      showToast('Could not mark as lost. Please try again.', 'error');
      return;
    }

    void queryClient.invalidateQueries({ queryKey: ['enquiries'] });
    showToast(`${enquiry.name} marked as lost`);
    onClose();
  };

  const isConfirm = phase === 'confirm';

  return (
    <Modal
      isOpen
      compact
      onClose={onClose}
      title={isConfirm ? `Mark ${enquiry.name} as lost?` : `Why was ${enquiry.name} lost?`}
      busy={isSaving}
      busyLabel="Marking as lost…"
      footer={
        isConfirm ? (
          <div className={styles.footerRow}>
            <Button variant="ghost" onClick={() => setPhase('reason')} disabled={isSaving}>Back</Button>
            <Button variant="dark" onClick={handleConfirm} disabled={isSaving}>Confirm Lost</Button>
          </div>
        ) : (
          <div className={styles.footerRow}>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={() => setPhase('confirm')} disabled={!reason}>Continue</Button>
          </div>
        )
      }
    >
      {isConfirm ? (
        <div className={styles.stack}>
          <div className={styles.summary}>
            <span className={styles.summaryLabel}>Reason</span>
            <span className={styles.summaryValue}>{reason}</span>
            {note.trim() && (
              <>
                <span className={styles.summaryLabel}>Note</span>
                <span className={styles.summaryValue}>{note.trim()}</span>
              </>
            )}
          </div>
          <p className={styles.hint}>
            Nothing is deleted. {enquiry.name} moves to the Lost list and can be
            reopened later from Update.
          </p>
        </div>
      ) : (
        <div className={styles.stack}>
          <div>
            <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
              Reason
            </p>
            <div className={styles.chips}>
              {LOST_REASONS.map(r => (
                <FilterChip key={r} label={r} selected={reason === r} onClick={() => setReason(r)} />
              ))}
            </div>
          </div>
          <Input
            label="Note (Optional)"
            value={note}
            onChange={e => setNote(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && reason) setPhase('confirm'); }}
          />
        </div>
      )}
    </Modal>
  );
};
