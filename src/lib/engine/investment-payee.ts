/** Explicit mutual fund payment payees. A broker name alone is ambiguous. */
export function isMutualFundPayee(payee: string): boolean {
  return /^(?:mutual funds? iccl|groww mutual funds?|bse star mf|mf utilities india|nse nmf(?: ii)?)$/i
    .test(payee.trim().replace(/\s+/g, " "));
}

/** Match the ICICI Groww ACH narration, including a PDF-wrapped transaction ID.
 * The middle ICIC token is shared by the mandate and identifies neither debit.
 */
export function growwAchReference(narration: string): string | undefined {
  const match = /(?:^|\s)ACH[/-]Groww Pay Services\s+P\/ICIC[A-Z0-9]+\/([A-Z0-9]{8,48})(?:\s+([A-Z]\d{10,15}))?\s*$/i.exec(narration.trim());
  return match ? (match[1]! + (match[2] ?? "")).toUpperCase() : undefined;
}
