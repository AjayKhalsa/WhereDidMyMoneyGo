import test from 'node:test';
import assert from 'node:assert/strict';
import { actualTransactionTime, classificationTime, compareTransactionTime, emailReceivedTime, transactionDisplayTime, timeLabel } from '@/lib/domain/transaction-time';
import { alertTime } from '@/lib/gmail/alert-time';
import { displayEvidenceFromAlert, resolveDisplayTimes } from '@/lib/gmail/display-time';
import { bankIdentity } from '@/lib/domain/bank-identity';
import { expense } from '../helpers/factories';
const notes=(at:string)=>`Gmail bank alert; message fixture; transaction time unknown; email received ${at} Asia/Kolkata (fallback only; bank date retained)`;
const day='2026-11-30';
test('email fallback displays existing notes without becoming purchase-time or meal evidence',()=>{
  const t=expense({date:day+'T00:00:00',notes:notes(day+'T21:10:00')});
  assert.equal(emailReceivedTime(t),day+'T21:10:00');
  assert.equal(transactionDisplayTime(t)!.source,'email');
  assert.match(timeLabel(t),/21:10 IST · email received/);
  assert.equal(actualTransactionTime(t),undefined);assert.equal(classificationTime(t),undefined);
  assert.equal(t.date,day+'T00:00:00');
  assert.equal(emailReceivedTime({...t,notes:notes('2026-02-30T21:10:00')}),undefined);
  assert.equal(emailReceivedTime({...t,notes:t.notes+notes(day+'T20:00:00')}),undefined);
});
test('known time takes priority and Gmail numeric internalDate preserves India midnight rollover',()=>{
  const t=expense({date:day+'T20:00:00',timing:{source:'user',precision:'exact',timezone:'Asia/Kolkata'},notes:notes(day+'T21:10:00')});
  assert.equal(transactionDisplayTime(t)!.at,t.date);assert.match(timeLabel(t),/confirmed/);
  const received=String(Date.parse('2026-11-30T19:05:00Z'));
  assert.equal(alertTime('on 30-11-2026','30-11-2026',day,received).occurredAt,'2026-12-01T00:35:00');
  assert.equal(alertTime('on 30-11-2026','30-11-2026',day,'99999999999999999999999').timeSource,'unknown');
});
test('sorting preserves bank days, reverses known clocks and leaves unknown clocks last',()=>{
  const a=expense({id:'early',date:day+'T00:00:00',notes:notes(day+'T09:00:00')}),b=expense({id:'late',date:day+'T00:00:00',notes:notes(day+'T21:00:00')}),u=expense({id:'unknown',date:day+'T23:59:59'}),delayed=expense({id:'delayed',date:day+'T00:00:00',notes:notes('2026-12-01T09:00:00')}),next=expense({id:'next',date:'2026-12-01T00:00:00'});
  const rows=[u,b,next,a,delayed];
  assert.deepEqual([...rows].sort((a,b)=>compareTransactionTime(a,b)).map(t=>t.id),['next','delayed','late','early','unknown']);
  assert.deepEqual([...rows].sort((a,b)=>compareTransactionTime(a,b,'oldest')).map(t=>t.id),['early','late','delayed','unknown','next']);
  assert.match(timeLabel(delayed),/2026-12-01/);
});
test('linked display evidence requires same ID, bank date, amount and account; conflicts are skipped',()=>{
  const t=expense({id:'test',date:day+'T00:00:00',accountId:'bank'});
  const candidate={amount:t.amount,accountId:'bank',date:day,occurredAt:day+'T19:00:00',timeSource:'gmail',timeConfidence:'fallback',direction:'debit'};
  const e=displayEvidenceFromAlert(t.id,candidate)!;assert.ok(e);
  const before=structuredClone(t);
  assert.equal(resolveDisplayTimes([t],[e]).get(t.id)!.at,candidate.occurredAt);
  for(const patch of [{transactionId:'other'},{amount:1},{accountId:'other'},{bankDate:'2026-11-29'},{direction:'credit' as const}])assert.equal(resolveDisplayTimes([t],[{...e,...patch}]).size,0);
  assert.equal(resolveDisplayTimes([t],[e,{...e,at:day+'T20:00:00'}]).size,0);
  assert.equal(displayEvidenceFromAlert(t.id,{...candidate,timeSource:'unknown'}),undefined);
  assert.deepEqual(t,before);
});
test('bank badges use account identities with safe cash/card and unknown-bank fallbacks',()=>{
  assert.equal(bankIdentity({name:'HDFC Millennia',type:'CREDIT_CARD'}),'hdfc');
  assert.equal(bankIdentity({name:'Axis Bank',type:'BANK'}),'axis');
  assert.equal(bankIdentity({name:'Unrecognised',type:'CREDIT_CARD'}),'card');
  assert.equal(bankIdentity({name:'ICICI cash',type:'CASH'}),'cash');
  assert.equal(bankIdentity({name:'Myaxisbox',type:'BANK'}),'bank');
});
