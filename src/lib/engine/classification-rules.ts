import type { ClassificationRule } from '@/lib/domain/types';
import { classificationMerchantKey, isGenericPayeeWord } from './merchant-identity';
import { recognizedMerchants } from './merchant-recognition';
import { automaticSubcategory } from './subcategory-recognition';
import { isMealCategory, ruleConditionsMatch } from './time-rules';

export const explicitCorrection = (rule: ClassificationRule) =>
  ['gmail-correction', 'manual-correction'].includes(rule.learningEvidence?.source ?? '');

/** A platform's product line is stronger evidence than a prior order's item. */
export function platformCategory(text: string): string | undefined {
  const known = recognizedMerchants(text);
  if (known.length !== 1) return;
  const id = known[0]!.categoryId;
  if (['dining.quick-commerce','dining.groceries','shopping.marketplace'].includes(id)) return id;
  if (['Swiggy','Zomato'].includes(known[0]!.name)) return 'dining.delivery';
}

/** Weak, unscoped legacy meal guesses must not block stronger merchant evidence.
 * Explicit corrections, conditional rules and cross-family choices are preserved. */
function supersededLegacyRule(rule: ClassificationRule, text: string): boolean {
  if (rule.conditions) return false;
  // A single edited meal or repeated historic meals do not establish the
  // purpose of the next purchase. Preserve deliberately confirmed rules.
  if (isMealCategory(rule.categoryId) && (rule.confidence < 0.85 || rule.learningEvidence?.source === 'history')) return true;
  if (!rule.learningEvidence && rule.confidence < 0.85 && normalise(rule.pattern).split(' ').every(isGenericPayeeWord)) return true;
  const platform = platformCategory(text);
  if (platform && platform !== rule.categoryId) {
    if (platform === 'dining.quick-commerce' && isMealCategory(rule.categoryId)) return true;
    if (rule.learningEvidence?.source === 'history') return true;
    const oneOff = (rule.learningEvidence?.support ?? rule.timesApplied) <= 1;
    const itemLabel = platform === 'dining.delivery' && rule.categoryId === 'dining.coffee'
      || platform === 'shopping.marketplace' && rule.categoryId.split('.')[0] === 'gifts';
    if (oneOff && itemLabel && rule.confidence < 0.85) return true;
  }
  if (explicitCorrection(rule)) return false;
  const specific = automaticSubcategory(text);
  const refinement = rule.categoryId === 'bills.subscription' && ['bills.software','entertainment.ott'].includes(specific?.categoryId??'')
    || rule.categoryId === 'bills.fees' && ['bills.bank-fees','bills.interest'].includes(specific?.categoryId??'');
  if (refinement && (rule.learningEvidence?.source === 'history' || !rule.learningEvidence && rule.confidence < 0.85)) return true;
  if (rule.learningEvidence || rule.confidence >= 0.85) return false;
  const known = recognizedMerchants(text);
  const category = specific?.categoryId ?? (known.length === 1 ? known[0]!.categoryId : undefined);
  return !!category && (rule.categoryId.split('.')[0] === category.split('.')[0]
    || rule.pattern === 'district' && category === 'dining.restaurant');
}

const normalise = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Shared by quick entry and Gmail: same evidence must make the same rule choice. */
export function selectClassificationRule(text: string, rules: ClassificationRule[], actualTime?: string) {
  const phrase = ` ${normalise(text)} `;
  const applicable = rules.filter(rule => {
    const pattern = normalise(rule.pattern);
    return pattern && phrase.includes(` ${pattern} `) && !supersededLegacyRule(rule, text)
      && ruleConditionsMatch(rule, text, actualTime)
      && (!rule.learningEvidence || classificationMerchantKey(rule.learningEvidence.merchantKey) === classificationMerchantKey(text));
  });
  const conditional = applicable.filter(rule => rule.conditions);
  const corrections = applicable.filter(explicitCorrection);
  const tier = conditional.length ? conditional : corrections.length ? corrections : applicable;
  const longest = Math.max(0, ...tier.map(rule => normalise(rule.pattern).length));
  // Overlapping approved time rules remain a conflict, regardless of pattern length.
  const finalists = conditional.length ? tier : tier.filter(rule => normalise(rule.pattern).length === longest);
  const conflicts = [...new Set(finalists.map(rule => rule.categoryId))];
  if (conflicts.length > 1) return { rule: undefined, conflicts };
  const rule = [...finalists].sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id))[0];
  return { rule, conflicts: [] as string[] };
}

export const preserveRuleLeaf = (rule: ClassificationRule | undefined) =>
  !!rule && rule.categoryId.includes('.') && (!!rule.conditions || explicitCorrection(rule));

/** A previously saved sub-brand alias must not rename a different known brand. */
export function ruleMerchantAlias(rule: ClassificationRule, observed: string): string | undefined {
  if (!rule.merchant) return;
  const original = recognizedMerchants(observed), alias = recognizedMerchants(rule.merchant);
  if (original.length > 1 || original.length && alias.length
    && classificationMerchantKey(observed) !== classificationMerchantKey(rule.merchant)) return;
  return rule.merchant;
}
