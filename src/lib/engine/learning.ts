import { createId } from "@/lib/utils";
import { classificationMerchantKey, isGenericPayeeWord } from "./merchant-identity";
import type {
  ClassificationRule,
  TransactionContext,
} from "@/lib/domain/types";
import { CONTEXT_KEYWORDS, MERCHANTS, STOP_WORDS } from "./lexicon";
import { isMealCategory } from "./time-rules";

/**
 * Context words ("birthday", "work", "solo", ...) describe *who/why*, not
 * *what* — they're exactly the words most likely to recur across otherwise
 * unrelated purchases, so letting one become a rule pattern risks two
 * unrelated categories silently overwriting each other's rule the next time
 * either gets corrected.
 */
const CONTEXT_WORDS = new Set(CONTEXT_KEYWORDS.flatMap((k) => k.keywords));

/**
 * Personal learning (spec §14).
 *
 * The app should stop asking a question it has already been answered. Every
 * time a guess is accepted, the rule behind it gets a little more trusted;
 * every time a guess is corrected, a rule is written or rewritten so the same
 * mistake is not made twice.
 *
 * Rules are keyed on the most distinctive word in the description, because
 * that is the part a person actually repeats — "uber", "swiggy", "protein".
 */

const CONFIRM_STEP = 0.08;
const CORRECT_PENALTY = 0.25;
const MAX_CONFIDENCE = 0.98;
const NEW_RULE_CONFIDENCE = 0.6;

/**
 * Picks the token a rule should key on.
 * Merchant names win; otherwise the longest meaningful word, which is a
 * decent proxy for specificity ("groceries" beats "for").
 */
export function deriveRulePattern(description: string): string | null {
  const tokens = description
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w) && !isGenericPayeeWord(w) && !/^\d+$/.test(w));
  if (tokens.length === 0) return null;

  for (const token of tokens) {
    if (MERCHANTS.some((m) => m.aliases.includes(token))) return token;
  }
  const candidates = tokens.filter((t) => !CONTEXT_WORDS.has(t));
  if (candidates.length === 0) return null;
  return candidates.reduce((best, t) => (t.length > best.length ? t : best));
}

export interface LearningInput {
  description: string;
  categoryId: string;
  contexts: TransactionContext[];
  merchant?: string;
  accountId?: string;
  /** The rule the parser used, if it used one. */
  matchedRuleId?: string;
  /** True when the user changed what the parser proposed. */
  wasCorrected: boolean;
}

/**
 * Returns the rules that should be written after a transaction is saved.
 * Pure — the caller persists them, which keeps this testable and keeps
 * storage concerns out of the engine.
 */
export function learnFromEntry(
  input: LearningInput,
  existing: ClassificationRule[],
): ClassificationRule[] {
  // Meal choices belong to this purchase. Rule settings can still create an
  // explicit preference for a merchant or a time window.
  if (isMealCategory(input.categoryId)) return [];
  // Time-scoped rules are explicitly approved in Settings. An accepted match
  // must not teach an unconditional rule or strip its conditions/personal tags.
  if (existing.some(r => r.id === input.matchedRuleId && r.conditions)) return [];
  const pattern = deriveRulePattern(input.description);
  if (!pattern) return [];

  const now = new Date().toISOString();
  // Who/why and custom labels belong to this purchase. Automatically learning
  // them would make every later Uber a work trip or every dinner a birthday.
  // Explicit rule contexts can still be configured in Settings.
  const contexts: TransactionContext[] = [];
  const key = classificationMerchantKey(input.merchant || input.description);
  const applicable = existing.filter(r => !r.conditions && (!r.learningEvidence || classificationMerchantKey(r.learningEvidence.merchantKey) === key));
  const matched =
    applicable.find((r) => r.id === input.matchedRuleId) ??
    applicable.find((r) => r.pattern === pattern && r.learningEvidence) ??
    applicable.find((r) => r.pattern === pattern);
  // Editing one payee must not repurpose a generic rule used by other payees.
  const match = input.wasCorrected && matched && !matched.learningEvidence && matched.pattern !== key
    ? undefined : matched;

  // Nothing learned yet for this word — start a rule only once the user has
  // actually told us something, i.e. on a correction or an explicit save.
  if (!match) {
    return [
      {
        id: createId("rule"),
        pattern,
        categoryId: input.categoryId,
        contexts,
        merchant: input.merchant,
        accountId: input.accountId,
        confidence: NEW_RULE_CONFIDENCE,
        timesApplied: 1,
        createdAt: now,
        updatedAt: now,
        ...(input.wasCorrected ? {learningEvidence:{source:'manual-correction' as const,merchantKey:key,exampleIds:[],support:1}} : {}),
      },
    ];
  }

  // The rule was right and went unchallenged: trust it a little more.
  if (!input.wasCorrected && match.categoryId === input.categoryId) {
    return [
      {
        ...match,
        confidence: Math.min(MAX_CONFIDENCE, match.confidence + CONFIRM_STEP),
        timesApplied: match.timesApplied + 1,
        updatedAt: now,
      },
    ];
  }

  // The rule was wrong. Rewrite it to what the user actually meant and knock
  // confidence down so one correction does not immediately become gospel.
  return [
    {
      ...match,
      categoryId: input.categoryId,
      ...(input.wasCorrected ? {learningEvidence:{source:"manual-correction" as const,merchantKey:key,exampleIds:[],support:1}} : {}),
      contexts,
      merchant: input.merchant ?? match.merchant,
      accountId: input.accountId ?? match.accountId,
      confidence: Math.max(
        NEW_RULE_CONFIDENCE,
        match.confidence - CORRECT_PENALTY,
      ),
      timesApplied: 1,
      updatedAt: now,
    },
  ];
}

/** Rules the user is most likely to want to review, strongest first. */
export function sortRules(rules: ClassificationRule[]): ClassificationRule[] {
  return [...rules].sort(
    (a, b) =>
      b.timesApplied - a.timesApplied ||
      b.confidence - a.confidence ||
      a.pattern.localeCompare(b.pattern),
  );
}
