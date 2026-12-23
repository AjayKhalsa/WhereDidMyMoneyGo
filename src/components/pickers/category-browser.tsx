"use client";

import { useState } from "react";
import { Check, ChevronRight, Search } from "lucide-react";
import { categorySearchMatch } from "@/lib/domain/category-search";
import { CategoryIcon, categoryTone } from "@/components/ui/category-icon";
import type { CategoryLookup } from "@/lib/domain/categories";
import type { Category } from "@/lib/domain/types";
import { TextField } from "@/components/ui/fields";
import { cn } from "@/lib/utils";

const PRIORITY_TYPES: Record<string, string[]> = {
  dining: ["dining.delivery", "dining.quick-commerce", "dining.restaurant", "dining.coffee"],
  transport: ["transport.auto", "transport.cab", "transport.train", "transport.fuel"],
  gifts: ["gifts.personal", "gifts.cash", "gifts.flowers", "gifts.donations"],
  shopping: ["shopping.marketplace", "shopping.clothing", "shopping.electronics", "shopping.beauty"],
  health: ["health.hospital", "health.medicine", "health.doctor", "health.tests"],
};

/** Offer direct type choices while keeping full categories and custom leaves selectable. */
export function CategoryBrowser({ categories, usedIds = [], value, onChange, className }: {
  categories: CategoryLookup;
  usedIds?: string[];
  value?: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const selectedGroup = categories.groupOf(value ?? "")?.id;
  const used = usedIds.slice(0, 5).map(id => categories.byId.get(id)).filter((c): c is Category => !!c);
  const matches = needle ? categories.groups.flatMap(group => {
    const children = categories.leavesOf(group.id).filter(row => categorySearchMatch(row.id, row.name, needle));
    return categorySearchMatch(group.id, group.name, needle) ? [group, ...children] : children;
  }) : [];
  const groups = [...categories.groups].sort((a,b) => {
    const rank = (id: string) => usedIds.findIndex(usedId => categories.groupOf(usedId)?.id === id);
    const ar = rank(a.id), br = rank(b.id);
    return (ar < 0 ? Infinity : ar) - (br < 0 ? Infinity : br) || a.order - b.order;
  });

  const shortcut = (row: Category, showGroup = false) => (
    <button key={row.id} type="button" onClick={() => onChange(row.id)} aria-pressed={value === row.id}
      className={cn("inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-xs font-medium hover:bg-surface-hover",
        value === row.id ? "border-accent bg-accent-soft" : "border-line")}>
      <CategoryIcon id={row.id} parentId={row.parentId ?? undefined} className="h-4 w-4 shrink-0"/>
      <span>{row.name}{showGroup && row.parentId && <span className="block text-[10.5px] font-normal text-ink-secondary">{categories.nameOf(row.parentId)}</span>}</span>
      {value === row.id && <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-accent" aria-hidden/>}
    </button>
  );

  return (
    <div className={cn("space-y-4", className)}>
      <TextField placeholder="Search e.g. gift, Blinkit, pharmacy" value={query} onChange={e => setQuery(e.target.value)}
        prefix={<Search className="h-4 w-4" aria-hidden/>} aria-label="Search categories"/>
      {needle ? (
        matches.length ? <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">{matches.map(row => shortcut(row, true))}</div>
          : <p role="status" className="py-4 text-center text-sm text-ink-secondary">No categories match “{query}”.</p>
      ) : (
        <>
          {used.length > 0 && <section aria-label="Most used">
            <h3 className="mb-2 text-xs font-semibold text-ink-secondary">Most used</h3>
            <div className="flex flex-wrap gap-1.5">{used.map(row => shortcut(row))}</div>
          </section>}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {groups.map(group => {
              const types = categories.leavesOf(group.id);
              const typeIds = [...new Set([...(PRIORITY_TYPES[group.id] ?? []), ...usedIds, ...types.map(row => row.id)])];
              const featured = typeIds.flatMap(id => types.filter(row => row.id === id)).slice(0, 4);
              return <section key={group.id} className={cn("rounded-xl border bg-surface px-3 pb-2.5", selectedGroup === group.id ? "border-accent/50" : "border-line")}>
                <button type="button" onClick={() => onChange(group.id)} aria-pressed={value === group.id}
                  className="flex min-h-12 w-full items-center gap-2 text-left text-sm font-semibold">
                  <span className={cn("grid h-7 w-7 place-items-center rounded-lg", categoryTone(group.id))}><CategoryIcon id={group.id}/></span>
                  <span className="flex-1">{group.name}</span>
                  {types.length > 0 && <ChevronRight className="h-4 w-4 text-ink-tertiary" aria-hidden/>}
                </button>
                {featured.length > 0 && <div className="flex flex-wrap gap-1.5">{featured.map(row => shortcut(row))}</div>}
              </section>;
            })}
          </div>
        </>
      )}
    </div>
  );
}
