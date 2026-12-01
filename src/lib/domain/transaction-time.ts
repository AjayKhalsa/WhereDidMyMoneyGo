import type { Transaction, TransactionContext, TransactionTiming } from "./types";

export const UNKNOWN_TIMING: TransactionTiming = { source: "unknown", precision: "date", timezone: "Asia/Kolkata" };
export function validWallTime(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)) return false;
  const date = new Date(value + "Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19);
}

/** A clock stored in `date` is not evidence: older imports used midnight and
 * manual entries used the time they were logged. Never use createdAt/email time. */
export function actualTransactionTime(t: Pick<Transaction, "date" | "timing" | "notes">): string | undefined {
  if (t.timing) return t.timing.precision === "exact" && !["unknown", "logged"].includes(t.timing.source) && t.timing.timezone === "Asia/Kolkata" && validWallTime(t.date) ? t.date.slice(0, 19) : undefined;
  const legacy = /; transaction time (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}) Asia\/Kolkata; source (bank|payment)(?:;|$)/.exec(t.notes ?? "");
  return legacy && legacy[1] === t.date.slice(0, 19) && validWallTime(legacy[1]) ? legacy[1] : undefined;
}

export function timingFor(t: Pick<Transaction, "date" | "timing" | "notes">): TransactionTiming {
  if (t.timing) return t.timing;
  return actualTransactionTime(t) ? { source: t.notes?.includes("; source payment") ? "payment" : "bank", precision: "exact", timezone: "Asia/Kolkata" } : UNKNOWN_TIMING;
}

/** User-preferred fallback for new manual entries, explicitly marked estimated. */
export function classificationTime(t: Pick<Transaction, "date" | "timing" | "notes">): string | undefined {
  return actualTransactionTime(t) ?? (t.timing?.source === "logged" && t.timing.precision === "estimated" && t.timing.timezone === "Asia/Kolkata" && validWallTime(t.date) ? t.date.slice(0,19) : undefined);
}

export function timeLabel(t: Pick<Transaction, "date" | "timing" | "notes">, saved?: DisplayTime): string {
  if (!actualTransactionTime(t) && saved?.source === "transaction") return `${saved.at.slice(11,16)} IST · bank time`;
  const received = emailReceivedTime(t) ?? (saved?.source === "email" ? saved.at : undefined);
  if (!actualTransactionTime(t) && received) return `${received.slice(11,16)} IST · email received${received.slice(0,10) !== t.date.slice(0,10) ? ` ${received.slice(0,10)}` : ""}`;
  if (t.timing?.source === "logged" && classificationTime(t)) return `${t.date.slice(11,16)} IST · logged time`;
  const time = actualTransactionTime(t);
  return time ? `${time.slice(11, 16)} IST · ${timingFor(t).source === "user" ? "confirmed" : `${timingFor(t).source} time`}` : "Time unknown";
}

/** Presentation fallback already retained by Gmail imports. It is never used
 * as purchase-time evidence, for meal rules, or to change the ledger day. */
export function emailReceivedTime(t: Pick<Transaction, "notes">): string | undefined {
  const times = [...new Set([...String(t.notes ?? "").matchAll(/; email received (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}) Asia\/Kolkata(?=\s|;|$)/g)].map(m => m[1]!).filter(validWallTime))];
  return times.length === 1 ? times[0] : undefined;
}

export interface DisplayTime { at: string; estimated: boolean; source: "transaction" | "email" | "logged" }
export function transactionDisplayTime(t: Pick<Transaction, "date" | "timing" | "notes">, saved?: DisplayTime): DisplayTime | undefined {
  const exact = actualTransactionTime(t);
  if (exact) return { at: exact, estimated: false, source: "transaction" };
  if (saved?.source === "transaction") return saved;
  const received = emailReceivedTime(t);
  if (received) return { at: received, estimated: true, source: "email" };
  if (saved?.source === "email") return saved;
  const logged = classificationTime(t);
  return logged ? { at: logged, estimated: true, source: "logged" } : undefined;
}

export type TransactionSortOrder = "newest" | "oldest";
export function compareTransactionTime(a: Pick<Transaction, "id" | "date" | "timing" | "notes">, b: Pick<Transaction, "id" | "date" | "timing" | "notes">, order: TransactionSortOrder = "newest", savedA?: DisplayTime, savedB?: DisplayTime): number {
  const direction = order === "newest" ? -1 : 1;
  const day = a.date.slice(0,10).localeCompare(b.date.slice(0,10));
  if (day) return day * direction;
  const at = transactionDisplayTime(a,savedA)?.at, bt = transactionDisplayTime(b,savedB)?.at;
  // Unknown clocks remain at the end of their day in either direction.
  if (!at || !bt) return at ? -1 : bt ? 1 : a.id.localeCompare(b.id);
  return at.localeCompare(bt) * direction || a.id.localeCompare(b.id);
}

export function factualTimeContexts(t: Pick<Transaction, "date" | "timing" | "notes">): TransactionContext[] {
  const day = new Date(t.date.slice(0, 10) + "T12:00:00Z").getUTCDay();
  const contexts: TransactionContext[] = [];
  if (day === 0 || day === 6) contexts.push({ type: "OCCASION", value: "weekend" });
  const actual = classificationTime(t);
  if (actual && (Number(actual.slice(11, 13)) >= 22 || Number(actual.slice(11, 13)) < 4)) contexts.push({ type: "OCCASION", value: "late-night" });
  return contexts;
}

export function indiaNow(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 19);
}

/** Editing a label must not replace an unverified stored clock with midnight.
 * Preserve the wall-clock for ledger/checkpoint stability, without trusting it. */
export function dateForTransactionEdit(day: string, clock: string, existingDate?: string, clockEdited = false): string {
  if (clock) return `${day}T${clock.length === 5 ? clock + ":00" : clock}`;
  if (!clockEdited && existingDate?.slice(0,10) === day && validWallTime(existingDate)) return existingDate.slice(0,19);
  return `${day}T00:00:00`;
}

/** Unknown clocks are calendar-day facts. Only a verified clock can prove an
 * entry lies later today; a legacy logging clock is not such evidence. */
export function transactionOccurredBy(t: Pick<Transaction, "date" | "timing" | "notes">, now: Date): boolean {
  const cutoff = indiaNow(now);
  if (t.date.slice(0,10) !== cutoff.slice(0,10)) return t.date.slice(0,10) < cutoff.slice(0,10);
  const clock = actualTransactionTime(t);
  return !clock || clock <= cutoff;
}
