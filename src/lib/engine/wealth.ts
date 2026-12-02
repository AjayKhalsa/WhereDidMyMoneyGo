import type { Database, InvestmentKind } from '@/lib/domain/types';
import { accountBalance, creditCardCreditBalance, creditCardOutstanding, valueInvestments } from './analytics';
import { balanceVerification } from './reconciliation';
import { personBalances } from './splits';
import { projectMoneyLinks } from './money-links';
import { indiaNow, transactionOccurredBy } from '@/lib/domain/transaction-time';

export type WealthBucket = 'market' | 'deposits' | 'retirement' | 'other';
export function investmentBucket(kind: InvestmentKind): WealthBucket {
  if (['EPF', 'PPF', 'NPS'].includes(kind)) return 'retirement';
  if (kind === 'FD') return 'deposits';
  if (['MUTUAL_FUND', 'STOCKS', 'GOLD'].includes(kind)) return 'market';
  return 'other';
}

/** Current recorded position, not a reconstructed historical valuation or a return. */
export function wealthReport(db: Database, now: Date) {
  const rows = db.transactions.filter(t => transactionOccurredBy(t, now));
  const banks = db.accounts.filter(a => a.isActive && ['BANK', 'CASH'].includes(a.type));
  // Closing a card must not erase an unpaid balance or a credit still owed to you.
  const cards = db.accounts.filter(a => a.type === 'CREDIT_CARD');
  const cash = banks.reduce((s, a) => s + accountBalance(a, rows), 0);
  const cardDebt = cards.reduce((s, a) => s + creditCardOutstanding(rows, a.id), 0);
  const cardCredit = cards.reduce((s, a) => s + creditCardCreditBalance(rows, a.id), 0);
  const people = personBalances(db.people, db.splits);
  const receivables = people.reduce((s, p) => s + Math.max(0, p.netAmount), 0);
  const payable = people.reduce((s, p) => s + Math.max(0, -p.netAmount), 0);
  // Rows are already cut off in IST; normalise for the legacy money-link projector.
  const held = projectMoneyLinks({ transactions: rows.map(t => ({ ...t, date: t.date.slice(0, 10) + 'T00:00:00Z' })), moneyLinks: db.moneyLinks }, new Date(indiaNow(now) + 'Z')).held;
  const holdings = valueInvestments(db.investments.filter(i => i.isActive), rows, now).map(v => ({
    ...v, bucket: investmentBucket(v.investment.kind),
    evidence: v.investment.currentValue === undefined || v.valuedAt === null ? 'cost' as const : (v.daysSinceValued ?? Infinity) > 45 ? 'stale' as const : 'recent' as const,
  }));
  const buckets: Record<WealthBucket, number> = { market: 0, deposits: 0, retirement: 0, other: 0 };
  for (const h of holdings) buckets[h.bucket] += h.value;
  const invested = holdings.reduce((s, h) => s + h.value, 0);
  const accounts = [...banks, ...cards.filter(a => a.isActive || creditCardOutstanding(rows,a.id) || creditCardCreditBalance(rows,a.id))];
  const checkedAccounts = accounts.filter(a => {
    const check = balanceVerification(a, rows);
    const age = check.checkpoint ? (now.getTime() - new Date(check.checkpoint.asOf + 'T00:00:00+05:30').getTime()) / 86400000 : Infinity;
    return check.status === 'verified' && age >= 0 && age <= 45;
  }).length;
  const recent = holdings.filter(h => h.evidence === 'recent').length;
  const stale = holdings.filter(h => h.evidence === 'stale').length;
  const costOnly = holdings.filter(h => h.evidence === 'cost').length;
  const unlinked = rows.filter(t => t.type === 'INVESTMENT' && !db.investments.some(i => i.id === t.investmentId && i.isActive));
  return {
    asOf: indiaNow(now).slice(0,10), cash, cardDebt, cardCredit, held, receivables, payable,
    invested, buckets, holdings, netWorth: cash + invested + cardCredit + receivables - cardDebt - payable - held,
    cashAfterDebt: cash - cardDebt - payable - held,
    recent, stale, costOnly, checkedAccounts, accountCount: accounts.length,
    hasEPF: holdings.some(h => h.investment.kind === 'EPF'),
    unlinkedCount: unlinked.length,
    needsReview: stale > 0 || costOnly > 0 || recent === 0 || checkedAccounts < accounts.length || accounts.length === 0 || unlinked.length > 0 || holdings.some(h=>h.value < 0),
  };
}

/** A statement balance covers its whole date; today's update covers now. */
export function valuationStamp(day: string, now = new Date()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(day + 'T00:00:00Z').toISOString().slice(0,10) !== day || day > indiaNow(now).slice(0,10)) throw new Error('Choose a valid valuation date, up to today.');
  return day === indiaNow(now).slice(0,10) ? now.toISOString() : new Date(day + 'T23:59:59.999+05:30').toISOString();
}
