"use client";
import { Pencil, ArrowRight, Link2 } from 'lucide-react';
import { useFinance } from '@/lib/hooks/use-finance';
import { useMoneyText, usePrivacy } from '@/lib/hooks/use-privacy';
import { timeLabel, type DisplayTime } from '@/lib/domain/transaction-time';
import { contextLabel } from '@/lib/domain/contexts';
import { spendingAttribution } from '@/lib/engine/spending';
import { Sheet } from '@/components/ui/sheet';
import { BankIcon } from '@/components/ui/bank-icon';
import { CategoryIcon, categoryTone } from '@/components/ui/category-icon';
import { Button } from '@/components/ui/primitives';
import { useAddSheet } from '@/components/add/add-sheet-provider';
import { ReceiptDetails } from './receipt-details';

export function TransactionDetailSheet({id,savedTime,onClose}:{id:string;savedTime?:DisplayTime;onClose:()=>void}) {
  const {db,categories,transactionIndex:index}=useFinance();
  const money=useMoneyText(),{hidden}=usePrivacy();
  const {open,openLinks}=useAddSheet();
  const t=index.originalById.get(id);
  if(!t)return <Sheet open onClose={onClose} title="Transaction details"><p>This entry is no longer in the loaded ledger.</p></Sheet>;
  const account=index.accountsById.get(t.accountId??''), destination=index.accountsById.get(t.toAccountId??'');
  const metadata=spendingAttribution(db?.transactions??[])(t);
  const category=metadata.categoryId,group=categories.groupOf(category??'');
  const personal=index.personalById.get(id)?.amount??t.amount;
  const links=index.linksByTransactionId.get(id)??[];
  const refund=t.reversesTransactionId?index.originalById.get(t.reversesTransactionId):undefined;
  const refunds=(db?.transactions??[]).filter(r=>r.reversesTransactionId===id&&r.isRefund);
  const labels={EXPENSE:'Money out',INCOME:t.isRefund?'Refund':'Money in',TRANSFER:'Transfer',INVESTMENT:'Investment'};
  return <Sheet open onClose={onClose} title="Transaction details">
    <div className="space-y-5">
      <div className="flex items-center gap-3"><span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${categoryTone(category)}`}><CategoryIcon id={category}/></span><div className="min-w-0"><p className="text-xs text-ink-secondary">{labels[t.type]}</p><h3 className="mt-1 break-words text-lg font-semibold">{t.merchant||t.description||'Untitled transaction'}</h3></div></div>
      <p className={`text-3xl font-semibold tabular-nums ${t.type==='INCOME'?'text-positive':''}`}>{t.type==='INCOME'?'+':''}{money(t.amount)}</p>
      {t.merchant&&t.description!==t.merchant&&<p className="text-sm text-ink-secondary">{t.description}</p>}
      <div className="rounded-2xl border border-line p-4">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-ink-secondary">Date</dt><dd>{t.date.slice(8,10)}/{t.date.slice(5,7)}/{t.date.slice(0,4)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-ink-secondary">Time</dt><dd className="text-right">{timeLabel(t,savedTime)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-ink-secondary">Category</dt><dd className="text-right">{t.type==='TRANSFER'?'Account transfer':t.type==='INVESTMENT'?'Investment':category?`${group&&group.id!==category?group.name+' / ':''}${categories.nameOf(category)}`:t.type==='INCOME'?'Money received':'Uncategorised'}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-ink-secondary">Entry source</dt><dd>{({manual:'Manually entered',parsed:'Quick entry',recurring:'Recurring entry',seed:'Sample data',imported:'Imported entry'})[t.source]??'Unknown'}</dd></div>
        </dl>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">{account?<><BankIcon account={account}/><span className="text-sm">{account.name}{!hidden&&account.hint?` · ${account.hint}`:''}</span></>:<span className="text-sm text-warning">Account not recorded</span>}{t.toAccountId&&<><ArrowRight className="h-4 w-4" aria-hidden="true"/>{destination?<><BankIcon account={destination}/><span className="text-sm">{destination.name}</span></>:<span className="text-sm">Unknown destination</span>}</>}</div>
      </div>
      {metadata.contexts.length>0&&<div className="flex flex-wrap gap-2">{metadata.contexts.map(c=><span key={`${c.type}:${c.value}`} className="rounded-full bg-surface-sunken px-3 py-1.5 text-xs">{contextLabel(c.value)}</span>)}</div>}
      {personal!==t.amount&&<p className="rounded-xl bg-surface-sunken p-3 text-sm">Personal reporting: {money(personal)} · the bank amount remains {money(t.amount)}.</p>}
      {refund&&<p className="text-sm text-ink-secondary">Refund linked to {refund.description} · {money(refund.amount)}.</p>}
      {refunds.length>0&&<p className="text-sm text-ink-secondary">{refunds.length} linked refund{refunds.length===1?'':'s'} · {money(refunds.reduce((sum,r)=>sum+r.amount,0))} recorded separately.</p>}
      <ReceiptDetails transactionId={id}/>
      {links.length>0&&<Button variant="quiet" onClick={()=>{onClose();openLinks(id);}}><Link2 className="h-4 w-4"/>View linked money</Button>}
      <Button className="w-full" onClick={()=>{onClose();open({transaction:t});}}><Pencil className="h-4 w-4"/>Edit transaction</Button>
    </div>
  </Sheet>;
}
