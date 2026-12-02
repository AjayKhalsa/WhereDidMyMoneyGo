# Recorded wealth and score coverage

Insights keeps the v2 cash-flow score, and adds Wealth and Coverage views beside it. Money shows the same live wealth breakdown. Switching the spending cycle does not pretend to recreate historical market values.

- Net worth = active bank/cash + active investment valuations + card credits + net receivables − all card debt − net people payables − held money. Inactive cards with a balance still count.
- Allocation separates cash, market-linked holdings, fixed deposits, retirement (EPF/PPF/NPS), other holdings and card credits/receivables. Only positive assets form the composition bar; negative balances remain in totals.
- Cash after deductions excludes investments. FD withdrawal terms, fund settlement times and retirement restrictions are not assumed to make these assets emergency cash.
- Coverage reports account checkpoints and investment valuations within 45 days, contribution-only holdings, stale values, unlinked investment payments and EPF presence. Freshness is not verification; unknown coverage is not a behavioural penalty.
- EPF is an explicit investment type. A statement valuation can be recorded without generating salary or a bank debit. EPF guidance excludes EPS pension contributions and avoids duplicating payroll deductions against take-home salary.
- A value can be dated to a past statement's closing balance or updated today. Same-day date-only contributions are assumed included; verified times use IST when comparing against valuation instants. Later contributions and linked principal withdrawals adjust the value once. Renaming alone preserves the old valuation stamp.
- The investment editor no longer advertises gains from incomplete historical contribution records. No return percentage, net-worth trend, loan assessment or insurance score is fabricated. A valuation history and complete cost basis remain prerequisites for return and wealth-growth analytics.

## Database

`20261202221221_add_epf_investment_kind.sql` widens the investment kind constraint after validating the replacement. It changes no existing rows, permissions or RPC signatures. The atomic sync functions already accept `kind`; import/reconciliation validation now accepts EPF too.

Validation: PGlite migration rehearsal preserves existing holdings, accepts EPF and rejects invalid kinds. Engine regressions cover held funds, inactive card debt, valuation freshness, future activity, unlinked contributions and IST valuation boundaries. Browser checks cover EPF save/reload, score views and widths 320–1280px.
