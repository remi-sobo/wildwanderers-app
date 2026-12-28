"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail } from "lucide-react";
import { createParkDraft } from "@/lib/messaging/outbound-actions";
import { formatInZone } from "@/lib/messaging/zone-time";
import type { DayEmail } from "@/lib/data/outbound";

// "Send this week's park" on a kids day. The button only opens a draft in the
// composer; the send itself happens there, after the owner checks it.

function statusLine(email: DayEmail | null, location: string | null): string {
  if (!location) return "Add the park above first.";
  if (!email) return "Opens a draft to this group for you to check. Nothing sends until you press Send.";
  if (email.status === "sent") {
    const n = email.recipient_count;
    return `Sent ${email.sent_at ? formatInZone(email.sent_at) : ""} to ${n} ${n === 1 ? "family" : "families"}.`;
  }
  if (email.status === "scheduled" && email.scheduled_for) return `Goes out ${formatInZone(email.scheduled_for)}.`;
  if (email.status === "sending") return "Going out now.";
  if (email.status === "failed") return "This one did not go out. Open it to see why.";
  return "Your draft is started. Nothing has been sent.";
}

export function ParkEmailCard({ dayId, location, email }: { dayId: string; location: string | null; email: DayEmail | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const button =
    "mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[color:var(--border-strong)] text-[15px] font-semibold text-forest transition-colors hover:bg-inset disabled:opacity-50";

  function open() {
    setError(null);
    start(async () => {
      const res = await createParkDraft(dayId);
      if (!res.id) return setError(res.error ?? "The email did not start. Try again.");
      router.push(`/fitness/email/${res.id}`);
    });
  }

  return (
    <section className="rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)]">
      <p className="font-[family-name:var(--font-display)] text-[18px] leading-tight text-forest-deep">This week&apos;s park</p>
      <p className="mt-1 text-[14px] text-[color:var(--color-text)]">{statusLine(email, location)}</p>
      {email ? (
        <Link href={`/fitness/email/${email.id}`} className={button}>
          <Mail size={18} aria-hidden="true" />
          {email.status === "sent" || email.status === "sending" ? "See who got it" : "Open the email"}
        </Link>
      ) : (
        <button
          type="button"
          disabled={pending || !location}
          onClick={open}
          className={button}
        >
          <Mail size={18} aria-hidden="true" />
          {pending ? "Opening..." : "Send this week's park"}
        </button>
      )}
      {/* The park can change after the email went out, so a second one is a tap away. */}
      {email?.status === "sent" && location ? (
        <button
          type="button"
          disabled={pending}
          onClick={open}
          className="mt-1 min-h-11 w-full text-[14px] font-semibold text-forest disabled:opacity-50"
        >
          {pending ? "Opening..." : "Write another for this day"}
        </button>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-[13.5px] text-[color:var(--color-state-error)]">{error}</p> : null}
    </section>
  );
}
