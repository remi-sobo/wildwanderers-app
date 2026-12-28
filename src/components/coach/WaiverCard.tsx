"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { saveWaiver } from "@/lib/popup/actions";
import { SERIES, type Series } from "@/lib/popup/series";
import { hasWaiverText, isWaiverReady, type WaiverForm } from "@/lib/popup/waiver";

// The waiver a group signs, and the way to replace its words. Until it holds
// the owner's own text, signing stays closed for that group.

const field =
  "w-full rounded-xl border border-[color:var(--border-strong)] bg-card px-3.5 text-[16px] text-ink outline-none focus:border-amber";
const label = "mb-1.5 block text-[13px] font-semibold text-[color:var(--color-text)]";

function longDate(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function WaiverCard({ series, form }: { series: Series; form: WaiverForm | null }) {
  const router = useRouter();
  const written = hasWaiverText(form?.body ?? null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(form?.title ?? "");
  const [body, setBody] = useState(written ? form!.body! : "");
  const [validThrough, setValidThrough] = useState(form?.valid_through ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const status = !written
    ? "Signing is closed until your waiver is added. Use your own document, ideally one a lawyer has read."
    : isWaiverReady(form, new Date())
      ? form!.valid_through
        ? `Guests can sign it now. It runs out ${longDate(form!.valid_through)}, and signing closes after that until you update it.`
        : "Guests can sign it now."
      : form!.is_active && form!.valid_through
        ? `It ran out ${longDate(form!.valid_through)}, so signing is closed. Update the words and the date to open it again.`
        : "Signing is closed. Save it again to open it.";

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await saveWaiver(series, { title, body, validThrough });
      if (res.error) return setError(res.error);
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <section className="rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-2 text-forest-deep">
        <FileText size={18} aria-hidden="true" />
        <h2 className="font-[family-name:var(--font-display)] text-[17px]">
          {SERIES[series].kids ? "The kids waiver" : "The waiver"}
        </h2>
      </div>
      {SERIES[series].kids ? (
        <p className="mt-2 text-[13px] text-[color:var(--color-text-muted)]">Both kids groups use this one.</p>
      ) : null}
      <p className="mt-2 text-[14px] text-[color:var(--color-text)]">{status}</p>

      {editing ? (
        <form onSubmit={save} className="mt-4 flex flex-col gap-4">
          <div>
            <label className={label} htmlFor="wv-title">Title</label>
            <input id="wv-title" className={`${field} h-12`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="wv-body">The full text</label>
            <textarea id="wv-body" className={`${field} py-3 leading-[1.55]`} rows={12} value={body} onChange={(e) => setBody(e.target.value)} />
            <p className="mt-1.5 text-[12.5px] text-[color:var(--color-text-muted)]">
              Leave a blank line between sections. The form asks for the emergency contact, photos and signature on its own.
            </p>
          </div>
          <div>
            <label className={label} htmlFor="wv-through">Good through (optional)</label>
            <input id="wv-through" type="date" className={`${field} h-12`} value={validThrough} onChange={(e) => setValidThrough(e.target.value)} />
          </div>
          <p className="text-[13px] text-[color:var(--color-text-muted)]">
            Changing the words or the date asks everyone to sign again.
          </p>
          {error ? <p role="alert" className="text-[13.5px] text-[color:var(--color-state-error)]">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={pending}
              className="inline-flex h-12 items-center rounded-full bg-amber px-6 text-[15px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep disabled:opacity-70"
            >
              {pending ? "Saving..." : "Save waiver"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="inline-flex h-12 items-center rounded-full px-5 text-[14.5px] font-semibold text-forest"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-4 inline-flex h-12 items-center rounded-full border border-[color:var(--border-strong)] px-5 text-[14.5px] font-semibold text-forest transition-colors hover:bg-inset"
        >
          {written ? "Update the waiver" : "Add the waiver"}
        </button>
      )}
    </section>
  );
}
