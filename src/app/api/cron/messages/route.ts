import { createHash, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMessage } from "@/lib/messaging/sendEmail";
import { isQuietHours } from "@/lib/messaging/quiet-hours";

// Sends scheduled messages that have come due. Vercel Cron calls this every
// five minutes (vercel.json) with "Authorization: Bearer <CRON_SECRET>", which
// Vercel adds on its own once CRON_SECRET is set on the project. Without the
// secret this route does nothing for anyone.
//
// It also picks back up a send that died partway: a message left in 'sending'
// for fifteen minutes is resumed, and only the people not yet sent get it.
//
// Two rules keep a scheduled message from surprising anyone:
//   * One that cannot go (a blank still in it, email not set up) is moved to
//     "did not send", where the owner sees it, and is not tried again every
//     five minutes. Sending it later is the owner's call, through the composer.
//   * One that is running late is never sent at night. It waits for 8am.
//
// Responses carry counts only, never a subject, a body or an address.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PER_RUN = 5;
const STALE_MS = 15 * 60_000;
// A message scheduled for 8:59pm still goes at 9:02pm. Later than this, at
// night, it waits.
const LATE_MS = 15 * 60_000;

function matches(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ ok: false }, { status: 503 });

  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!given || !matches(given, secret)) return Response.json({ ok: false }, { status: 401 });

  try {
    const admin = createAdminClient();
    const now = Date.now();

    const [{ data: due, error: dueError }, { data: stale, error: staleError }] = await Promise.all([
      admin
        .from("outbound_messages")
        .select("id, scheduled_for")
        .eq("status", "scheduled")
        .lte("scheduled_for", new Date(now).toISOString())
        .order("scheduled_for", { ascending: true })
        .limit(MAX_PER_RUN),
      admin
        .from("outbound_messages")
        .select("id")
        .eq("status", "sending")
        .lt("updated_at", new Date(now - STALE_MS).toISOString())
        .limit(MAX_PER_RUN),
    ]);
    // A list that could not be read is not an empty one: say so, so a broken
    // key or an outage shows up as failed runs instead of quiet successes.
    if (dueError || staleError) {
      console.error("[cron/messages] could not read messages");
      return Response.json({ ok: false }, { status: 500 });
    }

    let sent = 0;
    let failed = 0;
    let held = 0;
    // Could not start or finish cleanly this run; tried again on the next.
    let busy = 0;
    const quiet = isQuietHours(new Date(now));
    for (const row of (due ?? []) as { id: string; scheduled_for: string }[]) {
      if (quiet && now - new Date(row.scheduled_for).getTime() > LATE_MS) {
        held += 1;
        continue;
      }
      const res = await sendMessage(row.id);
      if (res.result === "sent") sent += 1;
      else if (res.result === "failed") {
        failed += 1;
        // Refused before it started: take it off the schedule. A send that
        // started and failed has already been marked by the send itself.
        await admin
          .from("outbound_messages")
          .update({ status: "failed", updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .eq("status", "scheduled");
      } else if (res.result === "busy") busy += 1;
    }
    for (const row of (stale ?? []) as { id: string }[]) {
      const res = await sendMessage(row.id, { resumeStale: true });
      if (res.result === "sent") sent += 1;
      else if (res.result === "failed") failed += 1;
      else if (res.result === "busy") busy += 1;
    }

    return Response.json({ ok: true, sent, failed, held, busy });
  } catch {
    console.error("[cron/messages] run failed");
    return Response.json({ ok: false }, { status: 500 });
  }
}
