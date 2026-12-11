import React from 'react';
import type { RiskLevel } from './types';

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {children}
    </section>
  );
}

export function Button({
  children,
  variant = 'primary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const styles = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700',
    secondary: 'bg-slate-100 text-slate-900 hover:bg-slate-200 border border-slate-300',
    danger: 'bg-red-600 text-white hover:bg-red-700',
  }[variant];

  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center rounded-xl px-4 py-2.5 font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Badge({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${className}`}
    >
      {children}
    </span>
  );
}

const RISK_STYLES: Record<RiskLevel, string> = {
  low: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
  caution: 'bg-amber-100 text-amber-900 border border-amber-300',
  high: 'bg-orange-100 text-orange-900 border border-orange-400',
  critical: 'bg-red-100 text-red-900 border border-red-400',
};

export function RiskBadge({
  level,
  confidence = 1,
}: {
  level: RiskLevel;
  confidence?: number;
}) {
  const label =
    level === 'low' && confidence < 0.5
      ? 'Low (limited evidence)'
      : level.toUpperCase();
  return <Badge className={RISK_STYLES[level]}>{label}</Badge>;
}
