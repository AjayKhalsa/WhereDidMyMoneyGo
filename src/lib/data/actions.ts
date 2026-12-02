import { derivedContexts, normaliseContexts } from "@/lib/domain/contexts";
import { validCardStatement } from "@/lib/domain/card-statement";
import { validCycleTargets, withCycleTarget } from "@/lib/domain/investment-targets";
import { balanceAt, ledgerFingerprint } from "@/lib/engine/reconciliation";
import { toLocalISO } from "@/lib/domain/dates";
import type {
  Account,
  ClassificationRule,
  CreditCardDetail,
  Database,
  Goal,
  IncomeSource,
  Investment,
  Paise,
  Person,
  RecurringTransaction,
  Split,
  Transaction,
  TransactionContext,
  TransactionType,
  UserProfile,
} from "@/lib/domain/types";
import { learnFromEntry } from "@/lib/engine/learning";
import { factualTimeContexts, indiaNow, timingFor, UNKNOWN_TIMING } from "@/lib/domain/transaction-time";
import { validateEnrichmentChange, type EnrichmentChange } from "@/lib/engine/history-enrichment";
import { getRepository } from "./local-adapter";
import { assertStatementDirection, bankReference, possibleExistingTransactions, sourceDigest, type SourceObservation, type StatementImportResult } from "@/lib/import/identity";
import {assertSplitReview} from '@/lib/import/split-settlements';
import { createId } from "@/lib/utils";
import { subscriptionPaymentCandidates } from "@/lib/engine/subscription-payments";
import {
  applyBatch,
  getSnapshot,
  putRow,
  putRows,
  removeRow,
  saveProfile,
  saveMoneyLinks,
  refreshDatabase,
} from "./store";

/**
 * Every write the app can perform.
 *
 * Components call these; they never touch the store directly. Keeping
 * mutations here is what guarantees the invariants hold no matter which
 * screen triggered the change — most importantly that paying a credit card
 * creates a TRANSFER and never an expense.
 */

export interface TransactionDraft {
  type: TransactionType;
  amount: Paise;
  description: string;
  date: Date;
  categoryId?: string;
  contexts: TransactionContext[];
  accountId?: string;
  toAccountId?: string;
  merchant?: string;
  investmentId?: string;
  goalId?: string;
  isRefund?: boolean;
  reversesTransactionId?: string;
  notes?: string;
  source?: Transaction["source"];
  timing?: Transaction["timing"];
}

/**
 * Normalises a draft into a stored transaction.
 *
 * Weekend and late-night contexts are recomputed from the timestamp rather
 * than trusted from the caller, so changing a transaction's date keeps them
 * honest instead of leaving a Tuesday dinner tagged "weekend".
 */
function materialise(
  draft: TransactionDraft,
  existing?: Transaction,
): Transaction {
  const iso = toLocalISO(draft.date);
  const now = new Date().toISOString();
  const source = draft.source ?? existing?.source ?? "manual";
  const authored = draft.contexts.filter(
    (c) => c.value !== "weekend" && c.value !== "late-night",
  );
  // A date-only import or logging clock cannot establish transaction time.
  const timing = draft.timing ?? (existing ? timingFor(existing) : UNKNOWN_TIMING);
  const derived = factualTimeContexts({ date: iso, timing, notes: draft.notes });
  const contexts = normaliseContexts([...authored, ...derived]);

  // Only expenses carry a category; a card payment has no "category". INCOME
  // already keeps whatever categoryId was set (unused by plain income, but
  // it's what lets a refund net against the same bucket the original spend
  // landed in).
  const categoryId = draft.type === "TRANSFER" ? undefined : draft.categoryId;

  return {
    id: existing?.id ?? createId("txn"),
    type: draft.type,
    amount: Math.max(0, Math.round(draft.amount)),
    description: draft.description.trim(),
    date: iso,
    timing,
    enrichment: existing?.enrichment,
    merchant: draft.merchant?.trim() || undefined,
    accountId: draft.accountId,
    toAccountId: draft.type === "TRANSFER" ? draft.toAccountId : undefined,
    categoryId,
    contexts,
    investmentId: draft.type === "INVESTMENT" || draft.type === "TRANSFER"
      ? draft.investmentId ?? existing?.investmentId : undefined,
    goalId: draft.type === "TRANSFER" ? draft.goalId : undefined,
    isRefund: draft.type === "INCOME" ? draft.isRefund || undefined : undefined,
    reversesTransactionId:
      draft.type === "INCOME" ? draft.reversesTransactionId : undefined,
    notes: draft.notes?.trim() || undefined,
    recurringId: existing?.recurringId,
    source,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export interface SaveOptions {
  /** The parser rule that produced this entry, if any. */
  matchedRuleId?: string;
  /** True when the user changed what the parser proposed. */
  wasCorrected?: boolean;
  /** Set false to skip writing a classification rule (e.g. bulk edits). */
  learn?: boolean;
}

export async function addTransaction(
  draft: TransactionDraft,
  options: SaveOptions = {},
): Promise<Transaction> {
  const transaction = materialise(draft);
  if (options.matchedRuleId && !options.wasCorrected) {
    transaction.enrichment = { version: 1, ruleIds: [options.matchedRuleId] };
  }
  const rules: ClassificationRule[] = [];

  // Only expenses teach the classifier anything useful.
  if (options.learn !== false && transaction.type === "EXPENSE" && transaction.categoryId) {
    const existing = getSnapshot().data?.rules ?? [];
    rules.push(
      ...learnFromEntry(
        {
          description: transaction.description,
          categoryId: transaction.categoryId,
          contexts: transaction.contexts,
          merchant: transaction.merchant,
          accountId: transaction.accountId,
          matchedRuleId: options.matchedRuleId,
          wasCorrected: options.wasCorrected ?? false,
        },
        existing,
      ),
    );
  }

  await applyBatch({
    puts: { transactions: [transaction], ...(rules.length ? { rules } : {}) },
  });
  return transaction;
}

export interface ImportRowInput {
  draft: TransactionDraft;
  /** True when the user edited what the parser guessed for this row. */
  wasCorrected: boolean;
  matchedRuleId?: string;
  observation?: SourceObservation;
}

/**
 * Bulk-commits reviewed statement-import rows in one write.
 *
 * Learning is deliberately narrower than `addTransaction`'s: a batch import
 * can be dozens of rows the user never individually confirmed, so only rows
 * they actually corrected in the review screen teach the classifier —
 * otherwise a single statement would seed a pile of rules from raw bank
 * narration noise the user never looked at twice.
 */
export async function importTransactions(
  rows: ImportRowInput[],
): Promise<StatementImportResult & { created: Transaction[] }> {
  const baseRules = getSnapshot().data?.rules ?? [];
  let learnedRules: ClassificationRule[] = [];
  const transactions: Transaction[] = [];

  for (const row of rows) {
    const transaction = materialise({
      ...row.draft,
      source: row.draft.source ?? "imported",
    });
    if (row.observation) {
      transaction.id = `stmt_${await sourceDigest(`${getSnapshot().data!.profile.id}|${row.observation.accountId}|${row.observation.key}`)}`;
      transaction.notes = `Statement source: ${row.observation.payloadHash ?? "reviewed"}; row key: ${row.observation.key}` +
        (row.observation.reference ? `; reference: ${row.observation.reference}` : "");
    }
    transactions.push(transaction);

    if (row.wasCorrected && transaction.type === "EXPENSE" && transaction.categoryId) {
      learnedRules = [
        ...learnedRules,
        ...learnFromEntry(
          {
            description: transaction.description,
            categoryId: transaction.categoryId,
            contexts: transaction.contexts,
            merchant: transaction.merchant,
            accountId: transaction.accountId,
            matchedRuleId: row.matchedRuleId,
            wasCorrected: true,
          },
          [...baseRules, ...learnedRules],
        ),
      ];
    }
  }

  const repo = getRepository();
  const observedEntries=transactions.flatMap((transaction,i)=>rows[i]!.observation?[{transaction,observation:rows[i]!.observation!}]:[]);
  assertStatementDirection(observedEntries);
  // A review can remain open while another device records a split settlement.
  // Reload before the first write; never create a gross payout over its parts.
  const freshImport=rows.some(row=>row.observation)?await repo.load():null;
  if(rows.some(row=>row.observation)&&!freshImport)throw new Error('Could not verify existing entries. Reopen this statement before importing.');
  assertSplitReview(observedEntries,freshImport?.transactions??[]);
  if (repo.commitStatementImport) {
    if (rows.some((r) => !r.observation)) throw new Error("Reopen the statement to prepare its source identities before importing.");
    const result = await repo.commitStatementImport(transactions.map((transaction, i) => ({ transaction, observation: rows[i]!.observation! })));
    await refreshDatabase();
    // Matching an existing transaction must not train a different category or
    // rewrite its user-owned fields. Learn only from newly saved corrections.
    let currentRules = getSnapshot().data?.rules ?? [];
    const newRules: ClassificationRule[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!, t = transactions[i]!;
      if (result.createdIds.includes(t.id) && row.wasCorrected && t.type === "EXPENSE" && t.categoryId) {
        const learned = learnFromEntry({ description: t.description, categoryId: t.categoryId,
          contexts: t.contexts, merchant: t.merchant, accountId: t.accountId,
          matchedRuleId: row.matchedRuleId, wasCorrected: true }, currentRules);
        newRules.push(...learned); currentRules = [...currentRules.filter((r) => !learned.some((l) => l.id === r.id)), ...learned];
      }
    }
    if (newRules.length) {
      try { await putRows("rules", newRules); }
      catch { throw new Error("Transactions were saved safely, but learning the category corrections failed. Reopen the same file to retry; saved payments will not be added twice."); }
    }
    return { ...result, created: transactions.filter((t) => result.createdIds.includes(t.id)) };
  }
  // Offline/demo fallback keeps stable source IDs and never overwrites an
  // existing manual entry. Cross-device locking is provided by the cloud RPC.
  const fresh = freshImport??await repo.load();
  const existing = [...(fresh?.transactions ?? [])];
  const created: Transaction[] = [];
  let matched = 0;
  for (let i = 0; i < transactions.length; i++) {
    const t = transactions[i]!, observation = rows[i]!.observation;
    if (existing.some((e) => e.id === t.id)) { matched++; continue; }
    if (observation) {
      const candidates = possibleExistingTransactions(existing, observation.accountId, t.amount, observation.date, observation.direction, observation.reference);
      const strong = observation.reference && candidates.filter((c) => bankReference(`${c.notes ?? ""} ${c.description}`) === observation.reference);
      if (observation.existingTransactionId) {
        if (!candidates.some((c) => c.id === observation.existingTransactionId)) throw new Error("The chosen entry changed. Review this statement again.");
        matched++; continue;
      }
      if (strong && strong.length === 1) { matched++; continue; }
      if (candidates.length && !observation.allowSeparate) throw new Error("Possible existing transaction: link it or confirm a separate payment.");
    }
    created.push(t); existing.push(t);
  }
  await applyBatch({ puts: { transactions: created, ...(learnedRules.length && matched === 0 ? { rules: learnedRules } : {}) } });
  return { created, createdIds: created.map((t) => t.id), matched, removed: 0 };
}

export async function updateTransaction(
  id: string,
  draft: TransactionDraft,
  options: SaveOptions = {},
): Promise<Transaction> {
  const existing = getSnapshot().data?.transactions.find((t) => t.id === id);
  if (!existing) throw new Error("That transaction no longer exists");

  const transaction = materialise(draft, existing);
  const rules: ClassificationRule[] = [];

  // A category change on an existing row is the strongest correction signal
  // we ever get — the user went back specifically to fix it.
  const categoryChanged = existing.categoryId !== transaction.categoryId;
  if (
    options.learn !== false &&
    transaction.type === "EXPENSE" &&
    transaction.categoryId &&
    categoryChanged
  ) {
    rules.push(
      ...learnFromEntry(
        {
          description: transaction.description,
          categoryId: transaction.categoryId,
          contexts: transaction.contexts,
          merchant: transaction.merchant,
          accountId: transaction.accountId,
          wasCorrected: true,
        },
        getSnapshot().data?.rules ?? [],
      ),
    );
  }

  await applyBatch({
    puts: { transactions: [transaction], ...(rules.length ? { rules } : {}) },
  });
  return transaction;
}

/**
 * Everything needed to put a delete back exactly as it was — the row itself
 * plus any refunds whose link to it was detached on the way out.
 */
export interface DeletedTransaction {
  moneyLinks?: import("@/lib/domain/types").MoneyLink[];
  transaction: Transaction;
  detachedRefunds: Transaction[];
}

export async function deleteTransaction(
  id: string,
): Promise<DeletedTransaction | undefined> {
  const db = getSnapshot().data;
  const transaction = db?.transactions.find((t) => t.id === id);
  // Detach any refund pointing at this row rather than leaving a dangling
  // reference — the refund itself is still real money and stays. Their
  // pre-detach state is returned so an undo can restore the link too.
  const detachedRefunds = (db?.transactions ?? []).filter(
    (t) => t.reversesTransactionId === id,
  );
  const orphaned = detachedRefunds.map((t) => ({
    ...t,
    reversesTransactionId: undefined,
    updatedAt: new Date().toISOString(),
  }));
  await applyBatch({
    puts: orphaned.length ? { transactions: orphaned } : {},
    deletes: { transactions: [id], moneyLinks:(db?.moneyLinks??[]).filter(l=>l.incomeId===id||l.expenseId===id).map(l=>l.id) },
  });
  return transaction ? { transaction, detachedRefunds, moneyLinks:(db?.moneyLinks??[]).filter(l=>l.incomeId===id||l.expenseId===id) } : undefined;
}

/**
 * Puts a deleted transaction back, links and all.
 *
 * Rows are re-put under their original ids, so anything still pointing at
 * them — splits, refund links, recurring charges — lines up again rather
 * than being orphaned by a new id.
 */
export async function restoreTransaction(
  deleted: DeletedTransaction,
): Promise<void> {
  await applyBatch({
    puts: {
      transactions: [deleted.transaction, ...deleted.detachedRefunds],
    },
  });
  if(deleted.moneyLinks?.length){
    const current=getSnapshot().data?.moneyLinks??[];
    await saveMoneyLinks(current,[...current,...deleted.moneyLinks.filter(l=>!current.some(c=>c.id===l.id))]);
  }
}

/** Removes a batch of transactions — the undo half of an import. */
export async function deleteTransactions(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await applyBatch({ deletes: { transactions: ids } });
}

/**
 * Records a credit-card payment (spec §17).
 *
 * This is the single most important correctness rule in the product: the
 * payment is a TRANSFER from a bank account to the card. The ₹24,680 leaving
 * your bank is not new spending — it is settling dining, shopping and cab
 * expenses that were each recorded when they happened. Creating an expense
 * here would double-count every one of them.
 */
export async function payCreditCard(params: {
  cardAccountId: string;
  fromAccountId: string;
  amount: Paise;
  date?: Date;
}): Promise<Transaction> {
  return addTransaction(
    {
      type: "TRANSFER",
      amount: params.amount,
      description: "Credit card payment",
      date: params.date ?? new Date(),
      accountId: params.fromAccountId,
      toAccountId: params.cardAccountId,
      contexts: [],
    },
    { learn: false },
  );
}

/** Records an investment contribution. Never counted as spending. */
export async function addInvestmentContribution(params: {
  investmentId: string;
  amount: Paise;
  fromAccountId?: string;
  date?: Date;
  description?: string;
}): Promise<Transaction> {
  const investment = getSnapshot().data?.investments.find(
    (i) => i.id === params.investmentId,
  );
  return addTransaction(
    {
      type: "INVESTMENT",
      amount: params.amount,
      description: params.description ?? investment?.name ?? "Investment",
      date: params.date ?? new Date(),
      accountId: params.fromAccountId,
      investmentId: params.investmentId,
      contexts: [],
    },
    { learn: false },
  );
}

export async function addIncome(params: {
  amount: Paise;
  description: string;
  accountId?: string;
  date?: Date;
  categoryId?: string;
  isRefund?: boolean;
  reversesTransactionId?: string;
}): Promise<Transaction> {
  return addTransaction(
    {
      type: "INCOME",
      amount: params.amount,
      description: params.description,
      date: params.date ?? new Date(),
      accountId: params.accountId,
      categoryId: params.categoryId,
      isRefund: params.isRefund,
      reversesTransactionId: params.reversesTransactionId,
      contexts: [],
    },
    { learn: false },
  );
}

// ---------------------------------------------------------------------------
// Reference data
// ---------------------------------------------------------------------------

export async function saveAccount(account: Account): Promise<void> {
  if (account.isDefault) {
    const db = getSnapshot().data;
    const others = (db?.accounts ?? []).filter(
      (a) => a.id !== account.id && a.isDefault,
    );
    if (others.length > 0) {
      await applyBatch({
        puts: {
          accounts: [account, ...others.map((a) => ({ ...a, isDefault: false }))],
        },
      });
      return;
    }
  }
  await putRow("accounts", account);
}

export async function deleteAccount(id: string): Promise<void> {
  const db = getSnapshot().data;
  if (!db) return;
  // Detach transactions rather than deleting them — losing spending history
  // because a card was closed would be indefensible.
  const orphaned = db.transactions
    .filter((t) => t.accountId === id || t.toAccountId === id)
    .map((t) => ({
      ...t,
      accountId: t.accountId === id ? undefined : t.accountId,
      toAccountId: t.toAccountId === id ? undefined : t.toAccountId,
      updatedAt: new Date().toISOString(),
    }));
  const cardIds = db.creditCards.filter((c) => c.accountId === id).map((c) => c.id);

  await applyBatch({
    puts: orphaned.length ? { transactions: orphaned } : {},
    deletes: { accounts: [id], ...(cardIds.length ? { creditCards: cardIds } : {}) },
  });
}

/**
 * Records a manual reconciliation. `difference` is actual-minus-expected
 * balance (signed), computed by the caller from `accountBalance` — positive
 * means the account has more than tracked (recorded as INCOME), negative
 * means less (EXPENSE). Modelled as a real dated Transaction rather than a
 * silent `openingBalance` edit, matching how every other correction in this
 * app works (see `contributeToGoal`) — a raw field edit would leave no
 * record of when or why the number moved. Categorised under "adjustment", a
 * dedicated leaf distinct from UNCATEGORISED_ID, so it never reads as "the
 * parser had no idea" and never surfaces in the Needs-review filter.
 * Always stamps `lastReconciledAt`, since after this write the two numbers
 * agree.
 */
export async function recordBalanceAdjustment(params: {
  accountId: string;
  difference: Paise;
  date?: Date;
}): Promise<Transaction> {
  const account = getSnapshot().data?.accounts.find(
    (a) => a.id === params.accountId,
  );
  const transaction = materialise({
    type: params.difference > 0 ? "INCOME" : "EXPENSE",
    amount: Math.abs(params.difference),
    description: "Balance adjustment",
    date: params.date ?? new Date(),
    accountId: params.accountId,
    categoryId: "adjustment",
    contexts: [],
  });
  await applyBatch({
    puts: {
      transactions: [transaction],
      ...(account
        ? {
            accounts: [
              { ...account, lastReconciledAt: new Date().toISOString() },
            ],
          }
        : {}),
    },
  });
  return transaction;
}

/**
 * Records debt on a card that predates its transaction history — the card
 * equivalent of `recordBalanceAdjustment`. A card has no `openingBalance`
 * field (its outstanding is entirely derived from charge/payment
 * transactions), so there is no other way to represent "I already owe ₹X on
 * this card" without either importing every underlying charge or faking one.
 * Modelled the same way as the bank case: a real dated Transaction, not a
 * silent field. Positive `difference` means more is owed than the ledger
 * currently shows (an EXPENSE, same as any other charge); negative means the
 * ledger overcounts (an `isRefund` INCOME, the only way `cardActivity`
 * reduces a card's charged total).
 */
export async function recordCardStartingBalance(params: {
  cardAccountId: string;
  difference: Paise;
  date?: Date;
}): Promise<Transaction> {
  const account = getSnapshot().data?.accounts.find(
    (a) => a.id === params.cardAccountId,
  );
  const transaction = materialise({
    type: params.difference > 0 ? "EXPENSE" : "INCOME",
    amount: Math.abs(params.difference),
    description: "Starting balance",
    date: params.date ?? new Date(),
    accountId: params.cardAccountId,
    categoryId: "adjustment",
    contexts: [],
    isRefund: params.difference < 0 ? true : undefined,
  });
  await applyBatch({
    puts: {
      transactions: [transaction],
      ...(account
        ? {
            accounts: [
              { ...account, lastReconciledAt: new Date().toISOString() },
            ],
          }
        : {}),
    },
  });
  return transaction;
}

export async function saveCreditCardDetail(
  detail: CreditCardDetail,
): Promise<void> {
  if (detail.reportedStatement && !validCardStatement(detail.reportedStatement)) throw new Error("Check the statement amount and dates.");
  await putRow("creditCards", detail);
}

/** Dated evidence is never a balancing transaction. Later ledger edits make
 * the fingerprint stale instead of silently keeping a green verification. */
export async function checkStatementBalance(accountId: string, asOf: string, balance: number) {
  await refreshDatabase();
  const db = getSnapshot().data;
  const account = db?.accounts.find(a => a.id === accountId);
  if (!db || !account) throw new Error("Account is unavailable; refresh and try again.");
  const difference = balanceAt(account, db.transactions, asOf) - balance;
  const recordedAt = new Date().toISOString();
  await saveAccount({ ...account, reconciliation: { balance, asOf, source: "Imported bank statement", recordedAt,
    fingerprint: ledgerFingerprint(account, db.transactions, asOf), status: difference === 0 ? "verified" : "stale" },
    lastReconciledAt: difference === 0 ? recordedAt : account.lastReconciledAt });
  return difference;
}

export async function saveGoal(goal: Goal): Promise<void> {
  await putRow("goals", goal);
}

export async function deleteGoal(id: string): Promise<void> {
  const db = getSnapshot().data;
  // Detach contribution transactions rather than deleting them — the money
  // really left the account, so that history stays real even if the goal
  // it was earmarked for goes away.
  const orphaned = (db?.transactions ?? [])
    .filter((t) => t.goalId === id)
    .map((t) => ({ ...t, goalId: undefined, updatedAt: new Date().toISOString() }));
  await applyBatch({
    puts: orphaned.length ? { transactions: orphaned } : {},
    deletes: { goals: [id] },
  });
}

export async function saveInvestment(investment: Investment): Promise<void> {
  if (investment.currentValue !== undefined && (!Number.isSafeInteger(investment.currentValue) || investment.currentValue < 0)) throw new Error("Enter a valid non-negative investment value.");
  if (investment.valuedAt && (!Number.isFinite(new Date(investment.valuedAt).getTime()) || new Date(investment.valuedAt).getTime() > Date.now())) throw new Error("Valuation date cannot be invalid or in the future.");
  if (!Number.isSafeInteger(investment.monthlyContribution) || investment.monthlyContribution < 0 ||
      investment.cycleTargets != null && !validCycleTargets(investment.cycleTargets)) throw new Error("Enter valid investment targets.");
  await putRow("investments", investment);
}

export async function saveInvestmentCycleTarget(id: string, cycle: string, amount: Paise | null): Promise<void> {
  const investment = getSnapshot().data?.investments.find(i => i.id === id && i.isActive);
  if (!investment) throw new Error("Investment no longer exists. Reload and try again.");
  await saveInvestment(withCycleTarget(investment, cycle, amount));
}

export async function deleteInvestment(id: string): Promise<void> {
  await removeRow("investments", id);
}

export async function saveIncomeSource(source: IncomeSource): Promise<void> {
  await putRow("incomeSources", source);
}

export async function deleteIncomeSource(id: string): Promise<void> {
  await removeRow("incomeSources", id);
}

export async function saveRecurring(rule: RecurringTransaction): Promise<void> {
  await putRow("recurring", rule);
}

export async function deleteRecurring(id: string): Promise<void> {
  await removeRow("recurring", id);
}

export async function saveRule(rule: ClassificationRule): Promise<void> {
  await putRow("rules", rule.learningEvidence ? {...rule,confidence:0.95,learningEvidence:{...rule.learningEvidence,source:"manual-correction",support:rule.conditions ? rule.learningEvidence.support : 1}} : rule);
}

export async function applyHistoryEnrichment(changes: EnrichmentChange[], backup: (db: Database) => void): Promise<void> {
  const repo = getRepository();
  const fresh = await repo.load();
  if (!fresh) throw new Error("Load your transactions first.");
  for (const change of changes) validateEnrichmentChange(change, fresh.transactions.find(t => t.id === change.before.id));
  backup(fresh);
  await repo.commitEnrichment(changes);
  await refreshDatabase();
}

export async function deleteRule(id: string): Promise<void> {
  await removeRow("rules", id);
}

// ---------------------------------------------------------------------------
// Split-expense (IOU) tracking
// ---------------------------------------------------------------------------

export async function savePerson(person: Person): Promise<void> {
  await putRow("people", person);
}

export async function deletePerson(id: string): Promise<void> {
  await removeRow("people", id);
}

export interface SplitInput {
  personId: string;
  direction: Split["direction"];
  amount: Paise;
}

/**
 * Records the side-ledger for a shared expense.
 *
 * Call this right after `addTransaction` resolves. The transaction carries
 * the **full amount that left your account**, not your share: that is what
 * your bank actually shows, and recording only your share while also
 * tracking a receivable would count the same money twice — cash short by
 * their share, an asset for the same sum. Each `Split` row is one person's
 * portion, `OUTSTANDING` until they pay you back.
 */
export async function recordSplits(
  transactionId: string,
  splits: SplitInput[],
): Promise<void> {
  if (splits.length === 0) return;
  const now = new Date().toISOString();
  const rows: Split[] = splits.map((s) => ({
    id: createId("split"),
    transactionId,
    personId: s.personId,
    direction: s.direction,
    amount: s.amount,
    status: "OUTSTANDING",
    createdAt: now,
    updatedAt: now,
  }));
  await putRows("splits", rows);
}

/**
 * Squares away an IOU — and moves the money, because real money moves.
 *
 * Being repaid is not income: you are recovering your own money from an
 * expense already recorded in full. So it lands as an `isRefund` INCOME,
 * the same mechanism a merchant refund uses — cash rises, and `monthTotals`
 * nets it against `spent` rather than inflating what you earned. Inheriting
 * the original expense's category makes it net against the very bucket the
 * spending came from, so a ₹2,000 dinner split with one friend settles to
 * ₹1,000 of dining once they pay.
 *
 * Paying someone back (`I_OWE`) is the mirror image: an ordinary expense.
 *
 * The split flip and the transaction go in one batch, so the IOU and the
 * money can never disagree. Omitting `accountId` keeps the old
 * status-only behaviour, for settling something that never touched an
 * account you track.
 */
export async function settleSplit(
  id: string,
  options: { accountId?: string; date?: Date } = {},
): Promise<Transaction | undefined> {
  const db = getSnapshot().data;
  const split = db?.splits.find((s) => s.id === id);
  if (!split) return undefined;

  const settled: Split = {
    ...split,
    status: "SETTLED",
    settledDate: new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString(),
  };

  if (!options.accountId) {
    await putRow("splits", settled);
    return undefined;
  }

  const origin = db?.transactions.find((t) => t.id === split.transactionId);
  const person = db?.people.find((p) => p.id === split.personId);
  const owedToMe = split.direction === "OWED_TO_ME";

  const transaction = materialise({
    type: owedToMe ? "INCOME" : "EXPENSE",
    amount: split.amount,
    description: owedToMe
      ? `${person?.name ?? "Someone"} paid you back`
      : `Paid back ${person?.name ?? "someone"}`,
    date: options.date ?? new Date(),
    accountId: options.accountId,
    categoryId: origin?.categoryId,
    contexts: [],
    isRefund: owedToMe || undefined,
  });

  await applyBatch({
    puts: { splits: [settled], transactions: [transaction] },
  });
  return transaction;
}

export async function updateProfile(
  changes: Partial<UserProfile>,
): Promise<void> {
  const current = getSnapshot().data?.profile;
  if (!current) return;
  await saveProfile({ ...current, ...changes });
}

/** Materialises a recurring rule as an actual charge for the current period. */
export async function markRecurringPaid(
  rule: RecurringTransaction,
  date = new Date(),
  options: { allowSeparate?: boolean } = {},
): Promise<Transaction> {
  const fresh = await getRepository().load();
  if (!fresh) throw new Error('Load your transactions before recording a payment.');
  const currentRule = fresh.recurring.find(r => r.id === rule.id);
  if (!currentRule || currentRule.amount !== rule.amount || currentRule.accountId !== rule.accountId) {
    await refreshDatabase();
    throw new Error('The bill changed. Reopen it before recording a payment.');
  }
  if (!options.allowSeparate && subscriptionPaymentCandidates(currentRule, fresh.transactions, date).length) {
    await refreshDatabase();
    throw new Error('A matching charge is already recorded. Link that payment instead of adding it again.');
  }
  const transaction: Transaction = {
    id: createId("txn"),
    type: rule.type,
    amount: rule.amount,
    description: rule.description,
    date: indiaNow(date),
    merchant: rule.merchant,
    accountId: rule.accountId,
    categoryId: rule.type === "EXPENSE" ? rule.categoryId : undefined,
    contexts: derivedContexts(indiaNow(date)),
    recurringId: rule.id,
    source: "recurring",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await putRow("transactions", transaction);
  return transaction;
}

export async function linkSubscriptionPayment(transactionId: string, ruleId: string) {
  const payment = getSnapshot().data?.transactions.find(t => t.id === transactionId);
  if (!payment?.accountId) throw new Error('Choose a recorded payment with an account.');
  const repository = getRepository();
  if (!repository.linkSubscriptionPayment) throw new Error('Payment linking is unavailable. Reload the app.');
  await repository.linkSubscriptionPayment({ transactionId, ruleId, amount: payment.amount, accountId: payment.accountId, recurringId: payment.recurringId });
  await refreshDatabase();
}

/**
 * Moves real money into a goal's pot: a TRANSFER out of `fromAccountId`
 * (never spending — same "moved, not spent" treatment as a credit-card
 * payment), which also bumps the goal's `currentAmount`. Recorded as a
 * TRANSFER rather than an INVESTMENT so a goal sitting in a bank account
 * never pollutes `totals.invested`/the real investments list.
 */
export async function contributeToGoal(params: {
  goalId: string;
  amount: Paise;
  fromAccountId: string;
  date?: Date;
  description?: string;
}): Promise<Transaction> {
  const goal = getSnapshot().data?.goals.find((g) => g.id === params.goalId);
  const transaction = materialise({
    type: "TRANSFER",
    amount: params.amount,
    description: params.description ?? `${goal?.name ?? "Goal"} contribution`,
    date: params.date ?? new Date(),
    accountId: params.fromAccountId,
    goalId: params.goalId,
    contexts: [],
  });
  await applyBatch({
    puts: {
      transactions: [transaction],
      ...(goal
        ? {
            goals: [
              {
                ...goal,
                currentAmount: Math.max(0, goal.currentAmount + params.amount),
              },
            ],
          }
        : {}),
    },
  });
  return transaction;
}
