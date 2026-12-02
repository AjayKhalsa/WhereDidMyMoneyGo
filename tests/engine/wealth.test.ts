import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyDatabase } from '@/lib/data/seed';
import { wealthReport, valuationStamp } from '@/lib/engine/wealth';
import { valueInvestments, netWorth } from '@/lib/engine/analytics';
import { makeAccount, makeCard, makeInvestment, income, expense, transfer, investmentTxn, rs } from '../helpers/factories';
const now = new Date('2026-12-03T10:00:00Z');

test('wealth counts EPF as restricted wealth without inventing bank debits or salary',()=>{
 const db=createEmptyDatabase();db.accounts=[makeAccount({openingBalance:rs(20000)})];db.investments=[makeInvestment({kind:'EPF',currentValue:rs(500000),valuedAt:'2026-11-30T18:29:59.999Z'})];
 const original=JSON.stringify(db), r=wealthReport(db,now);
 assert.equal(r.netWorth,rs(520000));assert.equal(r.buckets.retirement,rs(500000));assert.equal(r.cashAfterDebt,rs(20000));assert.equal(r.hasEPF,true);assert.equal(JSON.stringify(db),original);
});
test('debt on an inactive card still reduces wealth and a credit is not available cash',()=>{
 const db=createEmptyDatabase();const bank=makeAccount({openingBalance:rs(10000)}),debt=makeCard({isActive:false}),credit=makeCard();db.accounts=[bank,debt,credit];
 db.transactions=[expense({accountId:debt.id,amount:rs(2000)}),income({accountId:credit.id,isRefund:true,amount:rs(500)})];
 const r=wealthReport(db,now);assert.equal(r.netWorth,rs(8500));assert.equal(r.cashAfterDebt,rs(8000));assert.equal(r.cardCredit,rs(500));assert.equal(netWorth(db.accounts,db.transactions,[],[],now),r.netWorth);
});
test('held pass-through cash is excluded, including same-day receipts in IST',()=>{
 const db=createEmptyDatabase();const bank=makeAccount();db.accounts=[bank];const t=income({accountId:bank.id,date:'2026-12-03T12:00:00',amount:rs(4500)});db.transactions=[t];db.moneyLinks=[{id:'hold',incomeId:t.id,kind:'PASS_THROUGH',amount:rs(4500),createdAt:'2026-12-03'}];
 const r=wealthReport(db,new Date('2026-12-03T07:00:00Z'));assert.equal(r.cash,rs(4500));assert.equal(r.held,rs(4500));assert.equal(r.netWorth,0);
});
test('freshness and missing values are evidence, not invented zero returns',()=>{
 const db=createEmptyDatabase();db.investments=[makeInvestment({kind:'FD',currentValue:rs(50000),valuedAt:'2026-10-01T00:00:00Z'}),makeInvestment({kind:'MUTUAL_FUND'}),makeInvestment({kind:'NPS',currentValue:rs(1000),valuedAt:'2026-12-02T00:00:00Z'})];
 db.transactions=[investmentTxn({investmentId:db.investments[1]!.id,amount:rs(30000)})];
 const r=wealthReport(db,now);assert.equal(r.stale,1);assert.equal(r.recent,1);assert.equal(r.costOnly,1);assert.equal(r.invested,rs(81000));assert.equal(r.cashAfterDebt,0);assert.equal(r.needsReview,true);
});
test('valuation closing date includes the day SIP and adds later contributions exactly once',()=>{
 const inv=makeInvestment({currentValue:rs(50000),valuedAt:valuationStamp('2026-11-30',now)});
 const rows=[investmentTxn({investmentId:inv.id,date:'2026-11-30',amount:rs(10000)}),investmentTxn({investmentId:inv.id,date:'2026-12-01',amount:rs(10000)}),transfer({investmentId:inv.id,accountId:'fund',toAccountId:'bank',date:'2026-12-02',amount:rs(5000)})];
 assert.equal(valueInvestments([inv],rows,now)[0]!.value,rs(55000));
});
test('an exact IST contribution after an intraday UTC valuation is counted',()=>{
 const inv=makeInvestment({currentValue:rs(50000),valuedAt:'2026-12-03T06:30:00Z'});
 const row=investmentTxn({investmentId:inv.id,date:'2026-12-03T12:15:00',amount:rs(10000),timing:{source:'bank',precision:'exact',timezone:'Asia/Kolkata'}});
 assert.equal(valueInvestments([inv],[row],now)[0]!.value,rs(60000));
 assert.equal(valueInvestments([inv],[{...row,date:'2026-12-03T11:45:00'}],now)[0]!.value,rs(50000));
});
test('future activity and unlinked investment payments are not invented holdings',()=>{
 const db=createEmptyDatabase();db.accounts=[makeAccount({id:'bank',openingBalance:rs(10000)})];db.transactions=[income({accountId:'bank',date:'2026-12-04',amount:rs(100000)}),investmentTxn({date:'2026-12-01',investmentId:undefined,amount:rs(2000)})];
 const r=wealthReport(db,now);assert.equal(r.cash,rs(10000));assert.equal(r.unlinkedCount,1);assert.equal(r.invested,0);
});
test('statement dates are IST closing stamps and invalid/future dates are rejected',()=>{
 assert.equal(valuationStamp('2026-11-30',now),'2026-11-30T18:29:59.999Z');assert.equal(valuationStamp('2026-12-03',now),now.toISOString());
 for(const day of ['2026-12-04','2026-02-30','bad',''])assert.throws(()=>valuationStamp(day,now));
});
