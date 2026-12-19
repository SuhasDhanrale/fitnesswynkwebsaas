'use client';

import React, { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { ConfirmPinModal } from './ConfirmPinModal';
import {
  MemberExtrasFields,
  extrasFromMember,
  extrasToColumns,
  type MemberExtras,
} from '@/components/members/MemberExtrasFields';
import { useApp } from '@/context/AppContext';
import { useMembersList } from '@/hooks/useMembers';
import { updateMember } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { useToast } from '@/components/ui/Toast';
import { useSaveLock } from '@/hooks/useSaveLock';
import { calcEndDate } from '@/lib/dateUtils';
import { Member } from '@/types';

interface EditMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: Member;
}

export const EditMemberModal: React.FC<EditMemberModalProps> = ({ isOpen, onClose, member }) => {
  const { state } = useApp();
  const { showToast } = useToast();
  const { data: membersList = [] } = useMembersList();
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [name, setName] = useState(member.name);
  const [phone, setPhone] = useState(member.phoneNumber);
  const [plan, setPlan] = useState(member.planName);
  const [batch, setBatch] = useState(member.batch);
  const [duration, setDuration] = useState(member.durationLabel);
  const [startDate, setStartDate] = useState(format(member.startDate, 'yyyy-MM-dd'));
  const [expiryDate, setExpiryDate] = useState(format(member.expiryDate, 'yyyy-MM-dd'));
  const [notes, setNotes] = useState(member.notes);
  const [markFullyPaid, setMarkFullyPaid] = useState(false);
  const [extras, setExtras] = useState<MemberExtras>(() => extrasFromMember(member));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) {
      setName(member.name); setPhone(member.phoneNumber);
      setPlan(member.planName); setBatch(member.batch);
      setDuration(member.durationLabel);
      setStartDate(format(member.startDate, 'yyyy-MM-dd'));
      setExpiryDate(format(member.expiryDate, 'yyyy-MM-dd'));
      setNotes(member.notes); setMarkFullyPaid(false); setErrors({});
      setExtras(extrasFromMember(member));
    }
  }, [isOpen, member]);

  // Auto-recalc expiry when start date or duration changes
  useEffect(() => {
    const ms = calcEndDate(new Date(startDate).getTime(), duration);
    setExpiryDate(format(ms, 'yyyy-MM-dd'));
  }, [startDate, duration]);

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Name is required.';
    if (!/^\d{10}$/.test(phone)) errs.phone = 'Must be exactly 10 digits.';
    return errs;
  };

  const { busy, run } = useSaveLock();

  const handleSaveClick = () => {
    if (busy) return;
    const errs = validate();
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setPinModalOpen(true);
  };

  const handleConfirmedSave = () => run(async () => {
    const result = await updateMember(member.id, {
      name: name.trim(),
      phone_number: phone.trim(),
      plan_name: plan,
      batch,
      duration_label: duration,
      start_date: new Date(startDate).getTime(),
      expiry_date: new Date(expiryDate).getTime(),
      notes: notes.trim(),
      due_amount: markFullyPaid ? 0 : member.dueAmount,
      ...extrasToColumns(extras, membersList),
    });

    if (result.error) {
      showToast(`Failed to update member: ${result.error}`, 'error');
      return;
    }

    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['members'] }),
      queryClient.invalidateQueries({ queryKey: ['members_list'] }),
      queryClient.invalidateQueries({ queryKey: ['member', member.id] })
    ]);

    showToast('Member updated successfully!');
    setPinModalOpen(false);
    onClose();
  });

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Edit Member"
        busy={busy}
        busyLabel="Saving changes…"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="dark" onClick={handleSaveClick} disabled={busy}>Save Changes</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <Input label="Name" value={name} onChange={e => setName(e.target.value)} error={errors.name} />
          <Input label="Phone Number" type="tel" maxLength={10} value={phone} onChange={e => setPhone(e.target.value)} error={errors.phone} />
          <Select label="Plan" options={state.settings.availablePlans} value={plan} onChange={e => setPlan(e.target.value)} />
          <Select label="Batch" options={state.settings.batches} value={batch} onChange={e => setBatch(e.target.value)} />
          <Select label="Duration" options={state.settings.durations} value={duration} onChange={e => setDuration(e.target.value)} />
          <Input label="Start Date" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
          <Input label="Expiry Date" type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} />
          {/* Personal details sit below the subscription fields — same PIN gate,
              since a birthday or handle is still a change to their record. The
              consent tick is the exception: it lives on the profile as a
              one-tap toggle, because it gets flipped far too often for a PIN. */}
          <div style={{ marginTop: '8px' }}>
            <MemberExtrasFields
              value={extras}
              onChange={setExtras}
              roster={membersList}
              excludeMemberId={member.id}
              hideConsent
            />
          </div>

          <textarea
            rows={3}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            style={{ width: '100%', padding: '12px', border: '1.5px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontFamily: 'var(--font-body)', fontSize: '14px', resize: 'vertical', marginTop: '8px' }}
          />
          {member.dueAmount > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', cursor: 'pointer' }}>
              <input type="checkbox" checked={markFullyPaid} onChange={e => setMarkFullyPaid(e.target.checked)} />
              <span className="text-body">Mark as Fully Paid (clear ₹{member.dueAmount} due)</span>
            </label>
          )}
        </div>
      </Modal>

      <ConfirmPinModal
        isOpen={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        onConfirm={handleConfirmedSave}
        title="Confirm Edit"
        description="Enter admin PIN to save changes."
      />
    </>
  );
};
