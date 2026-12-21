"use client";
import { indiaNow } from "@/lib/domain/transaction-time";

import { Search, X } from "lucide-react";
import { CONTEXT_DEFINITIONS, contextLabel } from "@/lib/domain/contexts";
import { savedTags } from "@/lib/domain/tags";
import { startOfMonth, addMonths, type CycleCalendar, endOfMonth, monthKey, toDateInputValue } from "@/lib/domain/dates";
import type { TransactionType } from "@/lib/domain/types";
import type { ParsedTerm, TransactionFilter } from "@/lib/engine/search";
import { useFinance } from "@/lib/hooks/use-finance";
import { SelectField, TextField } from "@/components/ui/fields";
import { Chip, TextAction } from "@/components/ui/primitives";

/**
 * Search and filters for the transactions screen (spec §30).
 *
 * Two ways in, on purpose. Typing a question is faster once you know what you
 * want ("dining above 2000 in july"); the dropdowns are for browsing when you
 * don't. What the search box understood is echoed back as chips, so a query
 * that quietly failed to parse is visible rather than mysterious.
 */

export type RangePreset = "month" | "quarter" | "year" | "all";

const RANGE_OPTIONS: { value: RangePreset; label: string }[] = [
  { value: "month", label: "This month" },
  { value: "quarter", label: "3 months" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" },
];

/** Turns a preset into concrete date bounds. "All time" has none. */
export function rangeToFilter(
  preset: RangePreset,
  now: Date,
  cycleStartDay: CycleCalendar = 1,
): Pick<TransactionFilter, "from" | "to"> {
  if (preset === "all") return {};
  if (preset === "year") {
    return {
      from: toDateInputValue(new Date(now.getFullYear(), 0, 1)),
      to: toDateInputValue(new Date(now.getFullYear(), 11, 31)),
    };
  }
  const monthsBack = preset === "quarter" ? 2 : 0;
  const thisCycle = monthKey(indiaNow(now), cycleStartDay);
  const startKey = addMonths(thisCycle, -monthsBack, cycleStartDay);
  return {
    from: toDateInputValue(startOfMonth(startKey, cycleStartDay)),
    to: toDateInputValue(endOfMonth(thisCycle, cycleStartDay)),
  };
}

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: "EXPENSE", label: "Expenses" },
  { value: "INCOME", label: "Income" },
  { value: "TRANSFER", label: "Transfers" },
  { value: "INVESTMENT", label: "Investments" },
];

export interface FilterBarProps {
  query: string;
  onQueryChange: (query: string) => void;
  /** Only the dropdown-driven parts of the filter. */
  filter: TransactionFilter;
  onFilterChange: (filter: TransactionFilter) => void;
  range: RangePreset;
  onRangeChange: (range: RangePreset) => void;
  /** What the typed query was understood to mean. */
  terms: ParsedTerm[];
  onClear: () => void;
  hasFilters: boolean;
}

export function FilterBar({
  query,
  onQueryChange,
  filter,
  onFilterChange,
  range,
  onRangeChange,
  terms,
  onClear,
  hasFilters,
}: FilterBarProps) {
  const { db, categories } = useFinance();
  const customTags = [...new Set(savedTags(db?.transactions ?? []).map(c => c.value))].filter(value => !CONTEXT_DEFINITIONS.some(c => c.value === value));

  // A query term overrides the matching dropdown, so the dropdown is disabled
  // rather than left showing a value that isn't being applied.
  const overridden = new Set(terms.map((t) => t.kind));

  const set = (changes: Partial<TransactionFilter>) =>
    onFilterChange({ ...filter, ...changes });

  return (
    <div className="space-y-3">
      <div className="relative">
        <TextField
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Try “dining above 2000”, “uber in july”, “credit card”"
          prefix={<Search className="h-4 w-4" strokeWidth={1.75} />}
          aria-label="Search transactions"
          className={query ? "pr-10" : undefined}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-tertiary transition-colors duration-150 hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.9} />
          </button>
        )}
      </div>

      {terms.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-ink-tertiary">Reading that as</span>
          {terms.map((term) => (
            <Chip
              key={`${term.kind}-${term.label}`}
              tone={term.kind === "text" ? "neutral" : "accent"}
            >
              {term.label}
            </Chip>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5" aria-label="Active filters">{([
        ...(filter.types??[]).map(id=>({key:'types' as const,id,label:TYPE_OPTIONS.find(t=>t.value===id)?.label??id})),
        ...(filter.groupIds??[]).map(id=>({key:'groupIds' as const,id,label:categories.nameOf(id)})),
        ...(filter.contexts??[]).map(id=>({key:'contexts' as const,id,label:contextLabel(id)})),
        ...(filter.accountIds??[]).map(id=>({key:'accountIds' as const,id,label:db?.accounts.find(a=>a.id===id)?.name??'Saved account'})),
      ]).map(item=><button key={`${item.key}:${item.id}`} type="button" aria-label={`Remove ${item.label} filter`} onClick={()=>{const values=filter[item.key]?.filter(v=>v!==item.id);set({[item.key]:values?.length?values:undefined});}} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-xs text-accent-ink">{item.label}<X className="h-3 w-3" aria-hidden="true"/></button>)}</div>

      <details className="group rounded-xl border border-line bg-surface px-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">More filters<span className="ml-2 text-xs font-normal text-ink-tertiary">Type, category, context & account</span></summary><div className="grid gap-2 pb-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          label="Type"
          value={filter.types?.[0] ?? ""}
          disabled={overridden.has("type")}
          onChange={(e) =>
            set({
              types: e.target.value
                ? [e.target.value as TransactionType]
                : undefined,
            })
          }
        >
          <option value="">Everything</option>
          {TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectField>

        <SelectField
          label="Category"
          value={filter.groupIds?.[0] ?? ""}
          disabled={overridden.has("category")}
          onChange={(e) =>
            set({ groupIds: e.target.value ? [e.target.value] : undefined })
          }
        >
          <option value="">All categories</option>
          {categories.groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </SelectField>

        <SelectField
          label="Context"
          value={filter.contexts?.[0] ?? ""}
          disabled={overridden.has("context")}
          onChange={(e) =>
            set({ contexts: e.target.value ? [e.target.value] : undefined })
          }
        >
          <option value="">Any context</option>
          {CONTEXT_DEFINITIONS.map((definition) => (
            <option key={definition.value} value={definition.value}>
              {definition.label}
            </option>
          ))}
          {customTags.map(value => <option key={value} value={value}>{contextLabel(value)}</option>)}
        </SelectField>

        <SelectField
          label="Account"
          value={filter.accountIds?.[0] ?? ""}
          disabled={overridden.has("account")}
          onChange={(e) =>
            set({ accountIds: e.target.value ? [e.target.value] : undefined })
          }
        >
          <option value="">Any account</option>
          {(db?.accounts ?? []).map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </SelectField>
      </div>

      </details>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="radiogroup"
            aria-label="Date range"
            className="flex flex-wrap gap-1.5"
          >
            {RANGE_OPTIONS.map((option) => {
              const selected = option.value === range;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={overridden.has("date")}
                  onClick={() => onRangeChange(option.value)}
                  className="min-h-11 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
                >
                  <Chip tone={selected ? "accent" : "neutral"} className="min-h-9 rounded-full px-3">
                    {option.label}
                  </Chip>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => set({ needsReview: !filter.needsReview || undefined })}
            aria-pressed={!!filter.needsReview}
            className="min-h-11 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Chip tone={filter.needsReview ? "accent" : "neutral"} className="min-h-9 rounded-full px-3">
              Needs review
            </Chip>
          </button>
        </div>

        {hasFilters && (
          <TextAction onClick={onClear}>
            <X className="h-3.5 w-3.5" strokeWidth={2} />
            Clear all
          </TextAction>
        )}
      </div>
    </div>
  );
}
