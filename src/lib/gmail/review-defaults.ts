import { isInvestmentDebit, type Alert } from "./alerts";

/** Repayment confirmations are transfers; neither the whole bill nor income. */
export function reviewDefaults(alert?: Alert) {
  if (alert && isInvestmentDebit(alert)) return { kind: "INVESTMENT", accountId: alert.accountId ?? "", toAccountId: "" };
  if (alert?.creditKind === "repayment") return { kind: "TRANSFER", accountId: "", toAccountId: alert.accountId ?? "" };
  if (alert?.direction === 'credit' && alert.creditKind === 'refund') return {kind:'REFUND',accountId:alert.accountId??'',toAccountId:''};
  if (alert?.direction === 'credit' && alert.incomeKind === 'salary') return {kind:'INCOME',accountId:alert.accountId??'',toAccountId:''};
  const likelyCardPayment = alert?.direction === "debit" && alert.special && /\bcred\b|dreamplug|billpay|card payment/i.test(alert.merchant);
  return { kind: likelyCardPayment ? "TRANSFER" : alert?.direction === "credit" ? "" : "EXPENSE", accountId: alert?.accountId ?? "", toAccountId: "" };
}

/** Prefer an available suggestion, with Other as a usable uncategorised debit. */
export function defaultReviewCategory(categories: { id: string }[], ...suggestions: (string | undefined)[]): string {
  return [...suggestions, "other"].find(id => id !== "adjustment" && categories.some(category => category.id === id)) ?? "";
}

export function paymentReviewBlocker({ accountId, kind, categoryId, toAccountId, investmentId, refundNeedsConfirmation }: {
  accountId: string; kind: string; categoryId: string; toAccountId: string; investmentId: string; refundNeedsConfirmation: boolean;
}): string {
  if (!kind) return "Choose the transaction type.";
  if (!accountId) return kind === "TRANSFER" ? "Choose the account the payment came from." : "Choose the account charged or credited.";
  if (kind === "TRANSFER" && (!toAccountId || accountId === toAccountId)) return "Choose a different destination account.";
  if (kind === "INVESTMENT" && !investmentId) return "Choose the investment holding.";
  if ((kind === "EXPENSE" || kind === "REFUND") && !categoryId) return "Choose a category.";
  if (refundNeedsConfirmation) return "Confirm the refund has posted.";
  return "";
}
