import {projectMoneyLinks} from "./money-links";
import { investmentTarget } from "@/lib/domain/investment-targets";
import type {MoneyLink} from "@/lib/domain/types";
import {salaryTimingAdjustments} from './salary-cycle';
import {resolveRecurringPayments} from './recurring-payments';
import { transactionOccurredBy,indiaNow } from "@/lib/domain/transaction-time";
import {
  startOfMonth,
  type CycleCalendar,
  daysBetween,
  endOfMonth,
  monthKey,
  toDateInputValue,
  remainingDaysInMonth,
  type MonthKey,
} from "@/lib/domain/dates";
import type {
  Account,
  Goal,
  IncomeSource,
  Investment,
  Paise,
  RecurringTransaction,
  Transaction,
} from "@/lib/domain/types";
import {
  accountBalance,
  creditCardCreditBalance,
  creditCardOutstanding,
  liquidBalance,
  monthTotals,
  monthTransactions,
  spendingVelocity,
  total,
} from "./analytics";

/**
 * The safe-to-spend engine (spec §7, §33).
 *
 * This is the single most important number in the product, so it is computed
 * in exactly one place and it explains itself. Every line the user sees in
 * the "how is this calculated?" panel comes from the `breakdown` array below
 * — there is no second, prettier version of this maths in the UI.
 *
 * Two different questions live here, and conflating them is what this module
 * exists to prevent:
 *
 * `safeAmount` — *cash position*. What is actually yours to spend right now:
 * money sitting in bank/cash accounts, minus every rupee already promised to
 * a credit card, minus commitments still to come this cycle. Grounded in
 * real balances, so it can never claim you can spend money you don't have.
 *
 * `monthlySurplus` — *change over the cycle*. Income received within the dates, after the salary-attribution timing bridge, minus what was
 * spent and invested. Crucially this is a delta, not a balance: it equals
 * the operating change in `position` (cash plus card credits minus card debt),
 * including explicitly linked investment redemptions. This is not a wealth
 * change: selling an asset moves existing wealth into cash, while paying a
 * card reduces cash and debt together.
 * `positionAtCycleStart`/`positionNow` are surfaced alongside it so the UI can
 * compare the ledger's actual position change rather than present a delta as
 * money. Strictly retrospective: no expected-but-unreceived income, no
 * not-yet-paid commitments, or the identity breaks and the figure stops being
 * checkable against real accounts.
 *
 * Credit cards are the subtle part, and the cash formulation handles them
 * without any double-counting: charging a card raises `cardOutstanding` and
 * so lowers `safeAmount` exactly once, on the day of the purchase. Paying the
 * card lowers cash and `cardOutstanding` by the same amount, leaving
 * `safeAmount` untouched — because that money stopped being yours when you
 * spent it, not when the payment cleared.
 */

export type BreakdownDirection = "add" | "subtract";

export interface BreakdownLine {
  id: string;
  label: string;
  amount: Paise;
  direction: BreakdownDirection;
  /** Plain-language reason, shown under the label. */
  hint: string;
}

export interface SafeToSpendResult {
  /**
   * Uncommitted cash: what's in your accounts, less card debt and what's
   * already promised this cycle. The headline figure.
   */
  safeAmount: Paise;
  /**
   * How much better (or worse) off this cycle left you: income received,
   * less what was spent and invested. A *change*, not a balance — it equals
   * `positionNow − positionAtCycleStart` when all cash/card movements are
   * covered. Adjustments, excluded accounts and missing history require
   * reconciliation. Never render this operating delta as "safe to spend".
   */
  monthlySurplus: Paise;
  /** Cash − card debt at the moment this cycle began. */
  positionAtCycleStart: Paise;
  /** Cash − card debt right now. `monthlySurplus` is the difference. */
  positionNow: Paise;
  /** Nonzero when operating flows do not explain the recorded cash/card change. */
  positionDifference: Paise;
  /** Reduction in outstanding card debt during the selected cycle, independent of surplus. */
  cardDebtCleared: Paise;
  /** `safeAmount` spread over the days that remain, including today. */
  dailyAllowance: Paise;
  remainingDays: number;

  incomeBasis: Paise;
  spentSoFar: Paise;
  investedSoFar: Paise;
  committed: Paise;

  /** Where the month lands if spending continues at the current pace. */
  projectedMonthEndSpend: Paise;
  /** Positive: money left over at month end. Negative: heading for a shortfall. */
  projectedSurplus: Paise;

  /** True when there is genuinely nothing discretionary left. */
  isOverspent: boolean;

  /** Cash view, kept separate from the budget view (spec §7). */
  bankBalance: Paise;
  cashAccountBalances: Array<{ account: Account; balance: Paise }>;
  cardOutstanding: Paise;
  /** bankBalance − cardOutstanding: money that is really yours. */
  unencumberedCash: Paise;

  /** The receipt behind `safeAmount`. */
  breakdown: BreakdownLine[];
  /** The receipt behind `monthlySurplus`. */
  monthlySurplusBreakdown: BreakdownLine[];
}

export interface SafeToSpendInput {
  moneyLinks?: MoneyLink[];
  transactions: Transaction[];
  accounts: Account[];
  incomeSources: IncomeSource[];
  investments: Investment[];
  recurring: RecurringTransaction[];
  goals: Goal[];
  month: MonthKey;
  now: Date;
  cycleStartDay: CycleCalendar;
}

/** Net expected pay: gross minus the deductions that never reach the bank. */
export function expectedMonthlyIncome(sources: IncomeSource[]): Paise {
  return sources
    .filter((s) => s.isActive && s.recurring)
    .reduce((acc, s) => acc + Math.max(0, s.amount - s.deductions), 0);
}

/**
 * Recurring charges still to come this cycle — one entry per *occurrence*,
 * not per rule, because a weekly bill is due four or five times a cycle and
 * reserving it once would understate what's committed.
 *
 * Each posted payment clears only its own occurrence. Explicit saved links
 * and unique subscription matches share the same resolution as Money and
 * the payment calendar; ambiguous matches remain reserved for review.
 */
export function upcomingRecurring(
  recurring: RecurringTransaction[],
  transactions: Transaction[],
  month: MonthKey,
  now: Date,
  cycleStartDay: CycleCalendar = 1,
): { rule: RecurringTransaction; dueDate: Date; amount: Paise }[] {
  const cycleStart = startOfMonth(month, cycleStartDay);
  const cycleEnd = endOfMonth(month, cycleStartDay);
  const isCurrentCycle = monthKey(indiaNow(now), cycleStartDay) === month;
  // Viewing the live cycle: anything before "now" already passed without
  // being charged. Viewing a past/future cycle: nothing is filtered out —
  // every rule "still due" inside that cycle window counts.
  const cutoff = isCurrentCycle ? new Date(indiaNow(now)) : cycleStart;

  return resolveRecurringPayments(recurring,transactions,cycleStart,cycleEnd,now)
    .filter(slot=>!slot.transaction&&daysBetween(cutoff,slot.dueDate)>=0)
    .map(({rule,dueDate})=>({rule,dueDate,amount:rule.amount}));
}

/** Planned investment contributions not yet made this month. */
export function remainingPlannedInvestments(
  investments: Investment[],
  transactions: Transaction[],
  month: MonthKey,
  cycleStartDay: CycleCalendar = 1,
): Paise {
  const monthly = monthTransactions(transactions, month, cycleStartDay).filter(
    (t) => t.type === "INVESTMENT",
  );
  let remaining = 0;
  for (const investment of investments) {
    if (!investment.isActive) continue;
    const contributed = total(
      monthly.filter((t) => t.investmentId === investment.id),
    );
    remaining += Math.max(0, investmentTarget(investment, month) - contributed);
  }
  return remaining;
}

/**
 * Goal money earmarked out of this month's income and not yet set aside —
 * the monthly commitment minus whatever's already been contributed this
 * cycle, same "held back until it's actually moved" treatment as
 * `remainingPlannedInvestments`.
 */
export function goalAllocations(
  goals: Goal[],
  transactions: Transaction[],
  month: MonthKey,
  cycleStartDay: CycleCalendar = 1,
): Paise {
  const monthly = monthTransactions(transactions, month, cycleStartDay).filter(
    (t) => t.type === "TRANSFER" && t.goalId,
  );
  return goals.reduce((acc, g) => {
    if (g.currentAmount >= g.targetAmount) return acc; // already funded
    const contributed = total(monthly.filter((t) => t.goalId === g.id));
    return acc + Math.max(0, g.monthlyContribution - contributed);
  }, 0);
}

/** Total owed across active cards, for a given slice of history. */
function cardDebtOf(accounts: Account[], transactions: Transaction[]): Paise {
  return accounts
    .filter((a) => a.isActive && a.type === "CREDIT_CARD")
    .reduce((acc, c) => acc + creditCardOutstanding(transactions, c.id), 0);
}

/**
 * Cash minus card debt — "what's actually yours" — for a given slice of
 * history. Card credit counts *in your favour* rather than being clamped
 * away by `creditCardOutstanding`; without that, an overpaid card silently
 * drops out of the figure and the surplus identity fails to balance.
 */
function netPosition(accounts: Account[], transactions: Transaction[]): Paise {
  return accounts
    .filter((a) => a.isActive && a.type === "CREDIT_CARD")
    .reduce(
      (acc, c) =>
        acc +
        creditCardCreditBalance(transactions, c.id) -
        creditCardOutstanding(transactions, c.id),
      liquidBalance(accounts, transactions),
    );
}

export function calculateSafeToSpend(
  input: SafeToSpendInput,
): SafeToSpendResult {
  const { accounts, month, now, cycleStartDay } = input;
  const transactions = input.transactions.filter(t => transactionOccurredBy(t, now));

  const projection=projectMoneyLinks({transactions:input.transactions,moneyLinks:input.moneyLinks},now);
  const personalTransactions=projection.transactions.filter(t=>transactionOccurredBy(t,now));
  const heldNow=projection.held;
  const start = toDateInputValue(startOfMonth(month, cycleStartDay));
  const end = toDateInputValue(endOfMonth(month, cycleStartDay));
  const heldBefore=projectMoneyLinks({transactions:input.transactions,moneyLinks:input.moneyLinks},new Date(new Date(start+"T00:00:00+05:30").getTime()-1)).held;
  const periodEnd = new Date(end + "T23:59:59.999+05:30");
  const heldAtEnd = periodEnd < now
    ? projectMoneyLinks({transactions:input.transactions,moneyLinks:input.moneyLinks},periodEnd).held
    : heldNow;
  const rawTotals=monthTotals(transactions,month,cycleStartDay);
  const totals = monthTotals(personalTransactions, month, cycleStartDay);

  // --- Income basis -------------------------------------------------------
  // Plan against expected salary even before it lands, but if actual income
  // is higher (a bonus arrived) use the real figure.
  const expected = expectedMonthlyIncome(input.incomeSources);
  const incomeBasis = Math.max(expected, totals.income);

  // --- Cash position ------------------------------------------------------
  const cashAccountBalances = accounts
    .filter(account => account.isActive && (account.type === "BANK" || account.type === "CASH"))
    .map(account => ({ account, balance: accountBalance(account, transactions) }));
  const bankBalance = cashAccountBalances.reduce((sum, row) => sum + row.balance, 0);
  const cards = accounts.filter((a) => a.type === "CREDIT_CARD" && a.isActive);
  const cardOutstanding = cards.reduce(
    (acc, card) => acc + creditCardOutstanding(transactions, card.id),
    0,
  );
  // Expected salary remains a planning basis, not available cash.
  // --- Other commitments --------------------------------------------------
  const upcoming = upcomingRecurring(input.recurring, transactions, month, now, cycleStartDay);
  const upcomingTotal = upcoming.reduce((acc, u) => acc + u.amount, 0);
  const plannedInvestmentsLeft = remainingPlannedInvestments(
    input.investments,
    transactions,
    month,
    cycleStartDay,
  );
  const goalMoney = goalAllocations(input.goals, transactions, month, cycleStartDay);

  // --- The calculation ----------------------------------------------------
  // Cash you hold, less what's already promised. Card debt is subtracted in
  // full rather than netted against this cycle's card spending: every rupee
  // owed has to be paid out of this same cash, whenever it was charged.
  const safeAmount =
    bankBalance -
    cardOutstanding -
    upcomingTotal -
    plannedInvestmentsLeft -
    goalMoney -
    heldNow;

  // Strictly what happened inside this cycle — actual income, not the
  // expected-or-actual basis, and nothing forward-looking. Linked redemptions
  // reduce net invested. Compare this operating delta with the position
  // endpoints; adjustments or incomplete account coverage can differ.
  const salaryTiming=salaryTimingAdjustments(transactions,month,cycleStartDay);
  const linkTimingAdjustment=(rawTotals.income-rawTotals.spent)-(totals.income-totals.spent)-(heldAtEnd-heldBefore);
  const monthlySurplus = totals.income - salaryTiming.difference - totals.invested - totals.spent + linkTimingAdjustment;

  const priorTransactions = transactions.filter(t => t.date.slice(0,10) < start);
  const positionAtCycleStart = netPosition(accounts, priorTransactions)-heldBefore;
  const positionRows = transactions.filter(t => t.date.slice(0,10) <= end);
  const positionNow = netPosition(accounts, positionRows)-heldAtEnd;
  const cardDebtCleared = Math.max(
    0,
    cardDebtOf(accounts, priorTransactions) - cardDebtOf(accounts, positionRows),
  );

  const remainingDays = remainingDaysInMonth(now, month, cycleStartDay);
  const dailyAllowance =
    safeAmount > 0 && remainingDays > 0 ? Math.floor(safeAmount / remainingDays) : 0;

  const velocity = spendingVelocity(personalTransactions, month, now, cycleStartDay);
  const projectedRemainingSpend = Math.max(0, velocity.perDay) * Math.max(0, remainingDays - 1);
  const projectedSurplus = safeAmount - projectedRemainingSpend;

  // Ordered so the first two lines read as the sentence the number is:
  // cash in bank, less what's owed on cards, equals what's actually yours.
  const breakdown: BreakdownLine[] = [
    {
      id: "cash",
      label: "Cash in bank",
      amount: bankBalance,
      direction: "add",
      hint: "Across your bank and cash accounts right now",
    },
    {
      id: "card-outstanding",
      label: "Already owed on cards",
      amount: cardOutstanding,
      direction: "subtract",
      hint: "You've spent this money — it just hasn't left your account yet",
    },
  ];

  if(heldNow>0)breakdown.push({id:"money-held",label:"Linked money held aside",amount:heldNow,direction:"subtract",hint:"Money held for someone else or reserved purchase funding; not available for personal spending"});

  if (upcomingTotal > 0) {
    breakdown.push({
      id: "upcoming",
      label: "Bills still to come",
      amount: upcomingTotal,
      direction: "subtract",
      hint: `${upcoming.length} recurring ${upcoming.length === 1 ? "charge" : "charges"} due before this cycle ends`,
    });
  }

  if (plannedInvestmentsLeft > 0) {
    breakdown.push({
      id: "planned-investments",
      label: "Investments still due",
      amount: plannedInvestmentsLeft,
      direction: "subtract",
      hint: "Held back so your monthly contributions stay on track",
    });
  }

  if (goalMoney > 0) {
    breakdown.push({
      id: "goals",
      label: "Set aside for goals",
      amount: goalMoney,
      direction: "subtract",
      hint: "Your monthly goal contributions",
    });
  }

  // Separate contributions and principal returned, mirroring `monthlySurplus`
  // term for term so the arithmetic on screen is the arithmetic in code.
  const monthlySurplusBreakdown: BreakdownLine[] = [
    ...(linkTimingAdjustment!==0?[{id:"link-timing",label:"Linked-money timing adjustment",amount:Math.abs(linkTimingAdjustment),direction:(linkTimingAdjustment>0?"add":"subtract") as "add"|"subtract",hint:"Purchase attribution and money received or forwarded can belong to different cycles"}]:[]),
    {
      id: "income",
      label: "Income this month",
      amount: totals.income,
      direction: "add",
      hint: typeof cycleStartDay === "number" ? "Income assigned to this cycle, including salary received early" : "Income received in this pay cycle",
    },
    ...(salaryTiming.receivedBefore>0?[{
      id:'salary-before-cycle',label:'Salary received before this cycle',amount:salaryTiming.receivedBefore,direction:'subtract' as const,
      hint:'Included in cycle income, but already in your opening cash; not received twice',
    }]:[]),
    ...(salaryTiming.assignedNext>0?[{
      id:'salary-next-cycle',label:'Next cycle’s salary received early',amount:salaryTiming.assignedNext,direction:'add' as const,
      hint:'Cash received during these dates; income belongs to the next salary cycle',
    }]:[]),
    {
      id: "invested",
      label: "Investment contributions",
      amount: totals.investmentContributions,
      direction: "subtract",
      hint: "Actual money invested during this cycle, before withdrawals",
    },
    ...(totals.investmentWithdrawals > 0 ? [{
      id: "investment-withdrawals",
      label: "Investment principal returned",
      amount: totals.investmentWithdrawals,
      direction: "add" as const,
      hint: "Explicitly linked withdrawals, including FD principal; not income",
    }] : []),
    {
      id: "spent",
      label: totals.spent < 0 ? "Net refunds received" : "Spent after refunds",
      amount: Math.abs(totals.spent),
      direction: totals.spent < 0 ? "add" : "subtract",
      hint: `${totals.expenseCount} ${totals.expenseCount === 1 ? "expense" : "expenses"} this month, across every payment method`,
    },
  ];

  return {
    safeAmount,
    monthlySurplus,
    positionAtCycleStart,
    positionNow,
    positionDifference: monthlySurplus - (positionNow - positionAtCycleStart),
    cardDebtCleared,
    dailyAllowance,
    remainingDays,
    incomeBasis,
    spentSoFar: totals.spent,
    investedSoFar: totals.invested,
    committed: cardOutstanding,
    projectedMonthEndSpend: totals.spent + projectedRemainingSpend,
    projectedSurplus,
    isOverspent: safeAmount <= 0,
    bankBalance,
    cashAccountBalances,
    cardOutstanding,
    unencumberedCash: bankBalance - cardOutstanding - heldNow,
    breakdown,
    monthlySurplusBreakdown,
  };
}
