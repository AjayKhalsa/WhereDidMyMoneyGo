"use client";

import { DataLoadError } from "@/components/layout/data-load-error";

import { useEffect, useMemo, useState } from "react";
import { readTransactionView } from "@/lib/domain/transaction-view";
import { BankIcon } from "@/components/ui/bank-icon";
import { InfoButton } from "@/components/ui/info-button";
import { isSupabaseConfigured } from "@/lib/data/supabase-client";
import { resolveDisplayTimes, type DisplayTimeEvidence } from "@/lib/gmail/display-time";
import type { TransactionSortOrder } from "@/lib/domain/transaction-time";
import { SearchX } from "lucide-react";
import { useMoneyText } from "@/lib/hooks/use-privacy";
import {
  filterTransactions,
  isFilterEmpty,
  mergeFilters,
  parseSearchQuery,
  summariseResults,
  type TransactionFilter,
} from "@/lib/engine/search";
import { useFinance } from "@/lib/hooks/use-finance";
import { PageHeader } from "@/components/layout/month-switcher";
import {
  FilterBar,
  rangeToFilter,
  type RangePreset,
} from "@/components/transactions/filter-bar";
import { TransactionList } from "@/components/transactions/transaction-list";
import { Amount } from "@/components/ui/amount";
import { Button, EmptyState, Skeleton } from "@/components/ui/primitives";
import { pluralise } from "@/lib/utils";

/**
 * Transactions (spec §29, §30).
 *
 * The complete record, and the only screen in the app that is a list first.
 * It exists to answer specific questions — "what did that weekend cost?",
 * "how much have I spent on cabs since July?" — so the summary line above the
 * list is the real output. The rows are the evidence for it.
 *
 * This screen ignores the global month switcher: a search that spans months
 * would be meaningless if a month picker were silently narrowing it. The date
 * range is part of the query instead.
 */

export default function TransactionsPage() {
  const money = useMoneyText();
  const { status, error, db, now, categories, cycleStartDay, personalTransactions } = useFinance();

  const [sortOrder,setSortOrder]=useState<TransactionSortOrder>("newest");
  const [savedTimes,setSavedTimes]=useState<DisplayTimeEvidence[]>([]);
  const [timeError,setTimeError]=useState(false);
  const [timeRetry,setTimeRetry]=useState(0);
  const [query, setQuery] = useState("");
  const [barFilter, setBarFilter] = useState<TransactionFilter>({});
  const [range, setRange] = useState<RangePreset>("month");

  const [restoredFor,setRestoredFor]=useState<string|null>(null);
  const profileId=db?.profile.id;
  useEffect(()=>{
    if(!profileId)return;
    let saved=null;
    try{saved=readTransactionView(sessionStorage.getItem(`wdmmg:transaction-view:${profileId}`));}catch{/* Storage may be blocked. */}
    setRange(saved?.range??'month');setSortOrder(saved?.sortOrder??'newest');setBarFilter(saved?.filter??{});setRestoredFor(profileId);
  },[profileId]);
  useEffect(()=>{
    if(!profileId||restoredFor!==profileId)return;
    try{sessionStorage.setItem(`wdmmg:transaction-view:${profileId}`,JSON.stringify({version:1,range,sortOrder,filter:barFilter}));}catch{/* Current view still works without persistence. */}
  },[profileId,restoredFor,range,sortOrder,barFilter]);
  const transactions = useMemo(() => db?.transactions ?? [], [db?.transactions]);
  useEffect(()=>{
    if(!db?.profile.id||!isSupabaseConfigured)return;
    const controller=new AbortController();setSavedTimes([]);setTimeError(false);
    void fetch('/api/gmail/timing',{signal:controller.signal}).then(async r=>{if(!r.ok)throw new Error('Time evidence unavailable');return r.json();}).then(data=>{if(!controller.signal.aborted)setSavedTimes(data.displayEvidence??[]);}).catch(()=>{if(!controller.signal.aborted)setTimeError(true);});
    return ()=>controller.abort();
  },[db?.profile.id,transactions.length,timeRetry]);
  const displayTimes=useMemo(()=>resolveDisplayTimes(transactions,savedTimes),[transactions,savedTimes]);
  const linkedNames = useMemo(() => {
    const subscriptions = new Map(db?.recurring.map(rule => [rule.id, rule.description]));
    return new Map(transactions.filter(t => t.recurringId).map(t => [t.id, subscriptions.get(t.recurringId!) ?? ""]));
  }, [transactions, db?.recurring]);

  const parsed = useMemo(
    () =>
      parseSearchQuery(query, {
        categories: db?.categories ?? [],
        accounts: db?.accounts ?? [],
        now,
        cycleStartDay,
      }),
    [query, db?.categories, db?.accounts, now, cycleStartDay],
  );

  const filter = useMemo(
    () =>
      mergeFilters(
        { ...rangeToFilter(range, now, cycleStartDay), ...barFilter },
        parsed.filter,
      ),
    [range, now, cycleStartDay, barFilter, parsed.filter],
  );

  const results = useMemo(
    () => filterTransactions(transactions, filter, linkedNames),
    [transactions, filter, linkedNames],
  );

  const summary = useMemo(() => {
    const personal=new Map(personalTransactions.map(t=>[t.id,t]));
    return summariseResults(results.map(t=>personal.get(t.id)??t).filter(t=>t.amount>0));
  }, [results,personalTransactions]);

  if (status === "loading" || status === "idle") {
    return (
      <div className="space-y-8">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-11 w-full rounded-xl" />
        <div className="space-y-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (status === "error") return <DataLoadError error={error} />;

  const narrowed =
    Boolean(query.trim()) || !isFilterEmpty(barFilter) || range !== "all";

  function clearAll() {
    setQuery("");
    setBarFilter({});
    setRange("all");
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Transactions"
      />

      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by bank or account">
        <button disabled={parsed.terms.some(t=>t.kind==='account')} aria-pressed={!barFilter.accountIds?.length} onClick={()=>setBarFilter({...barFilter,accountIds:undefined})} className={`min-h-11 shrink-0 rounded-full border px-4 text-sm disabled:opacity-40 ${!barFilter.accountIds?.length?'border-ink bg-ink text-surface':'border-line bg-surface'}`}>All accounts</button>
        {db?.accounts.filter(a=>a.isActive||transactions.some(t=>t.accountId===a.id||t.toAccountId===a.id)).sort((a,b)=>Number(a.type==='CASH')-Number(b.type==='CASH')||a.name.localeCompare(b.name)).map(a=><button key={a.id} disabled={parsed.terms.some(t=>t.kind==='account')} aria-pressed={barFilter.accountIds?.includes(a.id)??false} onClick={()=>setBarFilter({...barFilter,accountIds:barFilter.accountIds?.includes(a.id)?undefined:[a.id]})} className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm disabled:opacity-40 ${barFilter.accountIds?.includes(a.id)?'border-accent bg-accent-soft':'border-line bg-surface'}`}><BankIcon account={a}/><span>{a.name}{a.hint?` · ${a.hint}`:''}</span></button>)}
      </div>
      <FilterBar
        query={query}
        onQueryChange={setQuery}
        filter={barFilter}
        onFilterChange={setBarFilter}
        range={range}
        onRangeChange={setRange}
        terms={parsed.terms}
        onClear={clearAll}
        hasFilters={narrowed}
      />

      {!!db?.moneyLinks?.length&&<p className="text-xs text-ink-secondary">Totals reflect your share; rows show the full bank amount.</p>}
      {results.length > 0 && (
        <ResultSummary
          headline={describeResults(parsed.terms.map((t) => t.label))}
          summary={summary}
        />
      )}

      {results.length === 0 ? (
        <EmptyState
          icon={<SearchX className="h-5 w-5" strokeWidth={1.5} />}
          title={
            transactions.length === 0
              ? "Nothing recorded yet"
              : "No transactions match that"
          }
          description={
            transactions.length === 0
              ? "Add your first expense and it will show up here."
              : "Try widening the date range, or clearing a filter."
          }
          action={
            narrowed && transactions.length > 0 ? (
              <Button onClick={clearAll}>Clear filters</Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2"><span className="text-xs text-ink-secondary">{results.length} transactions</span><div className="flex items-center gap-1"><InfoButton title="Transaction times">Times are in India time. Bank or confirmed transaction time comes first; otherwise, a saved email-received time is shown with an email label. Delayed emails stay grouped under the recorded bank day. Entries with no clock stay last within their day. Display times do not change balances, dates or meal-time insights.</InfoButton><select aria-label="Transaction order" value={sortOrder} onChange={e=>setSortOrder(e.target.value as TransactionSortOrder)} className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></div></div>
          {timeError&&<p role="status" className="text-xs text-ink-secondary">Some linked email times couldn’t load. Saved transaction times are still shown. <button onClick={()=>setTimeRetry(n=>n+1)} className="min-h-11 underline">Retry</button></p>}
          <TransactionList transactions={results} showTime sortOrder={sortOrder} displayTimes={displayTimes}/>
        </div>
      )}

      {summary.largest && results.length > 3 && (
        <p className="pb-2 text-[12.5px] leading-relaxed text-ink-tertiary">
          Largest single expense here:{" "}
          <span className="font-medium text-ink-secondary">
            {summary.largest.description}
          </span>{" "}
          at {money(summary.largest.amount)}
          {summary.largest.categoryId &&
            ` · ${categories.pathOf(summary.largest.categoryId)}`}
          .
        </p>
      )}
    </div>
  );
}

/**
 * The answer, stated as a sentence before the evidence.
 *
 * Income and moved money are reported separately from spending rather than
 * folded into one figure — the whole product rests on those being different
 * kinds of money.
 */
function ResultSummary({
  headline,
  summary,
}: {
  headline: string;
  summary: ReturnType<typeof summariseResults>;
}) {
  const money = useMoneyText();
  const cells=[
    ...(summary.expenseCount>0?[{label:'Spent',value:summary.spent,tone:''}]:[]),
    ...(summary.income>0?[{label:'Received',value:summary.income,tone:'text-positive'}]:[]),
    ...(summary.moved>0?[{label:'Moved',value:summary.moved,tone:'text-ink-secondary'}]:[]),
  ];
  return <div className="rounded-2xl border border-line bg-surface p-3 sm:p-4">
    {headline!=='Everything in range'&&<p className="mb-2 text-xs text-ink-secondary">{headline}</p>}
    <div className="grid grid-cols-3 gap-2">{cells.map(c=><div key={c.label} className="min-w-0"><p className="mb-1 text-[11px] text-ink-tertiary">{c.label}</p><Amount value={c.value} size="sm" className={c.tone}/></div>)}</div>
    <p className="mt-2 text-[11px] text-ink-tertiary">{summary.expenseCount>0?`${summary.expenseCount} ${pluralise(summary.expenseCount,'expense')} · ${money(summary.averageExpense)} average`:`${summary.count} ${pluralise(summary.count,'row')}, none spending`}</p>
  </div>;

}

/** "July · Dating spend" — built from whatever the query was understood to mean. */
function describeResults(labels: string[]): string {
  if (labels.length === 0) return "Everything in range";
  return labels.join(" · ");
}
