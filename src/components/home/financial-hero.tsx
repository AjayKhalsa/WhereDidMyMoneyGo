"use client";

import { useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Info } from "lucide-react";
import {
  daysInMonth,
  elapsedDaysInMonth,
  formatDayMonth,
  formatMonthLabel,
  formatMonthLong,
  formatPaydayEstimate,
  greetingFor,
  startOfMonth,
} from "@/lib/domain/dates";
import { useFinance } from "@/lib/hooks/use-finance";
import { usePrivacy, useMoneyText } from "@/lib/hooks/use-privacy";
import { AnimatedAmount, Amount } from "@/components/ui/amount";
import { ProgressTrack } from "@/components/ui/charts";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { LiquidCashStrip } from "./liquid-cash-strip";
import { SafeToSpendExplainer } from "./safe-to-spend-explainer";
import { NotificationBell } from "@/components/notifications/notification-bell";

/**
 * The Home hero (spec §6).
 *
 * One number, larger than anything else on the page, answering the only
 * question that matters when you open a money app: how much can I actually
 * spend right now? Everything else on Home is supporting evidence.
 *
 * The figure is deliberately not a bank balance — see `safe-to-spend.ts`.
 */

/**
 * Masks every figure in the app. Lives on the hero because that is where the
 * largest number is, so it is to hand at the moment you'd want it — handing
 * your phone over, or opening the app on a train.
 */
function HideBalancesButton() {
  const { hidden, toggle } = usePrivacy();
  const Icon = hidden ? EyeOff : Eye;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={hidden}
      aria-label={hidden ? "Show balances" : "Hide balances"}
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
        "text-ink-tertiary transition-colors hover:bg-surface-sunken hover:text-ink-secondary",
        "active:scale-95",
      )}
    >
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
    </button>
  );
}

export function FinancialHero() {
  const money = useMoneyText();
  const { safeToSpend, month, now, isCurrentMonth, cycleStartDay, db } = useFinance();
  const [explaining, setExplaining] = useState(false);

  const name = db?.profile.name;
  const elapsed = elapsedDaysInMonth(now, month, cycleStartDay);
  const totalDays = daysInMonth(month, cycleStartDay);
  const progress = (elapsed / totalDays) * 100;
  const payday = isCurrentMonth && typeof cycleStartDay !== "number" ? cycleStartDay : null;
  const salaryOverdue = !!payday && payday.today > payday.expected.latest;

  const overspent = safeToSpend.isOverspent;
  const negativeBanks = safeToSpend.cashAccountBalances.filter(({ account, balance }) => account.type === "BANK" && balance < 0);
  const needsBalanceCheck = negativeBanks.length > 0;

  return (
    <section className="home-hero">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] text-ink-secondary">
          {greetingFor(now)}
          {name && name !== "there" ? `, ${name}` : ""}
        </p>
        <div className="flex items-center gap-1"><NotificationBell/><HideBalancesButton/></div>
      </div>

      <div className="mt-4">
        <AnimatedAmount
          value={safeToSpend.safeAmount}
          size="hero"
          className={cn(overspent && "text-danger")}
        />

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
            {needsBalanceCheck ? "Safe to spend estimate" : overspent ? "Shortfall after commitments" : "Safe to spend"}
          </h1>
          {!needsBalanceCheck && !overspent && !salaryOverdue && safeToSpend.dailyAllowance > 0 && isCurrentMonth && (
            <span className="text-[15px] text-ink-secondary tnum">
              {money(safeToSpend.dailyAllowance)}/day
            </span>
          )}
          <button
            type="button"
            onClick={() => setExplaining(true)}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5",
              "text-[12.5px] font-medium text-ink-tertiary",
              "transition-colors hover:bg-surface-hover hover:text-ink-secondary",
            )}
          >
            <Info className="h-3.5 w-3.5" strokeWidth={1.75} />
            How is this worked out?
          </button>
        </div>

        <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-ink-secondary">
          {needsBalanceCheck ? (
            <>
              {negativeBanks.map(({ account }) => account.name).join(", ")} shows a negative ledger balance. Compare with your bank before relying on this estimate. <Link href="/money#accounts" className="font-medium text-accent underline underline-offset-2">Check accounts</Link>
            </>
          ) : overspent ? (
            <>
              Your cash is{" "}
              <Amount value={Math.abs(safeToSpend.safeAmount)} size="xs" /> short of your card balances, bills and planned investments.
            </>
          ) : (
            "What's actually yours right now — your cash, less what you already owe on cards and everything committed this cycle."
          )}
        </p>

        <LiquidCashStrip />
      </div>

      {/* Month progress — quiet context, never the headline. */}
      <div className="mt-6 max-w-md">
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-[12.5px] font-medium text-ink-secondary">
            {payday
              ? `Since ${formatDayMonth(startOfMonth(month, payday))} · day ${elapsed}`
              : cycleStartDay === 1
              ? `${formatMonthLong(month)} ${isCurrentMonth ? elapsed : totalDays}`
              : isCurrentMonth
                ? `${formatMonthLabel(month, cycleStartDay)} · day ${elapsed}`
                : formatMonthLabel(month, cycleStartDay)}
          </span>
          <span className="text-[12.5px] text-ink-tertiary tnum">
            {payday ? (
              <Link href="/money#income" className="font-medium text-ink-secondary underline decoration-line underline-offset-2">
                {salaryOverdue ? "Awaiting salary" : `Payday est. ${formatPaydayEstimate(payday.expected)}`}
              </Link>
            ) : isCurrentMonth
              ? `${safeToSpend.remainingDays} ${safeToSpend.remainingDays === 1 ? "day" : "days"} left`
              : `${totalDays} days`}
          </span>
        </div>
        <ProgressTrack value={progress} tone="ink" height="h-1" />
      </div>

      <Sheet
        open={explaining}
        onClose={() => setExplaining(false)}
        title="How safe-to-spend is calculated"
        description="Recorded balances, less upcoming commitments"
        size="md"
      >
        <SafeToSpendExplainer />
      </Sheet>
    </section>
  );
}
