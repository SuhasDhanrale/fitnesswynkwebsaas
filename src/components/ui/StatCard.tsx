import React from 'react';
import * as Icons from 'lucide-react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import styles from './StatCard.module.css';

type TrendDirection = 'up' | 'down' | 'neutral';

interface StatCardProps {
  label: string;
  value: string | number;
  icon?: keyof typeof Icons;
  bgColor?: string;
  onClick?: () => void;
  trend?: string;
  /**
   * Which way the arrow points AND what colour it is. Passed explicitly rather
   * than inferred from the sign, because "up" is good for takings and bad for
   * expiries — only the caller knows which.
   */
  trendDirection?: TrendDirection;
  /** Tighter type and padding, for a four-across row above the fold. */
  compact?: boolean;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  icon,
  bgColor = 'var(--color-surface)',
  onClick,
  trend,
  trendDirection = 'neutral',
  compact,
}) => {
  const IconComponent = icon ? (Icons[icon] as React.ElementType) : null;
  const TrendIcon = trendDirection === 'up' ? TrendingUp : trendDirection === 'down' ? TrendingDown : null;
  const cardClasses = [
    styles.card,
    compact ? styles.compact : '',
    onClick ? styles.clickable : '',
  ].filter(Boolean).join(' ');

  return (
    <div
      className={cardClasses}
      onClick={onClick}
      style={{ background: bgColor }}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      } : undefined}
    >
      <div className={styles.content}>
        <span className={compact ? styles.valueCompact : 'text-stat'}>{value}</span>
        <span className={`text-label ${styles.label}`}>{label}</span>
        {trend && (
          <span className={`${styles.trend} ${styles[`trend_${trendDirection}`]}`}>
            {TrendIcon && <TrendIcon size={13} aria-hidden />}
            {trend}
          </span>
        )}
      </div>
      {IconComponent && (
        <div className={styles.icon}>
          <IconComponent size={compact ? 20 : 24} />
        </div>
      )}
    </div>
  );
};
