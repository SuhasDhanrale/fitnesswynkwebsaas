'use client';

import React, { useMemo, useState } from 'react';
import { addDays, format, isSameMonth, startOfDay } from 'date-fns';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Wallet, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { FilterChip } from '@/components/ui/FilterChip';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { LogPaymentModal } from '@/components/modals/LogPaymentModal';
import { PaymentDetailModal } from '@/components/modals/PaymentDetailModal';
import { DoubleEntryReviewModal } from '@/components/modals/DoubleEntryReviewModal';
import { MemberDetailDrawer } from '@/components/modals/MemberDetailDrawer';
import {
  useExpenseTotal,
  useFinancePeriod,
  useFinanceYear,
  usePendingDues,
} from '@/hooks/useFinanceData';
import { Payment } from '@/types';
import styles from './PaymentsPanel.module.css';

/**
 * Finances > Payments.
 *
 * One screen per month (‹ › to move), a year list behind the month name, and
 * a custom from–to range. Every number is worked out for whatever is on
 * screen. Removed double entries stay in the list, crossed out, and never
 * count in a total.
 */

type View =
  | { kind: 'month'; year: number; month: number } // month: 0–11
  | { kind: 'year'; year: number }
  | { kind: 'custom'; from: string; to: string };   // yyyy-MM-dd, both inclusive

type ModeFilter = 'All' | 'Cash' | 'UPI' | 'Doubles';

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** A date-input value at local midnight (the browser runs on gym time). */
const dayStart = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00`).getTime();

function csvCell(value: string | number): string {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename: string, rows: Payment[]) {
  const header = ['Date', 'Time', 'Member', 'Plan', 'Batch', 'Mode', 'Amount', 'Status', 'Notes'];
  const lines = rows.map(p => [
    format(p.timestamp, 'dd-MM-yyyy'),
    format(p.timestamp, 'hh:mm a'),
    p.memberName,
    p.planName,
    p.batch,
    p.paymentMode,
    p.amount,
    p.cancelledAt ? 'Removed (double entry)' : 'Counted',
    p.notes,
  ].map(csvCell).join(','));
  // The byte-order mark makes Excel read ₹ and names in UTF-8.
  const blob = new Blob(['\uFEFF' + [header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PaymentsPanel() {
  const now = new Date();
  const [view, setView] = useState<View>({ kind: 'month', year: now.getFullYear(), month: now.getMonth() });
  // The month to return to when leaving the year view or a custom range.
  const [lastMonth, setLastMonth] = useState({ year: now.getFullYear(), month: now.getMonth() });

  const [modeFilter, setModeFilter] = useState<ModeFilter>('All');
  const [search, setSearch] = useState('');
  const [logPaymentOpen, setLogPaymentOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [duesOpen, setDuesOpen] = useState(false);

  const openMonth = (year: number, month: number) => {
    // new Date() normalises month -1 / 12 into the neighbouring year.
    const d = new Date(year, month, 1);
    setLastMonth({ year: d.getFullYear(), month: d.getMonth() });
    setView({ kind: 'month', year: d.getFullYear(), month: d.getMonth() });
  };

  // ── Range for the month / custom views ────────────────────────────────────
  const range = useMemo(() => {
    if (view.kind === 'month') {
      return {
        from: new Date(view.year, view.month, 1).getTime(),
        to: new Date(view.year, view.month + 1, 1).getTime(),
        prevFrom: new Date(view.year, view.month - 1, 1).getTime(),
        prevTo: new Date(view.year, view.month, 1).getTime(),
      };
    }
    if (view.kind === 'custom') {
      const from = dayStart(view.from);
      const to = addDays(dayStart(view.to), 1).getTime();
      return { from, to: Math.max(to, from), prevFrom: undefined, prevTo: undefined };
    }
    // Year view does not use a period; keep the hooks' inputs stable.
    return { from: 0, to: 0, prevFrom: undefined, prevTo: undefined };
  }, [view]);

  const yearOf = view.kind === 'year' ? view.year : lastMonth.year;
  const yearBoundaries = useMemo(
    () => Array.from({ length: 13 }, (_, m) => new Date(yearOf, m, 1).getTime()),
    [yearOf]
  );

  const isPeriod = view.kind !== 'year';
  const customValid = view.kind !== 'custom' || (view.from !== '' && view.to !== '' && view.from <= view.to);

  const { data: period, isLoading: periodLoading } = useFinancePeriod(
    range.from, range.to, range.prevFrom, range.prevTo
  );
  const { data: expenses = 0 } = useExpenseTotal(range.from, range.to);
  const { data: yearMonths, isLoading: yearLoading } = useFinanceYear(yearOf, yearBoundaries);
  const { data: dues = [] } = usePendingDues();

  const payments = useMemo(() => (isPeriod && customValid ? period?.payments ?? [] : []), [isPeriod, customValid, period]);
  const doubles = payments.filter(p => p.doubleFlag && !p.cancelledAt);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter(p => {
      if (modeFilter === 'Cash' && p.paymentMode !== 'Cash') return false;
      if (modeFilter === 'UPI' && p.paymentMode !== 'UPI') return false;
      if (modeFilter === 'Doubles' && !(p.doubleFlag && !p.cancelledAt)) return false;
      if (q && !p.memberName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [payments, modeFilter, search]);

  // Group the visible list by day, newest day first (the list is already sorted).
  const days = useMemo(() => {
    const out: { day: number; total: number; items: Payment[] }[] = [];
    for (const p of shown) {
      const day = startOfDay(p.timestamp).getTime();
      let group = out[out.length - 1];
      if (!group || group.day !== day) {
        group = { day, total: 0, items: [] };
        out.push(group);
      }
      group.items.push(p);
      if (!p.cancelledAt) group.total += p.amount;
    }
    return out;
  }, [shown]);

  const shownTotal = shown.reduce((sum, p) => sum + (p.cancelledAt ? 0 : p.amount), 0);
  const isFiltered = modeFilter !== 'All' || search.trim() !== '';

  // ── Labels ────────────────────────────────────────────────────────────────
  const isCurrentMonth = view.kind === 'month' && isSameMonth(new Date(view.year, view.month, 1), now);
  const atLatestMonth = view.kind === 'month' && (view.year > now.getFullYear() || (view.year === now.getFullYear() && view.month >= now.getMonth()));
  const atLatestYear = view.kind === 'year' && view.year >= now.getFullYear();

  const title =
    view.kind === 'month' ? format(new Date(view.year, view.month, 1), 'MMMM yyyy')
      : view.kind === 'year' ? String(view.year)
        : customValid
          ? `${format(dayStart(view.from), 'd MMM')} – ${format(dayStart(view.to), 'd MMM yyyy')}`
          : 'Pick dates';

  const prevLabel = view.kind === 'month' ? format(new Date(view.year, view.month - 1, 1), 'MMMM') : '';
  const collected = period?.collected ?? 0;
  const previous = period?.previousCollected ?? null;
  const diff = previous === null ? null : collected - previous;
  const profit = collected - expenses;

  const cashPct = collected > 0 ? Math.round(((period?.cash ?? 0) / collected) * 100) : 0;
  const totalDue = dues.reduce((sum, d) => sum + d.dueAmount, 0);

  const goPrev = () => {
    if (view.kind === 'month') openMonth(view.year, view.month - 1);
    else if (view.kind === 'year') setView({ kind: 'year', year: view.year - 1 });
  };
  const goNext = () => {
    if (view.kind === 'month' && !atLatestMonth) openMonth(view.year, view.month + 1);
    else if (view.kind === 'year' && !atLatestYear) setView({ kind: 'year', year: view.year + 1 });
  };

  const startCustom = () => {
    const from = format(new Date(lastMonth.year, lastMonth.month, 1), 'yyyy-MM-dd');
    const monthEnd = new Date(lastMonth.year, lastMonth.month + 1, 0);
    const to = format(monthEnd > now ? now : monthEnd, 'yyyy-MM-dd');
    setView({ kind: 'custom', from, to });
  };

  const fileName = view.kind === 'month'
    ? `payments-${format(new Date(view.year, view.month, 1), 'yyyy-MM')}.csv`
    : view.kind === 'custom' ? `payments-${view.from}-to-${view.to}.csv` : 'payments.csv';

  return (
    <div className={styles.panel}>
      {/* ── Period bar ─────────────────────────────────────────────────── */}
      <div className={styles.periodBar}>
        {view.kind === 'custom' ? (
          <div className={styles.customRow}>
            <label className={styles.dateField}>
              <span>From</span>
              <input type="date" value={view.from} max={view.to || undefined}
                onChange={e => setView({ ...view, from: e.target.value })} />
            </label>
            <label className={styles.dateField}>
              <span>To</span>
              <input type="date" value={view.to} min={view.from || undefined}
                onChange={e => setView({ ...view, to: e.target.value })} />
            </label>
            <button className={styles.iconBtn} onClick={() => openMonth(lastMonth.year, lastMonth.month)} title="Back to month view" aria-label="Back to month view">
              <X size={18} />
            </button>
          </div>
        ) : (
          <div className={styles.navRow}>
            <button className={styles.iconBtn} onClick={goPrev} aria-label="Previous"><ChevronLeft size={20} /></button>
            <button
              className={styles.periodTitle}
              onClick={() => view.kind === 'month' && setView({ kind: 'year', year: view.year })}
              title={view.kind === 'month' ? 'See the whole year' : undefined}
              disabled={view.kind === 'year'}
            >
              {title}
            </button>
            <button className={styles.iconBtn} onClick={goNext} disabled={atLatestMonth || atLatestYear} aria-label="Next"><ChevronRight size={20} /></button>
          </div>
        )}
        {view.kind !== 'custom' && (
          <button className={styles.textBtn} onClick={startCustom}>Custom dates</button>
        )}
      </div>

      {/* ── Year view ──────────────────────────────────────────────────── */}
      {view.kind === 'year' && (
        <div className={styles.card}>
          <div className={styles.bigLabel}>Collected in {view.year}</div>
          <div className={styles.bigValue}>
            {yearLoading && !yearMonths ? <Skeleton height="36px" width="160px" /> : rupees((yearMonths ?? []).reduce((a, b) => a + b, 0))}
          </div>
          <div className={styles.yearList}>
            {Array.from({ length: 12 }, (_, i) => 11 - i).map(m => {
              const monthStart = new Date(view.year, m, 1);
              const future = monthStart > now;
              const current = isSameMonth(monthStart, now);
              return (
                <button
                  key={m}
                  className={`${styles.yearRow} ${current ? styles.yearRowCurrent : ''}`}
                  onClick={() => openMonth(view.year, m)}
                  disabled={future}
                >
                  <span>{format(monthStart, 'MMMM')}{current ? ' · this month' : ''}</span>
                  <span className={styles.yearAmount}>
                    {future ? '—' : yearMonths ? rupees(yearMonths[m]) : '…'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Month / custom summary ────────────────────────────────────── */}
      {isPeriod && (
        <>
          {!customValid ? (
            <div className={styles.card}><p className={styles.muted}>Choose a start date on or before the end date.</p></div>
          ) : periodLoading && !period ? (
            <Skeleton height="190px" borderRadius="12px" />
          ) : (
            <div className={styles.card}>
              <div className={styles.bigLabel}>{isCurrentMonth ? 'Collected so far' : 'Collected'}</div>
              <div className={styles.bigValue}>{rupees(collected)}</div>
              {diff !== null && (
                <div className={diff >= 0 ? styles.up : styles.down}>
                  {diff === 0 ? `Same as ${prevLabel}`
                    : `${diff > 0 ? '↑' : '↓'} ${rupees(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${prevLabel}`}
                </div>
              )}

              <div className={styles.splitText}>
                <span><i className={styles.dotCash} /> Cash {rupees(period?.cash ?? 0)}</span>
                <span><i className={styles.dotUpi} /> UPI {rupees(period?.upi ?? 0)}</span>
                <span className={styles.muted}>{period?.count ?? 0} payments</span>
              </div>
              <div className={styles.splitBar} aria-hidden="true">
                <div className={styles.splitCash} style={{ width: `${cashPct}%` }} />
              </div>

              <div className={styles.moneyRows}>
                <div><span>Expenses</span><span>{rupees(expenses)}</span></div>
                <div className={styles.profitRow}>
                  <span>{profit >= 0 ? 'Profit' : 'Loss'}</span>
                  <span className={profit >= 0 ? styles.profit : styles.loss}>{rupees(Math.abs(profit))}</span>
                </div>
              </div>
            </div>
          )}

          {/* ── Alerts ──────────────────────────────────────────────────── */}
          {dues.length > 0 && (
            <button className={styles.alert} onClick={() => setDuesOpen(true)}>
              <AlertTriangle size={18} />
              <span>Pending dues: <strong>{rupees(totalDue)}</strong> from {dues.length} {dues.length === 1 ? 'person' : 'people'}</span>
              <span className={styles.alertAction}>See who</span>
            </button>
          )}
          {doubles.length > 0 && (
            <button className={`${styles.alert} ${styles.alertDanger}`} onClick={() => setModeFilter('Doubles')}>
              <AlertTriangle size={18} />
              <span><strong>{doubles.length}</strong> {doubles.length === 1 ? 'payment looks' : 'payments look'} like double entries</span>
              <span className={styles.alertAction}>Review</span>
            </button>
          )}

          {/* ── Filters ─────────────────────────────────────────────────── */}
          <div className={styles.filterRow}>
            <div className={styles.chips}>
              {(['All', 'Cash', 'UPI'] as const).map(f => (
                <FilterChip key={f} label={f} selected={modeFilter === f} onClick={() => setModeFilter(f)} />
              ))}
              {(doubles.length > 0 || modeFilter === 'Doubles') && (
                <FilterChip label={`Doubles (${doubles.length})`} selected={modeFilter === 'Doubles'} onClick={() => setModeFilter('Doubles')} dotColor="var(--color-error)" />
              )}
            </div>
            <input className={styles.search} placeholder="Search member…" value={search} onChange={e => setSearch(e.target.value)} />
            <Button variant="ghost" onClick={() => downloadCsv(fileName, shown)} disabled={shown.length === 0} title="Download for Excel">
              <Download size={16} style={{ marginRight: 6, verticalAlign: -3 }} />Download
            </Button>
          </div>

          {isFiltered && customValid && (
            <div className={styles.muted}>Showing {shown.filter(p => !p.cancelledAt).length} payments · {rupees(shownTotal)}</div>
          )}

          {/* ── List ────────────────────────────────────────────────────── */}
          {customValid && (periodLoading && !period ? (
            <div className={styles.list}>
              {[1, 2, 3].map(i => <Skeleton key={i} height="56px" style={{ marginBottom: 8 }} borderRadius="8px" />)}
            </div>
          ) : shown.length === 0 ? (
            <EmptyState icon={Wallet} title="No payments" description={isFiltered ? 'Nothing matches these filters.' : 'No payments were logged in this period.'} />
          ) : (
            <div className={styles.list}>
              {days.map(d => (
                <div key={d.day}>
                  <div className={styles.dayHeader}>
                    <span>{format(d.day, 'EEE, d MMM')}</span>
                    <span>{rupees(d.total)}</span>
                  </div>
                  {d.items.map(p => (
                    <div
                      key={p.id}
                      className={`${styles.row} ${p.cancelledAt ? styles.rowRemoved : ''}`}
                      onClick={() => setSelectedPayment(p)}
                    >
                      <div className={styles.rowLeft}>
                        <div className={styles.rowName}>
                          {p.memberName}
                          {p.doubleFlag && !p.cancelledAt && (
                            <button
                              className={`${styles.tag} ${p.doubleFlag === 'likely' ? styles.tagLikely : styles.tagCheck}`}
                              onClick={e => { e.stopPropagation(); setReviewId(p.id); }}
                            >
                              {p.doubleFlag === 'likely' ? 'Possible double entry' : 'Please check'}
                            </button>
                          )}
                          {p.cancelledAt && <span className={`${styles.tag} ${styles.tagRemoved}`}>Removed</span>}
                        </div>
                        <div className={styles.rowSub}>
                          {[p.planName, p.paymentMode, format(p.timestamp, 'hh:mm a')].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className={styles.rowAmount}>{rupees(p.amount)}</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </>
      )}

      <div>
        <Button variant="primary" icon="Plus" onClick={() => setLogPaymentOpen(true)}>Log Payment</Button>
      </div>

      {/* ── Dialogs ────────────────────────────────────────────────────── */}
      <Modal isOpen={duesOpen} onClose={() => setDuesOpen(false)} title={`Pending dues · ${rupees(totalDue)}`}>
        <div className={styles.list}>
          {dues.map(d => (
            <div key={d.memberId} className={styles.row} onClick={() => { setDuesOpen(false); setMemberId(d.memberId); }}>
              <div className={styles.rowLeft}>
                <div className={styles.rowName}>{d.name}</div>
                <div className={styles.rowSub}>
                  {[d.planName, d.since > 0 ? `since ${format(d.since, 'd MMM yyyy')}` : '', d.phone].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className={`${styles.rowAmount} ${styles.loss}`}>{rupees(d.dueAmount)}</div>
            </div>
          ))}
        </div>
      </Modal>

      <LogPaymentModal isOpen={logPaymentOpen} onClose={() => setLogPaymentOpen(false)} />
      <PaymentDetailModal
        isOpen={!!selectedPayment}
        onClose={() => setSelectedPayment(null)}
        payment={selectedPayment}
        onOpenMember={setMemberId}
        onReviewDouble={setReviewId}
      />
      <DoubleEntryReviewModal paymentId={reviewId} onClose={() => setReviewId(null)} />
      <MemberDetailDrawer memberId={memberId} onClose={() => setMemberId(null)} onOpenMember={setMemberId} />
    </div>
  );
}
