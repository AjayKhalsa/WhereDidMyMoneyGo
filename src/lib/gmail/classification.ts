import {smallExpenseDefault,transportAutoCategory,smallExpenseRules} from '@/lib/engine/small-expense';
import { automaticSubcategory } from "@/lib/engine/subcategory-recognition";
import type { Category, ClassificationRule, Transaction, TransactionContext } from "@/lib/domain/types";
import { deriveRulePattern, learnFromEntry } from "@/lib/engine/learning";
import { explicitCorrection, platformCategory, preserveRuleLeaf, ruleMerchantAlias, selectClassificationRule } from "@/lib/engine/classification-rules";
import { classificationMerchantKey, merchantPayee } from "@/lib/engine/merchant-identity";
import { ambiguousCommercePayee, recognizedMerchants, diningBusiness, mealEligibleMerchant } from "@/lib/engine/merchant-recognition";
import { isMealCategory, timedMealCategory } from "@/lib/engine/time-rules";
import { validWallTime } from "@/lib/domain/transaction-time";
import type { Alert } from "./alerts";
import { isInvestmentDebit, isOlaMoneyDebit, isSalaryAlert } from './alerts';

export interface CategorySuggestion {
  categoryId: string;
  confidence: number;
  source: "rule" | "history" | "meal" | "small-upi" | "vocabulary" | "unknown";
  reason: string;
  needsReview: boolean;
  ruleId?: string;
  contexts: TransactionContext[];
}
type GmailCategory = Pick<Category,'id'> & Partial<Pick<Category,'name'|'parentId'>>;
/** Reuse the parser's saved merchant alias after a confident category match. */
export function classifiedAlert(a:Alert,rules:ClassificationRule[],categories:GmailCategory[],selfNames:string[]=[],conflictingPayees:string[]=[]):Alert {
  if (isInvestmentDebit(a) || isOlaMoneyDebit(a)) return { ...a, special: true, categoryId: undefined, classification: undefined };
  const classification=suggestCategory(a,rules,categories,selfNames,conflictingPayees);
  const rule=!classification.needsReview&&classification.ruleId?rules.find(r=>r.id===classification.ruleId):undefined;
  const categoryId=classification.needsReview?'other':classification.categoryId;
  const alias=rule&&ruleMerchantAlias(rule,a.merchant);
  return {...a,classification,categoryId:categories.some(c=>c.id===categoryId)?categoryId:undefined,merchant:alias??a.merchant};
}
export function suggestCategory(a: Alert, rules: ClassificationRule[], categories: GmailCategory[], selfNames: string[] = [], conflictingPayees:string[]=[],allowSmallDefault=true): CategorySuggestion {
  if (isSalaryAlert(a)) return {categoryId:'other',confidence:0.98,source:'vocabulary',reason:'Salary explicitly identified in the bank credit narration; use the actual credited amount.',needsReview:false,contexts:[]};
  if (a.direction==='credit' && a.creditKind==='refund') {
    const suggestion=suggestCategory({...a,direction:'debit',special:false,occurredAt:undefined,timeSource:'unknown',timeConfidence:'unknown',paymentRail:undefined,vpa:undefined,upiRecipientKind:undefined},rules,categories,selfNames,conflictingPayees,false);
    return {...suggestion,contexts:[],reason:`Refund category suggestion: ${suggestion.reason}`};
  }
  const valid = new Set(categories.map(c=>c.id)), key=classificationMerchantKey(a.merchant);
  const sameDayTime = a.occurredAt && validWallTime(a.occurredAt) && a.occurredAt.slice(0, 10) === a.date
    ? a.occurredAt : undefined;
  const actualTime = a.timeConfidence === "exact" && (a.timeSource === "bank" || a.timeSource === "payment")
    ? sameDayTime : undefined;
  // Receipt time is a meal estimate only. Saved time-specific rules still
  // require a verified transaction clock and ledger timing stays unchanged.
  const receiptTime = a.timeSource === "gmail" && a.timeConfidence === "fallback" ? sameDayTime : undefined;
  const mealTime = actualTime ?? receiptTime;
  const mealSuggestion = (categoryId: string): CategorySuggestion | undefined => {
    if (!mealTime || !mealEligibleMerchant(merchantPayee(a.merchant))) return;
    const meal = timedMealCategory(categoryId, mealTime);
    if (meal && valid.has(meal)) return {
      categoryId: meal,
      confidence: actualTime ? 0.95 : 0.9,
      source: "meal",
      reason: `${actualTime ? "Transaction time" : "Estimated from email received at"} ${mealTime.slice(11, 16)} IST: breakfast before noon, lunch until 16:00, snacks until 20:00, then dinner.`,
      needsReview: false,
      contexts: [],
    };
  };
  const unknown=(reason:string):CategorySuggestion=>({categoryId:"other",confidence:0,source:"unknown",reason,needsReview:true,contexts:[]});
  if(a.direction!=="debit"||a.special)return unknown("Confirm the financial purpose before categorizing.");
  const selection=selectClassificationRule(merchantPayee(a.merchant),(allowSmallDefault?smallExpenseRules(rules,merchantPayee(a.merchant),a.amount):rules).filter(r=>valid.has(r.categoryId)),actualTime);
  if(selection.conflicts.length)return unknown("Conflicting saved categories for this payee.");
  if(selection.rule){
    const r=selection.rule;
    const high=explicitCorrection(r)||r.confidence>=0.85;
    const timed = mealSuggestion(r.categoryId);
    const explicitLeaf = preserveRuleLeaf(r);
    if (timed && !explicitLeaf) return { ...timed, contexts: r.contexts, ruleId: r.id, needsReview: !high };
    return {categoryId:r.categoryId,confidence:r.confidence,source:r.learningEvidence?.source==='history'?"history":"rule",reason:`Saved category for “${r.pattern}” (${r.learningEvidence?.support??r.timesApplied} examples).`,needsReview:!high,ruleId:r.id,contexts:r.contexts};
  }
  if(conflictingPayees.includes(key))return unknown('Conflicting historical categories for this payee.');
  const payee=merchantPayee(a.merchant);
  if(ambiguousCommercePayee(payee))return unknown("Payment provider shown without a merchant or purchase purpose.");
  const specific=automaticSubcategory(payee);
  const legacyCategory = (id: string) => id === 'dining.quick-commerce' && valid.has('dining.groceries') ? 'dining.groceries' : undefined;
  const specificCategory = specific && (valid.has(specific.categoryId) ? specific.categoryId : legacyCategory(specific.categoryId));
  if(specific&&specificCategory) {
    const meal=specific.mealEligible?mealSuggestion(specific.parentId):undefined;
    return meal??{categoryId:specificCategory,confidence:0.92,source:'vocabulary',reason:specific.reason,needsReview:false,contexts:[]};
  }
  const known=recognizedMerchants(payee);
  if(known.length>1)return unknown("Multiple merchant identities in this payee; confirm the category.");
  const knownCategory=known.length===1?(valid.has(known[0]!.categoryId)?known[0]!.categoryId:known[0]!.categoryId.split('.')[0]):undefined;
  if(knownCategory&&valid.has(knownCategory))return mealSuggestion(knownCategory) ?? {categoryId:knownCategory,confidence:0.9,source:'vocabulary',reason:'Recognized merchant vocabulary.',needsReview:false,contexts:[]};
  if(known.length===0&&valid.has('dining')&&diningBusiness(payee)) return mealSuggestion('dining') ?? {categoryId:'dining',confidence:0.87,source:'vocabulary',reason:'Food-business descriptor in the payee name; no branch, location or meal time inferred.',needsReview:false,contexts:[]};
  const excluded=/\b(?:bank|cred|dreamplug|fund|investment|mandate|loan|repayment|billpay)\b/i.test(a.merchant)||selfNames.some(n=>n&&key.includes(classificationMerchantKey(n)));
  if(allowSmallDefault&&!excluded&&smallExpenseDefault(a.amount)){
    const categoryId=transportAutoCategory(categories);
    return {categoryId:categoryId??'other',confidence:categoryId?0.86:0,source:'small-upi',reason:categoryId?'Your preference: otherwise unrecognized expenses below ₹100 → Transport / Auto. Saved choices and recognized merchants take priority.':'Your under-₹100 Auto preference applies, but its category is missing or ambiguous.',needsReview:!categoryId,contexts:[]};
  }
  return unknown('Financial debit recorded; choose its category.');
}

export function historicalRules(transactions: Transaction[], existing: ClassificationRule[]) {
  const groups=new Map<string,Transaction[]>();
  for(const t of transactions){if(t.type!=='EXPENSE'||t.amount<=0||t.isRefund||t.reversesTransactionId||!t.categoryId||['other','adjustment'].includes(t.categoryId))continue;const key=classificationMerchantKey(t.merchant||t.description);if(!key||key.length<4||['home','office','work','expense','payment','shopping','dinner','lunch','breakfast','snacks','auto','cab','transport','food','groceries'].includes(key))continue;groups.set(key,[...(groups.get(key)??[]),t]);}
  const rules:ClassificationRule[]=[], conflicts:string[]=[];
  for(const [key,rows] of groups){
    const platform=platformCategory(key);
    // A marketplace's prior item categories and an older quick-commerce
    // label are not evidence about an unspecified new order.
    if(platform && platform!=='dining.delivery')continue;
    if(new Set(rows.map(t=>t.categoryId)).size!==1){
      const specific=automaticSubcategory(key)?.categoryId;
      const compatible = specific && (['bills.software','entertainment.ott'].includes(specific) && rows.every(t=>['bills.subscription',specific].includes(t.categoryId!))
        || ['bills.bank-fees','bills.interest'].includes(specific) && rows.every(t=>['bills.fees',specific].includes(t.categoryId!)));
      if(compatible)continue;
      // A platform can have delivery, coffee and meal labels without any
      // disagreement about Food & Dining. Do not learn a particular leaf from
      // mixed history, but let current merchant/time evidence choose one.
      // Disagreements across category families still require review.
      if(!rows.every(t=>t.categoryId==='dining'||t.categoryId?.startsWith('dining.')))conflicts.push(key);
      continue;
    }
    if(rows.length<3||isMealCategory(rows[0]?.categoryId))continue;
    const pattern=deriveRulePattern(key);if(!pattern||['home','office','work','expense','payment','shopping','dinner','lunch','breakfast','snacks','auto','cab','transport','food','groceries'].includes(pattern)||existing.some(r=>r.pattern===pattern)||rules.some(r=>r.pattern===pattern))continue;
    const first=rows[0]!;
    const learned=learnFromEntry({description:key,categoryId:first.categoryId!,contexts:[],wasCorrected:true},[])[0];if(!learned)continue;
    // Namespace is per user at persistence; deterministic payee identity makes retries safe.
    rules.push({...learned,id:`history_${encodeURIComponent(key)}`,confidence:0.9,timesApplied:rows.length,learningEvidence:{source:'history',merchantKey:key,exampleIds:rows.map(t=>t.id),support:rows.length}});
  }
  return {rules,conflicts};
}

export function correctedRule(a:Alert,categoryId:string,rules:ClassificationRule[]){
  const key=classificationMerchantKey(a.merchant), pattern=deriveRulePattern(key);
  if(!pattern||!key)return;
  const existing=rules.find(r=>r.pattern===pattern&&r.learningEvidence&&classificationMerchantKey(r.learningEvidence.merchantKey)===key);
  // Scope new corrections to this payee; never rewrite a generic saved rule.
  const base=learnFromEntry({description:key,categoryId,contexts:existing?.contexts??[],wasCorrected:true,matchedRuleId:existing?.id},existing?[existing]:[])[0];
  return base&&{before:existing??null,after:{...base,id:existing?.id??`payee_${encodeURIComponent(key)}`,confidence:0.95,learningEvidence:{source:'gmail-correction' as const,merchantKey:key,exampleIds:[],support:existing?.categoryId===categoryId?(existing.learningEvidence?.support??0)+1:1}}};
}
