/** Explicit mutual fund payment payees. A broker name alone is ambiguous. */
export function isMutualFundPayee(payee: string): boolean {
  return /^(?:mutual funds? iccl|groww mutual funds?|bse star mf|mf utilities india|nse nmf(?: ii)?)$/i
    .test(payee.trim().replace(/\s+/g, " "));
}
