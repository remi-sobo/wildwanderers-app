"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { checkSchedule } from "@/lib/messaging/quiet-hours";
import { findPlaceholder } from "@/lib/messaging/zone-time";
import { AUDIENCES, audienceForSeries, type Audience } from "@/lib/messaging/audiences";
import { parkDraft } from "@/lib/popup/park-email";
import { SERIES, type Series } from "@/lib/popup/series";
import type { AudienceCount } from "@/lib/messaging/recipients";
import {
  previewAudience,
  sendMessage,
  sendTestEmail,
  type CustomContact,
} from "@/lib/messaging/sendEmail";

// The Email composer's write path. Every action re-checks the owner (a hidden
// button is not a permission) and confirms the message is in the owner's own
// org before touching it. No app role can write these tables, so the writes
// go through the service role here, and the send itself only ever happens
// inside sendEmail.ts.

export type ActionResult = { error: string | null };

const EDITABLE = ["draft", "scheduled", "failed"];
const MAX_SUBJECT = 200;
const MAX_BODY = 20_000;
const MAX_PICKS = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ownerContext() {
  const session = await getSessionProfile();
  if (!session?.profile || session.profile.role !== "owner" || !session.profile.org_id) return null;
  return { userId: session.userId, email: session.email, orgId: session.profile.org_id };
}

function cleanPicks(raw: unknown): CustomContact[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomContact[] = [];
  for (const p of raw.slice(0, MAX_PICKS)) {
    const type = (p as CustomContact)?.type;
    const id = (p as CustomContact)?.id;
    if ((type !== "subscriber" && type !== "client") || typeof id !== "string" || !UUID_RE.test(id)) continue;
    const key = `${type}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type, id });
  }
  return out;
}

type Admin = ReturnType<typeof createAdminClient>;

// The message, only if it is in this owner's org.
async function ownMessage(admin: Admin, orgId: string, id: string) {
  if (!UUID_RE.test(id)) return null;
  const { data } = await admin
    .from("outbound_messages")
    .select("id, status, subject, body")
    .eq("id", id)
    .eq("org_id", orgId)
    .maybeSingle();
  return data as { id: string; status: string; subject: string; body: string } | null;
}

function refresh(id?: string) {
  revalidatePath("/fitness/email");
  if (id) revalidatePath(`/fitness/email/${id}`);
}

export async function createDraft(): Promise<{ id: string | null; error: string | null }> {
  const ctx = await ownerContext();
  if (!ctx) return { id: null, error: "You are signed out." };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("outbound_messages")
    .insert({ org_id: ctx.orgId, audience: "popup_list", created_by: ctx.userId })
    .select("id")
    .single();
  if (error || !data) return { id: null, error: "A new message did not start. Try again." };
  refresh();
  return { id: (data as { id: string }).id, error: null };
}

// "Send this week's park" on a kids day. Opens a draft to that group, filled
// in from the day. It sends nothing: the owner checks it and presses Send in
// the composer. A draft already started for the day is reopened, not doubled.
export async function createParkDraft(dayId: string): Promise<{ id: string | null; error: string | null }> {
  const ctx = await ownerContext();
  if (!ctx) return { id: null, error: "You are signed out." };
  if (!UUID_RE.test(dayId)) return { id: null, error: "That day was not found." };
  const admin = createAdminClient();
  const [{ data: found }, { data: org }] = await Promise.all([
    admin
      .from("popup_days")
      .select("id, series, starts_at, ends_at, location")
      .eq("id", dayId)
      .eq("org_id", ctx.orgId)
      .maybeSingle(),
    admin.from("organizations").select("name").eq("id", ctx.orgId).maybeSingle(),
  ]);
  const day = found as { id: string; series: Series; starts_at: string; ends_at: string | null; location: string | null } | null;
  if (!day || !SERIES[day.series].kids) return { id: null, error: "That day was not found." };
  if (!day.location?.trim()) return { id: null, error: "Add the park first, then send it." };

  const { data: open, error: openError } = await admin
    .from("outbound_messages")
    .select("id")
    .eq("org_id", ctx.orgId)
    .eq("popup_day_id", day.id)
    .in("status", EDITABLE)
    .order("created_at", { ascending: false })
    .limit(1);
  if (openError) return { id: null, error: "The email did not open. Try again." };
  const existing = (open as { id: string }[] | null)?.[0];
  if (existing) return { id: existing.id, error: null };

  const { subject, body } = parkDraft(day, (org as { name: string } | null)?.name ?? "");
  const { data, error } = await admin
    .from("outbound_messages")
    .insert({
      org_id: ctx.orgId,
      audience: audienceForSeries(day.series),
      popup_day_id: day.id,
      subject,
      body,
      created_by: ctx.userId,
    })
    .select("id")
    .single();
  if (error || !data) return { id: null, error: "The email did not start. Try again." };
  refresh();
  revalidatePath(`/fitness/popup/${day.id}`);
  return { id: (data as { id: string }).id, error: null };
}

export type DraftInput = { audience: Audience; picks: CustomContact[]; subject: string; body: string };

export async function saveDraft(id: string, input: DraftInput): Promise<ActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  if (!AUDIENCES.includes(input.audience)) return { error: "Pick who this goes to." };
  const subject = String(input.subject ?? "").trim();
  const body = String(input.body ?? "").replace(/\r\n?/g, "\n");
  if (subject.length > MAX_SUBJECT) return { error: "That subject is too long." };
  if (body.length > MAX_BODY) return { error: "That message is too long." };

  const admin = createAdminClient();
  const message = await ownMessage(admin, ctx.orgId, id);
  if (!message) return { error: "That message was not found." };
  if (!EDITABLE.includes(message.status)) return { error: "This message has already gone out, so it cannot change." };

  const { error } = await admin
    .from("outbound_messages")
    .update({
      audience: input.audience,
      custom_contacts: input.audience === "custom" ? cleanPicks(input.picks) : [],
      subject,
      body,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in("status", EDITABLE);
  if (error) return { error: "That did not save. Try again." };
  refresh(id);
  return { error: null };
}

export async function deleteDraft(id: string): Promise<ActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const admin = createAdminClient();
  const message = await ownMessage(admin, ctx.orgId, id);
  if (!message) return { error: "That message was not found." };
  if (message.status !== "draft") return { error: "Only a draft can be deleted." };
  const { error } = await admin.from("outbound_messages").delete().eq("id", id).eq("status", "draft");
  if (error) return { error: "That did not delete. Try again." };
  refresh();
  return { error: null };
}

// The live line under the audience picker.
export async function countAudience(audience: Audience, picks: CustomContact[]): Promise<AudienceCount | null> {
  const ctx = await ownerContext();
  if (!ctx || !AUDIENCES.includes(audience)) return null;
  try {
    return await previewAudience(ctx.orgId, audience, cleanPicks(picks));
  } catch {
    return null;
  }
}

// One copy to the signed-in owner, nobody else.
export async function sendTestToMe(input: { subject: string; body: string; rsvp?: boolean }): Promise<ActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  if (!ctx.email) return { error: "Your account has no email address to send a test to." };
  const res = await sendTestEmail({
    orgId: ctx.orgId,
    to: ctx.email,
    subject: String(input.subject ?? "").slice(0, MAX_SUBJECT),
    body: String(input.body ?? "").slice(0, MAX_BODY),
    rsvp: input.rsvp === true,
    actorId: ctx.userId,
  });
  return { error: res.error };
}

function blankLeft(message: { subject: string; body: string }): string | null {
  const blank = findPlaceholder(message.subject, message.body);
  return blank ? `There is still a blank to fill in: ${blank}` : null;
}

export type SendResult = ActionResult & { sent: number; failed: number; skippedUnsubscribed: number };

// The real send. The composer shows a confirm step with the count first; this
// re-checks everything again on the server.
export async function sendNow(id: string): Promise<SendResult> {
  const none = { sent: 0, failed: 0, skippedUnsubscribed: 0 };
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out.", ...none };
  const admin = createAdminClient();
  const message = await ownMessage(admin, ctx.orgId, id);
  if (!message) return { error: "That message was not found.", ...none };
  const blank = blankLeft(message);
  if (blank) return { error: blank, ...none };

  const res = await sendMessage(id, { actorId: ctx.userId });
  refresh(id);
  return { error: res.ok ? null : res.error, sent: res.sent, failed: res.failed, skippedUnsubscribed: res.skippedUnsubscribed };
}

// For a message that went out with some copies not sent: try those people
// again, and only those. Nobody new is added and nobody gets it twice.
export async function retryFailed(id: string): Promise<SendResult> {
  const none = { sent: 0, failed: 0, skippedUnsubscribed: 0 };
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out.", ...none };
  const admin = createAdminClient();
  const message = await ownMessage(admin, ctx.orgId, id);
  if (!message) return { error: "That message was not found.", ...none };
  if (message.status !== "sent") return { error: "Only a message that has gone out can be tried again.", ...none };

  const res = await sendMessage(id, { actorId: ctx.userId, retryFailed: true });
  refresh(id);
  return { error: res.ok ? null : res.error, sent: res.sent, failed: res.failed, skippedUnsubscribed: res.skippedUnsubscribed };
}

// scheduledFor is an ISO instant. The quiet-hours rule lives in checkSchedule.
export async function scheduleMessage(id: string, scheduledFor: string): Promise<ActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const when = new Date(scheduledFor);
  const check = checkSchedule(when);
  if (!check.ok) return { error: check.error };

  const admin = createAdminClient();
  const message = await ownMessage(admin, ctx.orgId, id);
  if (!message) return { error: "That message was not found." };
  if (!EDITABLE.includes(message.status)) return { error: "This message has already gone out." };
  if (!message.subject.trim() || !message.body.trim()) return { error: "Add a subject and a message first." };
  const blank = blankLeft(message);
  if (blank) return { error: blank };

  const { error } = await admin
    .from("outbound_messages")
    .update({ status: "scheduled", scheduled_for: when.toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", EDITABLE);
  if (error) return { error: "That did not schedule. Try again." };
  refresh(id);
  return { error: null };
}

export async function unscheduleMessage(id: string): Promise<ActionResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const admin = createAdminClient();
  const message = await ownMessage(admin, ctx.orgId, id);
  if (!message) return { error: "That message was not found." };
  const { error } = await admin
    .from("outbound_messages")
    .update({ status: "draft", scheduled_for: null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "scheduled");
  if (error) return { error: "That did not change. Try again." };
  refresh(id);
  return { error: null };
}
