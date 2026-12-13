"use client";

import { useEffect } from "react";

/**
 * Keeps the Next.js router aware of in-page anchor jumps (the skip link's #main, links to
 * #gmail). A plain anchor changes the hash without the router knowing, and the next
 * router.refresh() (time-zone detection, sync, analysis) rewrites the URL from the router's
 * state, dropping the hash. Native replaceState calls are synced into the router
 * (Next.js "Native History API"), so re-stating the current URL after each hash change
 * keeps the two in step.
 */
export function HashSync() {
  useEffect(() => {
    const sync = () => window.history.replaceState(null, "", window.location.href);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  return null;
}
