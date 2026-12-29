"use client";

import { ReceiptDetails } from "@/components/transactions/receipt-details";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { UNCATEGORISED_ID } from "@/lib/domain/categories";
import { contextLabel } from "@/lib/domain/contexts";
import { formatFullDate, toDateInputValue } from "@/lib/domain/dates";
import { classificationTime, dateForTransactionEdit, indiaNow, timingFor, UNKNOWN_TIMING } from "@/lib/domain/transaction-time";
import { timedMealCategory } from "@/lib/engine/time-rules";
import { formatMoney, formatMoneyPrecise, parseAmountInput } from "@/lib/domain/money";
import { mutualFundBank } from "@/lib/domain/investment-funding";
import type {
  Transaction,
  TransactionContext,
  TransactionType,
} from "@/lib/domain/types";
import {
  addTransaction,
  deleteTransaction,
  recordSplits,
  restoreTransaction,
  updateTransaction,
  type TransactionDraft,
} from "@/lib/data/actions";
import { canQuickSave, parseExpenseInput } from "@/lib/engine/parser";
import {
  shouldAskForHelp,
  suggestClassification,
  type Suggestion,
} from "@/lib/data/ai-classifier";
import { useFinance } from "@/lib/hooks/use-finance";
import { cn } from "@/lib/utils";
import { Amount } from "@/components/ui/amount";
import { SegmentedControl, TextField } from "@/components/ui/fields";
import { Button, Chip, SelectableChip } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  AccountPicker,
  CategoryPicker,
  ContextPicker,
  PersonPicker,
  TypePicker,
} from "@/components/pickers/pickers";
import type { AddSheetOptions } from "./add-sheet-provider";

/**
 * Even split of a total across you + N other people, in paise.
 *
 * You (the payer) absorb the rounding remainder rather than splitting paisa
 * fractionally — simplest deterministic rule, stated once here.
 */
function computeSplitShares(totalPaise: number, otherCount: number) {
  const peopleCount = otherCount + 1;
  if (peopleCount <= 1 || totalPaise <= 0) {
    return { yourShare: totalPaise, otherShare: 0 };
  }
  const otherShare = Math.floor(totalPaise / peopleCount);
  const yourShare = totalPaise - otherShare * otherCount;
  return { yourShare, otherShare };
}

/**
 * The add-expense experience (spec §12, §13, §38).
 *
 * The design goal is a few seconds, one hand, no navigation. You type
 * "2400 dinner with friends", the app shows you what it understood, you tap
 * Save. There is no category screen, no subcategory screen and no payment
 * method screen in that path — everything is inferred and every inference is
 * visible and one tap away from being corrected.
 *
 * The detail controls exist, but they are collapsed behind "More" so the
 * common case stays a single line of text.
 */

/**
 * What the sheet looks like per direction.
 *
 * The quick-log bar offers three things money does — arrives, moves, leaves —
 * so opening the same anonymous "Add" for all three throws that choice away.
 * Each direction gets its own title, example and starters.
 */
const DIRECTION_PRESETS: Record<
  "EXPENSE" | "INCOME" | "TRANSFER",
  { title: string; placeholder: string; entries: { label: string; text: string }[] }
> = {
  EXPENSE: {
    title: "Add expense",
    placeholder: "2400 dinner with friends",
    entries: [
      { label: "Food", text: "lunch" },
      { label: "Cab", text: "uber" },
      { label: "Coffee", text: "coffee" },
      { label: "Groceries", text: "groceries" },
      { label: "Movie", text: "movie" },
      { label: "Drinks", text: "drinks with friends" },
    ],
  },
  INCOME: {
    title: "Money in",
    placeholder: "50000 salary",
    entries: [
      { label: "Salary", text: "salary" },
      { label: "Refund", text: "refund from" },
      { label: "Interest", text: "interest" },
      { label: "Cashback", text: "cashback" },
      { label: "Freelance", text: "freelance" },
    ],
  },
  TRANSFER: {
    title: "Move money",
    placeholder: "20000 to HSBC card",
    entries: [
      { label: "Pay card", text: "paid to card" },
      { label: "To savings", text: "transferred to savings" },
      { label: "To goal", text: "transferred to" },
    ],
  },
};

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: "EXPENSE", label: "Spent" },
  { value: "INCOME", label: "Earned" },
  { value: "INVESTMENT", label: "Invested" },
  { value: "TRANSFER", label: "Moved" },
];

interface DraftState {
  type: TransactionType;
  amountText: string;
  description: string;
  categoryId: string;
  contexts: TransactionContext[];
  accountId?: string;
  toAccountId?: string;
  merchant?: string;
  investmentId?: string;
  isRefund: boolean;
  reversesTransactionId?: string;
  notes: string;
  date: string;
  clock: string;
  timing: Transaction["timing"];
}

export function AddTransactionSheet({
  open,
  onClose,
  options,
  onLinkMoney,
  onLinkSubscription,
}: {
  open: boolean;
  onClose: () => void;
  options: AddSheetOptions;
  onLinkMoney?: (id:string)=>void;
  onLinkSubscription?: (id:string)=>void;
}) {
  const { db, categories } = useFinance();
  const toast = useToast();
  const editing = options.transaction;

  const [text, setText] = useState(options.initialText ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // Keyed on the direction chosen rather than the live type, so the sheet
  // does not rename itself under you while you are typing into it.
  const preset = DIRECTION_PRESETS[options.initialType ?? "EXPENSE"];
  // A transfer with no destination is what silently overstated a card's
  // balance, so its account pickers start visible instead of folded away.
  const [showDetail, setShowDetail] = useState(
    Boolean(editing) || options.initialType === "TRANSFER",
  );
  const [panel, setPanel] = useState<
    "category" | "type" | "context" | "account" | "toAccount" | null
  >(null);
  const [touched, setTouched] = useState<Set<keyof DraftState>>(new Set());
  /**
   * The direction tapped on the quick-log bar.
   *
   * Held apart from `touched` because it is a weaker claim than a hand edit:
   * it outranks the parser's guess from free text, but loses to a bank alert
   * that states the direction outright. Folding it into `touched` made a
   * manual type change get overwritten on the next keystroke.
   */
  const directionLock = options.initialType;
  const inputRef = useRef<HTMLInputElement>(null);

  // ---- Split with… ---------------------------------------------------------
  // New entries only (spec-consistent scoping: retro-splitting an already
  // saved transaction is a different, riskier operation — not this sheet).
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitPersonIds, setSplitPersonIds] = useState<string[]>([]);
  const people = db?.people ?? [];

  const [draft, setDraft] = useState<DraftState>(() =>
    editing
      ? {
          type: editing.type,
          amountText: String(editing.amount / 100),
          description: editing.description,
          categoryId: editing.categoryId ?? UNCATEGORISED_ID,
          contexts: editing.contexts,
          accountId: editing.accountId,
          toAccountId: editing.toAccountId,
          merchant: editing.merchant,
          investmentId: editing.investmentId,
          isRefund: editing.isRefund ?? false,
          reversesTransactionId: editing.reversesTransactionId,
          notes: editing.notes ?? "",
          date: toDateInputValue(editing.date),
          clock: classificationTime(editing)?.slice(11,19) ?? "",
          timing: timingFor(editing),
        }
      : {
          type: options.initialType ?? "EXPENSE",
          amountText: "",
          description: "",
          categoryId: UNCATEGORISED_ID,
          contexts: [],
          accountId: db?.accounts.find((a) => a.isDefault)?.id,
          isRefund: false,
          notes: "",
          date: indiaNow().slice(0,10),
          clock: indiaNow().slice(11,19),
          timing: { source: "logged", precision: "estimated", timezone: "Asia/Kolkata" },
        },
  );

  const markTouched = (field: keyof DraftState) =>
    setTouched((current) => new Set(current).add(field));

  const patch = (changes: Partial<DraftState>) =>
    setDraft((current) => ({ ...current, ...changes }));

  // ---- Live interpretation ------------------------------------------------
  const parsed = useMemo(() => {
    if (editing || !text.trim()) return null;
    return parseExpenseInput(text, {
      rules: db?.rules ?? [],
      date: new Date(draft.date + "T12:00:00"),
      actualTime: draft.clock ? `${draft.date}T${draft.clock.length === 5 ? draft.clock + ":00" : draft.clock}` : undefined,
      accounts: db?.accounts ?? [],
      recentTransactions: db?.transactions ?? [],
    });
  }, [text, db?.rules, db?.accounts, db?.transactions, editing, draft.date, draft.clock]);

  /**
   * The parser drives the draft, but only for fields the user hasn't taken
   * over. Once you correct the category by hand, further typing must not
   * silently undo your correction.
   */
  useEffect(() => {
    if (!parsed) return;
    setDraft((current) => {
      const next = { ...current };
      if (!touched.has("amountText") && parsed.amount !== null) {
        next.amountText = String(parsed.amount / 100);
      }
      if (!touched.has("categoryId")) next.categoryId = parsed.categoryId;
      if (!touched.has("contexts")) next.contexts = parsed.contexts;
      if (!touched.has("merchant")) next.merchant = parsed.merchant;
      if (!touched.has("type")) {
        // A bank alert states the direction as fact, so it outranks the
        // button tapped a moment earlier. Free text does not — there the
        // tapped direction stands. A hand edit beats both.
        const fromBankSms = parsed.date !== undefined;
        next.type = fromBankSms ? parsed.type : (directionLock ?? parsed.type);
      }
      // The message says when it happened; that beats "today".
      if (!touched.has("date") && parsed.date) next.date = parsed.date;
      if (!touched.has("clock") && parsed.date) {
        next.clock = parsed.occurredAt?.slice(11,19) ?? "";
        next.timing = parsed.timing ?? UNKNOWN_TIMING;
      }
      if (!touched.has("description")) next.description = parsed.description;
      // Only a resolved transfer/card-payment shape ever sets these — a
      // plain expense/income phrase leaves accountId as whatever "paid
      // with" already held, and clears toAccountId entirely.
      if (!touched.has("accountId")) {
        next.accountId =
          parsed.type === "TRANSFER" || parsed.date ? parsed.accountId : current.accountId;
      }
      if (!touched.has("toAccountId")) {
        next.toAccountId = parsed.type === "TRANSFER" ? parsed.toAccountId : undefined;
      }
      if (!touched.has("isRefund")) {
        next.isRefund = parsed.type === "INCOME" && Boolean(parsed.isRefund);
      }
      return next;
    });
  }, [parsed, touched, directionLock]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [open]);

  function toggleSplit() {
    if (splitEnabled) {
      setSplitEnabled(false);
      setSplitPersonIds([]);
    } else {
      setSplitEnabled(true);
    }
  }

  // ---- Assistant fallback -------------------------------------------------
  /**
   * Asks the model for a second opinion, but only for the tail the rule engine
   * genuinely cannot reach (see `shouldAskForHelp`). The deterministic guess is
   * already on screen and stays authoritative — this arrives late and waits to
   * be tapped rather than rewriting the sheet under the user's hands.
   *
   * Debounced so it fires once you stop typing, not once per keystroke.
   */
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [requestedSuggestion,setRequestedSuggestion]=useState<string|null>(null);
  const [canSuggest,setCanSuggest]=useState(false);
  useEffect(()=>{
    if(!open||editing||!process.env.NEXT_PUBLIC_SUPABASE_URL)return;
    const controller=new AbortController();
    fetch('/api/ai/insights',{signal:controller.signal}).then(async r=>r.ok?await r.json():null).then(data=>setCanSuggest(data?.configured===true)).catch(()=>{});
    return()=>controller.abort();
  },[open,editing]);
  useEffect(()=>setRequestedSuggestion(null),[text]);

  useEffect(() => {
    setSuggestion(null);
    if (editing || !parsed || !shouldAskForHelp(parsed)||requestedSuggestion!==text) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void suggestClassification(text, controller.signal).then((result) => {
        // Ignore anything that agrees with the parser — showing "the assistant
        // also thinks Uncategorised" is noise, not help.
        if (result && result.categoryId !== parsed.categoryId) {
          setSuggestion(result);
        }
      });
    }, 650);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, parsed, editing,requestedSuggestion]);

  function applySuggestion(accepted: Suggestion) {
    // Marking these touched is what makes the save count as a correction, so
    // `learnFromEntry` writes a local rule and this phrase never needs the
    // model again.
    patch({
      categoryId: accepted.categoryId,
      contexts: [...draft.contexts, ...accepted.contexts].filter(
        (context, index, all) =>
          all.findIndex((c) => c.value === context.value) === index,
      ),
      merchant: accepted.merchant ?? draft.merchant,
    });
    markTouched("categoryId");
    markTouched("contexts");
    setSuggestion(null);
  }

  const amount = parseAmountInput(draft.amountText) ?? 0;
  const isExpense = draft.type === "EXPENSE";
  /** A bank alert (it carries a stated date) disagreeing with the tapped direction. */
  const smsOverrodeDirection =
    !editing &&
    parsed?.date !== undefined &&
    directionLock !== undefined &&
    parsed.type !== directionLock &&
    !touched.has("type");
  const accounts = db?.accounts ?? [];
  const needsIncomeAccount = !editing && draft.type === "INCOME"
    && accounts.filter(account => account.isActive && account.type === "BANK").length > 1
    && !(draft.accountId && (touched.has("accountId") || (parsed?.date && parsed.accountId === draft.accountId)));
  const investments = (db?.investments ?? []).filter((i) => i.isActive);

  // For manually linking a refund to what it reverses — last 90 days,
  // most recent first, so the relevant one is usually right there.
  const recentExpenses = useMemo(() => {
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    return (db?.transactions ?? [])
      .filter((t) => t.type === "EXPENSE" && new Date(t.date).getTime() >= cutoff)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 30);
  }, [db?.transactions]);

  const wasCorrected =
    touched.has("categoryId") ||
    touched.has("contexts") ||
    touched.has("merchant") ||
    (draft.type === "TRANSFER" &&
      (touched.has("accountId") || touched.has("toAccountId")));

  const confident = parsed ? canQuickSave(parsed) && !wasCorrected : false;

  const canSave =
    amount > 0 &&
    !needsIncomeAccount &&
    (!parsed?.date || Boolean(draft.accountId)) &&
    (!isExpense || draft.categoryId !== UNCATEGORISED_ID || touched.has("categoryId")) &&
    (draft.type !== "TRANSFER" || Boolean(draft.toAccountId && draft.accountId));

  // ---- Persistence --------------------------------------------------------
  async function handleSave() {
    if (!canSave || saving) return;
    setSaveError("");
    setSaving(true);

    const loggedNow = indiaNow();
    const savedDate = !editing && draft.timing?.source === "logged" && !touched.has("date") ? loggedNow.slice(0,10) : draft.date;
    const savedClock = !editing && draft.timing?.source === "logged" && savedDate === loggedNow.slice(0,10) ? loggedNow.slice(11,19) : draft.clock;
    const clock = savedClock ? (savedClock.length === 5 ? savedClock + ":00" : savedClock) : "00:00:00";
    const when = new Date(dateForTransactionEdit(savedDate, savedClock, editing?.date, touched.has("clock")));
    const timing = draft.clock ? draft.timing : UNKNOWN_TIMING;
    const bankReference = !editing && parsed?.bankReference && parsed.amount === amount
      && parsed.date === savedDate && parsed.type === draft.type && parsed.accountId === draft.accountId
      ? `UPI reference ${parsed.bankReference}` : undefined;

    const payload: TransactionDraft = {
      type: draft.type,
      amount,
      description: draft.description || (isExpense ? "Expense" : "Transaction"),
      date: when,
      timing,
      categoryId: isExpense || draft.type === "INCOME" ? (isExpense && !touched.has("categoryId") ? timedMealCategory(draft.categoryId, savedClock ? `${savedDate}T${clock}` : undefined, draft.description) ?? draft.categoryId : draft.categoryId) : undefined,
      contexts: draft.contexts,
      accountId: draft.accountId,
      toAccountId: draft.toAccountId,
      merchant: draft.merchant,
      investmentId: draft.investmentId,
      isRefund: draft.type === "INCOME" ? draft.isRefund : undefined,
      reversesTransactionId:
        draft.type === "INCOME" ? draft.reversesTransactionId : undefined,
      notes: [draft.notes, bankReference].filter(Boolean).join("; "),
      source: editing ? editing.source : parsed ? "parsed" : "manual",
    };

    try {
      if (editing) {
        await updateTransaction(editing.id, payload, { wasCorrected: true });
        toast.show({
          tone: "success",
          title: `${formatMoney(amount)} updated`,
          detail: summaryLine(draft, categories.pathOf),
        });
      } else {
        const created = await addTransaction(payload, {
          matchedRuleId: parsed?.matchedRuleId,
          wasCorrected,
        });

        let splitDetail = "";
        if (splitEnabled && splitPersonIds.length > 0) {
          const { otherShare } = computeSplitShares(amount, splitPersonIds.length);
          await recordSplits(
            created.id,
            splitPersonIds.map((personId) => ({
              personId,
              direction: "OWED_TO_ME" as const,
              amount: otherShare,
            })),
          );
          splitDetail = ` · split with ${splitPersonIds.length === 1 ? "1 person" : `${splitPersonIds.length} people`}`;
        }

        toast.show({
          tone: "success",
          title: `${formatMoney(amount)} saved`,
          detail: summaryLine(draft, categories.pathOf) + splitDetail,
        });
      }
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Please try again.");
      toast.show({
        tone: "error",
        title: "Couldn't save that",
        detail: error instanceof Error ? error.message : "Please try again",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editing) return;
    setSaving(true);
    try {
      const deleted = await deleteTransaction(editing.id);
      toast.show({
        tone: "info",
        title: "Transaction deleted",
        action: deleted
          ? {
              label: "Undo",
              onClick: () => {
                void restoreTransaction(deleted).catch(error=>toast.show({tone:"error",title:"Could not completely undo deletion",detail:error instanceof Error?error.message:"Reload and review the transaction links."}));
              },
            }
          : undefined,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? "Edit transaction" : preset.title}
      description={
        editing ? undefined : "Type it the way you'd say it out loud"
      }
      size="md"
      footer={
        <div className="flex items-center gap-2">
          {editing && (
            <Button
              variant="danger"
              onClick={handleDelete}
              disabled={saving}
              aria-label="Delete transaction"
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          )}
          <Button
            variant="primary"
            block
            size="lg"
            onClick={handleSave}
            disabled={!canSave || saving}
          >
            {saving ? (
              "Saving…"
            ) : editing ? (
              "Save changes"
            ) : confident ? (
              <>
                <Check className="h-4 w-4" strokeWidth={2.25} />
                Save {formatMoney(amount)}
              </>
            ) : (
              <>
                Save {amount > 0 ? formatMoney(amount) : ""}
                <ArrowRight className="h-4 w-4" strokeWidth={2} />
              </>
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-5 pt-1">
        {saveError && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger break-words">{saveError}</p>}
        {editing?.type==='EXPENSE'&&onLinkSubscription&&<button type="button" onClick={()=>onLinkSubscription(editing.id)} className="min-h-12 w-full rounded-xl border border-line px-4 text-left text-sm font-medium">{editing.recurringId?'View or change subscription link':'Link bill or subscription'}</button>}
        {editing&&['EXPENSE','INCOME'].includes(editing.type)&&!editing.isRefund&&editing.categoryId!=='adjustment'&&onLinkMoney&&<button type="button" onClick={()=>onLinkMoney(editing.id)} className="flex min-h-12 w-full items-center justify-between rounded-xl border border-accent/30 bg-accent-soft px-4 text-left text-sm font-medium text-accent">{editing.type==='EXPENSE'?'Link received money':'Link money'}<span aria-hidden="true">↗</span></button>}
        {/* Amount is the loudest thing on the sheet. */}
        <div className="flex min-h-[68px] items-center justify-center pt-1">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={amount > 0 ? "value" : "placeholder"}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              {amount > 0 ? (
                // Never masked: this is the figure you are typing right now,
                // and you have to be able to check it before saving.
                <Amount value={amount} size="xl" revealed />
              ) : (
                <span className="display-figure text-[clamp(1.75rem,5vw,2.25rem)] font-semibold text-ink-faint">
                  ₹0
                </span>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {!editing && (
          <TextField
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && canSave) {
                e.preventDefault();
                void handleSave();
              }
            }}
            placeholder={preset.placeholder}
            aria-label="Describe the transaction"
            autoComplete="off"
            className="h-12 text-[16px]"
            data-autofocus
          />
        )}

        {!editing && draft.type === "EXPENSE" && <p className="text-[12px] text-ink-tertiary">Add #labels to track a trip or project, for example “450 lunch #goa-trip”.</p>}

        {/* Quick starters, only while the field is untouched. */}
        <AnimatePresence initial={false}>
          {!editing && !text.trim() && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="flex flex-wrap gap-1.5">
                {preset.entries.map((entry) => (
                  <SelectableChip
                    key={entry.label}
                    onClick={() => {
                      setText(`${entry.text} `);
                      inputRef.current?.focus();
                    }}
                  >
                    {entry.label}
                  </SelectableChip>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/*
          When a pasted bank alert contradicts the direction just tapped, the
          alert wins — but silently changing what someone chose two seconds
          ago is how an app loses trust, so it says so.
        */}
        {smsOverrodeDirection && (
          <p className="text-[12.5px] leading-relaxed text-ink-secondary">
            That message reads as{" "}
            <span className="font-medium text-ink">
              {draft.type === "INCOME"
                ? "money in"
                : draft.type === "TRANSFER"
                  ? "money moved"
                  : "money out"}
            </span>
            , so it&rsquo;s been set that way. Tap the type below to change it.
          </p>
        )}

        {/* What the app understood. Every chip here is tappable. */}
        {(amount > 0 || draft.categoryId !== UNCATEGORISED_ID || editing) && (
          <Interpretation
            draft={draft}
            parsedConfidence={parsed?.confidence ?? null}
            reasons={parsed?.reasons ?? []}
            categoryName={categories.groupNameOf(draft.categoryId)}
            typeName={
              draft.categoryId.includes(".")
                ? categories.nameOf(draft.categoryId)
                : undefined
            }
            hasTypes={
              categories.leavesOf(
                categories.groupOf(draft.categoryId)?.id ?? draft.categoryId,
              ).length > 0
            }
            accountName={needsIncomeAccount ? undefined : accounts.find((a) => a.id === draft.accountId)?.name}
            toAccountName={accounts.find((a) => a.id === draft.toAccountId)?.name}
            onEditCategory={() => setPanel("category")}
            onEditType={() => setPanel("type")}
            onEditContexts={() => setPanel("context")}
            onEditAccount={() => setPanel("account")}
            onEditToAccount={() => setPanel("toAccount")}
            // Salary has no category worth picking. A refund does: it nets
            // against the bucket the original spending came out of.
            showCategory={isExpense || (draft.type === "INCOME" && draft.isRefund)}
          />
        )}

        {/* Second opinion, only when the rule engine came up short. */}
        <AnimatePresence initial={false}>
          {canSuggest&&!editing&&parsed&&shouldAskForHelp(parsed)&&requestedSuggestion!==text&&!touched.has('categoryId')&&<button type="button" className="min-h-11 text-sm text-accent" onClick={()=>setRequestedSuggestion(text)}>Ask AI for a category · sends this description</button>}
          {suggestion && !touched.has("categoryId") && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent-soft/50 p-3"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-ink">
                  Try {categories.pathOf(suggestion.categoryId)}?
                </span>
                <span className="mt-0.5 block text-[12px] text-ink-secondary">
                  {suggestion.reason}
                </span>
              </span>
              <span className="flex shrink-0 gap-1.5">
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => setSuggestion(null)}
                >
                  No
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => applySuggestion(suggestion)}
                >
                  Use it
                </Button>
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Refund reversal suggestion — a prompt, never auto-linked. */}
        <AnimatePresence initial={false}>
          {parsed?.suggestedReversalId &&
            !touched.has("reversesTransactionId") &&
            (() => {
              const original = db?.transactions.find(
                (t) => t.id === parsed.suggestedReversalId,
              );
              if (!original) return null;
              return (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent-soft/50 p-3"
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-ink">
                      Refund for {original.description || original.merchant || "this"}?
                    </span>
                    <span className="mt-0.5 block text-[12px] text-ink-secondary">
                      {formatMoney(original.amount)} on {formatFullDate(original.date)}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      variant="quiet"
                      onClick={() => markTouched("reversesTransactionId")}
                    >
                      No
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        patch({
                          reversesTransactionId: original.id,
                          categoryId: touched.has("categoryId")
                            ? draft.categoryId
                            : (original.categoryId ?? draft.categoryId),
                        });
                        markTouched("reversesTransactionId");
                      }}
                    >
                      Link
                    </Button>
                  </span>
                </motion.div>
              );
            })()}
        </AnimatePresence>

        {/* Alternatives the parser considered — one tap to switch. */}
        {parsed && parsed.alternatives.length > 0 && !touched.has("categoryId") && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12.5px] text-ink-tertiary">Or:</span>
            {parsed.alternatives.slice(0, 3).map((alt) => (
              <SelectableChip
                key={alt}
                onClick={() => {
                  patch({ categoryId: alt });
                  markTouched("categoryId");
                }}
              >
                {categories.pathOf(alt)}
              </SelectableChip>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowDetail((v) => !v)}
          className="flex items-center gap-1 text-[13px] font-medium text-ink-secondary transition-colors hover:text-ink"
          aria-expanded={showDetail}
        >
          <ChevronDown
            className={cn(
              "h-4 w-4 transition-transform duration-200",
              showDetail && "rotate-180",
            )}
            strokeWidth={1.75}
          />
          {showDetail ? "Fewer details" : "More details"}
        </button>

        <AnimatePresence initial={false}>
          {showDetail && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="space-y-4 pb-1">
                <SegmentedControl
                  label="Transaction type"
                  value={draft.type}
                  onChange={(value) => {
                    patch({ type: value });
                    markTouched("type");
                  }}
                  options={TYPE_OPTIONS}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Amount"
                    value={draft.amountText}
                    onChange={(e) => {
                      patch({ amountText: e.target.value });
                      markTouched("amountText");
                    }}
                    inputMode="decimal"
                    prefix="₹"
                    className="tnum"
                  />
                  <TextField
                    label="Date"
                    type="date"
                    value={draft.date}
                    max={toDateInputValue(new Date())}
                    onChange={(e) => { const backdatedLog = draft.timing?.source === "logged" && e.target.value !== indiaNow().slice(0,10); patch({ date: e.target.value, ...(backdatedLog ? { clock: "", timing: UNKNOWN_TIMING } : {}) }); markTouched("date"); markTouched("clock"); }}
                  />
                </div>

                <details className="text-sm text-ink-secondary">
                  <summary className="cursor-pointer">Time · {draft.clock ? `${draft.clock.slice(0,5)} IST${draft.timing?.source === "logged" ? " (logged)" : ""}` : "not available"}</summary>
                  <div className="mt-3">
                    <TextField label="Change time (optional, IST)" type="time" value={draft.clock} onChange={e => { patch({ clock: e.target.value, timing: e.target.value ? { source: "user", precision: "exact", timezone: "Asia/Kolkata" } : UNKNOWN_TIMING }); markTouched("clock"); }} />
                  </div>
                </details>

                <TextField
                  label="Description"
                  value={draft.description}
                  onChange={(e) => {
                    patch({ description: e.target.value });
                    markTouched("description");
                  }}
                  placeholder="Dinner with friends"
                />

                <TextField
                  label="Merchant"
                  value={draft.merchant ?? ""}
                  onChange={(e) => {
                    patch({ merchant: e.target.value });
                    markTouched("merchant");
                  }}
                  placeholder="Optional"
                />

                {isExpense && !editing && (
                  <div className="space-y-2 rounded-xl border border-line p-3.5">
                    <button
                      type="button"
                      onClick={toggleSplit}
                      className="flex w-full items-center justify-between text-[13px] font-medium text-ink-secondary"
                    >
                      <span>Split with…</span>
                      <Chip tone={splitEnabled ? "accent" : "neutral"}>
                        {splitEnabled ? "On" : "Off"}
                      </Chip>
                    </button>

                    {splitEnabled && (
                      <div className="space-y-3 pt-1">
                        <PersonPicker
                          value={splitPersonIds}
                          onChange={setSplitPersonIds}
                          people={people}
                        />
                        {splitPersonIds.length > 0 &&
                          (() => {
                            const { yourShare, otherShare } = computeSplitShares(
                              amount,
                              splitPersonIds.length,
                            );
                            return (
                              <p className="text-[12.5px] text-ink-tertiary">
                                You: {formatMoneyPrecise(yourShare)} · each
                                other person: {formatMoneyPrecise(otherShare)}.
                                The full {formatMoneyPrecise(amount)} is
                                recorded as leaving your account — their share
                                is tracked as owed to you under Money → People,
                                and comes back when they settle up.
                              </p>
                            );
                          })()}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="text-[13px] font-medium text-ink-secondary">
                    {draft.type === "TRANSFER"
                      ? "From account"
                      : draft.type === "INCOME"
                        ? "Credited to"
                        : "Paid with"}
                  </p>
                  <AccountPicker
                    accounts={accounts}
                    value={draft.accountId}
                    onChange={(id) => {
                      patch({ accountId: id });
                      markTouched("accountId");
                    }}
                    allowNone
                  />
                </div>

                {draft.type === "TRANSFER" && (
                  <div className="space-y-1.5">
                    <p className="text-[13px] font-medium text-ink-secondary">
                      To account
                    </p>
                    <AccountPicker
                      accounts={accounts.filter((a) => a.id !== draft.accountId)}
                      value={draft.toAccountId}
                      onChange={(id) => {
                        patch({ toAccountId: id });
                        markTouched("toAccountId");
                      }}
                    />
                    <p className="text-[12.5px] text-ink-tertiary">
                      Moving money between accounts is never counted as
                      spending.
                    </p>
                  </div>
                )}

                {draft.type === "INCOME" && (
                  <div className="space-y-2 rounded-xl border border-line p-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        patch({
                          isRefund: !draft.isRefund,
                          reversesTransactionId: draft.isRefund
                            ? draft.reversesTransactionId
                            : undefined,
                        });
                        markTouched("isRefund");
                      }}
                      className="flex w-full items-center justify-between text-[13px] font-medium text-ink-secondary"
                    >
                      <span>This is a refund</span>
                      <Chip tone={draft.isRefund ? "accent" : "neutral"}>
                        {draft.isRefund ? "On" : "Off"}
                      </Chip>
                    </button>

                    {draft.isRefund && (
                      <div className="space-y-2 pt-1">
                        <p className="text-[12.5px] text-ink-tertiary">
                          Link the expense it reverses, so it nets out of that
                          category instead of counting as new income.
                          Optional.
                        </p>
                        <div className="flex gap-1.5 overflow-x-auto pb-1">
                          {recentExpenses.map((t) => (
                            <SelectableChip
                              key={t.id}
                              selected={draft.reversesTransactionId === t.id}
                              onClick={() =>
                                patch({
                                  reversesTransactionId:
                                    draft.reversesTransactionId === t.id
                                      ? undefined
                                      : t.id,
                                })
                              }
                            >
                              {t.description || t.merchant || "Expense"} ·{" "}
                              {formatMoney(t.amount)} · {formatFullDate(t.date)}
                            </SelectableChip>
                          ))}
                          {recentExpenses.length === 0 && (
                            <p className="text-[12.5px] text-ink-tertiary">
                              No recent expenses to link.
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {draft.type === "INVESTMENT" && investments.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[13px] font-medium text-ink-secondary">
                      Investment
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {investments.map((investment) => (
                        <SelectableChip
                          key={investment.id}
                          selected={investment.id === draft.investmentId}
                          onClick={() => {
                            const bank = investment.kind === "MUTUAL_FUND" && !editing && !parsed?.date && !touched.has("accountId")
                              ? mutualFundBank(db?.profile, db?.accounts ?? []) : undefined;
                            patch({ investmentId: investment.id, ...(bank ? { accountId: bank.id } : {}) });
                          }}
                        >
                          {investment.name}
                        </SelectableChip>
                      ))}
                    </div>
                  </div>
                )}

                {editing && <ReceiptDetails transactionId={editing.id} />}

                <TextField
                  label="Notes"
                  value={draft.notes}
                  onChange={(e) => patch({ notes: e.target.value })}
                  placeholder="Optional"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Correction panels, stacked above the sheet. Progressive: picking a
          category that has Type children cascades straight into the Type
          panel, matching the two-step flow the add flow is built around. */}
      <Sheet
        open={panel === "category"}
        onClose={() => setPanel(null)}
        title="Category"
        size="md"
      >
        <CategoryPicker
          value={categories.groupOf(draft.categoryId)?.id ?? draft.categoryId}
          onChange={(id) => {
            patch({ categoryId: id });
            markTouched("categoryId");
            setPanel(categories.leavesOf(id).length > 0 ? "type" : null);
          }}
        />
      </Sheet>

      <Sheet
        open={panel === "type"}
        onClose={() => setPanel(null)}
        title="Type"
        description={`What kind of ${categories.groupNameOf(draft.categoryId).toLowerCase()}?`}
        size="md"
      >
        <TypePicker
          categoryId={categories.groupOf(draft.categoryId)?.id ?? draft.categoryId}
          value={draft.categoryId}
          onChange={(id) => {
            patch({ categoryId: id });
            markTouched("categoryId");
            setPanel(null);
          }}
        />
      </Sheet>

      <Sheet
        open={panel === "context"}
        onClose={() => setPanel(null)}
        title="Context"
        description="Who you were with and what it involved"
        size="md"
        footer={
          <Button variant="primary" block onClick={() => setPanel(null)}>
            Done
          </Button>
        }
      >
        <ContextPicker
          value={draft.contexts}
          categoryId={draft.categoryId}
          onChange={(contexts) => {
            patch({ contexts });
            markTouched("contexts");
          }}
        />
      </Sheet>

      <Sheet
        open={panel === "account"}
        onClose={() => setPanel(null)}
        title={draft.type === "INCOME" ? "Credited to" : "From account"}
        size="md"
      >
        <AccountPicker
          accounts={accounts}
          value={draft.accountId}
          onChange={(id) => {
            patch({ accountId: id });
            markTouched("accountId");
            setPanel(null);
          }}
        />
      </Sheet>

      <Sheet
        open={panel === "toAccount"}
        onClose={() => setPanel(null)}
        title="To account"
        size="md"
      >
        <AccountPicker
          accounts={accounts.filter((a) => a.id !== draft.accountId)}
          value={draft.toAccountId}
          onChange={(id) => {
            patch({ toAccountId: id });
            markTouched("toAccountId");
            setPanel(null);
          }}
        />
      </Sheet>
    </Sheet>
  );
}

function summaryLine(
  draft: DraftState,
  pathOf: (id: string | undefined) => string,
): string {
  const parts = [pathOf(draft.categoryId).replace(" › ", " · ")];
  for (const context of draft.contexts) {
    if (context.value === "weekend" || context.value === "late-night") continue;
    parts.push(contextLabel(context.value));
  }
  return parts.join(" · ");
}

/**
 * The interpretation strip — the heart of the trust model.
 *
 * The user should never wonder what the app decided on their behalf. Every
 * inference is on screen before saving, and each one is a button.
 */
function Interpretation({
  draft,
  parsedConfidence,
  reasons,
  categoryName,
  typeName,
  hasTypes,
  accountName,
  toAccountName,
  onEditCategory,
  onEditType,
  onEditContexts,
  onEditAccount,
  onEditToAccount,
  showCategory,
}: {
  draft: DraftState;
  parsedConfidence: number | null;
  reasons: string[];
  categoryName: string;
  /** The chosen Type's own name, if the category has one and it's set. */
  typeName?: string;
  /** Whether the category has any Type children at all. */
  hasTypes: boolean;
  /** Resolved "from" account name, for a TRANSFER. */
  accountName?: string;
  /** Resolved "to" account name, for a TRANSFER. */
  toAccountName?: string;
  onEditCategory: () => void;
  onEditType: () => void;
  onEditContexts: () => void;
  onEditAccount: () => void;
  onEditToAccount: () => void;
  showCategory: boolean;
}) {
  const uncertain = parsedConfidence !== null && parsedConfidence < 0.82;
  const visibleContexts = draft.contexts.filter(
    (c) => c.value !== "weekend" && c.value !== "late-night",
  );
  const derived = draft.contexts.filter(
    (c) => c.value === "weekend" || c.value === "late-night",
  );

  return (
    <motion.div
      layout
      className={cn(
        "rounded-xl border p-3.5",
        uncertain ? "border-line bg-surface-sunken/60" : "border-line bg-surface",
      )}
    >
      <div className="mb-2.5 flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-ink-tertiary" strokeWidth={1.75} />
        <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-ink-tertiary">
          {uncertain ? "Best guess — check this" : "Understood as"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {showCategory && (
          <SelectableChip selected onClick={onEditCategory}>
            {categoryName}
          </SelectableChip>
        )}
        {showCategory && typeName && (
          <SelectableChip selected onClick={onEditType}>
            {typeName}
          </SelectableChip>
        )}
        {showCategory && !typeName && hasTypes && (
          <SelectableChip onClick={onEditType}>Add type</SelectableChip>
        )}
        {(draft.type === "TRANSFER" || draft.type === "INCOME") && (
          <SelectableChip selected={Boolean(accountName)} onClick={onEditAccount}>
            {draft.type === "INCOME" ? accountName ? `Credited to ${accountName}` : "Choose receiving account" : accountName ?? "From account"}
          </SelectableChip>
        )}
        {draft.type === "TRANSFER" && (
          <SelectableChip selected={Boolean(toAccountName)} onClick={onEditToAccount}>
            {toAccountName ?? "To account"}
          </SelectableChip>
        )}
        {draft.type === "INCOME" && draft.isRefund && (
          <Chip tone="neutral">Refund</Chip>
        )}
        {visibleContexts.map((context) => (
          <SelectableChip
            key={`${context.type}:${context.value}`}
            onClick={onEditContexts}
          >
            {contextLabel(context.value)}
          </SelectableChip>
        ))}
        <SelectableChip onClick={onEditContexts}>
          {visibleContexts.length > 0 ? "Edit context" : "Add context"}
        </SelectableChip>
        {derived.map((context) => (
          <Chip key={context.value} tone="neutral">
            {contextLabel(context.value)}
          </Chip>
        ))}
      </div>

      {reasons.length > 0 && (
        <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-tertiary">
          {reasons[0]}
        </p>
      )}
    </motion.div>
  );
}
