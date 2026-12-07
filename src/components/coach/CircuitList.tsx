"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { deleteCircuit, setCircuitPublished } from "@/lib/circuits/actions";
import { circuitSummaryLine } from "@/lib/circuits/summary";
import type { CircuitSummary } from "@/lib/data/circuits";

export function CircuitList({ circuits }: { circuits: CircuitSummary[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  function toggle(c: CircuitSummary) {
    setError(null);
    setBusyId(c.id);
    start(async () => {
      const res = await setCircuitPublished(c.id, !c.is_published);
      if (!res.ok) setError(res.error ?? "That did not save. Try again.");
      setBusyId(null);
      router.refresh();
    });
  }

  function remove(c: CircuitSummary) {
    setError(null);
    setBusyId(c.id);
    start(async () => {
      const res = await deleteCircuit(c.id);
      if (!res.ok) setError(res.error ?? "That did not delete. Try again.");
      setBusyId(null);
      setConfirmId(null);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[color:var(--color-state-error)]/30 bg-[color:var(--color-state-error)]/8 px-4 py-3 text-[13.5px] leading-snug text-[color:var(--color-state-error)]"
        >
          {error}
        </p>
      ) : null}
      {circuits.map((c) => {
        const playable = c.moveCount > 0;
        const canShare = playable && c.source !== "ai_draft" && c.created_for === null;
        return (
          <div
            key={c.id}
            className="flex flex-col gap-3 rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-[family-name:var(--font-display)] text-[20px] leading-tight text-forest-deep">{c.name}</p>
              <p className="mt-1 text-[13px] text-[color:var(--color-text-muted)]">
                {playable ? circuitSummaryLine(c.format, c.moveCount, c.roundCount) : "No moves added yet."}
              </p>
              <p className="mt-1 text-[12.5px] font-semibold text-bark">
                {c.created_for
                  ? "Made for one client"
                  : c.is_published
                    ? "Shared with clients"
                    : "Only you and your coaches see this"}
              </p>
            </div>
            {confirmId === c.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[13px] font-semibold text-forest-deep">Delete this workout? This cannot be undone.</p>
                <button
                  type="button"
                  onClick={() => remove(c)}
                  disabled={pending}
                  className="inline-flex items-center rounded-full bg-[color:var(--color-state-error)] px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60 max-md:min-h-[44px]"
                >
                  {busyId === c.id ? "Deleting" : "Yes, delete"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmId(null)}
                  disabled={pending}
                  className="inline-flex items-center rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset disabled:opacity-60 max-md:min-h-[44px]"
                >
                  Keep it
                </button>
              </div>
            ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!c.is_published ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setConfirmId(c.id);
                  }}
                  disabled={pending}
                  className="inline-flex items-center rounded-full px-3 py-2 text-[13px] font-semibold text-[color:var(--color-text-muted)] transition-colors hover:text-[color:var(--color-state-error)] disabled:opacity-60 max-md:min-h-[44px]"
                >
                  Delete
                </button>
              ) : null}
              {canShare || c.is_published ? (
                <button
                  type="button"
                  onClick={() => toggle(c)}
                  disabled={pending}
                  className="inline-flex items-center rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset disabled:opacity-60 max-md:min-h-[44px]"
                >
                  {busyId === c.id && confirmId !== c.id ? "Saving" : c.is_published ? "Stop sharing" : "Share with clients"}
                </button>
              ) : null}
              {playable ? (
                <Link
                  href={`/workout/${c.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-amber px-5 py-2 text-[13.5px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep max-md:min-h-[44px]"
                >
                  <Play size={15} aria-hidden="true" />
                  Play
                </Link>
              ) : null}
            </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
