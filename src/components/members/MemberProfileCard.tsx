'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cake, AtSign, UserPlus, FileCheck2, FileWarning, Copy, ExternalLink, Users } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/context/AppContext';
import { setConsentForm } from '@/lib/actions';
import { fetchMemberReferrals } from '@/lib/queries';
import { queryClient } from '@/lib/queryClient';
import { instagramProfileUrl } from '@/lib/instagram';
import { buildBirthdayWhatsApp } from '@/lib/whatsapp';
import { birthdayCountdown, daysUntilBirthday, formatBirthday, turningAge } from '@/lib/dateUtils';
import { Member } from '@/types';
import { useOpenContact } from '@/hooks/useOpenContact';
import styles from './MemberProfileCard.module.css';

interface MemberProfileCardProps {
  member: Member;
  /** Opens another member's profile — used by the "referred by" link. */
  onOpenMember?: (memberId: string) => void;
  /** Opens the edit modal, for the "add a birthday" style prompts. */
  onEdit?: () => void;
}

/**
 * The optional half of a profile, and the reason anyone bothers filling it in:
 * a birthday you can act on, a handle you can tag, a referral you can credit,
 * and a consent form you can tick off without leaving the page.
 *
 * Empty fields are shown as one-line prompts rather than hidden, so a half-filled
 * profile is visibly half-filled instead of silently so.
 */
export const MemberProfileCard: React.FC<MemberProfileCardProps> = ({ member, onOpenMember, onEdit }) => {
  const { state } = useApp();
  const { showToast } = useToast();
  const openContact = useOpenContact();
  const [savingConsent, setSavingConsent] = useState(false);

  const { data: referrals = [] } = useQuery({
    queryKey: ['member_referrals', member.id],
    queryFn: () => fetchMemberReferrals(member.id),
    enabled: !!member.id,
  });

  const hasBirthday = member.birthDay !== null && member.birthMonth !== null;
  const daysAway = hasBirthday ? daysUntilBirthday(member.birthDay!, member.birthMonth!) : null;
  const isBirthdayToday = daysAway === 0;
  const age = hasBirthday ? turningAge(member.birthDay!, member.birthMonth!, member.birthYear) : null;

  const copyHandle = async () => {
    if (!member.instagramHandle) return;
    try {
      await navigator.clipboard.writeText(`@${member.instagramHandle}`);
      showToast(`@${member.instagramHandle} copied — paste it into your post. ✓`);
    } catch {
      showToast('Could not copy. Long-press the handle to copy it manually.', 'error');
    }
  };

  const toggleConsent = async () => {
    const next = !member.consentFormSigned;
    setSavingConsent(true);
    const result = await setConsentForm(member.id, next);
    setSavingConsent(false);

    if (result.error) {
      showToast(`Could not update consent: ${result.error}`, 'error');
      return;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['member', member.id] }),
      queryClient.invalidateQueries({ queryKey: ['members'] }),
      queryClient.invalidateQueries({ queryKey: ['consent_pending'] }),
    ]);
    showToast(next ? 'Consent form marked as filed. ✓' : 'Consent form marked as pending.');
  };

  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <h3 className={styles.cardTitle}>Personal</h3>
        {onEdit && <Button variant="ghost" icon="Edit2" onClick={onEdit}>Edit</Button>}
      </div>

      {/* ── Birthday ───────────────────────────────────────────────────────── */}
      {hasBirthday ? (
        <div className={`${styles.row} ${isBirthdayToday ? styles.rowHighlight : ''}`}>
          <Cake size={18} className={styles.icon} aria-hidden />
          <div className={styles.rowText}>
            <span className={styles.value}>
              {formatBirthday(member.birthDay!, member.birthMonth!, member.birthYear, true)}
            </span>
            <span className={styles.sub}>
              {isBirthdayToday ? '🎉 Today!' : `Birthday ${birthdayCountdown(member.birthDay!, member.birthMonth!)}`}
              {age ? ` · turning ${age}` : ''}
            </span>
          </div>
          {/* The wish button appears in the run-up too, not only on the day —
              a message the evening before is still a message that lands. */}
          {daysAway !== null && daysAway <= 7 && (
            <Button
              variant="whatsapp"
              icon="MessageCircle"
              onClick={() => openContact(
                buildBirthdayWhatsApp(member.phoneNumber, member.name, state.settings.gymName),
                member.phoneNumber
              )}
            >
              Wish
            </Button>
          )}
        </div>
      ) : (
        <button type="button" className={styles.prompt} onClick={onEdit}>
          <Cake size={16} aria-hidden /> Add a birthday to wish them
        </button>
      )}

      {/* ── Instagram ──────────────────────────────────────────────────────── */}
      {member.instagramHandle ? (
        <div className={styles.row}>
          <AtSign size={18} className={styles.icon} aria-hidden />
          <div className={styles.rowText}>
            <a
              className={styles.link}
              href={instagramProfileUrl(member.instagramHandle)}
              target="_blank"
              rel="noopener noreferrer"
            >
              @{member.instagramHandle}
              <ExternalLink size={12} aria-hidden />
            </a>
            <span className={styles.sub}>Tag them in gym posts</span>
          </div>
          <button type="button" className={styles.iconButton} onClick={copyHandle} title="Copy handle">
            <Copy size={16} aria-hidden />
            <span className={styles.iconButtonText}>Copy</span>
          </button>
        </div>
      ) : (
        <button type="button" className={styles.prompt} onClick={onEdit}>
          <AtSign size={16} aria-hidden /> Add an Instagram handle to tag them
        </button>
      )}

      {/* ── Referral, both directions ──────────────────────────────────────── */}
      {member.referredByName && (
        <div className={styles.row}>
          <UserPlus size={18} className={styles.icon} aria-hidden />
          <div className={styles.rowText}>
            <span className={styles.label}>Referred by</span>
            {member.referredByMemberId && onOpenMember ? (
              <button
                type="button"
                className={styles.link}
                onClick={() => onOpenMember(member.referredByMemberId!)}
              >
                {member.referredByName}
              </button>
            ) : (
              <span className={styles.value}>
                {member.referredByName}
                <span className={styles.sub}> · not a member</span>
              </span>
            )}
          </div>
        </div>
      )}

      {referrals.length > 0 && (
        <div className={`${styles.row} ${styles.rowCredit}`}>
          <Users size={18} className={styles.icon} aria-hidden />
          <div className={styles.rowText}>
            <span className={styles.value}>
              Brought in {referrals.length} {referrals.length === 1 ? 'member' : 'members'} 🎉
            </span>
            <span className={styles.sub}>
              {referrals.slice(0, 3).map(r => r.name).join(', ')}
              {referrals.length > 3 ? ` +${referrals.length - 3} more` : ''}
            </span>
          </div>
        </div>
      )}

      {/* ── Consent form ───────────────────────────────────────────────────── */}
      <button
        type="button"
        className={`${styles.consent} ${member.consentFormSigned ? styles.consentOn : styles.consentOff}`}
        onClick={toggleConsent}
        disabled={savingConsent}
      >
        {member.consentFormSigned
          ? <FileCheck2 size={18} aria-hidden />
          : <FileWarning size={18} aria-hidden />}
        <span className={styles.rowText}>
          <span className={styles.value}>
            {member.consentFormSigned ? 'Consent form filed' : 'Consent form pending'}
          </span>
          <span className={styles.sub}>
            {savingConsent
              ? 'Saving…'
              : member.consentFormSigned
                ? 'Tap to mark it back as pending'
                : 'Tap once the signed form is in hand'}
          </span>
        </span>
      </button>
    </div>
  );
};
