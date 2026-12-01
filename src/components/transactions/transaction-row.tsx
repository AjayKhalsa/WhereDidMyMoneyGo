"use client";

import {
  ArrowDownLeft,
  ArrowLeftRight,
  TrendingUp,
} from "lucide-react";
import { contextLabel } from "@/lib/domain/contexts";
import { CategoryIcon, categoryTone } from "@/components/ui/category-icon";
import { BankIcon } from "@/components/ui/bank-icon";
import { timeLabel, transactionDisplayTime, type DisplayTime } from "@/lib/domain/transaction-time";
import type { Transaction } from "@/lib/domain/types";
import { useFinance } from "@/lib/hooks/use-finance";
import {useMoneyText} from "@/lib/hooks/use-privacy";
import { cn } from "@/lib/utils";
import { Amount } from "@/components/ui/amount";

/**
 * A single transaction line.
 *
 * The type distinction has to be legible at a glance without shouting: an
 * expense is plain, income is green with a leading arrow, an investment and a
 * transfer get a quiet marker. Someone scanning the list should never mistake
 * a ₹24,680 card payment for a ₹24,680 purchase (spec §15).
 */

const TYPE_MARKERS = {
  ADJUSTMENT: {
    icon: ArrowLeftRight,
    label: "Balance adjustment",
    className: "bg-surface-sunken text-ink-secondary",
  },
  INCOME: {
    icon: ArrowDownLeft,
    label: "Income",
    className: "bg-positive-soft text-positive",
  },
  INVESTMENT: {
    icon: TrendingUp,
    label: "Investment",
    className: "bg-accent-soft text-accent-ink",
  },
  TRANSFER: {
    icon: ArrowLeftRight,
    label: "Transfer",
    className: "bg-surface-sunken text-ink-secondary",
  },
} as const;

export function TransactionRow({
  transaction,
  onSelect,
  showTime,
  savedTime,
  className,
}: {
  transaction: Transaction;
  onSelect?: (transaction: Transaction) => void;
  showTime?: boolean;
  savedTime?: DisplayTime;
  className?: string;
}) {
  const money=useMoneyText();
  const clock=transactionDisplayTime(transaction,savedTime);
  const { categories, db, transactionIndex: index } = useFinance();
  const original=index.originalById.get(transaction.id)??transaction;
  const personal=index.personalById.get(transaction.id)?.amount??transaction.amount;
  const links=index.linksByTransactionId.get(transaction.id)??[];
  const linked=links.length>0;
  const linkLabel=links.some(l=>l.kind==="PASS_THROUGH")?"Held / forwarded money":"Linked contribution";
  const forwarded=transaction.type==='EXPENSE'&&linked&&personal===0&&links.every(l=>l.kind==='PASS_THROUGH');
  const adjustment = transaction.categoryId === "adjustment";
  const marker = adjustment ? TYPE_MARKERS.ADJUSTMENT : forwarded?TYPE_MARKERS.TRANSFER:
    transaction.type !== "EXPENSE" ? TYPE_MARKERS[transaction.type] : null;
  const Icon = marker?.icon;

  const account = transaction.accountId ? index.accountsById.get(transaction.accountId) : undefined;
  const toAccount = transaction.toAccountId ? index.accountsById.get(transaction.toAccountId) : undefined;

  const subscription = db?.recurring.find(r => r.id === transaction.recurringId);
  const investment = db?.investments.find(i => i.id === transaction.investmentId);
  const meta: string[] = [];
  if (transaction.type === "INVESTMENT") meta.push(investment?.name ?? "Choose an investment");
  if (subscription && transaction.merchant && transaction.merchant !== subscription.description) meta.push(transaction.merchant);
  if (adjustment) meta.push("Balance adjustment · excluded from budget");
  if(forwarded)meta.push("Forwarded money");
  if (!adjustment && !forwarded && transaction.type === "EXPENSE" && transaction.categoryId) {
    meta.push(categories.nameOf(transaction.categoryId));
  }
  for (const context of transaction.contexts) {
    if (context.value === "weekend" || context.value === "late-night") continue;
    meta.push(contextLabel(context.value));
  }
  if (transaction.type === "TRANSFER" && account && toAccount) {
    meta.push(`${account.name} → ${toAccount.name}`);
  }

  const interactive = Boolean(onSelect);
  const Element = interactive ? "button" : "div";

  return (
    <Element
      {...(interactive
        ? { type: "button" as const, onClick: () => onSelect?.(transaction) }
        : {})}
      className={cn(
        "flex min-w-0 w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left",
        "transition-colors duration-150",
        interactive && "hover:bg-surface-hover active:bg-surface-sunken",
        className,
      )}
    >
      <span className="relative mr-1 flex h-11 w-11 shrink-0 items-center justify-center">
        <span className={cn('flex h-11 w-11 items-center justify-center rounded-full',marker?.className??categoryTone(categories.groupOf(transaction.categoryId??'')?.id??transaction.categoryId))} aria-label={marker?(linked&&transaction.type==='INCOME'?linkLabel:marker.label):categories.nameOf(transaction.categoryId??'other')}>
          {marker&&Icon?<Icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.7}/>:<CategoryIcon id={transaction.categoryId} parentId={categories.groupOf(transaction.categoryId??'')?.id}/>}
        </span>
        {account&&<BankIcon account={account} className="absolute -bottom-1 -right-1 h-5 w-5 ring-2 ring-canvas"/>}
      </span>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-medium text-ink">
          {subscription?.description || transaction.description || "Untitled"}
        </span>
        <span className="mt-1 block truncate text-[12px] text-ink-secondary">{meta.join(" · ") || (transaction.type==='INCOME'?(transaction.isRefund?'Refund':'Money received'):'Uncategorised')}</span>
        {transaction.type!=='TRANSFER'&&account&&<span className="mt-0.5 block truncate text-[10px] text-ink-tertiary">{account.name}{account.hint?` · ${account.hint}`:''}</span>}
        {linked&&<span className="mt-1 block text-xs text-accent">{transaction.type==='EXPENSE'?`${links.length} linked · personal spending ${money(personal)}`:`${linkLabel} · ${links.length} link${links.length===1?'':'s'}`}</span>}
      </span>

      <span className="shrink-0 text-right">
        <span className={cn('flex items-baseline justify-end',transaction.type==='INCOME'&&!adjustment&&'text-positive')}>
          {transaction.type==='INCOME'&&!adjustment&&<span className="mr-0.5 text-sm">+</span>}
          <Amount value={original.amount} size="sm" className={cn(transaction.type==='INCOME'&&!adjustment&&'text-positive',(transaction.type==='TRANSFER'||transaction.type==='INVESTMENT')&&'text-ink-secondary')}/>
        </span>
        {showTime&&<span title={timeLabel(transaction,savedTime)} aria-label={timeLabel(transaction,savedTime)} className="mt-1 block text-[10px] text-ink-tertiary tnum">{clock?`${clock.at.slice(0,10)!==transaction.date.slice(0,10)?`${clock.at.slice(8,10)}/${clock.at.slice(5,7)} `:''}${clock.at.slice(11,16)}${clock.source==='email'?' · email':clock.source==='logged'?' · logged':' IST'}`:'Time unavailable'}</span>}
      </span>
    </Element>
  );
}
