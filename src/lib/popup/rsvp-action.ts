"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimited, requestIp } from "@/lib/popup/rate-limit";
import { MAX_RSVP_KIDS } from "@/lib/popup/rsvp";
import { readRsvpToken } from "@/lib/popup/rsvp-token";

// The public answer to "We'll be there". The signed link is the proof and it
// names one family and one day. record_popup_rsvp checks the rest in the
// database and is executable by service_role only, so this is the one way in.
// Nothing personal is logged or read back.

export type RsvpResult = { ok: true } | { ok: false; error: string };

export async function answerRsvp(token: string, going: boolean, kids: number): Promise<RsvpResult> {
  const claim = readRsvpToken(String(token ?? ""), process.env.UNSUBSCRIBE_SECRET ?? "");
  if (!claim) return { ok: false, error: "This link did not work. Open it again from your email." };
  if (typeof going !== "boolean" || (going && (!Number.isInteger(kids) || kids < 1 || kids > MAX_RSVP_KIDS))) {
    return { ok: false, error: "Pick how many kids are coming." };
  }
  if (rateLimited("rsvp", await requestIp())) {
    return { ok: false, error: "A few too many tries. Wait a minute and try again." };
  }

  const { data, error } = await createAdminClient().rpc("record_popup_rsvp", {
    p_day: claim.dayId,
    p_subscriber: claim.subscriberId,
    p_going: going,
    p_kids: going ? kids : 0,
  });
  if (error || !data) {
    console.error("[popup/rsvp] rpc failed:", error?.code ?? "no data");
    return { ok: false, error: "That did not save. Try once more." };
  }
  const res = data as { ok: boolean; error?: string };
  if (res.ok) return { ok: true };
  return { ok: false, error: res.error === "closed" ? "This one has already happened." : "Pick how many kids are coming." };
}
