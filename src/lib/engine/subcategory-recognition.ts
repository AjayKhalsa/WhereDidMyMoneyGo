import { ambiguousCommercePayee, diningBusiness, recognizedMerchants } from './merchant-recognition';

interface SubcategoryEvidence { categoryId:string; parentId:string; reason:string; mealEligible:boolean }
const result = (categoryId: string, reason: string, mealEligible = false): SubcategoryEvidence =>
  ({ categoryId, parentId: categoryId.split('.')[0]!, reason, mealEligible });

/** A gift depends on the stated purpose. A recipient's name alone tells us nothing. */
export function giftPurpose(text: string): SubcategoryEvidence | undefined {
  const value = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b(?:gift cards?|gift vouchers?|e gift cards?)\b/.test(value)) return result('gifts.cards', 'Explicit gift card or gift voucher.');
  if (/\b(?:cash gifts?|gift money|shagun|shagan)\b/.test(value)) return result('gifts.cash', 'Explicit cash gift.');
  if (/\b(?:gift hampers?|flower bouquets?|flowers? for|flowers? gift)\b/.test(value)) return result('gifts.flowers', 'Explicit bouquet or gift hamper.');
  if (/\b(?:gift (?:for|to)|(?:birthday|wedding|anniversary|diwali|christmas|rakhi) (?:gift|present)|gift purchase)\b/.test(value)
    || /^(?:\d+ )?gifts?$/.test(value)) return result('gifts.personal', 'Explicit personal gift.');
}

/** Shared by Gmail and quick entry. Category evidence never changes financial identity. */
export function automaticSubcategory(text:string):SubcategoryEvidence|undefined {
  if (ambiguousCommercePayee(text)) return;
  const value=text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const known=recognizedMerchants(text);
  const gift = giftPurpose(text);
  if(gift)return gift;
  if(known.length>1)return;
  const name=known[0]?.name;
  if(/^(?:\d+\s+)*cred telecom$/.test(value))return result('bills.mobile','CRED Telecom is a mobile recharge/bill, not a credit-card repayment.');
  if(['Notion','Dropbox','Google One','iCloud','Microsoft 365','Adobe','Canva','ChatGPT','Claude','Gemini','Perplexity Pro','GitHub Copilot'].includes(name??''))return result('bills.software','Recognised software, cloud storage or productivity service.');
  if(['Netflix','Spotify','Hotstar','Prime','YouTube Premium','Disney+','SonyLIV','ZEE5','JioCinema','Voot','MX Player','Aha','ALTBalaji','Apple TV','Apple Music','Audible','YouTube Music'].includes(name??''))return result('entertainment.ott','Recognised streaming or digital entertainment service.');
  if(known[0]?.categoryId==='bills.subscription')return result('bills.subscription','Recognised subscription service; generic words such as Premium do not imply insurance.');
  if(known[0]?.categoryId==='dining.quick-commerce')return result('dining.quick-commerce','Recognised quick-commerce service.');
  if(['Swiggy','Zomato'].includes(name??''))return result('dining.delivery','Recognised food delivery merchant.',true);
  if(['Tea Post','Nariyal Pani','Amar Juice Centre','Chaayos','Chai Point'].includes(name??'')||/\b(?:nariyal paani|coconut water|tea stall|juice centre|juice center)\b/.test(value))return result('dining.tea','Recognised tea or refreshment purchase.');
  if(name==='Prithvi Cafe')return result('dining.coffee','Recognised café.');
  if(['Shiv Sagar','Cafe Madras','Leopold Cafe','Cafe Mondegar','Bademiya',"Good Flippin' Burgers",'Bee Laban','Kanha Sweets','Pehlwan Kulcha Shop','Ram Ashraya','Sardar Pav Bhaji','SodaBottleOpenerWala'].includes(name??''))return result('dining.restaurant','Recognised restaurant merchant.',true);
  if(known[0]?.categoryId.startsWith('dining.')){
    const categoryId=known[0].categoryId;
    return result(categoryId, `Recognised ${known[0].name} service.`, ['dining.delivery','dining.restaurant'].includes(categoryId));
  }
  if(!known.length&&diningBusiness(text)){
    if(/\b(?:pub|brewery|taproom)\b/.test(value))return result('dining.drinks','Explicit pub or brewery.');
    if(/\b(?:bakery|patisserie)\b/.test(value))return result('dining.bakery','Explicit bakery.');
    if(/\b(?:cafe|coffee (?:shop|house))\b/.test(value))return result('dining.coffee','Explicit café or coffee shop.');
    return result('dining.restaurant','Explicit restaurant business descriptor.',true);
  }
  const signals:Array<[RegExp,string,string]>=[
    [/\b(?:software licen[cs]e|software subscription|cloud storage subscription|productivity app)\b/,'bills.software','Explicit software or cloud-service purchase.'],
    [/\b(?:chartered accountant|tax filing (?:fee|service)|legal (?:fee|fees|consultation)|notary (?:fee|fees|service)|professional consultation|accounting (?:fee|fees|service))\b/,'bills.professional','Explicit professional-service fee; not a tax payment.'],
    [/\b(?:minimum balance (?:charge|charges|fee)|(?:bank|atm|account maintenance|debit card|credit card|card annual|card renewal|late payment|forex markup|foreign transaction) (?:fee|fees|charge|charges)|annual (?:credit card |debit card |card )fee)\b/,'bills.bank-fees','Explicit bank or card fee.'],
    [/\b(?:interest (?:charged|charge|charges|debited)|(?:card|loan|overdraft) interest|finance charge|finance charges)\b/,'bills.interest','Explicit borrowing interest or finance charge.'],
    [/\b(?:household supplies|cleaning supplies|detergent|dishwashing liquid)\b/,'essentials.household','Explicit household-supplies description.'],
    [/\b(?:gomechanic|car servicing|vehicle maintenance|tyre replacement|car repair|bike repair)\b/,'transport.maintenance','Explicit vehicle-maintenance evidence.'],
    [/\b(?:toll plaza|toll paid|toll charge)\b/,'transport.tolls','Actual toll-charge wording; a FASTag recharge alone is insufficient.'],
    [/\b(?:income tax payment|property tax|advance tax payment)\b/,'bills.taxes','Explicit tax-payment wording.'],
    [/\b(?:charity donation|charitable donation|giveindia|give india|goonj)\b/,'gifts.donations','Recognised charity or explicit donation wording.'],
    [/\b(?:udemy|coursera|course fee|tuition fee)\b/,'education.courses','Recognised course provider or course-fee wording.'],
    [/\b(?:crossword bookstore|crossword books|kitab khana|textbooks|book purchase)\b/,'education.books','Explicit book purchase or recognised bookstore.'],
    [/\b(?:lal pathlabs|metropolis diagnostics|thyrocare|blood test|medical tests|diagnostic test)\b/,'health.tests','Recognised diagnostic provider or medical-test wording.'],
    [/\b(?:pharmacy|pharmacies|chemist|chemists|medical store|medical stores)\b/,'health.medicine','Explicit pharmacy or chemist business descriptor.'],
    [/\b(?:beauty salon|hair salon|haircut|barber shop|barbershop|salon and spa|nail salon)\b/,'shopping.salon','Explicit salon or grooming service.'],
    [/\b(?:beauty products|skincare products|makeup products|cosmetics purchase)\b/,'shopping.beauty','Explicit beauty or personal-care products.'],
    [/\b(?:pet food|pet supplies|pet store|vet clinic|veterinary clinic)\b/,'essentials.pets','Explicit pet-care purchase.'],
  ];
  if(/\b(?:equipment|supplier|supplies|wholesale|consultancy|software|academy|school)\b/.test(value)&&/\b(?:pharmacy|salon|chemist)\b/.test(value))return;
  const matches=signals.filter(([pattern,id])=>pattern.test(value) && (!known.length || known[0]!.categoryId.split('.')[0]===id.split('.')[0]));
  if(!matches.length&&known[0]?.categoryId.includes('.'))return result(known[0].categoryId,`Recognised ${known[0].name} service.`);
  if(new Set(matches.map(([,id])=>id)).size!==1)return;
  const [,id,reason]=matches[0]!;
  return result(id,reason);
}
