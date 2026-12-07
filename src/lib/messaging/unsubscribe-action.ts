"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { readUnsubscribeToken } from "@/lib/messaging/unsubscribe-token";

// The public unsubscribe path. Anyone holding a footer link may call it,
// signed in or not: the signed token is the proof, and it names exactly one
// address in one org. It writes one row and reads nothing back. Nothing
// personal is logged.
export async function confirmUnsubscribe(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const claim = readUnsubscribeToken(token, process.env.UNSUBSCRIBE_SECRET ?? "");
  if (!claim) redirect("/unsubscribe/invalid");

  const admin = createAdminClient();

  // Keep the message link only when that message is really this org's.
  let messageId: string | null = null;
  if (claim.messageId) {
    const { data } = await admin
      .from("outbound_messages")
      .select("id")
      .eq("id", claim.messageId)
      .eq("org_id", claim.orgId)
      .maybeSingle();
    messageId = (data as { id: string } | null)?.id ?? null;
  }

  // Unsubscribing twice is fine: the second click changes nothing.
  const { error } = await admin
    .from("email_unsubscribes")
    .upsert(
      { org_id: claim.orgId, email: claim.email, source: "link", message_id: messageId },
      { onConflict: "org_id,email", ignoreDuplicates: true },
    );
  if (error) {
    console.error("[messaging/unsubscribe] write failed");
    redirect(`/unsubscribe/${encodeURIComponent(token)}?error=1`);
  }
  redirect(`/unsubscribe/${encodeURIComponent(token)}?done=1`);
}
