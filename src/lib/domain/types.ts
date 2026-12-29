/**
 * Core domain model.
 *
 * The single most important rule in this application:
 *
 *     EXPENSE ≠ TRANSFER ≠ INVESTMENT ≠ INCOME
 *
 * Only `EXPENSE` is money consumed. Moving money to a mutual fund is an
 * INVESTMENT, paying off a credit card is a TRANSFER. Neither is spending,
 * and the analytics engine must never treat them as such.
 */

export type TransactionType = "EXPENSE" | "INCOME" | "TRANSFER" | "INVESTMENT";

export type AccountType = "BANK" | "CASH" | "CREDIT_CARD" | "INVESTMENT";

/** Money is stored in paise (minor units) to keep arithmetic exact. */
export type Paise = number;

export interface UserProfile {
  /** Preferred funding account for new mutual fund contributions. */
  mutualFundAccountId?: string | null;
  /** Versioned monthly plans; stored with the profile in both backends. */
  budgetPlans?: import("@/lib/engine/budgets").BudgetPlan[];
  id: string;
  name: string;
  currency: string;
  locale: string;
  timezone: string;
  createdAt: string;
  /** True while the account is populated with generated sample data. */
  isDemo: boolean;
  onboarded: boolean;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /**
   * For BANK/CASH: money available.
   * For CREDIT_CARD: this is NOT used as the balance — outstanding is derived
   * from transactions. See `creditCardOutstanding` in the analytics engine.
   */
  openingBalance: Paise;
  isActive: boolean;
  /** Last 4 digits or similar, purely cosmetic. */
  hint?: string;
  /** Pre-selected as "Paid with" for new expenses. At most one account at a time. */
  isDefault?: boolean;
  createdAt: string;
  /** When the balance was last confirmed to match the real account (BANK/CASH only). */
  lastReconciledAt?: string;
  /** Balance immediately before this calendar date's activity begins. */
  openingBalanceAsOf?: string;
  /** Immutable evidence snapshot; live validity is checked against the ledger. */
  reconciliation?: {
    balance: Paise;
    asOf: string;
    source: string;
    recordedAt: string;
    fingerprint: string;
    status: "verified" | "stale";
  };
}

export interface CreditCardDetail {
  id: string;
  accountId: string;
  /** Day of month the statement is generated. */
  statementDay: number;
  /** Day of month payment is due. */
  dueDay: number;
  creditLimit: Paise;
  /** Issuer's actual billed amount, distinct from ledger-derived outstanding. */
  reportedStatement?: {
    issuedOn: string;
    dueOn: string;
    amount: Paise;
    source: string;
    recordedAt: string;
  };
}

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  /** Ordering hint for pickers and breakdowns. */
  order: number;
  /** Built-in categories cannot be deleted, only hidden. */
  system: boolean;
}

/**
 * A context is a *further dimension* on a transaction, layered on top of
 * Category (what kind of thing) and — where the category has one — Type
 * (what specifically: `Category.parentId` gives a leaf category like
 * "dining.lunch" its own row, with the parent as the group).
 *
 * A ₹3,200 dinner can be Dining › Dinner (category/type) AND Friends AND
 * Alcohol (contexts) simultaneously. This lets "how much did I spend on
 * dates?" and "how much did I spend eating out?" both be answered from the
 * same single transaction, without ever double-counting it.
 *
 * Which context values are worth *offering* depends on the category and
 * type — a cab ride has no use for "Alcohol", a flight has no use for
 * "Friends" most of the time. See `contextScopeFor` in `contexts.ts` for
 * the category/type → relevant-dimensions lookup that drives the picker UI.
 * The same value can legitimately appear under more than one dimension for
 * different categories (e.g. "work" as PURPOSE for a cab ride vs PEOPLE for
 * who you had lunch with) — the `type` stored on each `TransactionContext`
 * is what was actually picked, not a fixed property of the value.
 */
export type ContextType =
  | "PEOPLE" // who you were with: dating, friends, family, work, solo
  | "PURPOSE" // why the money moved: commute, work, airport, travel, personal
  | "OCCASION" // why, if it wasn't routine: birthday, vacation, celebration
  | "ATTRIBUTE"; // what was distinctive about it: alcohol, gift, shared

export interface TransactionContext {
  type: ContextType;
  /** Stable lowercase key, e.g. "dating", "friends", "alcohol". */
  value: string;
}

export interface TransactionTiming {
  source: "user" | "bank" | "payment" | "statement" | "logged" | "unknown";
  precision: "exact" | "estimated" | "date";
  timezone: "Asia/Kolkata";
}

export interface RuleConditions {
  /** Exact normalized merchant, never a substring match. */
  merchantKey: string;
  startHour: number;
  endHour: number;
  /** JavaScript weekday numbers, in the transaction's India wall clock. */
  weekdays: number[];
}

export interface MoneyLink {
  id: string;
  kind: "CONTRIBUTION" | "PASS_THROUGH";
  incomeId: string;
  expenseId?: string;
  amount: Paise;
  createdAt: string;
}

export interface Transaction {
  /** Runtime-only original amount on a personal-reporting projection. Never persisted. */
  bankAmount?: Paise;
  id: string;
  type: TransactionType;
  /** Always a positive magnitude. Direction is implied by `type`. */
  amount: Paise;
  description: string;
  /** ISO date-time in local wall-clock, e.g. "2026-08-09T20:15:00". */
  date: string;
  merchant?: string;
  timing?: TransactionTiming;
  /** Excludes machine-enriched entries from future pattern training. */
  enrichment?: { version: 1; ruleIds: string[] };

  /** Source of funds. For INCOME, the destination. */
  accountId?: string;
  /** Destination account. Only meaningful for TRANSFER and INVESTMENT. */
  toAccountId?: string;

  /** Leaf category id. Required for EXPENSE, unused for TRANSFER. */
  categoryId?: string;
  contexts: TransactionContext[];

  /** For INVESTMENT: which investment vehicle this contributes to. */
  investmentId?: string;
  /** For TRANSFER: which goal this contribution counts toward. */
  goalId?: string;

  /**
   * True when this INCOME row is money credited back against earlier
   * spending — a refund, return, or cashback — rather than new income.
   * Analytics nets it against `categoryId`'s spend instead of counting it
   * toward `totals.income`. Only meaningful on an INCOME row.
   */
  isRefund?: boolean;
  /**
   * The specific EXPENSE this refund reverses, when a likely match was
   * found (or the user linked one) at entry time. Optional — a refund
   * still nets against `categoryId` even when this is unset.
   */
  reversesTransactionId?: string;

  notes?: string;
  /** Set when this row was materialised from a recurring rule. */
  recurringId?: string;
  /** How the transaction was created — used to grade parser accuracy. */
  source: "manual" | "parsed" | "recurring" | "seed" | "imported";
  createdAt: string;
  updatedAt: string;
}

export type RecurringFrequency = "MONTHLY" | "WEEKLY" | "YEARLY";

export interface RecurringTransaction {
  id: string;
  description: string;
  amount: Paise;
  frequency: RecurringFrequency;
  /** Day of month (MONTHLY/YEARLY) or day of week 0-6 (WEEKLY). */
  dayOfPeriod: number;
  categoryId?: string;
  accountId?: string;
  type: Extract<TransactionType, "EXPENSE" | "INVESTMENT">;
  merchant?: string;
  isActive: boolean;
  createdAt: string;
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: Paise;
  currentAmount: Paise;
  targetDate?: string;
  /** Amount earmarked out of each month's income. Reduces safe-to-spend. */
  monthlyContribution: Paise;
  createdAt: string;
}

export type InvestmentKind =
  | "EPF"
  | "PPF"
  | "MUTUAL_FUND"
  | "FD"
  | "STOCKS"
  | "NPS"
  | "GOLD"
  | "OTHER";

export interface Investment {
  id: string;
  name: string;
  kind: InvestmentKind;
  /** Planned monthly contribution. Actuals come from transactions. */
  monthlyContribution: Paise;
  /** Exact-cycle targets. Missing cycles use monthlyContribution; zero pauses one cycle. */
  cycleTargets?: Record<string, Paise>;
  isActive: boolean;
  createdAt: string;
  /**
   * Hand-stamped market value, as of `valuedAt`. Never auto-updated: the
   * app has no price feed, so this is only ever as good as the last time
   * you checked — which is why `valuedAt` travels with it.
   */
  currentValue?: Paise;
  /**
   * When `currentValue` was last entered. Contributions made *after* this
   * date are added on top when the live value is derived, so logging a SIP
   * raises value and cost equally and never needs a re-stamp.
   */
  valuedAt?: string;
}

export interface IncomeSource {
  id: string;
  name: string;
  amount: Paise;
  /** Recurring salary vs one-off bonus/freelance/refund. */
  recurring: boolean;
  /** Day of month salary lands. */
  dayOfMonth: number;
  /** Pre-tax deductions, shown separately from gross. */
  deductions: Paise;
  accountId?: string;
  isActive: boolean;
  createdAt: string;
}

/** Someone you sometimes split an expense with. */
export interface Person {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export type SplitStatus = "OUTSTANDING" | "SETTLED";

/**
 * The unsettled half of a shared expense.
 *
 * The transaction itself always records only *your* real share — see
 * `recordSplits` in `data/actions.ts`. A Split is the side-ledger for the
 * rest: money you fronted that isn't really spending, or money someone
 * covered for you. Settling one is never a transaction of its own — no
 * money is "earned" or "spent" when an IOU clears, it just stops being owed.
 */
export interface Split {
  id: string;
  /** The expense transaction this split was carved out of. */
  transactionId: string;
  personId: string;
  /** OWED_TO_ME: they owe you. I_OWE: you owe them (e.g. they covered you). */
  direction: "OWED_TO_ME" | "I_OWE";
  amount: Paise;
  status: SplitStatus;
  settledDate?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A rule learned from the user's own corrections.
 *
 * When someone re-categorises "Uber" three times, we stop asking.
 * Rules always outrank the built-in lexicon.
 */
export interface ClassificationRule {
  id: string;
  conditions?: RuleConditions;
  /** Lowercase token or phrase matched against the description. */
  pattern: string;
  categoryId: string;
  contexts: TransactionContext[];
  accountId?: string;
  merchant?: string;
  /** 0-1. Grows each time the user confirms, shrinks when corrected. */
  confidence: number;
  /** How many times this rule has been applied and left uncorrected. */
  timesApplied: number;
  createdAt: string;
  updatedAt: string;
  learningEvidence?: {
    source: "history" | "gmail-correction" | "manual-correction";
    merchantKey: string;
    exampleIds: string[];
    support: number;
  };
}

/** Everything the app owns, as one serialisable snapshot. */
export interface Database {
  moneyLinks?: MoneyLink[];
  profile: UserProfile;
  accounts: Account[];
  creditCards: CreditCardDetail[];
  categories: Category[];
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  goals: Goal[];
  investments: Investment[];
  incomeSources: IncomeSource[];
  rules: ClassificationRule[];
  people: Person[];
  splits: Split[];
}
