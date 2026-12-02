# Financial score v2

Insights Overview leads with the financial score. It is an app-defined ledger
indicator, not a credit score, and v1/v2 scores are not directly comparable.

The formula uses retained received income (40%), a liquid cash buffer after all
recorded card balances and confirmed held money (35%), and overdue card payments
(25%). Retaining 30% of income and a three-month cash buffer each reach full marks.
Card-payment marks decline by 1.5 points per 1% of average monthly income overdue.
These are explicit product benchmarks, not a statistical prediction.

Unavailable factors have zero weight; measured factors are reweighted. A number
requires both recorded income/spending and a usable cash buffer denominator.
An empty ledger, salary alone, or expected pay cannot manufacture a good score.
Cards with missing/conflicting statement evidence are excluded, not marked paid.
A statement is overdue only after its due date in India. Outstanding statements
from before the latest billing rollover remain considered; overlapping unpaid
balances are not summed. Deactivating a card with remaining debt does not remove
it from the calculation. Payment evidence looks back six statement cycles.

Up to three closed cycles supply the baseline. A partially imported first cycle
is excluded. Zero-income cycles with spending remain in the aggregate. With no
closed history, an explicitly provisional estimate can start after seven days of
the current cycle. Missing/recently unverified cash checkpoints and unknown
accounts also keep the indicator provisional. Even the recorded-history state
does not assert complete statement or Gmail coverage.

Income and spending use personal reporting, including existing salary attribution
and confirmed funding/pass-through links. Actual account balances and card billing
use the original ledger. Transfers, principal withdrawals and card repayments do
not become consumption or earnings. Investments count as retained money once.
Historical views stop at that cycle's end; later activity cannot improve them.
Date-only entries are treated as India wall dates, regardless of server timezone.
Historical account configuration remains the current saved configuration: the app
does not reconstruct changes to accounts or billing settings it never recorded.

Budgets, goals, daily consistency and unsnapshotted net-worth changes no longer
contribute points. Investment valuations and retirement assets are not assumed
to be immediately accessible cash. AI receives only measured score factors and
no score target when evidence is insufficient. Numeric scoring remains local.

The score card displays its factors and evidence status, with calculation and
coverage expandable. Its dial respects reduced-motion preferences. Transaction
rows now open read-only details before Edit, including the original bank amount,
personal amount where different, time provenance, refund and receipt evidence.
Receipt fetch failures are visible and retryable. Viewing or cancelling an edit
never writes to the ledger.
