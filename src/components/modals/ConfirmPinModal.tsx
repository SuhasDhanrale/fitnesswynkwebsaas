'use client';

import React, { useState, useRef } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';

interface ConfirmPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: string;
  description?: string;
}


export const ConfirmPinModal: React.FC<ConfirmPinModalProps> = ({
  isOpen, onClose, onConfirm,
  title = 'Confirm Action',
  description = 'Enter your PIN to continue.',
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  // Two quick Enters can both start before isLoading re-renders; the ref
  // flips at once, so the action behind the PIN only ever runs once.
  const checkingRef = useRef(false);

  const handleConfirm = async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setIsLoading(true);
    setError('');
    
    try {
      const res = await fetch('/api/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Re-checks the PIN of whoever is logged in; does not switch user.
        body: JSON.stringify({ pin, purpose: 'confirm' }),
      });
      const data = await res.json();
      
      if (data.ok) {
        setPin('');
        onConfirm();
        onClose();
      } else {
        setError(data.error || 'Incorrect PIN. Please try again.');
      }
    } catch {
      setError('Error verifying PIN.');
    } finally {
      checkingRef.current = false;
      setIsLoading(false);
    }
  };

  const handleClose = () => {
    setPin('');
    setError('');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={isLoading}>Cancel</Button>
          <Button variant="danger" onClick={handleConfirm} disabled={isLoading}>
            {isLoading ? 'Checking...' : 'Confirm'}
          </Button>
        </>
      }
    >
      <p style={{ marginBottom: '8px', color: 'var(--color-text-secondary)' }}>{description}</p>
      <Input
        label="Admin PIN"
        type="password"
        value={pin}
        onChange={e => { setPin(e.target.value); setError(''); }}
        onKeyDown={e => e.key === 'Enter' && handleConfirm()}
        error={error}
        autoFocus
      />
    </Modal>
  );
};
