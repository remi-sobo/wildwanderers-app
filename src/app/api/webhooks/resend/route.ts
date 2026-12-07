import { createAdminClient } from "@/lib/supabase/admin";
import { statusesReplacedBy, statusForEvent, verifyResendSignature } from "@/lib/messaging/resend-webhook";

// Resend tells us what happened to each email: delivered, opened, bounced.
// Each event names the email by the id we stored on the recipient row at
// send, so the message detail can show who opened.
//
// Every request must carry a valid signature (RESEND_WEBHOOK_SECRET, the
// endpoint's signing secret from the Resend dashboard). Unsigned or stale
// requests are refused before anything is read. Responses carry no data.
//
// Opens only arrive when open tracking is turned on for the sending domain
// in Resend. With it off, delivered and bounced still work.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return Response.json({ ok: false }, { status: 503 });

  // The signature covers the exact bytes, so read the raw text first.
  const raw = await request.text();
  const valid = verifyResendSignature(
    {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
    },
    raw,
    secret,
  );
  if (!valid) return Response.json({ ok: false }, { status: 401 });

  let event: { type?: unknown; created_at?: unknown; data?: { email_id?: unknown; bounce?: { type?: unknown } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }

  const next = statusForEvent(event.type);
  const providerId = typeof event.data?.email_id === "string" ? event.data.email_id : null;
  // An event we do not track, or one without an id: acknowledged, ignored.
  if (!next || !providerId) return Response.json({ ok: true });

  try {
    const admin = createAdminClient();
    const at = new Date().toISOString();
    const happenedAt = typeof event.created_at === "string" && !Number.isNaN(Date.parse(event.created_at)) ? event.created_at : at;
    const bounceType = typeof event.data?.bounce?.type === "string" ? event.data.bounce.type.slice(0, 60) : null;

    const patch: Record<string, unknown> = { status: next, updated_at: at };
    if (next === "opened") patch.opened_at = happenedAt;
    if (next === "bounced") patch.error = bounceType ? `Bounced (${bounceType}).` : "Bounced.";

    // Only moves a row forward: the status filter means a late 'delivered'
    // never overwrites 'opened', and the first open keeps its time.
    await admin
      .from("outbound_message_recipients")
      .update(patch)
      .eq("provider_id", providerId)
      .in("status", statusesReplacedBy(next));

    return Response.json({ ok: true });
  } catch {
    console.error("[webhooks/resend] update failed");
    // A 500 makes Resend retry later.
    return Response.json({ ok: false }, { status: 500 });
  }
}
