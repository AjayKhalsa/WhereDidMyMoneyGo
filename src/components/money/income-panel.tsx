"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { UNCATEGORISED_ID } from "@/lib/domain/categories";
import { useMoneyText } from "@/lib/hooks/use-privacy";
import { formatFullDate, formatMonthLabel, formatPaydayEstimate, previousMonths, startOfMonth } from "@/lib/domain/dates";
import { parseAmountInput } from "@/lib/domain/money";
import type { IncomeSource } from "@/lib/domain/types";
import { monthTotals } from "@/lib/engine/analytics";
import {
  addIncome,
  deleteIncomeSource,
  saveIncomeSource,
} from "@/lib/data/actions";
import { expectedMonthlyIncome } from "@/lib/engine/safe-to-spend";
import { useFinance } from "@/lib/hooks/use-finance";
import { Amount } from "@/components/ui/amount";
import { MoneyField, TextField } from "@/components/ui/fields";
import { Button, Chip, Divider, SelectableChip } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { AccountPicker, CategoryPicker, TypePicker } from "@/components/pickers/pickers";
import { createId } from "@/lib/utils";
import { MoneyRow } from "./disclosure-panel";

/**
 * Income (spec §19).
 *
 * Salary is modelled as a standing arrangement rather than a transaction you
 * have to remember to log — it recurs, and it has deductions that never reach
 * your account. Showing gross, deductions and net separately is what makes
 * "available income" an honest number rather than an optimistic one.
 */

export function IncomePanel() {
  const money = useMoneyText();
  const { db, month, cycleStartDay, personalTransactions } = useFinance();
  const [editing, setEditing] = useState<IncomeSource | null>(null);
  const [creating, setCreating] = useState(false);
  const [oneOff, setOneOff] = useState(false);

  const sources = db?.incomeSources ?? [];
  const transactions = personalTransactions;
  const recurring = sources.filter((s) => s.recurring);
  const payday = typeof cycleStartDay === "number" ? null : cycleStartDay;

  const history = [...previousMonths(month, 5, cycleStartDay), month].map((m) => ({
    key: m,
    amount: monthTotals(transactions, m, cycleStartDay).income,
  }));

  return (
    <>
      {payday && (
        <div className="rounded-xl border border-line p-3.5">
          <dl className="space-y-1.5 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="text-ink-secondary">Last salary credited</dt>
              <dd className="font-medium text-ink">{formatFullDate(startOfMonth(payday.latest, payday))}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="text-ink-secondary">{payday.today > payday.expected.latest ? "Awaiting salary · estimated window" : "Next payday estimate"}</dt>
              <dd className="font-medium text-ink">{formatPaydayEstimate(payday.expected)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-ink-secondary">
            {payday.expected.sampleSize >= 2 ? `Based on your last ${payday.expected.sampleSize} paydays. ` : "Based on your usual payday. "}
            Your new cycle starts on the credit date once the salary is in your ledger.
          </p>
        </div>
      )}
      <div className="-mx-3">
        {recurring.map((source) => (
          <MoneyRow
            key={source.id}
            label={source.name}
            sublabel={`Recurring monthly${source.deductions > 0 ? ` · ${money(source.deductions)} deducted` : ""}`}
            onClick={() => setEditing(source)}
            value={<Amount value={source.amount} size="sm" />}
          />
        ))}
      </div>

      {recurring.length > 0 && (
        <div className="rounded-xl bg-surface-sunken p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] text-ink-secondary">
              Available each month
            </span>
            <Amount value={expectedMonthlyIncome(sources)} size="md" />
          </div>
          <p className="mt-1 text-[12px] text-ink-tertiary">
            After deductions. This is what safe-to-spend plans against.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Add income source
        </Button>
        <Button size="sm" onClick={() => setOneOff(true)}>
          Record a one-off
        </Button>
      </div>

      {history.some((h) => h.amount > 0) && (
        <>
          <Divider />
          <div>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.07em] text-ink-tertiary">
              Recent months
            </p>
            <ul className="space-y-1.5">
              {history
                .slice()
                .reverse()
                .map((entry) => (
                  <li
                    key={entry.key}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="text-[13.5px] text-ink-secondary">
                      {formatMonthLabel(entry.key, cycleStartDay)}
                    </span>
                    <span className="text-[13.5px] font-medium text-ink tnum">
                      {money(entry.amount)}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        </>
      )}

      <IncomeSourceSheet
        source={editing}
        open={Boolean(editing) || creating}
        onClose={() => {
          setEditing(null);
          setCreating(false);
        }}
      />
      <OneOffIncomeSheet open={oneOff} onClose={() => setOneOff(false)} />
    </>
  );
}

function IncomeSourceSheet({
  source,
  open,
  onClose,
}: {
  source: IncomeSource | null;
  open: boolean;
  onClose: () => void;
}) {
  const { db } = useFinance();
  const toast = useToast();

  const [name, setName] = useState(source?.name ?? "Salary");
  const [amount, setAmount] = useState(
    source ? String(source.amount / 100) : "",
  );
  const [deductions, setDeductions] = useState(
    source?.deductions ? String(source.deductions / 100) : "",
  );
  const [day, setDay] = useState(String(source?.dayOfMonth ?? 1));
  const [accountId, setAccountId] = useState(source?.accountId);

  const [lastId, setLastId] = useState(source?.id);
  if (source?.id !== lastId) {
    setLastId(source?.id);
    setName(source?.name ?? "Salary");
    setAmount(source ? String(source.amount / 100) : "");
    setDeductions(source?.deductions ? String(source.deductions / 100) : "");
    setDay(String(source?.dayOfMonth ?? 1));
    setAccountId(source?.accountId);
  }

  const gross = parseAmountInput(amount) ?? 0;
  const cut = parseAmountInput(deductions) ?? 0;

  async function handleSave() {
    if (gross <= 0) return;
    await saveIncomeSource({
      id: source?.id ?? createId("inc"),
      name: name.trim() || "Income",
      amount: gross,
      recurring: true,
      dayOfMonth: Math.min(28, Math.max(1, Number(day) || 1)),
      deductions: cut,
      accountId,
      isActive: true,
      createdAt: source?.createdAt ?? new Date().toISOString(),
    });
    toast.show({ tone: "success", title: "Income saved" });
    onClose();
  }

  async function handleDelete() {
    if (!source) return;
    await deleteIncomeSource(source.id);
    toast.show({ tone: "info", title: "Income source removed" });
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={source ? source.name : "Add income source"}
      size="sm"
      footer={
        <div className="flex gap-2">
          {source && (
            <Button variant="danger" onClick={handleDelete}>
              Delete
            </Button>
          )}
          <Button variant="primary" block onClick={handleSave} disabled={gross <= 0}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4 py-1">
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          data-autofocus
        />
        <MoneyField
          label="Gross monthly amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="155000"
        />
        <MoneyField
          label="Deductions"
          hint="Tax, PF, anything taken before it reaches you."
          value={deductions}
          onChange={(e) => setDeductions(e.target.value)}
          placeholder="0"
        />
        <TextField
          label="Usual payday"
          hint="Used for planning until there’s salary history."
          type="number"
          min={1}
          max={28}
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-ink-secondary">Paid into</p>
          <AccountPicker
            accounts={(db?.accounts ?? []).filter((a) => a.type !== "CREDIT_CARD")}
            value={accountId}
            onChange={setAccountId}
            allowNone
          />
        </div>

        {gross > 0 && (
          <div className="rounded-xl bg-surface-sunken p-3.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[13px] text-ink-secondary">
                Reaches your account
              </span>
              <Amount value={Math.max(0, gross - cut)} size="md" />
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

const ONE_OFF_KINDS = ["Bonus", "Freelance", "Refund", "Gift", "Other"];

function OneOffIncomeSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const money = useMoneyText();
  const { db, categories } = useFinance();
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("Bonus");
  const [accountId, setAccountId] = useState<string | undefined>(
    () => db?.accounts.find((a) => a.type === "BANK")?.id,
  );
  const [categoryId, setCategoryId] = useState(UNCATEGORISED_ID);
  const [reversesTransactionId, setReversesTransactionId] = useState<
    string | undefined
  >(undefined);

  const value = parseAmountInput(amount) ?? 0;
  const isRefund = label === "Refund";

  const recentExpenses = db?.transactions
    ? (() => {
        const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
        return db.transactions
          .filter(
            (t) => t.type === "EXPENSE" && new Date(t.date).getTime() >= cutoff,
          )
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
          .slice(0, 30);
      })()
    : [];

  async function handleSave() {
    if (value <= 0) return;
    await addIncome({
      amount: value,
      description: label,
      accountId,
      categoryId: isRefund ? categoryId : undefined,
      isRefund,
      reversesTransactionId: isRefund ? reversesTransactionId : undefined,
    });
    toast.show({
      tone: "success",
      title: `${money(value)} recorded`,
      detail: label,
    });
    setAmount("");
    setCategoryId(UNCATEGORISED_ID);
    setReversesTransactionId(undefined);
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Record income"
      description="A bonus, refund or anything else that isn't your salary"
      size="sm"
      footer={
        <Button variant="primary" block onClick={handleSave} disabled={value <= 0}>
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
          <p className="text-[13px] font-medium text-ink-secondary">What was it?</p>
          <div className="flex flex-wrap gap-1.5">
            {ONE_OFF_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setLabel(kind)}
                className="focus:outline-none"
              >
                <Chip tone={label === kind ? "accent" : "neutral"}>{kind}</Chip>
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-ink-secondary">Paid into</p>
          <AccountPicker
            accounts={(db?.accounts ?? []).filter((a) => a.type !== "CREDIT_CARD")}
            value={accountId}
            onChange={setAccountId}
          />
        </div>

        {isRefund && (
          <div className="space-y-3 rounded-xl border border-line p-3.5">
            <div className="space-y-1.5">
              <p className="text-[13px] font-medium text-ink-secondary">
                Category
              </p>
              <CategoryPicker
                value={categories.groupOf(categoryId)?.id ?? categoryId}
                onChange={setCategoryId}
              />
              {categories.leavesOf(
                categories.groupOf(categoryId)?.id ?? categoryId,
              ).length > 0 && (
                <TypePicker
                  categoryId={categories.groupOf(categoryId)?.id ?? categoryId}
                  value={categoryId}
                  onChange={setCategoryId}
                />
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-[12.5px] text-ink-tertiary">
                Link the expense it reverses, so it nets out of that category
                instead of counting as new income. Optional.
              </p>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {recentExpenses.map((t) => (
                  <SelectableChip
                    key={t.id}
                    selected={reversesTransactionId === t.id}
                    onClick={() =>
                      setReversesTransactionId(
                        reversesTransactionId === t.id ? undefined : t.id,
                      )
                    }
                  >
                    {t.description || t.merchant || "Expense"} ·{" "}
                    {money(t.amount)} · {formatFullDate(t.date)}
                  </SelectableChip>
                ))}
                {recentExpenses.length === 0 && (
                  <p className="text-[12.5px] text-ink-tertiary">
                    No recent expenses to link.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
