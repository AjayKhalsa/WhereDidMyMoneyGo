import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCategorySeed } from '@/lib/domain/categories';
import { suggestCategory, historicalRules } from '@/lib/gmail/classification';
import { parseExpenseInput } from '@/lib/engine/parser';
import { subscriptionOverview } from '@/lib/engine/subscription-overview';
import { readTransactionView } from '@/lib/domain/transaction-view';
import { expense, rs } from '../helpers/factories';
const categories=buildCategorySeed();
const alert=(merchant:string)=>({bank:'HDFC',instrument:'bank' as const,tail:'7900',amount:50000,date:'2026-12-01',direction:'debit' as const,merchant});
test('new categories auto-tag Gmail and quick entry without hiding entertainment under software',()=>{
  for(const [name,id] of [['ChatGPT','bills.software'],['Adobe','bills.software'],['Google One','bills.software'],['Software license','bills.software'],['Legal consultation','bills.professional'],['Tax filing service','bills.professional'],['Minimum balance charge','bills.bank-fees'],['ATM fee','bills.bank-fees'],['Credit card annual fee','bills.bank-fees'],['Interest charged','bills.interest'],['Finance charges','bills.interest'],['Netflix','entertainment.ott'],['Spotify','entertainment.ott'],['Amazon Prime Membership','bills.subscription'],['Amazon Prime Video','entertainment.ott']]){
    assert.equal(suggestCategory(alert(name!),[],categories).categoryId,id,name);
    assert.equal(parseExpenseInput(`500 ${name}`).categoryId,id,name);
  }
});
test('saved corrections, principal transfers, credits, and ambiguous descriptions remain protected',()=>{
  const rule={id:'r',pattern:'adobe',categoryId:'education',contexts:[],confidence:1,timesApplied:5,createdAt:'2026-01-01',updatedAt:'2026-01-01'};
  assert.equal(suggestCategory(alert('Adobe'),[rule],categories).categoryId,'education');
  assert.equal(suggestCategory({...alert('Interest credited'),direction:'credit'},[],categories).needsReview,true);
  assert.equal(suggestCategory({...alert('Finance charges'),special:true},[],categories).needsReview,true);
  for(const name of ['Interest','Gym annual membership fee','CA','Loan repayment','APPLE.COM/BILL','Amazon order','Tax payment'])assert.ok(!['bills.bank-fees','bills.interest','bills.software','bills.professional'].includes(suggestCategory(alert(name),[],categories).categoryId),name);
  assert.equal(suggestCategory(alert('Adobe'),[],[{id:'bills'},{id:'other'}]).categoryId,'bills');
});
test('apps and streaming remain in insights; one-off software does not create scheduled costs',()=>{
  const rows=[expense({date:'2026-12-01',categoryId:'bills.software',amount:rs(1000),merchant:'Software license'}),expense({date:'2026-12-01',categoryId:'entertainment.ott',amount:rs(199),merchant:'Spotify'}),expense({date:'2026-12-01',categoryId:'bills.bank-fees',amount:rs(500)})];
  const out=subscriptionOverview({transactions:rows,rules:[],categories,month:'2026-12-01',cycleStartDay:1,now:new Date('2026-12-01T15:00:00Z')});
  assert.equal(out.actual.spending,rs(1199));assert.equal(out.monthly,0);assert.equal(out.annual,0);assert.equal(out.candidates.length,0);
});
test('saved views reject malformed data and retain only supported view choices',()=>{
  assert.equal(readTransactionView('{broken'),null);
  assert.equal(readTransactionView(JSON.stringify({version:9,range:'all',sortOrder:'oldest'})),null);
  const saved=readTransactionView(JSON.stringify({version:1,range:'all',sortOrder:'oldest',filter:{accountIds:['bank'],types:['EXPENSE'],query:'private description',from:'1900-01-01',needsReview:true}}));
  assert.deepEqual(saved,{range:'all',sortOrder:'oldest',filter:{accountIds:['bank'],types:['EXPENSE'],needsReview:true}});
});

test('legacy learned labels refine without overriding deliberate corrections or creating false conflicts',()=>{
 const a=alert('YouTube Premium');
 const r={id:'history',pattern:'youtube',categoryId:'bills.subscription',contexts:[],confidence:0.9,timesApplied:3,createdAt:'2026-01-01',updatedAt:'2026-01-01',learningEvidence:{source:'history' as const,merchantKey:'youtube premium',exampleIds:[],support:3}};
 assert.equal(suggestCategory(a,[r],categories).categoryId,'entertainment.ott');
 assert.equal(suggestCategory(a,[{...r,learningEvidence:{...r.learningEvidence,source:'manual-correction'}}],categories).categoryId,'bills.subscription');
 const rows=[expense({merchant:'YouTube Premium',categoryId:'bills.subscription'}),expense({merchant:'YouTube Premium',categoryId:'entertainment.ott'})];
 assert.deepEqual(historicalRules(rows,[]).conflicts,[]);
 assert.equal(historicalRules([...rows,expense({merchant:'YouTube Premium',categoryId:'gifts'})],[]).conflicts.length,1);
});
