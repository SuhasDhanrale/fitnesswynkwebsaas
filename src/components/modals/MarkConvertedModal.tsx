'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { markEnquiryConverted } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { Enquiry } from '@/types';
import styles from './EnquiryCloseModal.module.css';

interface MarkConvertedModalProps {
  enquiry: Enquiry | null;
  onClose: () => void;
}

/**
 * "Are you sure?" before a lead is marked as joined. Converting clears the
 * follow-up date and moves the lead out of the working list, so it is worth one
 * deliberate tap — but it is not destructive: Update → Reopen undoes it.
 */
export const MarkConvertedModal: React.FC<MarkConvertedModalProps> = ({ enquiry, onClose }) => {
  const { showToast } = useToast();

  const [isSaving, setIsSaving] = useState(false);
  // Synchronous lock — state can't stop two taps landing before a re-render.
  const savingRef = useRef(false);

  useEffect(() => {
    if (!enquiry) return;
    savingRef.current = false;
    setIsSaving(false);
  }, [enquiry]);

  if (!enquiry) return null;

  const handleConfirm = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);

    const result = await markEnquiryConverted(enquiry.id);

    if (result.error) {
      savingRef.current = false;
      setIsSaving(false);
      showToast('Could not mark as converted. Please try again.', 'error');
      return;
    }

    void queryClient.invalidateQueries({ queryKey: ['enquiries'] });
    showToast(`${enquiry.name} converted! 🎉`);
    onClose();
  };

  return (
    <Modal
      isOpen
      compact
      onClose={onClose}
      title={`Mark ${enquiry.name} as converted?`}
      busy={isSaving}
      busyLabel="Marking as converted…"
      footer={
        <div className={styles.footerRow}>
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button variant="primary" icon="Check" onClick={handleConfirm} disabled={isSaving}>
            Confirm Converted
          </Button>
        </div>
      }
    >
      <div className={styles.stack}>
        <div className={styles.summary}>
          <span className={styles.summaryLabel}>Name</span>
          <span className={styles.summaryValue}>{enquiry.name}</span>
          {enquiry.planOfInterest && (
            <>
              <span className={styles.summaryLabel}>Plan</span>
              <span className={styles.summaryValue}>{enquiry.planOfInterest}</span>
            </>
          )}
        </div>
        <p className={styles.hint}>
          They move to the Converted list and their follow-up reminder is cleared.
          Changed your mind? Reopen them any time from Update.
        </p>
      </div>
    </Modal>
  );
};
