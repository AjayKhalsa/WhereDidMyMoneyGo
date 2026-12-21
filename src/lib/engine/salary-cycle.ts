import type {IncomeSource,Transaction} from '@/lib/domain/types';
import {addMonths,clampToMonth,monthKey,monthKeyToDate,toDateInputValue,type CycleCalendar,type MonthKey,type SalaryCalendar} from '@/lib/domain/dates';
import {indiaNow,transactionOccurredBy} from '@/lib/domain/transaction-time';

const PAYROLL_PERIOD = /(?:^|[-/:\s])SAL(?:ARY)?\s+(?:FOR\s+)?(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:TEMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\s+(20\d{2}|\d{2})\b/i;
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];

function salaryPeriod(t: Transaction) {
  return [t.description, t.merchant ?? ''].map(text => PAYROLL_PERIOD.exec(text)).find(Boolean);
}

/** Explicit salary income only. Personal reimbursements and bank credits keep
 * their actual receipt cycle; refunds/adjustments can never be payroll. */
export function isSalaryIncome(t:Transaction):boolean {
 if(t.type!=='INCOME'||t.isRefund||t.reversesTransactionId||t.categoryId==='adjustment')return false;
 const text=`${t.description} ${t.merchant??''}`;
 if(/\b(?:refund|reversal|cashback|loan|principal|self[ -]?transfer|own[ -]?transfer)\b/i.test(text))return false;
 return t.categoryId==='income.salary'||[t.description,t.merchant??''].some(s=>/^salary$/i.test(s.trim()))||!!salaryPeriod(t);
}

/** One start per payroll month, with the existing plan keys retained. */
export function buildSalaryCalendar(sources: IncomeSource[], transactions: Transaction[], now: Date): CycleCalendar {
  const recurring = sources.filter(s => s.isActive && s.recurring).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const primary = recurring[0];
  const anchorDay = primary?.dayOfMonth ?? 1;
  const salarySource = recurring.find(s => /\b(?:salary|payroll)\b/i.test(s.name));
  if (!salarySource) return anchorDay;

  const starts = new Map<MonthKey, string>();
  for (const t of transactions) {
    if (!isSalaryIncome(t) || t.amount <= 0 || !transactionOccurredBy(t, now)) continue;
    if (salarySource.accountId && t.accountId !== salarySource.accountId) continue;
    if (/\b(?:bonus|arrears|advance|reimbursement|back[ -]?pay)\b/i.test(`${t.description} ${t.merchant ?? ''}`)) continue;
    const posted = t.date.slice(0, 10);
    const date = monthKeyToDate(posted);
    if (toDateInputValue(date) !== posted) continue;
    const postingMonth = toDateInputValue(clampToMonth(date.getFullYear(), date.getMonth(), anchorDay));
    const period = salaryPeriod(t);
    const namedMonth = period && toDateInputValue(clampToMonth(
      Number(period[2]) + (period[2]!.length === 2 ? 2000 : 0),
      MONTHS.indexOf(period[1]!.slice(0, 3).toLowerCase()), anchorDay,
    ));
    const followsNamedMonth = namedMonth === addMonths(postingMonth, -1, anchorDay) && posted < postingMonth;
    if (namedMonth && namedMonth !== postingMonth && !followsNamedMonth) continue;
    const key = namedMonth || postingMonth;
    const existing = starts.get(key);
    if (!existing || posted < existing) starts.set(key, posted);
  }

  // A late credit cannot open its cycle after the following salary has already posted.
  for (const [key, posted] of starts) {
    const next = addMonths(key, 1, anchorDay);
    if (posted >= (starts.get(next) ?? next)) starts.delete(key);
  }
  const keys = [...starts.keys()].sort();
  const latest = keys.at(-1);
  if (!latest) return anchorDay;

  const next = monthKeyToDate(addMonths(latest, 1, anchorDay));
  const samples = keys.filter(key => starts.get(key)!.slice(0,7) === key.slice(0,7))
    .slice(-6).map(key => Number(starts.get(key)!.slice(8,10)));
  const days = samples.length >= 2 ? samples : [salarySource.dayOfMonth];
  const estimate = (day: number) => toDateInputValue(clampToMonth(next.getFullYear(), next.getMonth(), day));
  const today = indiaNow(now).slice(0,10);
  const expected: SalaryCalendar['expected'] = {
    earliest: estimate(Math.min(...days)),
    latest: estimate(Math.max(...days)),
    sampleSize: samples.length,
  };
  return {anchorDay, starts, latest, today, expected};
}

/** Reporting attribution only: preserve the bank date, balance and cycle window.
 * Payroll on 22–25 belongs to the 24th cycle of that same calendar month. */
export function reportingCycle(t:Transaction,cycleStartDay: CycleCalendar=1):MonthKey {
 if(cycleStartDay===24&&isSalaryIncome(t)){
  const match=/^(\d{4}-\d{2})-(\d{2})(?:T|$)/.exec(t.date);
  if(match&&Number(match[2])>=22&&Number(match[2])<=25)return `${match[1]}-24`;
 }
 return monthKey(t.date.slice(0,10),cycleStartDay);
}
/** Compare attribution with the unchanged calendar cash-flow window. */
export function salaryTimingAdjustments(transactions:Transaction[],key:MonthKey,cycleStartDay: CycleCalendar=1){
 let receivedBefore=0,assignedNext=0;
 if(cycleStartDay!==24)return {receivedBefore,assignedNext,difference:0};
 for(const t of transactions.filter(isSalaryIncome)){
  const actual=monthKey(t.date.length===10?`${t.date}T00:00:00`:t.date,cycleStartDay),assigned=reportingCycle(t,cycleStartDay);
  if(assigned===key&&actual!==key)receivedBefore+=t.amount;
  if(actual===key&&assigned!==key)assignedNext+=t.amount;
 }
 return {receivedBefore,assignedNext,difference:receivedBefore-assignedNext};
}
