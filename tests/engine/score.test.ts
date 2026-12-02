import assert from 'node:assert/strict';
import test from 'node:test';
import {calculateFinancialScore,type ScoreInput} from '@/lib/engine/insights';
import {expense,income,investmentTxn,transfer,makeAccount,makeCard,makeCardDetail,makeGoal,rs} from '../helpers/factories';
const bank=makeAccount({id:'bank',openingBalance:rs(100000)});
const baseRows=[income({accountId:'bank',amount:rs(100000),date:'2026-10-01'}),expense({accountId:'bank',amount:rs(80000),date:'2026-10-20'})];
const score=(patch:Partial<ScoreInput>={})=>calculateFinancialScore({transactions:baseRows,accounts:[bank],creditCards:[],month:'2026-11-01',now:new Date('2026-11-20T10:00:00Z'),cycleStartDay:1,...patch});
const factor=(s:ReturnType<typeof score>,id:string)=>s.factors.find(f=>f.id===id)!;

test('empty, salary-only and too-early ledgers do not produce a reassuring numeric score',()=>{
 assert.equal(score({transactions:[],incomeBasis:rs(200000)}).score,null);
 assert.equal(score({transactions:[income({date:'2026-11-01'})]}).score,null);
 assert.equal(score({transactions:[income({date:'2026-11-01'}),expense({date:'2026-11-02'})],now:new Date('2026-11-02T10:00:00Z')}).score,null);
 const partial=score({transactions:[income({accountId:'bank',amount:rs(100000),date:'2026-11-01'}),expense({accountId:'bank',date:'2026-11-06'})]});
 assert.equal(partial.status,'provisional');assert.equal(partial.partial,true);assert.ok(partial.score!==null);
});
test('recorded income, not expected salary, determines retained money',()=>{
 const s=score();assert.equal(factor(s,'savings').score,67);
 assert.deepEqual(score({incomeBasis:rs(10000000)}),s);
 const withZeroIncomeCycle=score({transactions:[...baseRows,expense({amount:rs(80000),date:'2026-09-01'}),income({amount:rs(10000),date:'2026-08-01'})]});
 assert.ok(factor(withZeroIncomeCycle,'savings').score!<factor(s,'savings').score!,'zero-income spending cycles are not skipped');
});
test('investments count once; FD principal and bank/card transfers are not earnings or expenses',()=>{
 const invested=investmentTxn({amount:rs(30000),accountId:'bank',date:'2026-10-26'});
 const principal=transfer({amount:rs(50000),investmentId:'fd',accountId:'fd',toAccountId:'bank',date:'2026-10-28'});
 assert.deepEqual(factor(score(),'savings'),factor(score({transactions:[...baseRows,invested,principal]}),'savings'));
});
test('goal setup, budget limits, daily regularity and unsnapshotted wealth cannot change the score',()=>{
 assert.deepEqual(score({goals:[makeGoal()],consistency:0,budget:{score:0,spent:1,limit:1,overshoot:1},netWorthNow:rs(-500000),netWorthAtCycleStart:rs(1000000)}),score());
 const shifted=baseRows.map(t=>t.type==='EXPENSE'?{...t,date:'2026-10-29'}:t);
 assert.equal(score({transactions:shifted}).score,score().score);
});
test('early salary stays attributed to the unchanged pay cycle',()=>{
 const a=score({transactions:[income({description:'Salary',accountId:'bank',amount:rs(100000),date:'2026-10-22'}),expense({accountId:'bank',amount:rs(80000),date:'2026-10-28'})],month:'2026-11-24',cycleStartDay:24,now:new Date('2026-12-02T10:00:00Z')});
 assert.equal(factor(a,'savings').score,67);assert.equal(a.cycles,1);assert.equal(a.partial,false);
});
test('historical scores ignore later transactions, future payroll and later repayments',()=>{
 const args={month:'2026-10-01',now:new Date('2026-12-02T10:00:00Z')};
 const before=score(args),after=score({...args,transactions:[...baseRows,income({date:'2026-11-01',amount:rs(1000000),accountId:'bank'})]});
 assert.deepEqual(after,before);assert.equal(after.asOf,'2026-10-31');
 const early=score({now:new Date('2026-11-01T18:31:00Z')});assert.equal(early.asOf,'2026-11-02');
});
test('partial imported first cycles are not presented as closed coverage',()=>{
 const out=score({transactions:baseRows.map(t=>({...t,date:t.type==='INCOME'?'2026-10-15':t.date}))});
 assert.equal(out.cycles,0);assert.equal(out.score,null);
});
test('card purchases reduce the cash buffer but are not overdue before or on the due date',()=>{
 const card=makeCard({id:'card'}),detail=makeCardDetail({accountId:'card',statementDay:25,dueDay:9});
 const rows=[...baseRows,expense({accountId:'card',amount:rs(40000),date:'2026-10-20'})];
 const s=(date:string,extra:ScoreInput['transactions']=[])=>score({transactions:[...rows,...extra],accounts:[bank,card],creditCards:[detail],now:new Date(date+'T10:00:00Z')});
 assert.equal(factor(s('2026-11-08'),'commitments').score,100);
 assert.equal(factor(s('2026-11-09'),'commitments').score,100);
 assert.ok(factor(s('2026-11-10'),'commitments').score!<100);
 assert.ok(factor(s('2026-11-26'),'commitments').score!<100,'statement rollover cannot erase earlier overdue debt');
 const paid=s('2026-11-10',[transfer({accountId:'bank',toAccountId:'card',amount:rs(40000),date:'2026-11-09'})]);
 assert.equal(factor(paid,'commitments').score,100);
 assert.equal(factor(paid,'buffer').score,factor(s('2026-11-10'),'buffer').score,'repaying a reserved card balance does not destroy cash buffer twice');
});
test('unknown card details and missing historical cash balances are explicit',()=>{
 const card=makeCard({id:'card'});
 const s=score({accounts:[bank,card]});assert.equal(factor(s,'commitments').score,null);assert.equal(factor(s,'commitments').weight,0);assert.equal(s.status,'provisional');
 assert.equal(score({accounts:[{...bank,openingBalanceAsOf:'2026-12-01'}]}).score,null);
});
test('held family money cannot inflate retained income or cash buffer',()=>{
 const receipt=income({id:'held',accountId:'bank',amount:rs(4500),date:'2026-10-02'});
 const out=score({transactions:[...baseRows,receipt],moneyLinks:[{id:'link',incomeId:'held',kind:'PASS_THROUGH',amount:rs(4500),createdAt:'2026-10-02'}]});
 assert.deepEqual(out,score());
});
test('refunds reduce spending, while balance adjustments do not become income',()=>{
 const refund=income({isRefund:true,accountId:'bank',amount:rs(5000),date:'2026-10-21'});
 const withRefund=score({transactions:[...baseRows,refund]});assert.ok(factor(withRefund,'savings').score!>factor(score(),'savings').score!);
 const adjustment=income({categoryId:'adjustment',amount:rs(500000),date:'2026-10-21'});
 assert.deepEqual(factor(score({transactions:[...baseRows,adjustment]}),'savings'),factor(score(),'savings'));
});
test('numeric outputs are finite and active weights normalise; inputs stay unchanged',()=>{
 const before=JSON.stringify(baseRows);const s=score();assert.ok(s.score!==null&&s.score>=0&&s.score<=100);assert.ok(Math.abs(s.factors.reduce((n,f)=>n+f.weight,0)-1)<1e-9);
 for(const f of s.factors)assert.ok(f.score===null||Number.isFinite(f.score)&&f.score>=0&&f.score<=100);
 assert.equal(JSON.stringify(baseRows),before);
});


test('deactivating a card with outstanding debt cannot improve the score',()=>{
 const card=makeCard({id:'card'}),detail=makeCardDetail({accountId:'card'});
 const transactions=[...baseRows,expense({accountId:'card',amount:rs(20000),date:'2026-10-15'})];
 const before=score({transactions,accounts:[bank,card],creditCards:[detail]});
 const after=score({transactions,accounts:[bank,{...card,isActive:false}],creditCards:[detail]});
 assert.deepEqual(after,before);
});

test('date-only imported entries produce identical results across server timezones',()=>{
 const original=process.env.TZ;
 try{process.env.TZ='UTC';const utc=score();process.env.TZ='America/Los_Angeles';assert.deepEqual(score(),utc);process.env.TZ='Asia/Kolkata';assert.deepEqual(score(),utc);}finally{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;}
});
