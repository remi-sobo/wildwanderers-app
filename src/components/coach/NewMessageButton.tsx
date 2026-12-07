"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PenLine } from "lucide-react";
import { createDraft } from "@/lib/messaging/outbound-actions";

// Starts a blank draft and opens it. A draft sends nothing.
export function NewMessageButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function start() {
    setError(null);
    startTransition(async () => {
      const res = await createDraft();
      if (!res.id) return setError(res.error ?? "A new message did not start. Try again.");
      router.push(`/fitness/email/${res.id}`);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={start}
        disabled={pending}
        className="inline-flex h-12 items-center gap-2 rounded-full bg-amber px-5 text-[14.5px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep disabled:opacity-50"
      >
        <PenLine size={16} aria-hidden="true" />
        New message
      </button>
      {error ? <p className="text-[13px] text-[color:var(--color-state-error)]">{error}</p> : null}
    </div>
  );
}
