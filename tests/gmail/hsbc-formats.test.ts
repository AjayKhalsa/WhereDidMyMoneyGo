import test from 'node:test';
import assert from 'node:assert/strict';
import {accountForAlert, automaticReason, parseAlert, authenticatedSender, BANK_SENDERS, financialSendersQuery} from '../../src/lib/gmail/alerts';
import {reviewDefaults} from '../../src/lib/gmail/review-defaults';

test('current HSBC bank.in sender parses the transaction, not available limit or amount due',()=>{
 const body='Dear Customer, We are writing to confirm that your HSBC Credit Card xx1234 was used for a transaction of INR 123.45 at EXAMPLE CAFE on 15/10/26. Available limit: INR 562404.24 Amount due: INR 42595.76';
 const a=parseAlert('HSBC <hsbc@hsbc.bank.in>','Credit Card Transaction Alert',body);
 assert(a);assert.equal(a.bank,'HSBC');assert.equal(a.tail,'1234');assert.equal(a.amount,12345);assert.equal(a.merchant,'EXAMPLE CAFE');assert.equal(a.date,'2026-10-15');assert.equal(a.direction,'debit');
 assert.equal(BANK_SENDERS['hsbc@hsbc.bank.in'],'HSBC');
 assert(authenticatedSender({headers:[{name:'From',value:'HSBC <hsbc@hsbc.bank.in>'},{name:'Authentication-Results',value:'mx.google.com; dkim=pass header.i=@hsbc.bank.in; dmarc=pass header.from=hsbc.bank.in'}]}));
 assert.equal(parseAlert('HSBC <hsbc@hsbc.bank.in>','Your HSBC Credit Card OTP',body),null);
 assert.equal(parseAlert('HSBC <hsbc@untrusted.example>','Credit Card Transaction Alert',body),null);
});

test('rotated bank senders are covered only under issuer domains and with aligned authentication', () => {
 const body = 'Your HSBC Credit Card xx1234 was used for a transaction of INR 319.93 at EXAMPLE CAFE on 19/09/26.';
 const sender = 'HSBC <alert-2026@notifications.hsbc.bank.in>';
 const header = (from: string, aligned: string) => ({ headers: [
  { name: 'From', value: from },
  { name: 'Authentication-Results', value: `mx.google.com; dmarc=pass header.from=${aligned}` },
 ] });
 assert.match(financialSendersQuery(), /from:hsbc\.bank\.in\b/);
 assert.equal(parseAlert(sender, 'Credit Card Transaction Alert', body)?.amount, 31993);
 assert(authenticatedSender(header(sender, 'hsbc.bank.in')));
 assert.equal(authenticatedSender(header(sender, 'bank.in')), false);
 for (const lookalike of ['alert@hsbc.bank.in.other.example', 'alert@fakehsbc.bank.in']) {
  assert.equal(parseAlert(lookalike, 'Credit Card Transaction Alert', body), null);
  assert.equal(authenticatedSender(header(lookalike, lookalike.split('@')[1]!)), false);
 }
});

test('older HSBC purchase template supplies its actual transaction time and skips login notices',()=>{
 const body='Dear Customer, We write to confirm that your Credit card no ending with 1234,has been used for INR&nbsp;456.70 for payment to EXAMPLE STORE on 20 Jul 2026 at 13:04. If you want to report this as a fraud transaction and block your card, call your bank.';
 const a=parseAlert('HSBC India <hsbc@mail.hsbc.co.in>','You have used your HSBC Credit Card ending with 1234 for a purchase transaction',body);
 assert(a);assert.equal(a.amount,45670);assert.equal(a.tail,'1234');assert.equal(a.merchant,'EXAMPLE STORE');assert.equal(a.date,'2026-07-20');assert.equal(a.occurredAt,'2026-07-20T13:04:00');assert.equal(a.timeSource,'bank');
 assert.equal(parseAlert('HSBC <hsbc@mail.hsbc.co.in>',"Successful log on to HSBC India Mobile Banking",'You have successfully logged on using iPhone.'),null);
});

test('new HSBC sender discovers and authenticates generic posted credits for review', () => {
 const from = 'HSBC India <alerts@mail.hsbc.bank.in>';
 const subject = 'We have received credits on your HSBC credit card';
 const body = 'Dear Customer, We have received credits of &#8377;&nbsp;4,054.83 on your HSBC credit card ending with 1234 on 03/12/2026. The amount has been adjusted against your outstanding balance. Kindly make the remaining payment of ₹ 20,782.17 within timeline to avoid any finance charges.';
 assert.match(financialSendersQuery(), /from:alerts@mail\.hsbc\.bank\.in\b/);
 assert(authenticatedSender({headers: [
  {name: 'From', value: from},
  {name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@hsbc.com; spf=pass smtp.mailfrom=alerts@mail.hsbc.bank.in; dmarc=pass header.from=mail.hsbc.bank.in'},
 ]}));
 const credit = parseAlert(from, subject, body, '2026-12-04T04:45:33+05:30');
 assert(credit);
 assert.equal(credit.amount, 405483);
 assert.equal(credit.date, '2026-12-03');
 assert.equal(credit.timeSource, 'gmail');
 assert.equal(credit.direction, 'credit');
 assert.equal(credit.instrument, 'credit_card');
 assert.equal(credit.creditKind, 'unknown');
 assert.equal(credit.refundStatus, undefined);
 credit.accountId = accountForAlert(credit, [{id: 'card', name: 'HSBC', hint: '1234', type: 'CREDIT_CARD', isActive: true}], {});
 assert.deepEqual(reviewDefaults(credit), {kind: '', accountId: 'card', toAccountId: ''});
 assert.match(automaticReason(credit, true, '2026-12-01') ?? '', /card credit without giving its source/);
 assert.equal(parseAlert(from, subject, body.replace('has been adjusted', 'will be adjusted')), null);
 assert.equal(parseAlert('alerts@untrusted.example', subject, body), null);
});
