"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createOutdoorClipTicket } from "@/lib/circuits/actions";
import { createClient } from "@/lib/supabase/client";
import { CLIP_BUCKET, type OutdoorClipKind } from "@/lib/exercises/library";

const COPY: Record<OutdoorClipKind, { title: string; hint: string }> = {
  intro: { title: "Welcome", hint: "Plays before the countdown when someone trains outside." },
  outro: { title: "Send-off", hint: "Plays after the last interval when someone trains outside." },
};

// The two short pieces to camera that open and close an outdoor workout.
// Staff upload or replace them here; the player picks them up on its own.
export function OutdoorClipsCard({ introUrl, outroUrl }: { introUrl: string | null; outroUrl: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<OutdoorClipKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urls: Record<OutdoorClipKind, string | null> = { intro: introUrl, outro: outroUrl };

  async function onPick(kind: OutdoorClipKind, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(kind);
    try {
      const ticket = await createOutdoorClipTicket(kind, file.size);
      if (!ticket.ok) {
        setError(ticket.error);
        return;
      }
      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from(CLIP_BUCKET)
        .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: "video/mp4", upsert: true });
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
      <p className="eyebrow text-bark">Outdoor welcome and send-off</p>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-[color:var(--color-text-muted)]">
        Two short clips of you talking to the camera. When someone says they are training outside,
        the welcome plays first and the send-off plays at the end. They can skip either one.
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-[color:var(--color-state-error)]">
          {error}
        </p>
      ) : null}
      <div className="mt-5 grid gap-6 sm:grid-cols-2">
        {(["intro", "outro"] as const).map((kind) => (
          <div key={kind}>
            <p className="text-[13.5px] font-semibold text-ink">{COPY[kind].title}</p>
            <p className="mt-0.5 text-[12.5px] text-[color:var(--color-text-muted)]">{COPY[kind].hint}</p>
            {urls[kind] ? (
              <video
                src={urls[kind] ?? undefined}
                controls
                playsInline
                preload="metadata"
                className="mt-3 aspect-video w-full rounded-xl bg-forest-deep object-contain"
              />
            ) : (
              <p className="mt-3 text-[12.5px] text-[color:var(--color-text-faint)]">Not added yet.</p>
            )}
            <input
              type="file"
              accept="video/mp4,.mp4"
              aria-label={`${COPY[kind].title} clip`}
              onChange={(e) => onPick(kind, e)}
              disabled={busy !== null}
              className="mt-3 block w-full text-[13px] text-[color:var(--color-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-forest file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-bone hover:file:bg-forest-deep disabled:opacity-60"
            />
            <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
              {busy === kind ? "Uploading" : urls[kind] ? "MP4, up to 25MB. A new upload replaces this one." : "MP4, up to 25MB."}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
