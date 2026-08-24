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

export const QualityPill: React.FC<{ quality?: LeadQuality }> = ({ quality }) => {
  if (!quality) return null;
  return (
    <span className={`${styles.pill} ${styles[quality]}`}>
      {LEAD_QUALITY_LABELS[quality]}
    </span>
  );
};

/** Chip dot colours, shared by the filter rows and the quality picker. */
export const QUALITY_DOT: Record<LeadQuality, string> = {
  hot: '#C62828',
  warm: '#E65100',
  cold: '#9E9E9E',
};
