'use client';

import React from 'react';
import Link from 'next/link';
import {
  LayoutDashboard, Users, CheckSquare, AlertTriangle,
  Wallet, PhoneCall, Megaphone, Settings, LineChart, ClipboardList
} from 'lucide-react';
import styles from './Sidebar.module.css';
import { useAuth } from '@/context/AuthContext';

const navItems = [
  { label: 'Dashboard',  icon: LayoutDashboard, route: '/' },
  { label: 'Tasks',      icon: ClipboardList,   route: '/tasks' },
  { label: 'Insights',   icon: LineChart,       route: '/insights' },
  { label: 'Members',    icon: Users,            route: '/members' },
  { label: 'Attendance', icon: CheckSquare,      route: '/attendance' },
  { label: 'Renewals',   icon: AlertTriangle,    route: '/renewals' },
  { label: 'Finances',   icon: Wallet,           route: '/finances', ownerOnly: true },
  { label: 'Enquiries',  icon: PhoneCall,        route: '/enquiries' },
  { label: 'Marketing',  icon: Megaphone,        route: '/marketing' },
  { label: 'Settings',   icon: Settings,         route: '/settings', ownerOnly: true },
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activePath: string;
  onNavigate: (route: string) => void;
  gymName?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activePath,
  onNavigate,
  gymName = 'FitnessWynk'
}) => {
  const { isOwner } = useAuth();
  const visibleItems = navItems.filter((item) => isOwner || !('ownerOnly' in item && item.ownerOnly));
  return (
    <>
      {/* Mobile overlay */}
      <div
        className={`${styles.overlay} ${isOpen ? styles.show : ''}`}
        onClick={onClose}
      />

      <aside className={`${styles.sidebar} ${isOpen ? styles.open : ''}`}>
        {/* Logo / Gym Name */}
        <Link href="/" className={styles.logo} onClick={() => {
          onNavigate('/');
          onClose();
        }}>
          <div className={styles.logoMark}>FW</div>
          <div>
            <div className={styles.gymName}>{gymName}</div>
            <div className={styles.gymSub}>Admin Panel</div>
          </div>
        </Link>

        {/* Navigation */}
        <nav className={styles.nav}>
          {visibleItems.map(({ label, icon: Icon, route }) => {
            const isActive = activePath === route;
            return (
              <Link
                key={route}
                href={route}
                className={`${styles.navItem} ${isActive ? styles.active : ''}`}
                onClick={() => {
                  onNavigate(route);
                  onClose();
                }}
                title={label}
              >
                <Icon size={20} className={styles.navIcon} />
                <span className={styles.navLabel}>{label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Footer */}
        <div className={styles.footer}>FitnessWynk Admin v1.0.0</div>
      </aside>
    </>
  );
};
