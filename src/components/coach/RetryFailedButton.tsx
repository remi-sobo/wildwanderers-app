"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import { retryFailed } from "@/lib/messaging/outbound-actions";

// On a message that went out with some copies not sent: try those people
// again, and only those. Two taps, so it never happens by accident.
export function RetryFailedButton({ messageId, count }: { messageId: string; count: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const people = count === 1 ? "1 person" : `${count} people`;

  function run() {
    setNote(null);
    startTransition(async () => {
      const res = await retryFailed(messageId);
      setConfirming(false);
      if (res.error) setNote(res.error);
      else if (res.failed > 0) setNote("Some copies still did not send. Check each person below.");
      router.refresh();
    });
  }

  return (
    <div className="rounded-2xl border border-[color:var(--color-state-error)] bg-card p-5">
      <p className="font-[family-name:var(--font-display)] text-[18px] text-forest-deep">
        {people} did not get this.
      </p>
      <p className="mt-1 text-[14px] text-[color:var(--color-text)]">
        You can try again for just them. Anyone who already got it will not get it twice.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {confirming ? (
          <>
            <button
              type="button"
              onClick={run}
              disabled={pending}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-amber px-5 text-[14.5px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep disabled:opacity-50"
            >
              <RotateCw size={16} aria-hidden="true" />
              {pending ? "Sending" : `Yes, send to ${people}`}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={pending}
              className="inline-flex h-12 items-center rounded-full px-4 text-[14.5px] font-semibold text-forest disabled:opacity-50"
            >
              Not now
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="inline-flex h-12 items-center gap-2 rounded-full border border-[color:var(--border-hair)] px-5 text-[14.5px] font-semibold text-forest-deep transition-colors hover:bg-sand"
          >
            <RotateCw size={16} aria-hidden="true" />
            Try again for {people}
          </button>
        )}
      </div>
      {note ? <p className="mt-3 text-[13.5px] text-[color:var(--color-state-error)]">{note}</p> : null}
    </div>
  );
}
