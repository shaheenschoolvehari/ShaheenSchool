'use client';
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import Link from 'next/link';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from 'recharts';
import {
  API, MONTHS, fmt, fmtPKR, C,
  StatCard, Panel, DashShell, DashLoading, DashError, EmptyChart, RecentPaymentsTable, MaskedAmount, DailyFeeReceipts, CollectionVelocityCurve, ExtraFeeOverviewModal
} from './shared';

type AccountantData = {
  stats: {
    today_collected: number; month_collected: number; pending_fees: number; total_students: number;
    total_staff?: number;
    total_classes?: number;
    this_month_tuition_billed?: number;
    this_month_tuition_and_prev_billed?: number;
    this_month_remaining_dues?: number;
    this_month_expenses?: number;
    active_student_pending_dues?: number;
    inactive_student_pending_dues?: number;
    this_month_advance_collected?: number;
    trusted_students_count?: number;
    this_month_extra_billed?: number;
    this_month_extra_collected?: number;
    this_month_extra_balance?: number;
    total_extra_billed?: number;
    total_extra_collected?: number;
    voucher_extra_balance?: number;
    scheduled_extra_balance?: number;
    scheduled_extra_count?: number;
    extra_balance?: number;
  };
  fee_chart: { date: string; label: string; amount: number }[];
  monthly_chart: { label: string; amount: number }[];
  recent_payments: any[];
};

const CUSTOM_TOOLTIP = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: '#fff', border: '1px solid #f1f5f9', borderRadius: 12, padding: '10px 16px', boxShadow: '0 8px 24px rgba(0,0,0,0.1)' }}>
      <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 800, color: C.orange }}>{<MaskedAmount amount={payload[0]?.value ?? 0} />}</div>
    </div>
  );
};

export default function AccountantDashboard({ userName }: { userName: string }) {
  const { hasPermission } = useAuth();
  const [data, setData] = useState<AccountantData | null>(null);
  const [loading, setLoad] = useState(true);
  const [err, setErr] = useState('');
  const [cardsExpanded, setCardsExpanded] = useState(false);
  const [showExtraModal, setShowExtraModal] = useState(false);

  const loadDashboard = useCallback((isSilent = false) => {
    if (!isSilent) setLoad(true);

    fetch(API + '/dashboard/accountant', { cache: 'no-store' })
      .then(async r => {
        if (r.ok) return r.json();
        const errJson = await r.json().catch(() => null);
        return Promise.reject(errJson?.error || r.statusText || `HTTP ${r.status}`);
      })
      .then(d => {
        setData(d);
        setLoad(false);
      })
      .catch(e => {
        setErr(String(e));
        setLoad(false);
      });
  }, []);

  useEffect(() => {
    loadDashboard();

    const handleSync = () => loadDashboard(true);
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'fee_payment_last_updated') loadDashboard(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') loadDashboard(true);
    };

    window.addEventListener('focus', handleSync);
    window.addEventListener('fee-payment-updated', handleSync);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', handleSync);
      window.removeEventListener('fee-payment-updated', handleSync);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadDashboard]);

  if (loading) return <DashLoading />;
  if (err || !data) return <DashError msg={err || 'Dashboard data is missing'} />;

  const s = data.stats;
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const curMonth = MONTHS[new Date().getMonth()];
  const maxAmt = Math.max(...(data.monthly_chart || []).map(r => r.amount), 1);
  const extraPct = (s.this_month_extra_billed || 0) > 0
    ? Math.min(100, Math.round(((s.this_month_extra_collected || 0) / (s.this_month_extra_billed || 1)) * 100))
    : 0;

  return (
    <DashShell
      title="Finance & Fees"
      subtitle={today}
    >
      {/* KPI Row */}
      {hasPermission('dash.acc_kpi', 'read') && (
        <div style={{ marginBottom: 20 }}>
          {/* Top 4 Cards Row */}
          <div className="dash-stat-grid" style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
            gap: 14,
          }}>
            <StatCard icon="bi-people-fill" label="Total Students" value={fmt(s.total_students)} sub="Active enrolled" accent={C.teal} />
            <StatCard icon="bi-person-badge-fill" label="Total Staff" value={fmt(s.total_staff || 0)} sub="Active employees" accent={C.dark} />
            <StatCard icon="bi-building" label="Classes" value={fmt(s.total_classes || 0)} sub="All sections" accent={C.purple} />
            <StatCard icon="bi-shield-shaded" label="Trusted Students" value={fmt(s.trusted_students_count || 0)} sub="No. of trusted students" accent="#0d9488" />
          </div>

          {/* Bottom Right Dropdown Toggle [▽] */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginTop: 10 }}>
            <button
              type="button"
              onClick={() => setCardsExpanded(!cardsExpanded)}
              title={cardsExpanded ? 'Show less cards' : 'Show all cards'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '6px 14px',
                background: '#fff',
                border: '1px solid #e2e8f0',
                borderRadius: 20,
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
                color: '#334155',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.background = '#f8fafc';
                e.currentTarget.style.borderColor = '#cbd5e1';
                e.currentTarget.style.transform = 'translateY(-1px)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = '#fff';
                e.currentTarget.style.borderColor = '#e2e8f0';
                e.currentTarget.style.transform = 'none';
              }}
            >
              <span>{cardsExpanded ? 'Show Less' : 'More Cards (10)'}</span>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: cardsExpanded ? '#fee2e2' : '#e0f2fe',
                color: cardsExpanded ? '#ef4444' : '#0284c7',
                fontSize: 11,
                fontWeight: 800,
              }}>
                <i className={`bi ${cardsExpanded ? 'bi-chevron-up' : 'bi-chevron-down'}`} />
              </span>
            </button>
          </div>

          {/* Expanded Cards Row */}
          {cardsExpanded && (
            <div className="dash-stat-grid" style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
              gap: 14,
              marginTop: 14,
            }}>
              <StatCard icon="bi-cash-coin" label="Today Collected" value={<MaskedAmount amount={s.today_collected} />} sub="Fee received today" accent={C.green} />
              <StatCard icon="bi-graph-up-arrow" label={curMonth + ' Collected'} value={<MaskedAmount amount={s.month_collected} />} sub="This month total" accent={C.teal} />
              <StatCard icon="bi-arrow-down-left-circle-fill" label={curMonth + ' Advance Fee'} value={<MaskedAmount amount={s.this_month_advance_collected || 0} />} sub="Advance collected" accent="#8b5cf6" />
              <StatCard
                icon="bi-stars"
                label="Extra"
                value={<MaskedAmount amount={s.this_month_extra_collected || 0} />}
                sub={`${curMonth} collected (${extraPct}% of billed) · Tap for overview`}
                accent="#0ea5e9"
                onClick={() => setShowExtraModal(true)}
              />
              <StatCard
                icon="bi-hourglass-split"
                label="Extra Balance"
                value={<MaskedAmount amount={s.extra_balance || 0} />}
                sub={`${s.scheduled_extra_count ? `${s.scheduled_extra_count} next-mo scheduled · ` : ''}Unpaid + queued · Tap for overview`}
                accent="#f59e0b"
                onClick={() => setShowExtraModal(true)}
              />
              <StatCard icon="bi-piggy-bank-fill" label={curMonth + ' Tuition Billed'} value={<MaskedAmount amount={s.this_month_tuition_billed || 0} />} sub="Only tuition fee" accent={C.teal} />
              <StatCard icon="bi-journal-check" label={curMonth + ' Tuition + Prev'} value={<MaskedAmount amount={s.this_month_tuition_and_prev_billed || 0} />} sub="Tuition + past arrears" accent="#0284c7" />
              {/* <StatCard icon="bi-exclamation-octagon-fill" label={curMonth + ' Dues'} value={<MaskedAmount amount={s.this_month_remaining_dues || 0} />} sub="Current month unpaid" accent={C.red} /> */}
              {/* <StatCard icon="bi-person-check-fill" label="Active Student Dues" value={<MaskedAmount amount={s.active_student_pending_dues || 0} />} sub="Active student pending dues" accent="#e11d48" /> */}
              <StatCard icon="bi-person-x-fill" label="Inactive Student Dues" value={<MaskedAmount amount={s.inactive_student_pending_dues || 0} />} sub="Inactive student pending dues" accent="#64748b" />
              <StatCard icon="bi-exclamation-circle-fill" label="Total Pending" value={<MaskedAmount amount={s.pending_fees} />} sub="All time unpaid" accent={C.red} />
              <StatCard icon="bi-receipt-cutoff" label={curMonth + ' Expenses'} value={<MaskedAmount amount={s.this_month_expenses || 0} />} sub="Current month expenses" accent="#ea580c" />
            </div>
          )}
        </div>
      )}

      {/* Daily Fee Collection & Receipts */}
      {hasPermission('dash.acc_charts', 'read') && (
        <>
          <DailyFeeReceipts />
          <CollectionVelocityCurve />
        </>
      )}

      {/* Daily chart + Recent Payments */}
      {hasPermission('dash.acc_charts', 'read') && (
        <div className="dash-side-grid dash-side-grid-right" style={{ display: 'grid', gridTemplateColumns: '1fr 420px', gap: 14, marginBottom: 20, alignItems: 'start' }}>
          <Panel title="Daily Collection Last 14 Days" icon="bi-graph-up-arrow"
            action={<span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>{<MaskedAmount amount={s.month_collected} />} this month</span>}>
            {data!.fee_chart?.length === 0 ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={data!.fee_chart?.slice(-14)} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dayGrd" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={C.orange} stopOpacity={0.3} />
                      <stop offset="100%" stopColor={C.orange} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={fmt} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={52} />
                  <Tooltip content={<CUSTOM_TOOLTIP />} />
                  <Area type="monotone" dataKey="amount"
                    stroke={C.orange} strokeWidth={2.5} fill="url(#dayGrd)"
                    dot={{ r: 3.5, fill: '#fff', stroke: C.orange, strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: C.orange, stroke: '#fff', strokeWidth: 2 }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </Panel>

          <Panel title="Recent Payments" icon="bi-receipt" noPad
            action={
              <Link href="/fees/collect" style={{ fontSize: 12, color: C.orange, fontWeight: 700, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 3 }}>
                All <i className="bi bi-arrow-right-short" style={{ fontSize: 15 }} />
              </Link>
            }>
            <RecentPaymentsTable rows={data!.recent_payments || []} maxHeight={340} />
          </Panel>
        </div>
      )}

      {/* Monthly chart */}
      {hasPermission('dash.acc_charts', 'read') && (
        <div style={{ marginBottom: 20 }}>
          <Panel title="Monthly Collection Last 6 Months" icon="bi-calendar3">
            {!data!.monthly_chart?.length ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={data!.monthly_chart} margin={{ top: 8, right: 16, left: 8, bottom: 0 }} barCategoryGap="40%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={fmt} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={52} />
                  <Tooltip content={<CUSTOM_TOOLTIP />} />
                  <Bar dataKey="amount" radius={[7, 7, 0, 0]} maxBarSize={48}>
                    {(data!.monthly_chart || []).map((r, i) => (
                      <Cell key={i} fill={r.amount === maxAmt ? C.orange : C.teal} fillOpacity={r.amount === maxAmt ? 1 : 0.65} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>
        </div>
      )}

      {/* Quick Actions */}
      {/* <Panel title="Quick Actions" icon="bi-lightning-charge-fill">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: '4px 0' }}>
          {[
            { href: '/fees/collect', icon: 'bi-cash-coin', label: 'Collect Fee', bg: C.orange },
            { href: '/fees/generate', icon: 'bi-file-earmark-plus', label: 'Generate Slips', bg: C.teal },
            { href: '/fees/vouchers', icon: 'bi-receipt', label: 'Fee Vouchers', bg: C.dark },
            { href: '/reports/fees', icon: 'bi-bar-chart-fill', label: 'Fee Reports', bg: C.green },
            { href: '/students', icon: 'bi-people-fill', label: 'Students', bg: C.purple },
          ].map(a => (
            <Link key={a.href} href={a.href} style={{
              display: 'flex', alignItems: 'center', gap: 9,
              background: '#fff', border: '1.5px solid ' + a.bg + '30',
              borderRadius: 13, padding: '11px 18px', textDecoration: 'none',
              boxShadow: '0 2px 8px ' + a.bg + '22',
              transition: 'all 0.2s',
            }}
              onMouseEnter={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.background = a.bg; el.style.transform = 'translateY(-2px)';
                el.querySelectorAll<HTMLElement>('i,span').forEach(c => { c.style.color = '#fff'; });
              }}
              onMouseLeave={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.background = '#fff'; el.style.transform = 'none';
                el.querySelectorAll<HTMLElement>('i,span').forEach(c => { c.style.color = ''; });
              }}
            >
              <i className={'bi ' + a.icon} style={{ fontSize: 17, color: a.bg, transition: 'color 0.2s' }} />
              <span style={{ fontSize: 13, fontWeight: 700, color: '#374151', transition: 'color 0.2s' }}>{a.label}</span>
            </Link>
          ))}
        </div>
      </Panel> */}

      <ExtraFeeOverviewModal isOpen={showExtraModal} onClose={() => setShowExtraModal(false)} curMonth={curMonth} />
    </DashShell>
  );
}