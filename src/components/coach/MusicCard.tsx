"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createMusicTicket } from "@/lib/circuits/actions";
import { createClient } from "@/lib/supabase/client";
import { CLIP_BUCKET, MUSIC_TRACKS } from "@/lib/exercises/library";

// The music that plays under a workout. Up to three tracks, played in turn.
// Staff upload or replace them here; the player picks them up on its own.
export function MusicCard({ tracks }: { tracks: { slot: number; url: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlFor = (slot: number) => tracks.find((t) => t.slot === slot)?.url ?? null;

  async function onPick(slot: number, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(slot);
    try {
      const ticket = await createMusicTicket(slot, file.size);
      if (!ticket.ok) {
        setError(ticket.error);
        return;
      }
      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from(CLIP_BUCKET)
        .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: "audio/mpeg", upsert: true });
      if (upErr) {
        setError("That upload did not finish. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("That upload did not finish. Try again.");
    } finally {
      setBusy(null);
      e.target.value = "";
    }
  }

  return (
    <div className="rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]">
      <p className="eyebrow text-bark">Workout music</p>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-[color:var(--color-text-muted)]">
        Up to three tracks that play in turn under a workout, kept low so the beeps stay clear. Anyone
        can turn the music off for themselves. Use music you have the rights to play.
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-[color:var(--color-state-error)]">
          {error}
        </p>
      ) : null}
      <div className="mt-5 grid gap-6 sm:grid-cols-3">
        {MUSIC_TRACKS.map((_, i) => {
          const slot = i + 1;
          const url = urlFor(slot);
          return (
            <div key={slot}>
              <p className="text-[13.5px] font-semibold text-ink">Track {slot}</p>
              {url ? (
                <audio src={url} controls preload="none" className="mt-3 w-full" />
              ) : (
                <p className="mt-3 text-[12.5px] text-[color:var(--color-text-faint)]">Not added yet.</p>
              )}
              <input
                type="file"
                accept="audio/mpeg,.mp3"
                aria-label={`Music track ${slot}`}
                onChange={(e) => onPick(slot, e)}
                disabled={busy !== null}
                className="mt-3 block w-full text-[13px] text-[color:var(--color-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-forest file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-bone hover:file:bg-forest-deep disabled:opacity-60"
              />
              <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
                {busy === slot ? "Uploading" : url ? "MP3, up to 25MB. A new upload replaces this one." : "MP3, up to 25MB."}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
