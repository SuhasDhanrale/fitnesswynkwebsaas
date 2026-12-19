'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { AlertCircle, Wallet } from 'lucide-react';
import { StatCard } from '@/components/ui/StatCard';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { AddMemberModal } from '@/components/modals/AddMemberModal';
import { AddEnquiryModal } from '@/components/modals/AddEnquiryModal';
import { LogPaymentModal } from '@/components/modals/LogPaymentModal';
import { AddExpenseModal } from '@/components/modals/AddExpenseModal';
import { useAuth } from '@/context/AuthContext';
import { MemberDetailDrawer } from '@/components/modals/MemberDetailDrawer';
import { RenewMemberModal } from '@/components/modals/RenewMemberModal';
import { EnquiryUpdateModal } from '@/components/modals/EnquiryUpdateModal';
import { BirthdayCard } from '@/components/dashboard/BirthdayCard';
import { DashboardHeader } from '@/components/dashboard/DashboardHeader';
import { TodayFocus } from '@/components/dashboard/TodayFocus';
import { useDashboardStats, useDashboardTrends } from '@/hooks/useDashboardStats';
import { usePayments } from '@/hooks/useFinanceData';
import { fetchMemberActivityStats } from '@/lib/queries';
import { getTodayMidnight } from '@/lib/dateUtils';
import { Enquiry, Member } from '@/types';

import styles from './page.module.css';

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

export default function Dashboard() {
  const router = useRouter();
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addEnquiryOpen, setAddEnquiryOpen] = useState(false);
  const [logPaymentOpen, setLogPaymentOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [updatingEnquiry, setUpdatingEnquiry] = useState<Enquiry | null>(null);
  const [renewMember, setRenewMember] = useState<Member | null>(null);
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  // Admins (front desk) never see what the gym earns: no collection card, no
  // rupee totals, no payment ledger. The server withholds them as well.
  const { isOwner } = useAuth();

  const { data: stats, isLoading: statsLoading, isError: statsError, refetch } = useDashboardStats();
  const trends = useDashboardTrends(stats?.present_today);
  const { data: paymentsData, isLoading: paymentsLoading } = usePayments(0, 5);

  // Today's takings as a whole, not just the five rows the list can show.
  const todayMidnight = getTodayMidnight();
  const { data: todayActivity } = useQuery({
    queryKey: ['activity_today', todayMidnight],
    queryFn: () => fetchMemberActivityStats(todayMidnight),
    staleTime: 60 * 1000,
  });

  const recentPayments = paymentsData?.data ?? [];

  // Each block owns its own loading state. The page used to gate everything on
  // the slowest query, so a fast stats response still sat behind a full-page
  // skeleton until payments came back.
  return (
    <>
      <div className={styles.container}>
        <DashboardHeader
          presentToday={stats?.present_today}
          activeMembers={stats?.active_members}
          isLoading={statsLoading}
          onMarkAttendance={() => router.push('/attendance')}
        />

        {statsError ? (
          <div className={styles.errorBanner} role="alert">
            <AlertCircle size={18} aria-hidden />
            <span className={styles.errorText}>
              Couldn&apos;t load today&apos;s numbers. They may be out of date.
            </span>
            <Button variant="ghost" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : statsLoading ? (
          <div className={styles.statsGrid}>
            {(isOwner ? [1, 2, 3, 4] : [1, 2, 3]).map(i => <Skeleton key={i} height="86px" borderRadius="12px" />)}
          </div>
        ) : (
          <div className={styles.statsGrid}>
            <StatCard
              compact
              label="Active Members"
              value={stats?.active_members ?? 0}
              icon="Users"
              onClick={() => router.push('/members')}
            />
            <StatCard
              compact
              label="Present Today"
              value={stats?.present_today ?? 0}
              icon="CheckSquare"
              bgColor="var(--color-active-bg)"
              trend={trends.attendance?.label}
              trendDirection={trends.attendance?.direction}
              onClick={() => router.push('/attendance')}
            />
            <StatCard
              compact
              label="Expiring (7 Days)"
              value={stats?.expiring_soon ?? 0}
              icon="AlertTriangle"
              bgColor="var(--color-warning-bg)"
              onClick={() => router.push('/renewals')}
            />
            {isOwner && (
              <StatCard
                compact
                label="This Month Collection"
                value={rupees(stats?.monthly_collection ?? 0)}
                icon="Wallet"
                bgColor="var(--color-primary-light)"
                trend={trends.collection?.label}
                trendDirection={trends.collection?.direction}
                onClick={() => router.push('/finances')}
              />
            )}
          </div>
        )}

        <TodayFocus onOpenEnquiry={setUpdatingEnquiry} onRenewMember={setRenewMember} />

        <BirthdayCard onSelectMember={setSelectedMemberId} />

        <div className={styles.columns}>
          {isOwner && (
          <div className={styles.sectionCard}>
            <div className={styles.sectionHead}>
              <h3 className={styles.sectionTitle}>Recent Payments</h3>
              {todayActivity && todayActivity.paymentCount > 0 && (
                <span className={styles.sectionMeta}>
                  <strong className={styles.sectionMetaValue}>{rupees(todayActivity.paymentTotal)}</strong>
                  {' from '}
                  {todayActivity.paymentCount} today
                </span>
              )}
            </div>

            {paymentsLoading ? (
              [1, 2, 3].map(i => (
                <Skeleton key={i} height="56px" style={{ marginBottom: '8px' }} borderRadius="8px" />
              ))
            ) : recentPayments.length === 0 ? (
              <EmptyState
                icon={Wallet}
                title="No recent payments"
                description="Payments logged today will appear here."
              />
            ) : (
              <>
                {recentPayments.map(payment => (
                  <div key={payment.id} className={styles.listItem}>
                    <div>
                      <div className={styles.itemMain}>{payment.memberName}</div>
                      <div className={styles.itemSub}>
                        {format(payment.timestamp, 'dd MMM, hh:mm a')} · {payment.paymentMode}
                      </div>
                    </div>
                    <div className={styles.itemRight}>{rupees(payment.amount)}</div>
                  </div>
                ))}
                <button
                  type="button"
                  className={styles.viewAll}
                  onClick={() => router.push('/finances')}
                >
                  View all payments →
                </button>
              </>
            )}
          </div>
          )}

          <div className={styles.sectionCard}>
            <h3 className={styles.sectionTitle}>Quick Add</h3>
            <p className={styles.quickHint}>Log something without leaving this screen.</p>
            <div className={styles.quickActions}>
              <Button variant="dark" icon="UserPlus" fullWidth onClick={() => setAddMemberOpen(true)}>
                Add Member
              </Button>
              <Button variant="dark" icon="CreditCard" fullWidth onClick={() => setLogPaymentOpen(true)}>
                Log Payment
              </Button>
              <Button variant="ghost" icon="PhoneCall" fullWidth onClick={() => setAddEnquiryOpen(true)}>
                New Enquiry
              </Button>
              <Button variant="ghost" icon="Receipt" fullWidth onClick={() => setAddExpenseOpen(true)}>
                Add Expense
              </Button>
            </div>
          </div>
        </div>
      </div>

      <AddMemberModal isOpen={addMemberOpen} onClose={() => setAddMemberOpen(false)} />
      <AddEnquiryModal isOpen={addEnquiryOpen} onClose={() => setAddEnquiryOpen(false)} />
      <LogPaymentModal isOpen={logPaymentOpen} onClose={() => setLogPaymentOpen(false)} />
      <AddExpenseModal isOpen={addExpenseOpen} onClose={() => setAddExpenseOpen(false)} />
      <EnquiryUpdateModal enquiry={updatingEnquiry} onClose={() => setUpdatingEnquiry(null)} />
      {renewMember && (
        <RenewMemberModal isOpen onClose={() => setRenewMember(null)} member={renewMember} />
      )}
      <MemberDetailDrawer
        memberId={selectedMemberId}
        onClose={() => setSelectedMemberId(null)}
        onOpenMember={setSelectedMemberId}
      />
    </>
  );
}
