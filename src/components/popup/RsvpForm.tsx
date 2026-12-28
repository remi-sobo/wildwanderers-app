"use client";

import { useState, useTransition } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { answerRsvp } from "@/lib/popup/rsvp-action";
import { kidsLabel, MAX_RSVP_KIDS } from "@/lib/popup/rsvp";

// How many kids, then one tap. A family can open the link again and change it.
export function RsvpForm({ token }: { token: string }) {
  const [kids, setKids] = useState(1);
  const [done, setDone] = useState<{ going: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function answer(going: boolean) {
    setError(null);
    start(async () => {
      const res = await answerRsvp(token, going, kids);
      if (res.ok) setDone({ going });
      else setError(res.error);
    });
  }

  const card = "rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]";
  const heading = "font-[family-name:var(--font-display)] text-[22px] leading-tight text-forest-deep";
  const step =
    "flex h-14 w-14 items-center justify-center rounded-2xl border border-[color:var(--border-strong)] text-forest transition-colors active:bg-inset disabled:opacity-40";

  if (done) {
    return (
      <div className={card} role="status">
        {done.going ? (
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--color-fern)] text-bone">
            <Check size={24} strokeWidth={2.2} aria-hidden="true" />
          </span>
        ) : null}
        <p className={`${done.going ? "mt-4 " : ""}${heading}`}>
          {done.going ? `See you there, with ${kidsLabel(kids)}.` : "Thanks for telling us."}
        </p>
        <p className="mt-2 text-[15px] text-[color:var(--color-text)]">
          {done.going ? "The park is in your email. A parent or guardian stays the whole time." : "The next park comes by email. Hope to see you then."}
        </p>
        <button
          type="button"
          onClick={() => setDone(null)}
          className="mt-5 h-12 w-full rounded-xl border border-[color:var(--border-strong)] text-[15px] font-semibold text-forest"
        >
          Change my answer
        </button>
      </div>
    );
  }

  return (
    <div className={card}>
      <p className={heading} id="rsvp-kids">How many kids are you bringing?</p>
      <div className="mt-5 flex items-center justify-between gap-4" role="group" aria-labelledby="rsvp-kids">
        <button type="button" className={step} aria-label="One fewer" disabled={kids <= 1} onClick={() => setKids((n) => n - 1)}>
          <Minus size={22} aria-hidden="true" />
        </button>
        <span className="font-[family-name:var(--font-display)] text-[44px] leading-none text-forest-deep" aria-live="polite">
          {kids}
        </span>
        <button type="button" className={step} aria-label="One more" disabled={kids >= MAX_RSVP_KIDS} onClick={() => setKids((n) => n + 1)}>
          <Plus size={22} aria-hidden="true" />
        </button>
      </div>
      {error ? <p role="alert" className="mt-4 text-[14px] text-[color:var(--color-state-error)]">{error}</p> : null}
      <button
        type="button"
        disabled={pending}
        onClick={() => answer(true)}
        className="mt-6 h-14 w-full rounded-full bg-amber text-[16px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep disabled:opacity-70"
      >
        {pending ? "Saving..." : "We'll be there"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => answer(false)}
        className="mt-2 h-12 w-full rounded-full text-[15px] font-semibold text-forest disabled:opacity-70"
      >
        Can&apos;t make it this time
      </button>
    </div>
  );
}
