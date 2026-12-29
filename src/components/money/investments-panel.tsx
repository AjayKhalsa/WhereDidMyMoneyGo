"use client";

import { valuationStamp } from "@/lib/engine/wealth";
import { indiaNow } from "@/lib/domain/transaction-time";
import { useState } from "react";
import { useAddSheet } from "@/components/add/add-sheet-provider";
import { monthTransactions } from "@/lib/engine/analytics";
import { Plus } from "lucide-react";
import { daysBetween, monthKey, toDateInputValue } from "@/lib/domain/dates";
import { cycleInvestmentTotal, hasCycleTarget, investmentTarget } from "@/lib/domain/investment-targets";
import { transactionOccurredBy } from "@/lib/domain/transaction-time";
import { useMoneyText } from "@/lib/hooks/use-privacy";
import { parseAmountInput } from "@/lib/domain/money";
import type { Investment, InvestmentKind } from "@/lib/domain/types";
import { mutualFundBank } from "@/lib/domain/investment-funding";
import {
  investmentContributions,
  portfolioValue,
  valueInvestments,
} from "@/lib/engine/analytics";
import {
  addInvestmentContribution,
  deleteInvestment,
  saveInvestment,
  updateProfile,
} from "@/lib/data/actions";
import { InvestmentTargetSheet } from "./investment-target-sheet";
import { useFinance } from "@/lib/hooks/use-finance";
import { Amount } from "@/components/ui/amount";
import { ProgressTrack } from "@/components/ui/charts";
import { MoneyField, SelectField, TextField } from "@/components/ui/fields";
import { Button, Chip } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { AccountPicker } from "@/components/pickers/pickers";
import { createId } from "@/lib/utils";
import { MoneyRow } from "./disclosure-panel";
import { GrowwAllocations } from "./groww-allocations";

/** Recorded contributions and dated values. Returns require a complete cost basis,
 * which older imported holdings do not necessarily have. */

const KINDS: { value: InvestmentKind; label: string }[] = [
  { value: "MUTUAL_FUND", label: "Mutual fund" },
  { value: "EPF", label: "EPF / Employee PF" },
  { value: "PPF", label: "PPF" },
  { value: "FD", label: "Fixed deposit" },
  { value: "STOCKS", label: "Stocks" },
  { value: "NPS", label: "NPS" },
  { value: "GOLD", label: "Gold" },
  { value: "OTHER", label: "Other" },
];

export function InvestmentsPanel() {
  const money = useMoneyText();
  const { db, month, cycleStartDay, totals, now } = useFinance();
  const { open: editTransaction } = useAddSheet();
  const [editing, setEditing] = useState<Investment | null>(null);
  const [creating, setCreating] = useState(false);
  const [contributing, setContributing] = useState<Investment | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);

  const breakdown = investmentContributions(
    db?.investments ?? [],
    (db?.transactions ?? []).filter(t => transactionOccurredBy(t, now)),
    month,
    cycleStartDay,
  );
  const valuations = valueInvestments(
    db?.investments ?? [],
    db?.transactions ?? [],
    now,
  );
  const portfolio = portfolioValue(
    db?.investments ?? [],
    db?.transactions ?? [],
    now,
  );
  const totalContributed = valuations
    .filter((v) => v.investment.isActive)
    .reduce((acc, v) => acc + v.contributed, 0);

  const unlinked = monthTransactions(db?.transactions ?? [], month, cycleStartDay).filter(t=>t.type==="INVESTMENT"&&!t.investmentId);
  const rate = totals.income > 0 ? totals.investmentContributions / totals.income * 100 : 0;

  return (
    <>
      <GrowwAllocations />
      <MutualFundFunding />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-secondary">{money(cycleInvestmentTotal(db?.investments ?? [], month))} targeted this cycle.</p>
        {breakdown.length > 0 && <Button size="sm" onClick={() => setTargetId(breakdown.find(b => b.investment.kind === "MUTUAL_FUND")?.investment.id ?? breakdown[0]!.investment.id)}>Adjust this month</Button>}
      </div>
      {unlinked.length>0&&<div className="rounded-xl border border-warning/30 p-3 space-y-2"><p className="text-sm font-medium">Choose an investment for recorded payments</p><p className="text-xs text-ink-secondary">Already recorded. Choose Gold, Mutual Funds or another investment; don’t add the payment again.</p>{unlinked.map(t=><button type="button" key={t.id} onClick={()=>editTransaction({transaction:t})} className="min-h-11 w-full text-left text-sm text-accent">{t.description} · {money(t.amount)} ↗</button>)}</div>}
      <div className="-mx-3">
        {breakdown.map(({ investment, planned, contributed: recorded }) => {
          const valuation = valuations.find(
            (v) => v.investment.id === investment.id,
          );
          const contributed = valuation?.contributed ?? 0;
          const valued = Boolean(valuation?.valuedAt);
          return (
            <MoneyRow
              key={investment.id}
              label={investment.name}
              wrapSublabel
              sublabel={
                `${money(recorded)} recorded · ${money(planned)} target · ${money(Math.max(0,planned-recorded))} reserved. ` + (hasCycleTarget(investment, month) ? `This cycle only; usual ${money(investment.monthlyContribution)}. ` : '') + (valued
                  ? `Value dated ${valuation!.valuedAt!.toLocaleDateString("en-IN", {timeZone:"Asia/Kolkata"})}`
                  : "Value not set")
              }
              onClick={() => setEditing(investment)}
              value={
                <Amount
                  value={valuation?.value ?? contributed}
                  size="sm"
                />
              }
            />
          );
        })}
      </div>

      {portfolio > 0 && (
        <div className="rounded-xl bg-surface-sunken p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] text-ink-secondary">
              Portfolio value
            </span>
            <Amount value={portfolio} size="md" />
          </div>
          <p className="mt-1.5 text-[12.5px] text-ink-tertiary">
            {money(totalContributed)} contributed
            . Returns need complete contribution history; older holdings may predate this ledger.
          </p>
        </div>
      )}

      {(totals.investmentContributions > 0 || totals.investmentWithdrawals > 0) && (
        <div className="rounded-xl bg-surface-sunken p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] text-ink-secondary">
              Invested this month
            </span>
            <Amount value={totals.investmentContributions} size="md" />
          </div>
          {totals.investmentWithdrawals > 0 && (
            <p className="mt-1.5 text-[12.5px] text-ink-secondary">
              {money(totals.investmentWithdrawals)} principal returned · {money(totals.invested)} net flow
            </p>
          )}
          {totals.income > 0 && (
            <>
              <div className="mt-2.5">
                <ProgressTrack
                  value={Math.min(100, (rate / 40) * 100)}
                  tone={rate >= 20 ? "positive" : "accent"}
                  height="h-1"
                />
              </div>
              <p className="mt-1.5 text-[12.5px] text-ink-tertiary">
                {rate.toFixed(1)}% of income
                {rate >= 20
                  ? " — comfortably above the 20% most people aim for."
                  : " — 20% is a common target."}
              </p>
            </>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Add investment
        </Button>
        {breakdown.length > 0 && (
          <Button
            size="sm"
            onClick={() => setContributing(breakdown[0]!.investment)}
          >
            Record a contribution
          </Button>
        )}
      </div>

      <p className="text-[12.5px] leading-relaxed text-ink-tertiary">
        Contributions count as investments, not expenses.
      </p>

      {(editing || creating) && <InvestmentSheet
        key={editing?.id ?? "new"}
        investment={editing}
        open={Boolean(editing) || creating}
        onClose={() => {
          setEditing(null);
          setCreating(false);
        }}
      />}
      <ContributionSheet
        investment={contributing}
        onClose={() => setContributing(null)}
      />
      {targetId && <InvestmentTargetSheet investmentId={targetId} onClose={() => setTargetId(null)} />}
    </>
  );
}

function InvestmentSheet({
  investment,
  open,
  onClose,
}: {
  investment: Investment | null;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(investment?.name ?? "");
  const [kind, setKind] = useState<InvestmentKind>(
    investment?.kind ?? "MUTUAL_FUND",
  );
  const [monthly, setMonthly] = useState(
    investment ? String(investment.monthlyContribution / 100) : "",
  );
  const [worth, setWorth] = useState(
    investment?.currentValue !== undefined
      ? String(investment.currentValue / 100)
      : "",
  );

  const today = indiaNow().slice(0,10);
  const initialDate = investment?.valuedAt ? indiaNow(new Date(investment.valuedAt)).slice(0,10) : today;
  const [valueDate, setValueDate] = useState(initialDate);
  const [valueTouched, setValueTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastId, setLastId] = useState(investment?.id);
  if (investment?.id !== lastId) {
    setLastId(investment?.id);
    setValueDate(initialDate);
    setValueTouched(false);
    setSaveError(null);
    setName(investment?.name ?? "");
    setKind(investment?.kind ?? "MUTUAL_FUND");
    setMonthly(investment ? String(investment.monthlyContribution / 100) : "");
    setWorth(
      investment?.currentValue !== undefined
        ? String(investment.currentValue / 100)
        : "",
    );
  }

  // Only re-stamp `valuedAt` when the figure actually changed — otherwise
  // saving an unrelated edit (a rename) would silently make a months-old
  // valuation look freshly checked.
  const enteredWorth = parseAmountInput(worth);
  const worthChanged = enteredWorth !== null && (valueTouched || enteredWorth !== investment?.currentValue || valueDate !== initialDate);

  async function handleSave() {
    if (!name.trim() || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
    if (worth.trim() && (enteredWorth === null || enteredWorth < 0)) throw new Error("Enter a valid non-negative value.");
    await saveInvestment({
      ...investment,
      id: investment?.id ?? createId("inv"),
      name: name.trim(),
      kind,
      monthlyContribution: parseAmountInput(monthly) ?? 0,
      isActive: true,
      createdAt: investment?.createdAt ?? new Date().toISOString(),
      currentValue: enteredWorth ?? investment?.currentValue,
      valuedAt: worthChanged
        ? valuationStamp(valueDate)
        : investment?.valuedAt,
    });
    toast.show({ tone: "success", title: "Investment saved" });
    onClose();
    } catch (error) { setSaveError(error instanceof Error ? error.message : "Could not save. Try again."); }
    finally { setSaving(false); }
  }

  async function handleDelete() {
    if (!investment) return;
    await deleteInvestment(investment.id);
    toast.show({ tone: "info", title: "Investment removed" });
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={investment ? investment.name : "Add investment"}
      size="sm"
      footer={
        <div className="flex gap-2">
          {investment && (
            <Button variant="danger" onClick={handleDelete}>
              Delete
            </Button>
          )}
          <Button variant="primary" block onClick={handleSave} disabled={!name.trim() || saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 py-1">
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Mutual Funds"
          data-autofocus
        />
        <SelectField
          label="Type"
          value={kind}
          onChange={(e) => setKind(e.target.value as InvestmentKind)}
        >
          {KINDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectField>
        <MoneyField
          label="Usual monthly target"
          hint="Used in cycles without a custom target. To change just this month, use Adjust this month."
          value={monthly}
          onChange={(e) => setMonthly(e.target.value)}
          placeholder="30000"
        />
        <MoneyField
          label="Statement / current value"
          hint={valuedHint(investment)}
          value={worth}
          onChange={(e) => {setWorth(e.target.value); setValueTouched(true);}}
          placeholder="Leave blank to count it at what you put in"
        />
        {worth.trim() && <TextField label="Value as of" type="date" max={today} value={valueDate} onChange={e=>{setValueDate(e.target.value);setValueTouched(true);}} hint="Past dates mean closing balance. Include that day's contributions in the value."/>}
        {kind === 'EPF' && <p className="text-xs text-ink-secondary">Enter your EPF statement balance, including employee and employer EPF balances. Exclude EPS pension contributions. Payroll deductions are already outside take-home salary: leave the cash target at zero and do not record a second bank debit.</p>}
        {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}

      </div>
    </Sheet>
  );
}

/** Explains how stale the stored valuation is, in plain words. */
function valuedHint(investment: Investment | null): string {
  if (!investment?.valuedAt) {
    return "Optional. Update it whenever you check — contributions you log after today are added on top automatically.";
  }
  const days = daysBetween(new Date(investment.valuedAt), new Date());
  const when =
    days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `Last valued ${when}. Contributions since then are already counted on top.`;
}

function MutualFundFunding() {
  const { db } = useFinance();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const accounts = db?.accounts.filter(account => account.isActive && account.type === "BANK") ?? [];
  const preferred = mutualFundBank(db?.profile, accounts);
  if (!accounts.length) return null;
  return <details className="rounded-xl border border-line p-3">
    <summary className="cursor-pointer text-sm font-medium">Mutual fund payment account{preferred ? ` · ${preferred.name}` : ""}</summary>
    <div className="pt-3"><SelectField label="Default bank for mutual funds" disabled={saving} value={preferred?.id ?? ""}
      onChange={async event => {
        const accountId = event.target.value || null;
        setSaving(true);
        try {
          await updateProfile({ mutualFundAccountId: accountId });
          toast.show({ title: "Mutual fund payment account saved", tone: "success" });
        } catch {
          toast.show({ title: "Could not save payment account", tone: "error" });
        } finally { setSaving(false); }
      }}>
      <option value="">Choose for each contribution</option>
      {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
    </SelectField></div>
  </details>;
}

function ContributionSheet({
  investment,
  onClose,
}: {
  investment: Investment | null;
  onClose: () => void;
}) {
  const money = useMoneyText();
  const { db, now, cycleStartDay } = useFinance();
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [selected, setSelected] = useState<string | undefined>(investment?.id);
  const [date, setDate] = useState(() => toDateInputValue(new Date()));
  const [chosenAccountId, setFromAccountId] = useState<string | null>();
  const holding = db?.investments.find(item => item.id === selected);
  const defaultBank = db?.accounts.find(account => account.isActive && account.type === "BANK");
  const preferred = holding?.kind === "MUTUAL_FUND" ? mutualFundBank(db?.profile, db?.accounts ?? []) : undefined;
  const fromAccountId = chosenAccountId === undefined ? (preferred ?? defaultBank)?.id : chosenAccountId ?? undefined;

  const [lastId, setLastId] = useState(investment?.id);
  function suggestedAmount(item: Investment | null) {
    if (!item) return "";
    const cycle = monthKey(indiaNow(now), cycleStartDay);
    const recorded = investmentContributions([item], (db?.transactions ?? []).filter(t => transactionOccurredBy(t, now)), cycle, cycleStartDay)[0]?.contributed ?? 0;
    const remaining = Math.max(0, investmentTarget(item, cycle) - recorded);
    return remaining > 0 ? String(remaining / 100) : "";
  }
  if (investment?.id !== lastId) {
    setLastId(investment?.id);
    setSelected(investment?.id);
    setFromAccountId(undefined);
    setDate(toDateInputValue(new Date()));
    setAmount(suggestedAmount(investment));
  }

  const value = parseAmountInput(amount) ?? 0;
  const investments = (db?.investments ?? []).filter((i) => i.isActive);

  async function handleSave() {
    if (value <= 0 || !selected) return;
    await addInvestmentContribution({
      investmentId: selected,
      amount: value,
      fromAccountId,
      // An FD opened months ago must debit the account on the day it actually
      // left, not today — otherwise recording it re-breaks the balance you
      // reconciled against your statement.
      date: date ? new Date(`${date}T12:00:00`) : undefined,
    });
    toast.show({
      tone: "success",
      title: `${money(value)} invested`,
      detail: "Not counted as spending",
    });
    onClose();
  }

  return (
    <Sheet
      open={Boolean(investment)}
      onClose={onClose}
      title="Record a contribution"
      size="sm"
      footer={
        <Button
          variant="primary"
          block
          onClick={handleSave}
          disabled={value <= 0 || !selected}
        >
          Save {value > 0 ? money(value) : ""}
        </Button>
      }
    >
      <div className="space-y-4 py-1">
        <MoneyField
          label="Amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          data-autofocus
        />
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-ink-secondary">Into</p>
          <div className="flex flex-wrap gap-1.5">
            {investments.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setSelected(option.id)}
                className="focus:outline-none"
              >
                <Chip tone={selected === option.id ? "accent" : "neutral"}>
                  {option.name}
                </Chip>
              </button>
            ))}
          </div>
        </div>
        <TextField
          label="Date"
          type="date"
          hint="When the money actually left your account."
          value={date}
          max={toDateInputValue(new Date())}
          onChange={(e) => setDate(e.target.value)}
        />
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-ink-secondary">From</p>
          <AccountPicker
            accounts={(db?.accounts ?? []).filter(
              (a) => a.type === "BANK" || a.type === "CASH",
            )}
            value={fromAccountId}
            onChange={setFromAccountId}
          />
        </div>
      </div>
    </Sheet>
  );
}
