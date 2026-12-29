"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { isInvestmentNotice, VERIFIED_ALLOCATION_REASON, type InvestmentNotice } from "@/lib/gmail/investment-notices";
import { isInvestmentDebit, isMutualFundDebit, type Alert } from "@/lib/gmail/alerts";
import { useNotifications } from '@/lib/hooks/use-notifications';
import { useFinance } from "@/lib/hooks/use-finance";
import { refreshDatabase } from "@/lib/data/store";
import { formatMoneyPrecise } from "@/lib/domain/money";
import { InfoButton } from "@/components/ui/info-button";
import { Button, Card, Section } from "@/components/ui/primitives";
import { SelectField } from "@/components/ui/fields";
import { BankIcon } from "@/components/ui/bank-icon";
import { useAddSheet } from "@/components/add/add-sheet-provider";
import { maskFigure, useBalancesHidden, useMoneyText } from "@/lib/hooks/use-privacy";
import { possibleExistingTransactions } from "@/lib/import/identity";
import { alertTimeLabel } from "@/lib/gmail/alert-time";
import { FoodReceipts } from "./food-receipts";
import { GmailBackfill } from './gmail-backfill';
import { suggestedExistingEntry } from "@/lib/gmail/review-list";
import { defaultReviewCategory, paymentReviewBlocker, reviewDefaults } from '@/lib/gmail/review-defaults';
import { isMealCategory } from '@/lib/engine/time-rules';
import type { CategoryReviewState } from '@/lib/gmail/category-review';

interface ReviewMail extends CategoryReviewState { message_id: string; subject: string; reason?: string; candidate?: Alert; category_review?: boolean; transaction_id?: string | null; suppress_suggested_match?:boolean }
type ReviewItem = Omit<ReviewMail, "candidate"> & { candidate?: Alert | InvestmentNotice };
interface Status {
  configured: boolean;
  connection: { email: string; start_date: string; last_synced_at?: string; last_error?: string; more: boolean } | null;
  messages: ReviewItem[];
  reviewCount: number;
  categoryMessages?:ReviewItem[];
  possibleExistingMessages?:ReviewItem[];
  categoryReviewCount?:number;
  possibleExistingCount?:number;
  health?: { state: string; stale: boolean; pending: number; review: number; historicalOutdated: boolean; historicalDiscoveryComplete: boolean; schedule: string;needsReconnect?:boolean;needsSetup?:boolean };
}
async function api(path = "", method = "GET", body?: unknown) {
  const response = await fetch(`/api/gmail${path}`, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not complete Gmail request.");
  return result;
}
function syncNotice(logged: number, matched: number, more: boolean, final = false) {
  const changes = [logged ? `${logged} added` : '', matched ? `${matched} matched` : ''].filter(Boolean).join(' · ');
  return `${changes ? changes + '. ' : ''}${more ? final ? 'More alerts remain. Sync again to continue.' : 'Checking more alerts…' : changes ? 'Sync complete.' : 'No new transactions. Sync complete.'}`;
}
export function GmailPanel() {
  const {refresh:refreshNotifications}=useNotifications();
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [categoriesShown, setCategoriesShown] = useState(8);
  const [startDate, setStartDate] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  async function load() { setStatus(await api()); void refreshNotifications(); }
  useEffect(() => {
    void load().catch(e => setError(e.message));
    const result = new URLSearchParams(window.location.search).get("gmail");
    if (result === "connected") setNotice("Gmail connected. Ready to sync.");
    if (result === 'busy')setError('A Gmail sync is running. Wait for it to finish, then reconnect again; saved progress is preserved.');
    if (result === 'setup')setError('The Google OAuth app configuration needs attention. Reconnecting alone will not fix this server setup issue.');
    if (result === "failed") setError("Connection was not completed. Use the same Gmail address as your app login and allow read-only access.");
  }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await work(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again.");try{await load();}catch{/* Keep the original controlled failure visible. */} }
    finally { setBusy(false); }
  }
  const health = status?.health;
  const healthSummary = health ? [
    health.state === 'error' ? 'Sync needs attention.' : health.state === 'incomplete' ? 'Sync unfinished.' : health.stale ? 'Mailbox check overdue.' : '',
    health.pending > 0 ? `${health.pending} queued.` : '',
    health.review > 0 ? `${health.review} need review.` : '',
  ].filter(Boolean).join(' ') : '';
  return <Section title="Gmail imports" description="Bank alerts and payment confirmations." action={<InfoButton title="Email imports"><p>Confirmed debits, salary credits and posted card refunds can be added automatically. Uncertain payments and possible duplicates need your review.</p><p>Saved category rules guide suggestions. Verified bank times use IST; estimated times are labelled.</p><p>Email checks do not verify bank balances. Compare against a bank or card balance when reconciling.</p></InfoButton>}>
    <Card className="space-y-4 p-4 sm:p-5">
      {(error||status?.connection?.last_error)&&<p role="alert" className="text-sm text-danger">{error||status?.connection?.last_error}</p>}
      {notice && <p role="status" className="text-sm text-ink-secondary">{notice}</p>}
      {!status && !error && <p className="text-sm">Checking connection…</p>}
      {status && !status.configured && <p className="text-sm text-ink-secondary">Email imports are not set up yet.</p>}
      {status?.configured && !status.connection && <>
        <label className="block text-sm">Import alerts from
          <input className="ml-3 rounded-lg border border-line bg-surface p-2" type="date" value={startDate} max={new Date().toISOString().slice(0, 10)} onChange={e => setStartDate(e.target.value)} />
        </label>
        <p className="text-xs text-ink-tertiary">Read-only Gmail access. We keep extracted transaction details, never send or delete emails, and never mark them read. Email bodies are not sent to AI. <Link href="/privacy" className="underline underline-offset-4">Privacy policy</Link></p>
        <Button disabled={busy || !startDate} onClick={() => void run(async () => { const result = await api("/connect", "POST", { startDate }); window.location.assign(result.url); })}>Connect Gmail</Button>
      </>}
      {status?.connection && <>
        <div className="text-sm"><p className="break-all font-medium">{status.connection.email}</p><p className="mt-1 text-ink-secondary">Last checked: {status.connection.last_synced_at ? new Date(status.connection.last_synced_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})+" IST" : "Not yet"}</p></div>
        {status.health && (healthSummary || status.health.historicalOutdated) && <div className="space-y-1 text-xs text-ink-secondary" aria-label="Gmail sync health">
          {healthSummary && <p>{healthSummary}</p>}
          {status.health.historicalOutdated && <p className="text-danger">Older alerts need rechecking. Run “Check for missing transactions” below.</p>}
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void run(async () => {
            let logged = 0, matched = 0, more = true;
            for (let i = 0; i < 6 && more; i++) { const result = await api("/sync", "POST"); logged += result.logged; matched += result.matched ?? 0; more = result.more; setNotice(syncNotice(logged, matched, more)); }
            await refreshDatabase();
            setNotice(syncNotice(logged, matched, more, true));
          })}>{busy ? "Working…" : "Sync now"}</Button>
          <Button variant="quiet" disabled={busy} onClick={() => setDisconnecting(!disconnecting)}>Disconnect</Button>
          {(status.health?.needsReconnect??status.connection.last_error?.startsWith('Reconnect Gmail')) && <Button disabled={busy} onClick={() => void run(async () => { const result = await api("/connect", "POST", { startDate: status.connection!.start_date }); window.location.assign(result.url); })}>Reconnect Gmail</Button>}
        </div>
        <details className="text-xs text-ink-secondary"><summary className="min-h-11 cursor-pointer py-3">Sync details & troubleshooting</summary><div className="space-y-3 pb-2">
          <p>Importing alerts from {status.connection.start_date}. {status.health?.schedule}</p>
          <p>Checks cover supported bank alerts and investment confirmations. Dismissed, unsupported and unresolved emails are not confirmed imports.</p>
          <details><summary className="min-h-9 cursor-pointer py-2">Connection keeps expiring?</summary><p>Google apps in Testing can issue access that expires after seven days. Check <a className="underline" href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">Google Auth Platform → Audience</a>, publish the OAuth app, then reconnect. Google can also revoke access after security or permission changes.</p></details>
        </div></details>
        {disconnecting && <div className="space-y-2 text-sm"><p>Stop automatic imports and revoke Google access? Your saved transactions and duplicate checks stay in the app.</p><Button variant="danger" disabled={busy} onClick={() => void run(async () => { await api("", "DELETE"); setDisconnecting(false); setNotice("Disconnected. Your saved transactions are unchanged."); })}>Disconnect Gmail</Button></div>}
      </>}
      {!!status?.reviewCount && <h3 className="text-sm font-medium">Payments to review ({status.reviewCount})</h3>}
      {status?.messages.map(mail => <ReviewItemRow key={mail.message_id} mail={mail} email={status.connection?.email} disabled={busy} onSaved={async () => { await refreshDatabase(); await load(); }} />)}
      {!!status?.possibleExistingCount&&<details className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-medium">{status.possibleExistingCount} possible matches to review</summary><p className="mt-2 text-xs text-ink-secondary">Link these emails to the correct saved payment to avoid duplicates. Check more than just the amount and date.</p>{status.possibleExistingMessages?.map(mail=><ReviewItemRow key={mail.message_id} mail={mail} email={status.connection?.email} disabled={busy} onSaved={async()=>{await load();await refreshDatabase();}}/>)}</details>}
      {!!status?.categoryReviewCount && <details className="rounded-xl border border-line p-3" onToggle={event => setCategoriesOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-medium">Saved payments to categorize ({status.categoryReviewCount})</summary>
        {categoriesOpen && <div className="mt-2 space-y-3">
          <p className="text-xs text-ink-secondary">Choose a category to update the payment already in your ledger.</p>
          {status.categoryMessages?.slice(0, categoriesShown).map(mail => <ReviewItemRow key={mail.message_id} mail={mail}
            email={status.connection?.email} disabled={busy} onSaved={async () => { await refreshDatabase(); await load(); }} />)}
          {(status.categoryMessages?.length ?? 0) > categoriesShown && <Button size="sm" variant="quiet" onClick={() => setCategoriesShown(value => value + 8)}>Show more</Button>}
        </div>}
      </details>}
      {status?.connection && <><GmailBackfill email={status.connection.email}/><FoodReceipts /></>}

    </Card>
  </Section>;
}

function ReviewItemRow({ mail, email, disabled, onSaved }: { mail: ReviewItem; email?: string; disabled: boolean; onSaved: () => Promise<void> }) {
  if (mail.category_review) return <SavedCategoryRow mail={mail} email={email} disabled={disabled} onSaved={onSaved} />;
  if (isInvestmentNotice(mail.candidate)) return <InvestmentReviewRow mail={mail} notice={mail.candidate} email={email} disabled={disabled} onSaved={onSaved} />;
  const candidate = mail.candidate;
  return <ReviewRow key={`${mail.message_id}:${candidate?.accountId ?? ''}:${candidate?.creditKind ?? ''}`} mail={{...mail, candidate}} email={email} disabled={disabled} onSaved={onSaved} />;
}

function SavedCategoryRow({ mail, email, disabled, onSaved }: { mail: ReviewItem; email?: string; disabled: boolean; onSaved: () => Promise<void> }) {
  const { db, categories, transactionIndex } = useFinance();
  const { open } = useAddSheet();
  const money = useMoneyText();
  const entry = mail.transaction_id ? transactionIndex.originalById.get(mail.transaction_id) : undefined;
  const account = entry?.accountId ? transactionIndex.accountsById.get(entry.accountId) : undefined;
  const confirmed = !!entry && !mail.entryChanged && entry.categoryId !== "adjustment"
    && (entry.type === "EXPENSE" || (entry.type === "INCOME" && entry.isRefund))
    && !(mail.candidate && !isInvestmentNotice(mail.candidate) && isInvestmentDebit(mail.candidate));
  const [chosen, choose] = useState<string>();
  const categoryId = chosen ?? mail.categorySuggestion?.categoryId ?? entry?.categoryId ?? "";
  const options = db?.categories.filter(category => category.id !== "adjustment") ?? [];
  const saveable = confirmed && categoryId !== entry.categoryId && options.some(category => category.id === categoryId);
  const canLearn = saveable && entry.type === "EXPENSE" && categoryId !== "other" && !isMealCategory(categoryId);
  const [learn, setLearn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(action: "log" | "ignore") {
    setBusy(true);
    setError("");
    try {
      await api("/review", "POST", { action, messageId: mail.message_id, accountId: entry?.accountId ?? "",
        type: entry?.type, categoryId, isRefund: entry?.isRefund === true, learnCategory: learn && canLearn });
      await onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save."); }
    finally { setBusy(false); }
  }

  return <div className="space-y-2 border-t border-line pt-3">
    <div className="flex items-start gap-2">
      {account && <BankIcon account={account} />}
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{entry?.description ?? mail.subject}</p>
        <p className="text-xs text-ink-secondary">{entry ? [entry.date.slice(0, 10), account?.name].filter(Boolean).join(" · ") : "Saved entry unavailable"}</p>
      </div>
      {entry && <p className="shrink-0 text-sm font-medium tabular-nums">{money(entry.amount)}</p>}
    </div>
    {confirmed && <SelectField label={mail.categorySuggestion ? "Suggested category" : "Category"} value={categoryId} onChange={event => choose(event.target.value)}>
      <option value="">Choose category</option>
      {options.map(category => <option key={category.id} value={category.id}>{category.parentId ? `${categories.nameOf(category.parentId)} / ` : ""}{category.name}</option>)}
    </SelectField>}
    {canLearn && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={learn} onChange={event => setLearn(event.target.checked)} />Use this category for this payee again</label>}
    {entry && !confirmed && <p className="text-xs text-ink-secondary">Open the current ledger entry to make changes.</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {confirmed && <Button size="sm" disabled={disabled || busy || !saveable} onClick={() => void save("log")}>Save category</Button>}
      {entry && <Button size="sm" variant="quiet" disabled={disabled || busy} onClick={() => open({ transaction: entry })}>Edit saved entry</Button>}
      <Button size="sm" variant="quiet" disabled={disabled || busy} onClick={() => void save("ignore")}>Keep current</Button>
      <a className="self-center text-xs underline" target="_blank" rel="noreferrer" href={"https://mail.google.com/mail/u/?authuser=" + encodeURIComponent(email ?? "") + "#all/" + mail.message_id}>View email</a>
    </div>
  </div>;
}

function InvestmentReviewRow({ mail, notice, email, disabled, onSaved }: { mail: ReviewItem; notice: InvestmentNotice; email?: string; disabled: boolean; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <div className="space-y-3 border-t border-line pt-4">
    <p className="text-sm font-medium">{notice.scheme}</p>
    <p className="text-xs text-ink-tertiary">{notice.provider} · {notice.kind === "investment-allocation" ? "Allocation confirmation" : "Upcoming SIP"}</p>
    {notice.netAmount !== undefined && <p className="text-sm">{formatMoneyPrecise(notice.netAmount)} allocated{notice.units ? ` · ${notice.units} units` : ""}</p>}
    {notice.orderId && <p className="break-all text-xs text-ink-tertiary">Order: {notice.orderId}</p>}
    <p className="text-sm text-ink-secondary">{mail.reason}</p>
    {notice.kind === "investment-allocation" && notice.provider === "Groww" && mail.reason === VERIFIED_ALLOCATION_REASON &&
      <Link className="block text-sm font-medium text-accent underline" href="/money#investments">Record or link bank debit</Link>}
    <a className="text-sm underline" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(email ?? "")}#all/${mail.message_id}`}>View original email</a>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div><Button size="sm" variant="quiet" disabled={disabled || busy} onClick={() => {
      setBusy(true); setError("");
      void api("/review", "POST", { action: "ignore", messageId: mail.message_id }).then(onSaved)
        .catch(e => setError(e instanceof Error ? e.message : "Could not save.")).finally(() => setBusy(false));
    }}>Dismiss email</Button></div>
  </div>;
}

function ReviewRow({ mail, email, disabled, onSaved }: { mail: ReviewMail; email?: string; disabled: boolean; onSaved: () => Promise<void> }) {
  const { db, categories } = useFinance();
  const { open } = useAddSheet();
  const hidden = useBalancesHidden();
  const a = mail.candidate;
  const money = (amount: number) => hidden ? maskFigure(formatMoneyPrecise(amount)) : formatMoneyPrecise(amount);
  const defaults = reviewDefaults(a);
  const investmentDebit = !!a && isInvestmentDebit(a);
  const mutualFund = !!a && isMutualFundDebit(a);
  const accounts = db?.accounts.filter(account => account.isActive && (!investmentDebit || account.type === "BANK")) ?? [];
  const holdings = investmentDebit ? db?.investments.filter(holding => holding.isActive && (!mutualFund || holding.kind === "MUTUAL_FUND")) ?? [] : [];
  const options = db?.categories.filter(category => category.id !== "adjustment") ?? [];
  const [kind, setKind] = useState(defaults.kind);
  const [chosenAccount, setAccountId] = useState<string>();
  const observed = accounts.find(account => account.id === a?.accountId);
  const incomingTransfer = a?.direction === "credit" && kind === "TRANSFER";
  const accountId = incomingTransfer ? (chosenAccount === observed?.id ? "" : chosenAccount ?? "") : observed?.id ?? chosenAccount ?? "";
  const [chosenDestination, setToAccountId] = useState<string>();
  const toAccountId = incomingTransfer && observed ? observed.id : chosenDestination ?? defaults.toAccountId;
  const [chosenHolding, setHolding] = useState<string>();
  const investmentId = chosenHolding ?? (holdings.length === 1 ? holdings[0]!.id : "");
  const [chosenCategory, setCategoryId] = useState<string>();
  const categoryId = chosenCategory ?? defaultReviewCategory(options, a?.classification?.categoryId, a?.categoryId);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [existingTransactionId, setExistingTransactionId] = useState(() => mail.suppress_suggested_match ? "" : (suggestedExistingEntry(a, db?.transactions ?? []) ?? ""));
  const [remember, setRemember] = useState(false);
  const [learnCategory, setLearnCategory] = useState(false);
  const [refundPosted, setRefundPosted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const matchingAccountId = a?.accountId || (a?.direction === "credit" && kind === "TRANSFER" ? toAccountId : accountId);
  const nearby = a && matchingAccountId ? possibleExistingTransactions(db?.transactions ?? [], matchingAccountId, a.amount, a.date, a.direction, a.reference) : [];
  const candidates = investmentDebit ? nearby.filter(t => t.type === "INVESTMENT") : nearby;
  const accountUnavailable = !!db && !!a?.accountId && !observed;
  const blocker = accountUnavailable ? "The account matched by this email is unavailable. Check it in Money → Accounts."
    : paymentReviewBlocker({ accountId, kind, categoryId, toAccountId, investmentId,
      refundNeedsConfirmation: a?.refundStatus === "initiated" && !refundPosted });
  const canLearn = kind === "EXPENSE" && !!categoryId && categoryId !== "other" && !isMealCategory(categoryId);
  const existingMatch = candidates.some(t => t.id === existingTransactionId);

  async function submit(action: "log" | "ignore" | "match") {
    setBusy(true);
    setError("");
    try {
      if (action === "log" && remember && kind !== "TRANSFER") await api("/mapping", "POST", { messageId: mail.message_id, accountId });
      await api("/review", "POST", { action, messageId: mail.message_id,
        accountId: action === "match" ? matchingAccountId : accountId, categoryId,
        type: kind === "REFUND" ? "INCOME" : kind, isRefund: kind === "REFUND", toAccountId,
        allowDuplicate, existingTransactionId, investmentId, learnCategory: learnCategory && canLearn, refundPosted });
      await onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save."); }
    finally { setBusy(false); }
  }

  return <div className="space-y-3 rounded-xl border border-line p-3">
    <div className="flex items-start gap-2">
      {a && <BankIcon account={observed ?? { name: a.bank, type: a.instrument === "credit_card" ? "CREDIT_CARD" : "BANK" }} />}
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{a?.merchant || mail.subject}</p>
        {a && <p className="text-xs text-ink-secondary">{[a.date, a.bank, a.tail ? "••" + a.tail : ""].filter(Boolean).join(" · ")}</p>}
      </div>
      {a && <p className="shrink-0 text-sm font-medium tabular-nums">{money(a.amount)}</p>}
    </div>
    {a && <p className="text-xs text-ink-tertiary">{alertTimeLabel({ timeSource: a.timeSource ?? "unknown", timeConfidence: a.timeConfidence ?? "unknown", occurredAt: a.occurredAt })}</p>}
    <p className="text-sm text-ink-secondary">{mail.reason || "Check these details before adding."}</p>
    {a?.refundStatus === "initiated" && <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={refundPosted} onChange={e => setRefundPosted(e.target.checked)} />
      I verified this refund posted on {a.date}.
    </label>}
    {investmentDebit && nearby.some(t => t.type !== "INVESTMENT") && <Link className="block text-sm underline" href="/transactions">Correct the existing payment to Invested</Link>}
    {investmentDebit && !holdings.length && <Link className="block text-sm underline" href="/money#investments">Add a holding in Investments</Link>}
    <a className="text-sm underline" target="_blank" rel="noreferrer" href={"https://mail.google.com/mail/u/?authuser=" + encodeURIComponent(email ?? "") + "#all/" + mail.message_id}>View original email</a>
    {a && <>
      <div className="grid gap-2 sm:grid-cols-2">
        {investmentDebit ? <span className="self-center text-sm font-medium">Invested</span> : <SelectField label="Transaction type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">Choose type</option>
          {a.direction === "debit" ? <option value="EXPENSE">Expense</option> : <><option value="INCOME">Income</option><option value="REFUND">Refund</option></>}
          <option value="TRANSFER">Transfer / card repayment</option>
        </SelectField>}
        <SelectField label={kind === "TRANSFER" ? "From account" : "Account"} disabled={accountUnavailable || (!!observed && !incomingTransfer)} value={accountId} onChange={e => setAccountId(e.target.value)}>
          <option value="">Choose account</option>{accounts.filter(item => !incomingTransfer || item.id !== observed?.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>
        {investmentDebit && <SelectField label="Investment holding" value={investmentId} onChange={e => setHolding(e.target.value)}>
          <option value="">Choose holding</option>{holdings.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>}
        {kind === "TRANSFER" && <SelectField label="Destination account" disabled={incomingTransfer && !!observed} value={toAccountId} onChange={e => setToAccountId(e.target.value)}>
          <option value="">Choose destination</option>{accounts.filter(item => item.id !== accountId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>}
        {(kind === "EXPENSE" || kind === "REFUND") && <SelectField label="Category" value={categoryId} onChange={e => setCategoryId(e.target.value)}>
          <option value="">Choose category</option>{options.map(item => <option key={item.id} value={item.id}>{item.parentId ? categories.nameOf(item.parentId) + " / " : ""}{item.name}</option>)}
        </SelectField>}
      </div>
      {!!candidates.length && <div className="space-y-2 rounded-lg bg-surface-sunken p-2.5">
        <SelectField label="Possible match in the ledger" value={existingTransactionId} onChange={e => setExistingTransactionId(e.target.value)}>
          <option value="">Choose a saved payment</option>
          {candidates.map(t => <option key={t.id} value={t.id}>{t.description} · {t.date.slice(0, 10)} · {money(t.amount)}</option>)}
        </SelectField>
        <Button size="sm" disabled={disabled || busy || !existingMatch} onClick={() => void submit("match")}>Link saved payment</Button>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={allowDuplicate} onChange={e => setAllowDuplicate(e.target.checked)} />I verified this is a separate payment</label>
      </div>}
      <details className="text-xs text-ink-secondary">
        <summary className="cursor-pointer py-2">Import options</summary>
        <div className="space-y-2">
          {canLearn && <label className="flex items-center gap-2"><input type="checkbox" checked={learnCategory} onChange={e => setLearnCategory(e.target.checked)} />Use this category for this payee again</label>}
          {kind !== "TRANSFER" && <label className="flex items-center gap-2"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />Remember this bank account or card</label>}
          {!candidates.length && <label className="flex items-center gap-2"><input type="checkbox" checked={allowDuplicate} onChange={e => setAllowDuplicate(e.target.checked)} />I verified this is a separate payment</label>}
          {a.classification && <p>{a.classification.reason}</p>}
        </div>
      </details>
    </>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {a && blocker && <p className="text-xs text-ink-secondary">{blocker}</p>}
    {accountUnavailable && <Link className="text-sm underline" href="/money#accounts">Open accounts</Link>}
    <div className="flex flex-wrap gap-2">
      {a ? <Button size="sm" disabled={disabled || busy || !!blocker || (!!candidates.length && !allowDuplicate)} onClick={() => void submit("log")}>{investmentDebit ? "Save investment" : "Add to ledger"}</Button>
        : <Button size="sm" disabled={disabled || busy} onClick={() => open()}>Enter manually</Button>}
      <Button size="sm" variant="quiet" disabled={disabled || busy} onClick={() => void submit("ignore")}>Dismiss email</Button>
    </div>
  </div>;
}
