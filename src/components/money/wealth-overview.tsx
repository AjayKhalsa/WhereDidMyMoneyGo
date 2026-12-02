"use client";

import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Landmark, LockKeyhole, Wallet, TrendingUp } from 'lucide-react';
import { useFinance } from '@/lib/hooks/use-finance';
import { useMoneyText } from '@/lib/hooks/use-privacy';
import { wealthReport } from '@/lib/engine/wealth';
import { Amount } from '@/components/ui/amount';
import { InfoButton } from '@/components/ui/info-button';

export function WealthOverview({ compact = false }: { compact?: boolean }) {
  const { db, now } = useFinance();
  const report = useMemo(() => db ? wealthReport(db, now) : null, [db, now]);
  const money = useMoneyText();
  if (!report) return null;
  const parts = [
    { label: 'Cash', value: report.cash, color: 'bg-teal-600', icon: Wallet, note: 'Bank & cash accounts' },
    { label: 'Market linked', value: report.buckets.market, color: 'bg-indigo-500', icon: TrendingUp, note: 'Funds, stocks & gold · sale terms vary' },
    { label: 'Fixed deposits', value: report.buckets.deposits, color: 'bg-amber-500', icon: Landmark, note: 'Check early-withdrawal terms' },
    { label: 'Retirement', value: report.buckets.retirement, color: 'bg-purple-500', icon: LockKeyhole, note: 'EPF, PPF & NPS · restricted access' },
    { label: 'Other holdings', value: report.buckets.other, color: 'bg-slate-500', icon: Landmark, note: 'Liquidity not confirmed' },
    { label: 'Card credit & receivables', value: report.cardCredit + report.receivables, color: 'bg-sky-500', icon: Wallet, note: 'Not bank cash' },
  ];
  const positiveAssets = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  const deductions = report.cardDebt + report.payable + report.held;
  return <section id={compact ? undefined : 'wealth'} aria-label="Recorded wealth" className={compact ? 'space-y-4' : 'scroll-mt-6 rounded-3xl border border-line bg-surface p-4 sm:p-6 space-y-4'}>
    <div className="flex items-start justify-between gap-2">
      <div><p className="text-sm font-medium text-ink-secondary">Recorded net worth</p><div className="mt-2"><Amount value={report.netWorth} size="xl" signed /></div><p className="mt-1 text-xs text-ink-tertiary">Live position · {report.asOf} · {report.needsReview ? 'Coverage needs review' : 'Based on recorded assets'}</p></div>
      <InfoButton title="What your wealth includes"><p>Bank cash + active investment values + card credit + money owed to you − card debt − money you owe − money held for others. Closed cards with a remaining balance still count.</p><p>Investment values use the last dated valuation, adjusted for later recorded contributions and withdrawals. Without a dated value, only recorded net contributions are counted. A recent stamp is not an independently verified price.</p><p>This is a live view, even when a past spending cycle is selected. Loans, property, insurance and unrecorded assets are not assessed. No historical net-worth growth or investment return is inferred from incomplete records.</p></InfoButton>
    </div>
    {positiveAssets > 0 && <div className="flex h-3 overflow-hidden rounded-full bg-surface-sunken" aria-label="Composition of positive recorded assets">{parts.filter(p=>p.value>0).map(p=><div key={p.label} title={`${p.label}: ${money(p.value)}`} className={`${p.color} transition-[width] duration-500 motion-reduce:transition-none`} style={{width:`${p.value/positiveAssets*100}%`}} />)}</div>}
    <div className="grid grid-cols-2 gap-x-4 gap-y-4">{parts.filter(p=>p.value!==0 || ['Cash','Retirement'].includes(p.label)).map(p=><div key={p.label} className="min-w-0"><p className="flex items-center gap-1.5 text-xs text-ink-secondary"><span className={`h-2 w-2 shrink-0 rounded-full ${p.color}`} aria-hidden="true"/><p.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true"/><span>{p.label}</span></p><p className="mt-1 text-sm font-semibold tabular-nums">{p.label==='Retirement' && !report.holdings.some(h=>h.bucket==='retirement') ? 'Not recorded' : money(p.value)}</p>{!compact&&<p className="mt-1 text-[11px] text-ink-tertiary">{p.note}</p>}</div>)}</div>
    <div className="grid grid-cols-2 gap-4 border-t border-line pt-3"><div><p className="text-xs text-ink-secondary">Debt & held money</p><p className="mt-1 text-sm font-semibold tabular-nums">{money(deductions)}</p></div><div><p className="text-xs text-ink-secondary">Cash after these deductions</p><p className={`mt-1 text-sm font-semibold tabular-nums ${report.cashAfterDebt<0?'text-warning':''}`}>{money(report.cashAfterDebt)}</p></div></div>
    {compact ? <Link href="/money#wealth" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent">View holdings & valuation dates<ArrowUpRight className="h-4 w-4" aria-hidden="true"/></Link> : <>
      <details className="border-t border-line"><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Valuation coverage · {report.recent}/{report.holdings.length} recent</summary><div className="space-y-3 pb-2">
        <p className="text-xs text-ink-secondary">Recent means dated within 45 days; it is a freshness guide, not a guarantee of today’s value.</p>
        {report.holdings.map(h=><div key={h.investment.id} className="flex items-start justify-between gap-3 text-sm"><div className="min-w-0"><p className="font-medium">{h.investment.name}</p><p className="mt-1 text-xs text-ink-tertiary">{h.evidence==='cost'?'Recorded contributions only':`${h.valuedAt!.toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'})} · ${h.evidence==='stale'?'Refresh value':'Dated value'}`}{h.value<0?' · Check withdrawal links':''}</p></div><span className="shrink-0 tabular-nums">{money(h.value)}</span></div>)}
        <p className="text-xs text-ink-secondary">Card debt {money(report.cardDebt)} · owed to people {money(report.payable)} · held for others {money(report.held)}.</p>
        <Link href="/money#investments" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent">Update a value or add EPF<ArrowUpRight className="h-4 w-4"/></Link>
      </div></details>
    </>}
  </section>;
}

export function WealthCoverage() {
  const {db,now,score}=useFinance();
  const report=useMemo(()=>db?wealthReport(db,now):null,[db,now]);
  if(!report)return null;
  return <div className="space-y-4 text-sm">
    <p className="text-ink-secondary">Missing evidence changes confidence, not your financial behaviour score.</p>
    <dl className="space-y-3">
      <div className="flex justify-between gap-3"><dt>Cash-flow baseline</dt><dd className="text-right">{score.cycles} closed cycles{score.partial?' · partial estimate':''}</dd></div>
      <div className="flex justify-between gap-3"><dt>Recent account reconciliations</dt><dd>{report.checkedAccounts}/{report.accountCount}</dd></div>
      <div className="flex justify-between gap-3"><dt>Recent investment valuations</dt><dd>{report.recent}/{report.holdings.length}</dd></div>
      <div className="flex justify-between gap-3"><dt>EPF coverage</dt><dd>{report.hasEPF?'Holding recorded':'Not recorded'}</dd></div>
    </dl>
    <p className="text-xs text-ink-tertiary">Account checks and valuations use a 45-day freshness guide. Account checks confirm their statement date; later transactions still need the next statement.</p>
    {(report.costOnly>0||report.stale>0)&&<p>{report.costOnly} holdings use contributions only; {report.stale} valuations need refreshing.</p>}
    {report.unlinkedCount>0&&<p className="text-warning">{report.unlinkedCount} investment payments lack an active holding link. Check these before relying on portfolio totals.</p>}
    <p className="text-xs text-ink-secondary">Loans, insurance adequacy and complete investment cost basis are not assessed. Wealth coverage is live; the cash-flow baseline follows the selected cycle.</p>
    <div className="flex flex-wrap gap-x-5"><Link href="/money#investments" className="inline-flex min-h-11 items-center text-accent">Review investments ↗</Link><Link href="/money" className="inline-flex min-h-11 items-center text-accent">Review accounts ↗</Link></div>
  </div>;
}
