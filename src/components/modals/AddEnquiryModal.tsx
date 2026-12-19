'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { Stepper } from '@/components/ui/Stepper';
import { useApp } from '@/context/AppContext';
import { useToast } from '@/components/ui/Toast';
import { useMembersList } from '@/hooks/useMembers';
import { addEnquiry } from '@/lib/actions';
import { queryClient } from '@/lib/queryClient';
import { dateInputToMs, msToDateInput } from '@/lib/dateUtils';
import { ENQUIRY_SOURCES, LeadQuality, LEAD_QUALITY_LABELS } from '@/types';
import { QUALITY_DOT } from '@/components/enquiries/EnquiryPills';

interface AddEnquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SOURCE_PLACEHOLDER = 'Select source';
const TOTAL_STEPS = 3;

/**
 * Three steps that follow the phone call, not the database:
 *   1. Who is it?          — known in the first ten seconds, and required
 *   2. What do they want?  — comes out of the conversation, all pre-filled
 *   3. What happens next?  — decided as you hang up, all optional
 */
export const AddEnquiryModal: React.FC<AddEnquiryModalProps> = ({ isOpen, onClose }) => {
  const { state } = useApp();
  const { showToast } = useToast();
  const { data: members = [] } = useMembersList();

  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // State alone can't stop a double tap: two clicks (or a click and Enter) can
  // both run before React re-renders with isSubmitting = true. The ref flips
  // synchronously, so the second call sees it and bails.
  const submittingRef = useRef(false);

  // Step 1 — who
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState(SOURCE_PLACEHOLDER);
  const [referredBy, setReferredBy] = useState('');

  // Step 2 — what they want
  const [planOfInterest, setPlanOfInterest] = useState('');
  const [leadQuality, setLeadQuality] = useState<LeadQuality>('warm');
  const [location, setLocation] = useState('');

  // Step 3 — what happens next
  const [enquiryDate, setEnquiryDate] = useState(msToDateInput(Date.now()));
  const [nextFollowup, setNextFollowup] = useState('');
  const [remarks, setRemarks] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const firstFieldRef = useRef<HTMLInputElement>(null);

  const isReferral = source === 'Referral';

  const reset = React.useCallback(() => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setStep(1);
    setName(''); setPhone(''); setSource(SOURCE_PLACEHOLDER); setReferredBy('');
    setPlanOfInterest(state.settings.availablePlans[0] || '');
    setLeadQuality('warm'); setLocation('');
    setEnquiryDate(msToDateInput(Date.now()));
    setNextFollowup(''); setRemarks(''); setErrors({});
  }, [state.settings.availablePlans]);

  useEffect(() => {
    if (isOpen) reset();
  }, [isOpen, reset]);

  // Move focus to the first field of each step, matching Add Member.
  useEffect(() => {
    if (isOpen && step === 1) {
      const t = setTimeout(() => firstFieldRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [isOpen, step]);

  const isDirty = name.trim() !== '' || phone.trim() !== '' || remarks.trim() !== '';

  /** Step 1 is the only gate — everything after it is pre-filled or optional. */
  const validateStep1 = () => {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Name is required.';
    if (!/^\d{10}$/.test(phone)) errs.phone = 'Must be exactly 10 digits.';
    if (source === SOURCE_PLACEHOLDER) errs.source = 'Pick where they came from.';
    if (isReferral && !referredBy.trim()) errs.referredBy = 'Who referred them?';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && !validateStep1()) return;
    setStep(s => Math.min(s + 1, TOTAL_STEPS));
  };

  const handleBack = () => setStep(s => Math.max(s - 1, 1));

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    if (!validateStep1()) { setStep(1); return; }

    submittingRef.current = true;
    setIsSubmitting(true);

    // An exact name match links the referral to that member; anything else is
    // kept as typed, so a non-member referrer never blocks the save.
    const matched = isReferral
      ? members.find(m => m.name.toLowerCase() === referredBy.trim().toLowerCase())
      : undefined;

    const result = await addEnquiry({
      name: name.trim(),
      phone_number: phone.trim(),
      location: location.trim() || null,
      source,
      referred_by_member_id: matched?.id ?? null,
      referred_by_name: isReferral ? referredBy.trim() : null,
      plan_of_interest: planOfInterest,
      lead_quality: leadQuality,
      enquiry_date: dateInputToMs(enquiryDate) ?? Date.now(),
      next_followup_date: dateInputToMs(nextFollowup),
      notes: remarks.trim(),
    });

    if (result.error) {
      submittingRef.current = false;
      setIsSubmitting(false);
      showToast('Failed to save enquiry. Please try again.', 'error');
      return;
    }

    // The enquiry is saved — close straight away. Waiting on the list refetch
    // here used to leave the form open and re-enabled on a slow connection,
    // which is exactly when a second tap added a duplicate. The list refreshes
    // behind the toast instead. The lock is released by reset() on next open.
    void queryClient.invalidateQueries({ queryKey: ['enquiries'] });
    showToast(`Enquiry for ${name.trim()} added! ✓`);
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      if (isSubmitting) return;
      if (step < TOTAL_STEPS) handleNext();
      else handleSubmit();
    }
  };

  const stepTitles = ['Who is it?', 'What do they want?', 'What happens next?'];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Enquiry"
      titleExtra={
        <div style={{ width: '100px', marginLeft: 'auto', marginRight: '8px', display: 'flex', alignItems: 'center' }}>
          <Stepper currentStep={step} totalSteps={TOTAL_STEPS} />
        </div>
      }
      isDirty={isDirty}
      dirtyMessage="You have started adding this enquiry. Discard and close?"
      busy={isSubmitting}
      busyLabel="Adding enquiry…"
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
          <Button variant="ghost" onClick={step === 1 ? onClose : handleBack} disabled={isSubmitting}>
            {step === 1 ? 'Cancel' : 'Back'}
          </Button>
          <Button variant="primary" onClick={step === TOTAL_STEPS ? handleSubmit : handleNext} disabled={isSubmitting}>
            {step === TOTAL_STEPS ? (isSubmitting ? 'Saving...' : 'Add Enquiry') : 'Next'}
          </Button>
        </div>
      }
    >
      <div onKeyDown={onKeyDown} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <p className="text-label" style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
          Step {step} of {TOTAL_STEPS} — {stepTitles[step - 1]}
        </p>

        {/* STEP 1 — Who is it? The only required fields on the form. */}
        {step === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', animation: 'pageFadeIn 200ms ease' }}>
            <Input
              ref={firstFieldRef}
              label="Name" requiredMark
              value={name}
              onChange={e => setName(e.target.value)}
              error={errors.name}
            />
            <Input
              label="Phone Number" requiredMark
              type="tel"
              maxLength={10}
              value={phone}
              onChange={e => setPhone(e.target.value.replace(/\D/g, ''))}
              error={errors.phone}
            />
            <Select
              label="Source" requiredMark
              options={[SOURCE_PLACEHOLDER, ...ENQUIRY_SOURCES]}
              value={source}
              onChange={e => setSource(e.target.value)}
              error={errors.source}
            />

            {/* Referred By exists only for referrals, so it can't block anyone else. */}
            {isReferral && (
              <>
                <Input
                  label="Referred By" requiredMark
                  list="fws-members-list"
                  value={referredBy}
                  onChange={e => setReferredBy(e.target.value)}
                  error={errors.referredBy}
                  helperText={errors.referredBy ? undefined : 'Search members, or type any name'}
                />
                <datalist id="fws-members-list">
                  {members.map(m => (
                    <option key={m.id} value={m.name} />
                  ))}
                </datalist>
              </>
            )}
          </div>
        )}

        {/* STEP 2 — What do they want? Everything here is pre-filled. */}
        {step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', animation: 'pageFadeIn 200ms ease' }}>
            <Select
              label="Interested In"
              options={state.settings.availablePlans}
              value={planOfInterest}
              onChange={e => setPlanOfInterest(e.target.value)}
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

            <Input label="Location (Optional)" value={location} onChange={e => setLocation(e.target.value)} />
          </div>
        )}

        {/* STEP 3 — What happens next? All optional; Enquiry Date defaults to today. */}
        {step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', animation: 'pageFadeIn 200ms ease' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <Input
                label="Enquiry Date"
                type="date"
                value={enquiryDate}
                onChange={e => setEnquiryDate(e.target.value)}
                helperText="Back-date old leads"
              />
              <Input
                label="Next Follow-up"
                type="date"
                value={nextFollowup}
                onChange={e => setNextFollowup(e.target.value)}
                helperText="Optional"
              />
            </div>

            <label
              htmlFor="enquiry-remarks"
              className="text-label"
              style={{ color: 'var(--color-text-secondary)', marginTop: '12px' }}
            >
              Remarks
            </label>
            <textarea
              id="enquiry-remarks"
              rows={3}
              value={remarks}
              onChange={e => setRemarks(e.target.value)}
              placeholder="e.g. Wants evening batch, will decide after salary date"
              style={{
                width: '100%', padding: '12px', border: '1.5px solid var(--color-border)',
                borderRadius: 'var(--radius-md)', fontFamily: 'var(--font-body)',
                fontSize: '14px', resize: 'vertical', marginTop: '4px',
              }}
            />
          </div>
        )}
      </div>
    </Modal>
  );
};
