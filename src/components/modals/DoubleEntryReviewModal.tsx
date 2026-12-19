'use client';

import React, { useState } from 'react';
import { format } from 'date-fns';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { ConfirmPinModal } from './ConfirmPinModal';
import { useToast } from '@/components/ui/Toast';
import { useSaveLock } from '@/hooks/useSaveLock';
import { useDoubleGroup } from '@/hooks/useFinanceData';
import { cancelPayment, markNotDouble } from '@/lib/paymentReviewActions';
import { queryClient } from '@/lib/queryClient';
import { Payment } from '@/types';

interface DoubleEntryReviewModalProps {
  /** Any payment of the group; null when closed. */
  paymentId: string | null;
  onClose: () => void;
}

/** Everything that shows a payment total. */
export function refreshMoneyViews() {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['payments'] }),
    queryClient.invalidateQueries({ queryKey: ['finance_stats'] }),
    queryClient.invalidateQueries({ queryKey: ['finance_summary'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard_stats'] }),
    queryClient.invalidateQueries({ queryKey: ['activity_stats'] }),
  ]);
}

/**
 * Shows a possible double entry next to the payment(s) it repeats, so the
 * owner can either cancel the extra one or say "not a double".
 *
 * Cancelling never deletes: the payment stays visible, crossed out. The last
 * remaining payment of a group cannot be cancelled here, so a mis-tap can
 * never remove a real payment along with its copy.
 */
export const DoubleEntryReviewModal: React.FC<DoubleEntryReviewModalProps> = ({ paymentId, onClose }) => {
  const { showToast } = useToast();
  const { data: group = [], isLoading } = useDoubleGroup(paymentId);
  const [toCancel, setToCancel] = useState<Payment | null>(null);
  const { busy, run } = useSaveLock();

  const active = group.filter(p => !p.cancelledAt);
  const canCancel = active.length > 1;

  const doCancel = (payment: Payment) => run(async () => {
    const result = await cancelPayment(payment.id, 'Double entry');
    if (result.error) {
      showToast(result.error, 'error');
      return;
    }
    showToast(`Removed the extra ₹${payment.amount.toLocaleString('en-IN')} from ${payment.memberName}.`, 'success');
    void refreshMoneyViews();
    // Done once only one payment of the group is left counting.
    if (active.length - 1 <= 1) onClose();
  });

  const keepAll = () => run(async () => {
    const result = await markNotDouble(active.map(p => p.id));
    if (result.error) {
      showToast(result.error, 'error');
      return;
    }
    showToast('Marked as not a double entry.', 'success');
    void refreshMoneyViews();
    onClose();
  });

  return (
    <>
      <Modal
        isOpen={!!paymentId}
        onClose={onClose}
        title="Possible double entry"
        busy={busy}
        busyLabel="Saving…"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
            {canCancel && (
              <Button variant="primary" onClick={keepAll} disabled={busy}>Not a double, keep all</Button>
            )}
          </>
        }
      >
        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Skeleton height="120px" borderRadius="8px" />
            <Skeleton height="120px" borderRadius="8px" />
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 14, lineHeight: 1.5 }}>
              These payments have the same member and amount. If one was logged by mistake, remove it — it
              stays visible, crossed out, and stops counting in totals.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              {group.map((p, i) => {
                const cancelled = !!p.cancelledAt;
                return (
                  <div
                    key={p.id}
                    style={{
                      border: '1.5px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                      background: cancelled ? 'var(--color-surface-variant)' : 'var(--color-surface)',
                      opacity: cancelled ? 0.7 : 1,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Entry {i + 1}{cancelled ? ' · Removed' : ''}
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 700, textDecoration: cancelled ? 'line-through' : 'none' }}>
                      ₹{p.amount.toLocaleString('en-IN')}
                    </div>
                    <div style={{ fontSize: 14 }}>{p.memberName}</div>
                    <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                      Logged {format(p.timestamp, 'dd MMM yyyy, hh:mm a')}<br />
                      {p.paymentMode} · {p.planName}<br />
                      Plan starts {format(p.startDate, 'dd MMM yyyy')}
                      {p.notes && <><br />{p.notes}</>}
                      {cancelled && p.cancelledBy && <><br />Removed by {p.cancelledBy}</>}
                    </div>
                    {!cancelled && canCancel && (
                      <Button variant="danger" onClick={() => setToCancel(p)} disabled={busy} style={{ marginTop: 6 }}>
                        Remove this one
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmPinModal
        isOpen={!!toCancel}
        onClose={() => setToCancel(null)}
        onConfirm={() => { if (toCancel) void doCancel(toCancel); }}
        title="Remove this payment?"
        description={toCancel
          ? `Enter your PIN to remove ₹${toCancel.amount.toLocaleString('en-IN')} logged on ${format(toCancel.timestamp, 'dd MMM, hh:mm a')}.`
          : ''}
      />
    </>
  );
};
