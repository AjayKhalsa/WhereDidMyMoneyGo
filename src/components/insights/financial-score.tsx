"use client";
import { WealthOverview, WealthCoverage } from "@/components/money/wealth-overview";
import { useState } from 'react';
import { ArrowUpRight, ChevronDown, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useMaskedProse } from '@/lib/hooks/use-privacy';
import { useFinance } from '@/lib/hooks/use-finance';
import { ProgressTrack, ScoreDial } from '@/components/ui/charts';
import { InfoButton } from '@/components/ui/info-button';
import {useInsightNarrative} from './insight-analysis-provider';

export function FinancialScoreCard() {
  const { score } = useFinance();
  const prose = useMaskedProse();
  const narrative=useInsightNarrative('score');
  const [view,setView] = useState<'health'|'wealth'|'coverage'>('health');
  const [expanded,setExpanded] = useState(false);
  const active=score.factors.filter(f=>f.score!==null);
  const weakest=[...active].sort((a,b)=>(100-b.score!)*b.weight-(100-a.score!)*a.weight)[0];
  return <section aria-label="Financial score" className="overflow-hidden rounded-3xl border border-line bg-surface p-4 sm:p-6">
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold"><ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true"/>Financial score</h2>
      <InfoButton title="How your financial score works">
        <p>This is an app indicator, not a credit score. Version 2 uses money retained (40%), accessible cash after all card balances and held money (35%), and overdue card payments (25%). Unavailable factors are excluded and the remaining weights are normalised.</p>
        <p>Retaining 30% of received income and a three-month cash buffer each reach full marks. Card-payment marks decrease by 1.5 points per 1% of monthly income overdue. These are transparent app benchmarks, not personalised financial advice.</p>
        <p>Up to three closed cycles provide the baseline. With no closed history, a partial-cycle estimate starts after seven days with recorded income and spending. Expected salary is never treated as received savings. Investments count as retained money once; principal withdrawals and transfers are not income.</p>
        <p>Budgets, goal setup, daily spending consistency and unsnapshotted investment valuations do not affect the score. Scores from the previous formula are not directly comparable.</p>
        {score.caveats.map(c=><p key={c}>{c}</p>)}
      </InfoButton>
    </div>
    <div className="my-4 grid grid-cols-3 gap-1 rounded-xl bg-surface-sunken p-1" role="group" aria-label="Financial picture views">{(['health','wealth','coverage'] as const).map(id=><button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)} className={`min-h-11 rounded-lg text-sm font-medium ${view===id?'bg-surface text-ink shadow-sm':'text-ink-secondary'}`}>{id==='health'?'Cash flow':id==='wealth'?'Wealth':'Coverage'}</button>)}</div>
    {view==='wealth'&&<WealthOverview compact/>}
    {view==='coverage'&&<WealthCoverage/>}
    {view==='health'&&<>
    <p className="text-xs text-ink-tertiary">Cash-flow health · see Wealth and Coverage for what this score leaves out</p>
    <div className="mt-4 flex items-center gap-4 sm:gap-6">
      {score.score===null?<div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full border-[7px] border-line text-3xl text-ink-tertiary" aria-label="Score not available">—</div>:<ScoreDial score={score.score} size={112}/>}
      <div className="min-w-0">
        <p className="text-xs font-medium text-accent">{score.status==='building'?'Building your picture':score.status==='provisional'?'Provisional score':'Based on recorded activity'}</p>
        <p className="mt-2 text-sm font-medium leading-relaxed">{score.summary}</p>
        <p className="mt-2 text-xs text-ink-tertiary">As of {score.asOf} · {score.partial?'Cycle in progress':`${score.cycles} closed cycles`}</p>
      </div>
    </div>
    <div className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
      {score.factors.map(f=><div key={f.id} className="min-w-0"><p className="text-xs text-ink-secondary">{f.label}</p><p className="my-2 text-sm font-semibold tabular-nums">{f.score===null?'Not scored':`${f.score}/100`}</p><ProgressTrack value={f.score??0} height="h-1" tone={f.score===null?'accent':f.score<42?'danger':f.score<62?'warning':'positive'}/></div>)}
    </div>
    {score.score!==null&&weakest&&weakest.score!<80&&<p className="mt-4 rounded-xl bg-surface-sunken p-3 text-xs leading-relaxed"><span className="font-semibold">Next move · </span>{weakest.action}</p>}
    <button type="button" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded} className="mt-2 flex min-h-11 items-center gap-1 text-sm font-medium">{expanded?'Hide calculation':'See calculation & coverage'}<ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform motion-reduce:transition-none ${expanded?'rotate-180':''}`}/></button>
    {expanded&&<div className="space-y-4 border-t border-line pt-4"><p className="text-xs text-ink-secondary">{score.coverage}</p>{score.score!==null&&narrative&&<p className="text-sm leading-relaxed text-ink-secondary">{prose(narrative.interpretation)}</p>}{score.factors.map(f=><div key={f.id}><div className="flex justify-between gap-2 text-sm"><span className="font-medium">{f.label}</span><span className="text-ink-secondary">{Math.round(f.weight*100)}% weight</span></div><p className="mt-1 text-xs leading-relaxed text-ink-secondary">{prose(f.detail)}</p></div>)}{score.caveats.map(c=><p key={c} className="text-xs text-ink-tertiary">{c}</p>)}<Link href="/settings#gmail" className="inline-flex min-h-11 items-center gap-1 text-sm underline">Review data & sync<ArrowUpRight className="h-4 w-4"/></Link></div>}
    </>}
  </section>;
}
