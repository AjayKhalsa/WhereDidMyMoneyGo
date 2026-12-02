"use client";
import { useFinance } from "@/lib/hooks/use-finance";
import { netSpending, netCategoryOutflow } from "@/lib/engine/spending";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Receipt } from "lucide-react";
import { formatRelativeDay } from "@/lib/domain/dates";
import { compareTransactionTime, type TransactionSortOrder, type DisplayTime } from "@/lib/domain/transaction-time";
import { useMoneyText } from "@/lib/hooks/use-privacy";
import type { Transaction } from "@/lib/domain/types";
const TransactionDetailSheet = dynamic(() => import("./transaction-detail-sheet").then(m => m.TransactionDetailSheet), {ssr:false});
import { EmptyState } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { TransactionRow } from "./transaction-row";

/**
 * A date-grouped transaction list (spec §29).
 *
 * Grouping by day with a running day total is what turns a ledger into
 * something you can actually read: "Saturday cost me ₹4,300" is a sentence,
 * a flat list of rows is not.
 */

export function TransactionList({
  transactions,
  showDayTotals = true,
  dayTotalBasis = "spending",
  showTime,
  sortOrder = "newest",
  displayTimes,
  emptyTitle = "No transactions yet",
  emptyDescription,
  className,
  onSelect,
}: {
  transactions: Transaction[];
  showDayTotals?: boolean;
  dayTotalBasis?: "spending" | "category-flow";
  showTime?: boolean;
  sortOrder?: TransactionSortOrder;
  displayTimes?: Map<string, DisplayTime>;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
  onSelect?: (transaction: Transaction) => void;
}) {
  const { personalTransactions, transactionIndex: index } = useFinance();
  const money = useMoneyText();
  const [selectedId,setSelectedId]=useState<string|null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    const sorted = [...transactions].sort((a, b) => compareTransactionTime(a,b,sortOrder,displayTimes?.get(a.id),displayTimes?.get(b.id)));
    for (const transaction of sorted) {
      const key = transaction.date.slice(0,10);
      const list = map.get(key);
      if (list) list.push(transaction);
      else map.set(key, [transaction]);
    }
    return [...map.entries()];
  }, [transactions, sortOrder, displayTimes]);

  const handleSelect =
    onSelect ?? ((transaction: Transaction) => setSelectedId(transaction.id));

  if (transactions.length === 0) {
    return (
      <EmptyState
        icon={<Receipt className="h-5 w-5" strokeWidth={1.5} />}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  return (
    <div className={cn("min-w-0 space-y-5", className)}>
      {selectedId&&<TransactionDetailSheet id={selectedId} savedTime={displayTimes?.get(selectedId)} onClose={()=>setSelectedId(null)}/>}
      {groups.map(([key, rows]) => {
        // Only expenses contribute to the day's spend — a salary landing on
        // the 1st must not read as a ₹1,52,660 day.
        const personalRows = rows.map(t => index.personalById.get(t.id) ?? t);
        const daySpend = !showDayTotals ? 0 : dayTotalBasis === "category-flow" ? netCategoryOutflow(personalRows, personalTransactions) : netSpending(personalRows, personalTransactions);

        return (
          <section key={key}>
            <header className="mb-1 flex items-baseline justify-between gap-3 px-2.5">
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.07em] text-ink-tertiary">
                {formatRelativeDay(rows[0]!.date)}
              </h3>
              {showDayTotals && daySpend !== 0 && (
                <span className="text-[12px] text-ink-tertiary tnum">
                  {money(daySpend)}
                </span>
              )}
            </header>
            <ul className="-mx-1">
              {rows.map((transaction) => (
                <li key={transaction.id}>
                  <TransactionRow
                    transaction={transaction}
                    onSelect={handleSelect}
                    showTime={showTime}
                    savedTime={displayTimes?.get(transaction.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
