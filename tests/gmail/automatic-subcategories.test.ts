import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCategorySeed} from '@/lib/domain/categories';
import {suggestCategory} from '@/lib/gmail/classification';
import {parseExpenseInput} from '@/lib/engine/parser';
import type {Alert} from '@/lib/gmail/alerts';
const categories=buildCategorySeed();
const alert=(merchant:string):Alert=>({bank:'HDFC',instrument:'bank',tail:'7900',amount:10000,date:'2026-10-29',direction:'debit',merchant,paymentRail:'UPI',upiRecipientKind:'person'});
test('all approved subcategories have evidence-based automatic paths in Gmail and quick entry',()=>{
 const examples=[['Zomato','dining.delivery'],['Swiggy','dining.delivery'],['Swiggy Instamart','dining.quick-commerce'],['Zepto','dining.quick-commerce'],['Tea Post','dining.tea'],['Nariyal Pani','dining.tea'],['Example Restaurant','dining.restaurant'],['Household Supplies','essentials.household'],['GoMechanic','transport.maintenance'],['Example Toll Plaza','transport.tolls'],['Property Tax','bills.taxes'],['Charity Donation','gifts.donations'],['Coursera','education.courses'],['Kitab Khana','education.books'],['Metropolis Diagnostics','health.tests']];
 for(const [merchant,categoryId] of examples){
  const a=alert(merchant!),before=JSON.stringify(a),result=suggestCategory(a,[],categories);
  assert.equal(result.categoryId,categoryId,merchant);assert.equal(result.needsReview,false,merchant);
  assert.equal(parseExpenseInput(`100 ${merchant}`).categoryId,categoryId,merchant);
  assert.equal(JSON.stringify(a),before);
 }
});
test('manual rules, conflicts, financial purpose and missing categories remain protected',()=>{
 const rule={id:'r',pattern:'zepto',categoryId:'essentials',contexts:[],confidence:1,timesApplied:3,createdAt:'2026-10-01',updatedAt:'2026-10-01'};
 assert.equal(suggestCategory(alert('Zepto'),[rule],categories).categoryId,'essentials');
 assert.equal(parseExpenseInput('100 Zepto',{rules:[rule]}).categoryId,'essentials');
 assert.equal(suggestCategory(alert('Zepto'),[],categories,[],['zepto']).needsReview,true);
 assert.equal(suggestCategory({...alert('Coursera'),direction:'credit'},[],categories).needsReview,true);
 assert.equal(suggestCategory({...alert('Coursera'),special:true},[],categories).needsReview,true);
 assert.equal(suggestCategory(alert('Coursera'),[],[{id:'other'}]).needsReview,true);
 for(const merchant of ['FASTag recharge','Tax Consulting Services','Medical Equipment','District','Swiggy Amazon'])assert.notEqual(suggestCategory(alert(merchant),[],categories).categoryId,'transport.tolls');
 assert.equal(suggestCategory(alert('Swiggy Amazon'),[],categories).needsReview,true);
});
test('meal clock refines food orders only; refreshment/grocery specificity survives',()=>{
 for(const [merchant,expected] of [['Zomato','dining.dinner'],['Example Restaurant','dining.dinner'],['Tea Post','dining.tea'],['Zepto','dining.quick-commerce']]) {
  assert.equal(suggestCategory({...alert(merchant!),occurredAt:'2026-10-29T21:00:00',timeSource:'bank',timeConfidence:'exact'},[],categories).categoryId,expected);
 }
 assert.equal(suggestCategory({...alert('Zomato'),occurredAt:'2026-10-29T00:00:00',timeSource:'unknown'},[],categories).categoryId,'dining.delivery');
});

test('weak legacy food defaults do not trap recognised merchants in Other',()=>{
 const legacy=(pattern:string,categoryId:string)=>({id:'old',pattern,categoryId,contexts:[],confidence:0.6,timesApplied:1,createdAt:'2026-08-01',updatedAt:'2026-08-01'});
 for(const [merchant,pattern,old,expected] of [['Swiggy Limited','swiggy','dining.other','dining.delivery'],['SWIGGY INSTAMART PRIVATE LIMITED','swiggy','dining.other','dining.quick-commerce'],['ZOMATO L','zomato','dining.dinner','dining.delivery'],['District Dining','district','entertainment.event','dining.restaurant']]) {
  const result=suggestCategory(alert(merchant!),[legacy(pattern!,old!)],categories);
  assert.equal(result.categoryId,expected);assert.equal(result.needsReview,false);
 }
 const saved={...legacy('swiggy','gifts'),confidence:0.95};
 assert.equal(suggestCategory(alert('Swiggy Limited'),[saved],categories).categoryId,'gifts');
 const explicit={...legacy('swiggy','dining.other'),learningEvidence:{source:'manual-correction' as const,merchantKey:'swiggy',exampleIds:[],support:1}};
 assert.equal(suggestCategory(alert('Swiggy Limited'),[explicit],categories).categoryId,'dining.other');
});

test('a one-off Lunch correction cannot label every District Dining alert as Lunch', () => {
 const rule = {id:'old',pattern:'district',categoryId:'dining.lunch',contexts:[],confidence:0.6,timesApplied:1,createdAt:'2026-10-01',updatedAt:'2026-10-01',learningEvidence:{source:'manual-correction' as const,merchantKey:'district',exampleIds:[],support:1}};
 const lateAlert = {...alert('DISTRICT DINING'),occurredAt:'2026-10-29T22:33:56',timeSource:'gmail' as const,timeConfidence:'fallback' as const};
 assert.equal(suggestCategory(lateAlert,[rule],categories).categoryId,'dining.dinner');
 assert.match(suggestCategory(lateAlert,[rule],categories).reason,/Estimated from email received at 22:33/);
 assert.equal(suggestCategory({...lateAlert,occurredAt:'2026-10-30T00:05:00'},[rule],categories).categoryId,'dining.restaurant');
 assert.equal(suggestCategory({...lateAlert,timeSource:'bank',timeConfidence:'exact'},[rule],categories).categoryId,'dining.dinner');
 assert.equal(parseExpenseInput('2003.50 District Dining',{rules:[rule]}).categoryId,'dining.restaurant');
 assert.equal(suggestCategory({...lateAlert,merchant:'District'},[rule],categories).categoryId,'dining');
});
