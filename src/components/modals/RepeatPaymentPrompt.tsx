'use client';

import React from 'react';
import { format } from 'date-fns';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

interface RepeatPaymentPromptProps {
  /** The earlier payment the server found, or null when closed. */
  repeat: { amount: number; timestamp: number } | null;
  memberName: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * "This looks already logged" check shown before saving a payment. Most
 * double entries come from someone logging a payment a colleague already did.
 */
export const RepeatPaymentPrompt: React.FC<RepeatPaymentPromptProps> = ({ repeat, memberName, onCancel, onConfirm }) => (
  <Modal
    isOpen={!!repeat}
    onClose={onCancel}
    title="Already logged?"
    compact
    footer={
      <>
        <Button variant="ghost" onClick={onCancel}>Don&apos;t log</Button>
        <Button variant="primary" onClick={onConfirm}>Yes, log again</Button>
      </>
    }
  >
    {repeat && (
      <p style={{ margin: 0, lineHeight: 1.5 }}>
        ₹{repeat.amount.toLocaleString('en-IN')} from <strong>{memberName}</strong> was already
        logged on {format(repeat.timestamp, 'dd MMM, hh:mm a')}. Is this a new payment?
      </p>
    )}
  </Modal>
);
