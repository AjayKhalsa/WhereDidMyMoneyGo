"use client";

import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/toast";
import { useFinance } from "@/lib/hooks/use-finance";

/**
 * Registers the service worker and, when a new version is waiting, offers to
 * load it rather than swapping code out mid-session.
 *
 * The alternative — `skipWaiting` on install — replaces the running app while
 * someone is halfway through typing an expense, which loses the entry. The
 * alternative to *that* is doing nothing, which leaves people pinned to a
 * cached old build indefinitely. So: ask.
 */
export function ServiceWorkerRegistrar() {
  const toast = useToast();
  const { status } = useFinance();
  const canRegister = status === "ready" || status === "error";
  // Guards against re-prompting when React re-runs the effect.
  const prompted = useRef(false);

  useEffect(() => {
    if (!canRegister || !("serviceWorker" in navigator)) return;
    let active = true;
    let registration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | null = null;

    const promptToReload = (waiting: ServiceWorker) => {
      if (prompted.current) return;
      prompted.current = true;
      toast.show({
        tone: "info",
        title: "A new version is ready",
        detail: "Reload to pick it up. Nothing you've logged will be lost.",
        // Long enough to be a decision rather than a glimpse.
        duration: 15_000,
        action: {
          label: "Reload",
          onClick: () => waiting.postMessage({ type: "SKIP_WAITING" }),
        },
      });
    };

    // The new worker takes over only once it has been asked to; reload then
    // so the page and the worker are the same version.
    let controlled = !!navigator.serviceWorker.controller;
    const onControllerChange = () => {
      if (controlled) window.location.reload();
      controlled = !!navigator.serviceWorker.controller;
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );

    const onInstallState = () => {
      if (installing?.state === "installed" && navigator.serviceWorker.controller) promptToReload(installing);
    };
    const onUpdateFound = () => {
      installing?.removeEventListener("statechange", onInstallState);
      installing = registration?.installing ?? null;
      installing?.addEventListener("statechange", onInstallState);
    };
    // The initial ledger can render before the worker starts precaching routes.
    const timer = window.setTimeout(() => {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .then((reg) => {
        if (!active) return;
        registration = reg;
        if (reg.waiting) promptToReload(reg.waiting);
        reg.addEventListener("updatefound", onUpdateFound);
        onUpdateFound();
      })
      .catch(() => {
        // A failed registration costs the user nothing — the app still works,
        // it just won't open offline. Not worth a visible error.
      });
    }, 500);

    return () => {
      active = false;
      window.clearTimeout(timer);
      registration?.removeEventListener("updatefound", onUpdateFound);
      installing?.removeEventListener("statechange", onInstallState);
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
    };
  }, [canRegister, toast]);

  return null;
}
