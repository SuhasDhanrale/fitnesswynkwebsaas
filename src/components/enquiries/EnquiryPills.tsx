import React from 'react';
import {
  EnquiryStatus,
  LeadQuality,
  ENQUIRY_STATUS_LABELS,
  LEAD_QUALITY_LABELS,
} from '@/types';
import styles from './EnquiryPills.module.css';

export const StatusPill: React.FC<{ status: EnquiryStatus }> = ({ status }) => (
  <span className={`${styles.pill} ${styles[status]}`}>
    {ENQUIRY_STATUS_LABELS[status]}
  </span>
);

/**
 * Lead Quality as a dot rather than a second pill. Quality and stage are
 * orthogonal — a lead can be Hot and Trial Booked at once — but two pills per
 * card is what made them feel busy, so only the stage gets words.
 */
export const QualityDot: React.FC<{ quality?: LeadQuality }> = ({ quality }) => {
  if (!quality) return null;
  return (
    <span
      className={`${styles.dot} ${styles[`dot_${quality}`]}`}
      title={`${LEAD_QUALITY_LABELS[quality]} lead`}
      aria-label={`${LEAD_QUALITY_LABELS[quality]} lead`}
    />
  );
};

/** Chip dot colours, shared by the quality picker in both modals. */
export const QUALITY_DOT: Record<LeadQuality, string> = {
  hot: '#C62828',
  warm: '#E65100',
  cold: '#9E9E9E',
};
