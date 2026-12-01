import type { Transaction } from '@/lib/domain/types';
import { validWallTime, type DisplayTime } from '@/lib/domain/transaction-time';

export interface DisplayTimeEvidence { transactionId:string;at:string;source:'transaction'|'email';amount:number;bankDate:string;accountId:string;direction:'debit'|'credit' }
/** Whitelist saved alert metadata. Never send email bodies or arbitrary JSON. */
export function displayEvidenceFromAlert(transactionId:string,a:Record<string,unknown>|null):DisplayTimeEvidence|undefined{
  if(!a||a.special||!Number.isSafeInteger(a.amount)||Number(a.amount)<=0||typeof a.accountId!=='string'||typeof a.date!=='string'||typeof a.occurredAt!=='string'||!validWallTime(a.occurredAt)||!['debit','credit'].includes(String(a.direction)))return;
  const exact=a.timeConfidence==='exact'&&['bank','payment'].includes(String(a.timeSource))&&a.occurredAt.slice(0,10)===a.date;
  const email=a.timeConfidence==='fallback'&&a.timeSource==='gmail';
  if(!exact&&!email)return;
  return {transactionId,at:a.occurredAt,source:exact?'transaction':'email',amount:Number(a.amount),accountId:a.accountId,bankDate:a.date,direction:a.direction as 'debit'|'credit'};
}
/** Display-only association; no matching by amount alone, no ledger mutation. */
export function resolveDisplayTimes(transactions:Transaction[],evidence:DisplayTimeEvidence[]):Map<string,DisplayTime>{
  const byId=new Map(transactions.map(t=>[t.id,t]));
  const candidates=new Map<string,DisplayTimeEvidence[]>();
  for(const e of evidence){
    const t=byId.get(e.transactionId);
    if(!t||t.amount!==e.amount||t.date.slice(0,10)!==e.bankDate||!validWallTime(e.at))continue;
    const credit=t.type==='INCOME'||((t.type==='TRANSFER'||t.type==='INVESTMENT')&&e.direction==='credit');
    const account=credit&&t.type!=='INCOME'?t.toAccountId:t.accountId;
    if(account!==e.accountId||(credit?'credit':'debit')!==e.direction)continue;
    if(e.source==='transaction'&&e.at.slice(0,10)!==e.bankDate)continue;
    candidates.set(t.id,[...(candidates.get(t.id)??[]),e]);
  }
  const result=new Map<string,DisplayTime>();
  for(const [id,rows] of candidates){
    const exact=rows.filter(r=>r.source==='transaction');
    const selected=exact.length?exact:rows;
    if(new Set(selected.map(e=>e.at)).size!==1)continue;
    const e=selected[0]!;result.set(id,{at:e.at,source:e.source,estimated:e.source==='email'});
  }
  return result;
}
