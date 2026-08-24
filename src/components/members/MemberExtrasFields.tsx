'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown, Cake, AtSign, UserPlus, FileCheck2 } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { BirthdayInput } from '@/components/ui/BirthdayInput';
import { Member } from '@/types';
import { isValidInstagram, normalizeInstagram } from '@/lib/instagram';
import styles from './MemberExtrasFields.module.css';

/** The optional half of a member profile, as the form holds it while typing. */
export interface MemberExtras {
  birthDay: number | null;
  birthMonth: number | null;
  birthYear: number | null;
  /** Raw text as typed — normalised only on save, so paste-a-URL keeps working. */
  instagram: string;
  /** Raw text as typed. Matched against the roster on save. */
  referredBy: string;
  consentFormSigned: boolean;
}

export const emptyExtras: MemberExtras = {
  birthDay: null,
  birthMonth: null,
  birthYear: null,
  instagram: '',
  referredBy: '',
  consentFormSigned: false,
};

export const extrasFromMember = (m: Member): MemberExtras => ({
  birthDay: m.birthDay,
  birthMonth: m.birthMonth,
  birthYear: m.birthYear,
  instagram: m.instagramHandle ?? '',
  referredBy: m.referredByName ?? '',
  consentFormSigned: m.consentFormSigned,
});

/** True once anything optional has been entered — feeds the dirty check. */
export const hasExtras = (e: MemberExtras): boolean =>
  e.birthDay !== null || e.birthMonth !== null || e.birthYear !== null ||
  e.instagram.trim() !== '' || e.referredBy.trim() !== '' || e.consentFormSigned;

/**
 * Form state → saved values.
 *
 * "Referred By" resolves to a member id when the typed name matches someone on
 * the roster, and falls back to plain text otherwise — a friend who is not a
 * member is still worth recording. Same shape the enquiry pipeline uses.
 */
const resolve = (e: MemberExtras, roster: { id: string; name: string }[]) => {
  const referredBy = e.referredBy.trim();
  const matched = referredBy
    ? roster.find(m => m.name.toLowerCase() === referredBy.toLowerCase())
    : undefined;

  // A half-filled birthday is not a birthday. The DB constraint agrees.
  const hasBirthday = e.birthDay !== null && e.birthMonth !== null;

  return {
    birthDay: hasBirthday ? e.birthDay : null,
    birthMonth: hasBirthday ? e.birthMonth : null,
    birthYear: hasBirthday ? e.birthYear : null,
    instagramHandle: normalizeInstagram(e.instagram),
    referredByMemberId: matched?.id ?? null,
    referredByName: referredBy || null,
    consentFormSigned: e.consentFormSigned,
  };
};

/** For addMember, which takes a Member. */
export const extrasToMember = (
  e: MemberExtras,
  roster: { id: string; name: string }[]
): Pick<Member,
  'birthDay' | 'birthMonth' | 'birthYear' | 'instagramHandle' |
  'referredByMemberId' | 'referredByName' | 'consentFormSigned' | 'consentSignedAt'
> => ({ ...resolve(e, roster), consentSignedAt: null });

/** For updateMember, which takes column names. */
export const extrasToColumns = (e: MemberExtras, roster: { id: string; name: string }[]) => {
  const r = resolve(e, roster);
  return {
    birth_day: r.birthDay,
    birth_month: r.birthMonth,
    birth_year: r.birthYear,
    instagram_handle: r.instagramHandle,
    referred_by_member_id: r.referredByMemberId,
    referred_by_name: r.referredByName,
  };
};

interface MemberExtrasFieldsProps {
  value: MemberExtras;
  onChange: (next: MemberExtras) => void;
  roster: { id: string; name: string }[];
  /** Wraps the block in a "Personal details" disclosure. */
  collapsible?: boolean;
  /** Keeps a member out of their own referral list. */
  excludeMemberId?: string;
  /**
   * Drops the consent tick. The Edit modal sets this: consent is toggled with
   * one tap from the member's profile instead, without the admin PIN that
   * every other edit there needs.
   */
  hideConsent?: boolean;
}

const OPEN_PREF_KEY = 'fw_member_extras_open';
const DATALIST_ID = 'fw-member-referrers';

export const MemberExtrasFields: React.FC<MemberExtrasFieldsProps> = ({
  value,
  onChange,
  roster,
  collapsible = false,
  excludeMemberId,
  hideConsent = false,
}) => {
  // Front desks split into two camps: the ones who always collect this and the
  // ones who never do. Remembering the last choice means the first camp opens
  // the section once and never touches the toggle again.
  const [open, setOpen] = useState(!collapsible);

  useEffect(() => {
    if (!collapsible) return;
    try {
      setOpen(window.localStorage.getItem(OPEN_PREF_KEY) === '1');
    } catch {
      /* private mode — just stay collapsed */
    }
  }, [collapsible]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_PREF_KEY, next ? '1' : '0');
    } catch {
      /* nothing to remember, no harm done */
    }
  };

  const set = (patch: Partial<MemberExtras>) => onChange({ ...value, ...patch });

  const handle = normalizeInstagram(value.instagram);
  const instagramWarning =
    handle && !isValidInstagram(handle)
      ? 'That does not look like a handle — letters, numbers, dots and underscores only.'
      : undefined;

  const referrers = excludeMemberId ? roster.filter(m => m.id !== excludeMemberId) : roster;
  const filledCount = [
    value.birthDay !== null && value.birthMonth !== null,
    value.instagram.trim() !== '',
    value.referredBy.trim() !== '',
    !hideConsent && value.consentFormSigned,
  ].filter(Boolean).length;

  const body = (
    <div className={styles.body}>
      <div className={styles.field}>
        <span className={styles.fieldLabel}><Cake size={14} aria-hidden /> Birthday</span>
        <BirthdayInput
          day={value.birthDay}
          month={value.birthMonth}
          year={value.birthYear}
          onChange={({ day, month, year }) => set({ birthDay: day, birthMonth: month, birthYear: year })}
        />
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel}><AtSign size={14} aria-hidden /> Instagram</span>
        <Input
          label="Instagram handle"
          value={value.instagram}
          onChange={e => set({ instagram: e.target.value })}
          error={instagramWarning}
          helperText={
            instagramWarning
              ? undefined
              : handle
                ? `Saves as @${handle} — used to tag them in posts.`
                : 'Paste the handle or the profile link, either works.'
          }
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>

      <div className={styles.field}>
        <span className={styles.fieldLabel}><UserPlus size={14} aria-hidden /> Referred by</span>
        <Input
          label="Who sent them?"
          list={DATALIST_ID}
          value={value.referredBy}
          onChange={e => set({ referredBy: e.target.value })}
          helperText="Search members, or type any name."
        />
        <datalist id={DATALIST_ID}>
          {referrers.map(m => <option key={m.id} value={m.name} />)}
        </datalist>
      </div>

      {!hideConsent && (
      <label className={`${styles.consent} ${value.consentFormSigned ? styles.consentOn : ''}`}>
        <input
          type="checkbox"
          checked={value.consentFormSigned}
          onChange={e => set({ consentFormSigned: e.target.checked })}
          className={styles.checkbox}
        />
        <FileCheck2 size={18} aria-hidden className={styles.consentIcon} />
        <span className={styles.consentText}>
          <strong>Consent form filed</strong>
          <span className={styles.consentSub}>
            {value.consentFormSigned
              ? 'On file. This can be changed any time from their profile.'
              : 'Leave unticked if the signed form is still pending — they land on the chase list.'}
          </span>
        </span>
      </label>
      )}
    </div>
  );

  if (!collapsible) return body;

  return (
    <div className={styles.disclosure}>
      <button type="button" className={styles.trigger} onClick={toggle} aria-expanded={open}>
        <ChevronDown size={16} className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`} aria-hidden />
        <span className={styles.triggerText}>Personal details</span>
        <span className={styles.optional}>
          {filledCount > 0 ? `${filledCount} added` : 'Optional — skip anytime'}
        </span>
      </button>
      {open && body}
    </div>
  );
};
