import type { Account, CreditCardDetail, Goal, MoneyLink, Paise, Transaction } from '@/lib/domain/types';
import { startOfMonth, nextCycleBoundary, type CycleCalendar, addMonths, daysInMonth, elapsedDaysInMonth, monthKey, previousMonths, toDateInputValue } from '@/lib/domain/dates';
import { indiaNow, transactionOccurredBy } from '@/lib/domain/transaction-time';
import { formatMoney } from '@/lib/domain/money';
import { creditCardOutstanding, liquidBalance, monthTotals, summariseCardBilling } from './analytics';
import { projectMoneyLinks } from './money-links';
import { balanceVerification } from './reconciliation';

export type ScoreRating = 'Excellent' | 'Good' | 'Fair' | 'Needs attention';
export interface ScoreFactor {
  id: string; label: string; score: number | null; rating: ScoreRating | null;
  weight: number; detail: string; action: string;
}
export interface FinancialScore {
  version: 2; score: number | null; factors: ScoreFactor[]; summary: string;
  status: 'building' | 'provisional' | 'recorded'; asOf: string;
  cycles: number; partial: boolean; coverage: string; caveats: string[];
}
export interface ScoreInput {
  /** Original ledger: personal reporting and account balances are derived separately. */
  transactions: Transaction[]; accounts: Account[]; creditCards: CreditCardDetail[];
  moneyLinks?: MoneyLink[]; month: string; now: Date; cycleStartDay: CycleCalendar;
  /** Legacy callers may supply these; optional plans/estimates do not affect v2. */
  goals?: Goal[]; consistency?: number; incomeBasis?: Paise;
  netWorthNow?: Paise; netWorthAtCycleStart?: Paise;
  budget?: {score:number|null;spent:number;limit:number;overshoot:number};
}
const clamp = (n:number) => Math.max(0,Math.min(100,n));
const rating = (n:number):ScoreRating => n>=80?'Excellent':n>=62?'Good':n>=42?'Fair':'Needs attention';

/** A transparent ledger indicator, not a credit score or proof of complete accounts. */
export function calculateFinancialScore(input: ScoreInput): FinancialScore {
  const { month, now, cycleStartDay, accounts, creditCards } = input;
  const next = toDateInputValue(nextCycleBoundary(month,cycleStartDay));
  const cycleStart = toDateInputValue(startOfMonth(month,cycleStartDay));
  const end = new Date(new Date(`${next}T00:00:00+05:30`).getTime()-1);
  const cutoff = new Date(Math.min(now.getTime(),end.getTime()));
  const asOf = indiaNow(cutoff).slice(0,10);
  const wallNow = new Date(indiaNow(cutoff));
  const originalRows = input.transactions.filter(t=>transactionOccurredBy(t,cutoff));
  // Date-only imports are Indian calendar days, never UTC-midnight instants.
  const rows = originalRows.map(t=>t.date.length===10?{...t,date:t.date+'T00:00:00'}:t);
  const projection = projectMoneyLinks({transactions:rows,moneyLinks:input.moneyLinks},wallNow);
  const personal = projection.transactions;
  const closed = month < monthKey(indiaNow(now),cycleStartDay);
  const keys = closed ? [...previousMonths(month,2,cycleStartDay),month] : previousMonths(month,3,cycleStartDay);
  const firstDay = personal.filter(t=>t.categoryId!=='adjustment'&&['INCOME','EXPENSE'].includes(t.type)).map(t=>t.date.slice(0,10)).sort()[0];
  let samples = keys.filter(key=>firstDay && firstDay<=toDateInputValue(startOfMonth(key,cycleStartDay))).map(key=>monthTotals(personal,key,cycleStartDay)).filter(t=>t.income>0||t.expenseCount>0);
  let partial = false;
  // With no closed history, show an explicitly provisional estimate after a week.
  if (!samples.length && !closed && cycleStart<=asOf && elapsedDaysInMonth(cutoff,month,cycleStartDay)>=7) {
    const current = monthTotals(personal,month,cycleStartDay);
    if (current.income>0&&current.expenseCount>0) { samples=[current]; partial=true; }
  }
  const income = samples.reduce((n,t)=>n+t.income,0);
  const spending = samples.reduce((n,t)=>n+Math.max(0,t.spent),0);
  const retained = income>0 ? (income-spending)/income : null;
  const averageSpend = samples.length ? spending/samples.length * (partial?daysInMonth(month,cycleStartDay)/elapsedDaysInMonth(cutoff,month,cycleStartDay):1) : 0;
  const cards = accounts.filter(a=>a.type==='CREDIT_CARD'&&(a.isActive||creditCardOutstanding(rows,a.id)>0));
  const cashAccounts = accounts.filter(a=>a.isActive&&['BANK','CASH'].includes(a.type));
  const balancesUsable = cashAccounts.length>0 && cashAccounts.every(a=>(!a.openingBalanceAsOf||a.openingBalanceAsOf<=asOf)&&!balanceVerification(a,originalRows).predatesOpening);
  const unverifiedCash = cashAccounts.some(a=>{const check=balanceVerification(a,originalRows);return check.status!=='verified'||!check.checkpoint||check.checkpoint.asOf>asOf||check.checkpoint.asOf<toDateInputValue(startOfMonth(addMonths(month,-1,cycleStartDay),cycleStartDay));});
  const missingAccounts = rows.some(t=>t.amount>0&&!t.accountId&&t.categoryId!=='adjustment');
  const cardDebt = cards.reduce((n,a)=>n+creditCardOutstanding(rows,a.id),0);
  const availableCash = Math.max(0,liquidBalance(accounts,rows)-cardDebt-projection.held);
  const runway = balancesUsable&&averageSpend>0 ? availableCash/averageSpend : null;
  let overdue = 0, unknownCards = 0;
  for (const card of cards) {
    const detail = creditCards.find(d=>d.accountId===card.id);
    if (!detail || detail.statementDay<1 || detail.statementDay>31 || detail.dueDay<1 || detail.dueDay>31) {unknownCards++;continue;}
    const latest = summariseCardBilling(card,detail,rows,wallNow).lastStatement;
    if (!latest || (latest.ledgerDifference!==undefined&&Math.abs(latest.ledgerDifference)>100)) {unknownCards++;continue;}
    let carried = 0;
    // Keep previously due debt visible after a new statement rolls over. Nested
    // statement balances overlap, so take the maximum remainder, never their sum.
    for (let i=0;i<6;i++) {
      const date = i===0 ? wallNow : new Date(`${addMonths(monthKey(wallNow,detail.statementDay),-i,detail.statementDay)}T12:00:00`);
      const bill = summariseCardBilling(card,detail,rows.filter(t=>new Date(t.date)<=date),date).lastStatement;
      if (!bill || toDateInputValue(bill.dueDate)>=asOf) continue;
      const paid = rows.reduce((n,t)=>n+(new Date(t.date)>bill.end && ((t.type==='TRANSFER'&&t.toAccountId===card.id)||(t.type==='INCOME'&&t.accountId===card.id)) ? t.bankAmount??t.amount : 0),0);
      const remaining=Math.max(0,bill.amount-paid);
      if(remaining>100)carried=Math.max(carried,remaining);
    }
    overdue += Math.min(carried,creditCardOutstanding(rows,card.id));
  }
  const monthlyIncome = samples.length ? income/samples.length : 0;
  const make=(id:string,label:string,value:number|null,weight:number,detail:string,action:string):ScoreFactor=>({id,label,score:value===null?null:Math.round(clamp(value)),rating:value===null?null:rating(clamp(value)),weight,detail,action});
  const factors = [
    make('savings','Money retained',retained===null?null:retained/0.3*100,.4,
      retained===null?'Need recorded income and spending.':`${(retained*100).toFixed(1)}% of recorded income remains after spending. Investments count as retained money, once.`,
      'Keep spending below received income; review the largest recurring outflows.'),
    make('buffer','Cash buffer',runway===null?null:runway/3*100,.35,
      runway===null?'Need a usable cash balance and spending history.':`${formatMoney(availableCash)} after card balances and held money · ${runway.toFixed(1)} months of ${partial?'estimated':'recorded average'} spending.`,
      'Build accessible savings toward three months of spending after card balances.'),
    make('commitments','Card payments',!cards.length||unknownCards||!monthlyIncome?null:100-overdue/monthlyIncome*150,.25,
      !cards.length?'No active credit cards; excluded from the score.':unknownCards?`${unknownCards} card${unknownCards===1?' has':'s have'} incomplete or conflicting statement evidence; excluded.`:overdue>0?`${formatMoney(overdue)} remains on statements past their due date.`:'No overdue statement balance found in the recorded ledger.',
      overdue>0?'Check and clear the overdue statement balance.':'Keep paying statements by their due dates; unbilled purchases are not overdue debt.'),
  ];
  const active=factors.filter(f=>f.score!==null);
  const weight=active.reduce((n,f)=>n+f.weight,0);
  for(const f of factors)f.weight=f.score===null?0:f.weight/weight;
  const enough=retained!==null&&runway!==null&&cycleStart<=asOf;
  const score=enough?Math.round(active.reduce((n,f)=>n+f.score!*f.weight,0)):null;
  const weakest=[...active].sort((a,b)=>(100-b.score!)*b.weight-(100-a.score!)*a.weight)[0];
  const caveats=['Based on recorded activity, not proof of complete statement coverage.'];
  if(partial)caveats.push('The current cycle is incomplete; retained income can look higher before later bills arrive.');
  if(unknownCards)caveats.push('Card payment evidence is incomplete. The remaining factors are reweighted.');
  if(unverifiedCash)caveats.push('Some cash balances lack a recent matching reconciliation checkpoint.');
  if(missingAccounts)caveats.push('Some recorded transactions have no account assigned.');
  if(!balancesUsable)caveats.push('Cash balances cannot be reconstructed for this date.');
  return {version:2,score,factors,status:score===null?'building':partial||samples.length<2||unknownCards>0||unverifiedCash||missingAccounts?'provisional':'recorded',asOf,cycles:samples.length,partial,
    coverage:samples.length?`${partial?'Current partial cycle':`${samples.length} closed cycle${samples.length===1?'':'s'}`} · ${samples[0]!.key} onward`:'Waiting for income and spending history',caveats,
    summary:score===null?'A little more recorded history is needed before a score is useful.':weakest&&weakest.score!<80?`${weakest.label} is the clearest area to improve.`:'The measured factors are in a strong position.'};
}
