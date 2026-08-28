'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { resetPlansAndBatches } from '@/lib/actions';
import { DEFAULT_BATCHES, DEFAULT_DURATIONS, DEFAULT_PLANS } from '@/lib/settingsDefaults';

interface ConfirmResetModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Fired only after the server has accepted the code and written the reset. */
  onReset: () => void;
  current: {
    availablePlans: string[];
    batches: string[];
    durations: string[];
  };
}

/**
 * Guard on the Danger Zone reset.
 *
 * Deliberately not ConfirmPinModal: the login PIN is typed a dozen times a day
 * and every member of staff knows it, which makes it muscle memory rather than
 * a pause. This asks for a separate code the owner holds, and — more
 * importantly — shows exactly which lists are about to be thrown away, because
 * the previous values cannot be recovered afterwards.
 */
export const ConfirmResetModal: React.FC<ConfirmResetModalProps> = ({
  isOpen, onClose, onReset, current,
}) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleConfirm = async () => {
    setIsLoading(true);
    setError('');

    const res = await resetPlansAndBatches(code);

    setIsLoading(false);
    if (res.error) {
      setError(res.error);
      setCode('');
      return;
    }

    setCode('');
    onReset();
    onClose();
  };

  const handleClose = () => {
    setCode('');
    setError('');
    onClose();
  };

  const rows: { label: string; from: string[]; to: string[] }[] = [
    { label: 'Plans', from: current.availablePlans, to: DEFAULT_PLANS },
    { label: 'Batches', from: current.batches, to: DEFAULT_BATCHES },
    { label: 'Durations', from: current.durations, to: DEFAULT_DURATIONS },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Reset Plans & Batches"
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={isLoading}>Cancel</Button>
          <Button variant="danger" onClick={handleConfirm} disabled={isLoading || code.length !== 6}>
            {isLoading ? 'Checking…' : 'Reset to Default'}
          </Button>
        </>
      }
    >
      <p style={{ marginBottom: '16px', color: 'var(--color-error)', fontWeight: 600 }}>
        This cannot be undone. These lists have no history — once replaced, the
        old values are gone.
      </p>

      {rows.map(row => (
        <div key={row.label} style={{ marginBottom: '14px' }}>
          <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
            {row.label}
          </p>
          <p style={{ fontSize: '13px', margin: 0, textDecoration: 'line-through', opacity: 0.6 }}>
            {row.from.length ? row.from.join(' · ') : '(empty)'}
          </p>
          <p style={{ fontSize: '13px', margin: '2px 0 0' }}>
            → {row.to.join(' · ')}
          </p>
        </div>
      ))}

      <p style={{ margin: '16px 0 8px', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
        Members, payments and enquiries are not affected — only these dropdown lists.
      </p>

      <Input
        label="6-digit reset code"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={code}
        onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
        onKeyDown={e => e.key === 'Enter' && code.length === 6 && handleConfirm()}
        error={error}
        autoFocus
      />
    </Modal>
  );
};
