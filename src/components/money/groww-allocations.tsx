"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/primitives";
import { MoneyField, SelectField, TextField } from "@/components/ui/fields";
import { refreshDatabase } from "@/lib/data/store";
import { formatMoneyPrecise, parseAmountInput } from "@/lib/domain/money";
import { indiaNow, transactionOccurredBy } from "@/lib/domain/transaction-time";
import { useFinance } from "@/lib/hooks/use-finance";
import { maskFigure, useBalancesHidden } from "@/lib/hooks/use-privacy";
import type { GrowwAllocation } from "@/lib/gmail/investment-notices";
import { mutualFundBank } from "@/lib/domain/investment-funding";

const endpoint = "/api/gmail/investment-allocations";

export function GrowwAllocations() {
  const [orders, setOrders] = useState<GrowwAllocation[]>([]);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (response.status === 401) return { allocations: [] };
        if (!response.ok) throw new Error("Could not load Groww confirmations.");
        return await response.json() as { allocations: GrowwAllocation[] };
      })
      .then(result => { if (!controller.signal.aborted) setOrders(result.allocations); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load Groww confirmations."); });
    return () => controller.abort();
  }, [attempt]);

  if (!orders.length && !error) return null;
  return <section aria-label="Groww confirmations" className="space-y-3 rounded-xl border border-line p-3.5">
    <h3 className="text-sm font-medium">Groww confirmations</h3>
    {error && <p role="alert" className="text-sm text-danger">{error}{" "}<button type="button" className="underline" onClick={() => retry(n => n + 1)}>Retry</button></p>}
    {orders.map(order => <AllocationOrder key={order.message_id} order={order} expanded={selected === order.message_id}
      onToggle={() => setSelected(selected === order.message_id ? null : order.message_id)}
      onSaved={transactionId => {
        setOrders(current => current.map(item => item.message_id === order.message_id ? { ...item, transaction_id: transactionId } : item));
        setSelected(null);
        retry(n => n + 1);
      }} />)}
  </section>;
}

function AllocationOrder({ order, expanded, onToggle, onSaved }: {
  order: GrowwAllocation; expanded: boolean; onToggle: () => void; onSaved: (id: string) => void;
}) {
  const { db } = useFinance();
  const hidden = useBalancesHidden();
  const format = (amount: number) => hidden ? maskFigure(formatMoneyPrecise(amount)) : formatMoneyPrecise(amount);
  const { candidate, transaction_id } = order;
  const payment = db?.transactions.find(row => row.id === transaction_id && row.type === "INVESTMENT");
  const fundingIds = order.investment_funding_ids ?? [];
  const grouped = fundingIds.length > 0;
  const verifiedGroup = grouped && fundingIds.every(id => db?.transactions.some(row => row.id === id && row.type === "INVESTMENT"));
  return <div className="space-y-2 border-t border-line pt-3">
    <p className="text-sm font-medium">{candidate.scheme}</p>
    <p className="text-xs text-ink-secondary">{format(candidate.netAmount)} allocated{candidate.units && ` · ${hidden ? maskFigure(candidate.units) : candidate.units} units`}</p>
    <p className="text-xs text-ink-tertiary">
      {payment ? `Bank debit recorded · ${format(payment.amount)} · ${payment.date.slice(0, 10)}`
        : verifiedGroup ? "Bank debits verified together" : transaction_id || grouped ? "Linked payment needs review" : "Bank debit pending"}
    </p>
    {!transaction_id && !grouped && <Button size="sm" variant="quiet" aria-expanded={expanded} onClick={onToggle}>{expanded ? "Close" : "Record or link bank debit"}</Button>}
    {expanded && !transaction_id && !grouped && <DebitForm order={order} onSaved={onSaved} />}
  </div>;
}

function DebitForm({ order, onSaved }: { order: GrowwAllocation; onSaved: (id: string) => void }) {
  const { db } = useFinance();
  const accounts = db?.accounts.filter(account => account.type === "BANK") ?? [];
  const holdings = db?.investments.filter(holding => holding.kind === "MUTUAL_FUND") ?? [];
  const activeBanks = accounts.filter(account => account.isActive);
  const activeFunds = holdings.filter(holding => holding.isActive);
  const payments = (db?.transactions ?? []).filter(row => row.type === "INVESTMENT"
    && !row.isRefund && !row.reversesTransactionId && transactionOccurredBy(row, new Date())
    && row.amount >= order.candidate.netAmount && accounts.some(account => account.id === row.accountId)
    && (!row.investmentId || holdings.some(holding => holding.id === row.investmentId)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const [mode, setMode] = useState<"link" | "record">(payments.length ? "link" : "record");
  const [transactionId, setTransaction] = useState("");
  const [accountId, setAccount] = useState(() => mutualFundBank(db?.profile, accounts)?.id
    ?? (activeBanks.length === 1 ? activeBanks[0]!.id : ""));
  const [investmentId, setInvestment] = useState(activeFunds.length === 1 ? activeFunds[0]!.id : "");
  const [date, setDate] = useState("");
  const [input, setInput] = useState("");
  const [reference, setReference] = useState("");
  const [confirmed, confirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = parseAmountInput(input);
  const ready = mode === "link" ? Boolean(transactionId) : Boolean(accountId && investmentId && date && amount
    && amount >= order.candidate.netAmount && /^[A-Z0-9]{8,64}$/i.test(reference.trim()) && confirmed);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const details = mode === "link" ? { transactionId } : { accountId, investmentId, date, amount, reference, confirmed };
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, messageId: order.message_id, ...details }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the bank debit.");
      await refreshDatabase();
      onSaved(result.transactionId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the bank debit.");
    } finally { setBusy(false); }
  }

  return <form className="space-y-3 rounded-lg bg-surface-sunken p-3" onSubmit={event => void submit(event)}>
    <SelectField label="Bank debit" value={mode} disabled={busy} onChange={event => setMode(event.target.value === "link" ? "link" : "record")}>
      <option value="link">Link an existing debit</option>
      <option value="record">Record a verified debit</option>
    </SelectField>
    {mode === "link" ? <>
      <SelectField label="Saved investment debit" value={transactionId} disabled={busy || !payments.length} onChange={event => setTransaction(event.target.value)}>
        <option value="">{payments.length ? "Choose the matching payment" : "No eligible saved debit"}</option>
        {payments.map(row => {
          const bankReference = row.notes?.match(/\breference[: ]+([A-Z0-9]{8,64})/i)?.[1];
          return <option key={row.id} value={row.id}>
            {row.date.slice(0, 10)} · {formatMoneyPrecise(row.amount)} · {accounts.find(account => account.id === row.accountId)?.name} · {row.description}
            {bankReference ? ` · ref …${bankReference.slice(-6)}` : ""}
          </option>;
        })}
      </SelectField>
    </> : <>
      <p className="text-xs text-ink-secondary">Use the amount and posting date shown by your bank.</p>
      <SelectField label="Bank account" value={accountId} disabled={busy} onChange={event => setAccount(event.target.value)}>
        <option value="">Choose account</option>
        {activeBanks.map(account => <option value={account.id} key={account.id}>{account.name}</option>)}
      </SelectField>
      <SelectField label="Mutual fund holding" value={investmentId} disabled={busy} onChange={event => setInvestment(event.target.value)}>
        <option value="">Choose holding</option>
        {activeFunds.map(holding => <option value={holding.id} key={holding.id}>{holding.name}</option>)}
      </SelectField>
      <MoneyField label="Amount debited" value={input} disabled={busy} onChange={event => setInput(event.target.value)} />
      <TextField type="date" label="Bank posting date" max={indiaNow().slice(0, 10)} value={date} disabled={busy} onChange={event => setDate(event.target.value)} />
      <TextField label="Bank reference" value={reference} maxLength={64} disabled={busy} onChange={event => setReference(event.target.value)} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy}
        onChange={event => confirm(event.target.checked)} />I verified these details against the posted bank debit.</label>
    </>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button size="sm" type="submit" disabled={!ready || busy}>{mode === "link" ? "Link bank debit" : "Save as Invested"}</Button>
  </form>;
}
