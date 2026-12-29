import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCategorySeed} from '@/lib/domain/categories';
import {parseExpenseInput} from '@/lib/engine/parser';
import {classifiedAlert} from '@/lib/gmail/classification';
import {buildImportDrafts} from '@/lib/import/build-drafts';
import {makeRule} from '../helpers/factories';

const categories=buildCategorySeed();
const debit=(merchant:string,amount=12000)=>({
  bank:'HDFC' as const,instrument:'bank' as const,tail:'1234',date:'2026-12-28',
  merchant,amount,direction:'debit' as const,
});
test('business words generalize to unfamiliar payees before the amount fallback',()=>{
  for(const [suffix,id] of Object.entries({
    'Café':'dining.coffee','Hospital':'health','Dental Clinic':'health.dental',
    'Diagnostic Centre':'health.tests','Kirana':'dining.groceries','Medical':'health.medicine',
    'Pan Shop':'dining.snacks','Paan Shop':'dining.snacks','Bakery':'dining.snacks',
    'Salon':'shopping.personal','Petrol Pump':'transport.fuel','Car Parking':'transport.parking',
    'Footwear':'shopping.clothing','Dry Cleaners':'essentials.household','Medicare':'health',
    'Book Depot':'education.books','Dairy Farm':'dining.groceries','GyM':'health.gym',
    'Gymnasium':'health.gym','Supermarket':'dining.groceries','Biryani':'dining.restaurant',
  })){
    const merchant='New Lakeside '+suffix;
    assert.equal(classifiedAlert(debit(merchant),[],categories).categoryId,id,merchant);
    assert.equal(parseExpenseInput('120 '+merchant).categoryId,id,merchant);
  }
});
test('a one-off Essentials guess no longer blocks medicine, explicit choices still win',()=>{
  const weak=makeRule({pattern:'janadhar',categoryId:'essentials',confidence:0.6,timesApplied:1});
  const merchant='JANADHAR MEDICAL';
  for (const amount of [33800,12000]){
    assert.equal(classifiedAlert(debit(merchant,amount),[weak],categories).categoryId,'health.medicine');
    assert.equal(parseExpenseInput(merchant+' '+amount/100,{rules:[weak]}).categoryId,'health.medicine');
  }
  const correction={...weak,categoryId:'gifts',learningEvidence:{source:'manual-correction' as const,merchantKey:'janadhar medical',support:1,exampleIds:[]}};
  assert.equal(classifiedAlert(debit(merchant),[weak,correction],categories).categoryId,'gifts');
  for(const name of ['Medical Equipment','Medical College','Medical Insurance','Medical Centre','Medical Lab','Biomedical']){
    assert.notEqual(classifiedAlert(debit(name,33800),[],categories).categoryId,'health.medicine',name);
  }
});
test('SMS, statements and unmatched UPI use the same strictly below ₹150 preference',()=>{
  for(const [amount,id] of [[10000,'transport.auto'],[14999,'transport.auto'],[15000,'other']] as const){
    assert.equal(classifiedAlert(debit('Example Person',amount),[],categories).categoryId,id);
    assert.equal(parseExpenseInput(amount/100+' Example Person').categoryId,id);
  }
  const sms='Sent Rs.125.00\nFrom HDFC Bank A/C *1234\nTo JANADHAR MEDICAL\nOn 04/11/26\nRef 123456789012';
  assert.equal(parseExpenseInput(sms).categoryId,'health.medicine');
  assert.equal(parseExpenseInput(sms.replace('JANADHAR MEDICAL','Example Person')).categoryId,'transport.auto');
  const row={date:'2026-12-28',narration:'UPI-JANADHAR MEDICAL-Q01@YBL-YESB0YBLUPI-123456789012-UPI',withdrawal:12500,deposit:0};
  const [medical,ride,credit]=buildImportDrafts([row,{...row,narration:'Example Person'},{...row,narration:'Example Person',withdrawal:0,deposit:12500}],'a',[],[]);
  assert.equal(medical?.categoryId,'health.medicine');
  assert.equal(ride?.categoryId,'transport.auto');
  assert.notEqual(credit?.refundCategoryId,'transport.auto');
});
