"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { LiveVersion, ShownNote } from "@/lib/whats-new/notes";

// The What's new card (specs/whats-new.md). It either offers a refresh, when a
// newer version went live under this page, or says what is new. It never takes
// focus and never refreshes by itself, because that would lose anything half
// written.

// The code this page is running. Fixed when the page was built.
const MINE = process.env.APP_BUILD ?? "";
const EVERY_MS = 5 * 60_000;
// Coming back to the tab asks too, but not on every glance.
const AT_MOST_MS = 60_000;

// The rest show once these are answered, so none is skipped unread.
const MOST_AT_ONCE = 3;

const LATER_KEY = "ww_whats_new_later";
const seenKey = (userId: string) => `ww_whats_new:${userId}`;

// The note ids this browser has shown, or none when storage is off.
function readSeen(userId: string): string[] {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(seenKey(userId)) ?? "[]");
    return Array.isArray(ids) ? ids.filter((i) => typeof i === "string") : [];
  } catch {
    return [];
  }
}

const primary =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-amber px-5 text-[14px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep disabled:opacity-60";
const quiet =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-[color:var(--border-strong)] px-5 text-[14px] font-semibold text-forest";

export function WhatsNew({ userId, notes }: { userId: string; notes: ShownNote[] }) {
  // Null until this browser's memory is read, so nothing flashes.
  const [seen, setSeen] = useState<string[] | null>(null);
  const [live, setLive] = useState<LiveVersion | null>(null);
  const [later, setLater] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const asked = useRef(0);

  useEffect(() => {
    setSeen(readSeen(userId));
    try {
      setLater(window.sessionStorage.getItem(LATER_KEY) ?? "");
    } catch {
      // Storage is off: Later lasts until the next page.
    }
  }, [userId]);

  useEffect(() => {
    asked.current = Date.now();
    async function ask() {
      if (document.visibilityState !== "visible" || Date.now() - asked.current < AT_MOST_MS) return;
      asked.current = Date.now();
      try {
        const res = await fetch("/api/whats-new", { cache: "no-store", redirect: "error" });
        if (res.ok) setLive((await res.json()) as LiveVersion);
      } catch {
        // Offline or signed out. The next turn asks again.
      }
    }
    const timer = window.setInterval(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("focus", ask);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("focus", ask);
    };
  }, []);

  function markSeen(shown: ShownNote[]) {
    const ids = [...new Set([...readSeen(userId), ...shown.map((n) => n.id)])].slice(-50);
    try {
      window.localStorage.setItem(seenKey(userId), JSON.stringify(ids));
    } catch {
      // Storage is off: it closes now and shows again on the next visit.
    }
    setSeen(ids);
  }

  function askLater(build: string) {
    try {
      window.sessionStorage.setItem(LATER_KEY, build);
    } catch {
      // Same as above.
    }
    setLater(build);
  }

  const fresh = seen ? notes.filter((n) => !seen.includes(n.id)).slice(0, MOST_AT_ONCE) : [];
  const update = live && live.build && live.build !== MINE && live.build !== later ? live : null;
  const coming = update && seen ? update.notes.filter((n) => !seen.includes(n.id)).slice(0, MOST_AT_ONCE) : [];

  return (
    // Always here, so a screen reader hears the card arrive. It sits above the
    // Coach button and under any open sheet.
    <div
      role="status"
      className="pointer-events-none fixed left-4 right-safe-4 bottom-safe-35.5 z-30 flex justify-end md:left-auto md:bottom-safe-28 md:right-safe-8 short:max-md:bottom-safe-30 print:hidden"
    >
      {update ? (
        <Card title="The app was updated">
          {coming.length > 0 ? (
            <p>
              New: <span className="font-semibold text-forest-deep">{coming.map((n) => n.title).join(", ")}</span>
            </p>
          ) : null}
          <p>Refresh to get the new version. Finish anything you are writing first.</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => {
                setRefreshing(true);
                window.location.reload();
                // If the page asked to stay, the button works again.
                window.setTimeout(() => setRefreshing(false), 4000);
              }}
              className={primary}
            >
              {refreshing ? "Refreshing" : "Refresh"}
            </button>
            <button type="button" onClick={() => askLater(update.build)} className={quiet}>
              Later
            </button>
          </div>
        </Card>
      ) : fresh.length > 0 ? (
        <Card title="New in your app">
          <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto">
            {fresh.map((n) => (
              <li key={n.id}>
                <p className="font-semibold text-forest-deep">{n.title}</p>
                <p className="mt-0.5">{n.body}</p>
                {n.link ? (
                  <Link
                    href={n.link.href}
                    onClick={() => markSeen([n])}
                    className="inline-flex min-h-11 items-center font-semibold text-forest underline underline-offset-4"
                  >
                    {n.link.label}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="shrink-0 pt-1">
            <button type="button" onClick={() => markSeen(fresh)} className={primary}>
              Got it
            </button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="pointer-events-auto flex max-h-[55svh] w-full max-w-[380px] flex-col gap-2.5 rounded-2xl border border-[color:var(--border-strong)] bg-card p-5 text-[14.5px] leading-snug text-[color:var(--color-text)] shadow-[0_18px_44px_rgba(42,33,24,0.22)]">
      <h2 className="font-[family-name:var(--font-display)] text-[21px] leading-tight text-forest-deep">{title}</h2>
      {children}
    </div>
  );
}
