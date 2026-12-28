import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditLog } from "@/lib/audit/log";
import { baseUrl, renderEmail } from "@/lib/messaging/render";
import { signUnsubscribeToken } from "@/lib/messaging/unsubscribe-token";
import { seriesForAudience, type Audience } from "@/lib/messaging/audiences";
import { carriesRsvp } from "@/lib/popup/rsvp";
import { parkEmailProblem } from "@/lib/popup/park-email";
import { signRsvpToken } from "@/lib/popup/rsvp-token";
import type { Series } from "@/lib/popup/series";
import { findPlaceholder } from "@/lib/messaging/zone-time";
import {
  countPlan,
  normalizeEmail,
  parseAllowlist,
  planRecipients,
  TEST_MODE_HOLD,
  type AudienceCount,
  type Contact,
  type PlannedRecipient,
} from "@/lib/messaging/recipients";

// The single chokepoint for every outbound message email. Nothing else in the
// app sends a message: the composer, the scheduler and the test button all
// come through here, so these rules hold everywhere at once.
//
//   * Anyone unsubscribed is dropped here, at send time, whatever the UI
//     showed when the message was written.
//   * One copy per address. The recipients table's unique (message_id, email)
//     backs this up in the database.
//   * A message already sent does nothing when run again.
//   * Every email carries the footer and the recipient's own unsubscribe link.
//   * A message with a bracketed blank left in it is refused.
//   * Test mode (MESSAGING_TEST_ONLY_TO) holds back every address not listed.
//
// Callers check who is asking (owner, or the cron secret) before calling.
// This module uses the service role and trusts its caller.
//
// Env (server only, never logged):
//   RESEND_API_KEY          required to send
//   MESSAGES_FROM           the verified sender, e.g. "Name <hello@domain>".
//                           Falls back to LIBRARY_FROM. Resend's shared test
//                           sender (resend.dev) is refused.
//   WW_REPLY_TO             optional Reply-To, so replies reach a real inbox
//   UNSUBSCRIBE_SECRET      signs the unsubscribe and "We'll be there" links
//   MESSAGING_TEST_ONLY_TO  optional comma list; when set, only these
//                           addresses are ever sent to
//   NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_MARKETING_URL

type Admin = ReturnType<typeof createAdminClient>;

const BATCH_LIMIT = 100;
const DEFAULT_APP_URL = "https://app.wildwanderers.life";
const DEFAULT_SITE_URL = "https://wildwanderers.life";
const SENT_STATUSES = ["sent", "delivered", "opened"];

export type CustomContact = { type: "subscriber" | "client"; id: string };

type Config = {
  apiKey: string;
  from: string;
  replyTo: string | null;
  unsubscribeSecret: string;
  appUrl: string;
  siteUrl: string;
  testOnlyTo: Set<string>;
};

function readConfig(): { ok: true; config: Config } | { ok: false; error: string } {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: "Email is not set up yet. Add the Resend key to send." };
  const from = process.env.MESSAGES_FROM || process.env.LIBRARY_FROM || "";
  if (!from || /resend\.dev/i.test(from)) {
    return { ok: false, error: "No verified sender is set yet. Set MESSAGES_FROM to an address on the verified domain." };
  }
  const unsubscribeSecret = process.env.UNSUBSCRIBE_SECRET;
  if (!unsubscribeSecret) {
    return { ok: false, error: "The unsubscribe link is not set up yet. Add UNSUBSCRIBE_SECRET to send." };
  }
  return {
    ok: true,
    config: {
      apiKey,
      from,
      replyTo: process.env.WW_REPLY_TO || null,
      unsubscribeSecret,
      appUrl: baseUrl(process.env.NEXT_PUBLIC_APP_URL, DEFAULT_APP_URL),
      siteUrl: baseUrl(process.env.NEXT_PUBLIC_MARKETING_URL, DEFAULT_SITE_URL),
      testOnlyTo: parseAllowlist(process.env.MESSAGING_TEST_ONLY_TO),
    },
  };
}

// Whether test mode is on, for the composer to say so plainly.
export function testModeList(): string[] {
  return Array.from(parseAllowlist(process.env.MESSAGING_TEST_ONLY_TO));
}

function unsubscribeUrl(config: Config, orgId: string, email: string, messageId: string | null): string {
  return `${config.appUrl}/unsubscribe/${signUnsubscribeToken({ orgId, email, messageId }, config.unsubscribeSecret)}`;
}

// ── Audience ────────────────────────────────────────────────

// A list that could not be read is never treated as an empty list. An empty
// unsubscribe list would mean "nobody opted out", so a failed read stops the
// send instead.
export class ListReadError extends Error {
  constructor(what: string) {
    super(`Could not read ${what}.`);
    this.name = "ListReadError";
  }
}

export const LIST_READ_FAILED = "The list could not be read just now, so nothing was sent. Try again in a minute.";

export const RESULTS_UNREAD = "The send ran, but its results could not be read just now. Check back in a few minutes before sending again.";

const USERS_PER_PAGE = 1000;
const MAX_USER_PAGES = 50;

// Auth emails for a set of user ids. listUsers is the supported way to read
// them with the service role (the Trailhead send does the same). It pages, so
// this reads every page: a login past the first thousand is not dropped.
export async function emailsForUsers(admin: Admin, userIds: Iterable<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = new Set(userIds);
  if (wanted.size === 0) return out;
  for (let page = 1; page <= MAX_USER_PAGES; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE });
    if (error) throw new ListReadError("client logins");
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email && wanted.has(u.id)) out.set(u.id, u.email);
    }
    if (users.length < USERS_PER_PAGE || out.size === wanted.size) break;
  }
  return out;
}

async function clientContacts(admin: Admin, orgId: string, onlyIds: string[] | null): Promise<Contact[]> {
  let query = admin.from("clients").select("id, user_id").eq("org_id", orgId).eq("status", "active").not("user_id", "is", null);
  if (onlyIds) query = query.in("id", onlyIds);
  const { data, error } = await query;
  if (error) throw new ListReadError("clients");
  const rows = (data ?? []) as { id: string; user_id: string }[];
  const emails = await emailsForUsers(admin, rows.map((r) => r.user_id));
  return rows.flatMap((r) => {
    const email = emails.get(r.user_id);
    return email ? [{ type: "client" as const, id: r.id, email }] : [];
  });
}

// Subscribers by id, or everyone on one pop-up group's list.
async function subscriberContacts(admin: Admin, orgId: string, from: { ids: string[] } | { list: Series }): Promise<Contact[]> {
  let ids: string[];
  if ("ids" in from) {
    ids = from.ids;
  } else {
    // A group's list is its list_memberships, whichever door each person
    // first came through.
    const { data, error } = await admin
      .from("list_memberships")
      .select("subscriber_id")
      .eq("org_id", orgId)
      .eq("list_key", from.list);
    if (error) throw new ListReadError("the subscriber list");
    ids = ((data ?? []) as { subscriber_id: string }[]).map((m) => m.subscriber_id);
    if (ids.length === 0) return [];
  }
  const { data, error } = await admin.from("library_subscribers").select("id, email").eq("org_id", orgId).in("id", ids);
  if (error) throw new ListReadError("the subscriber list");
  return ((data ?? []) as { id: string; email: string }[]).map((s) => ({ type: "subscriber", id: s.id, email: s.email }));
}

// An audience, resolved to real contacts in this org. Emails only: no names
// and no health details ever enter a mass email.
export async function resolveAudience(
  admin: Admin,
  orgId: string,
  audience: Audience,
  custom: CustomContact[],
): Promise<Contact[]> {
  const series = seriesForAudience(audience);
  if (series) return subscriberContacts(admin, orgId, { list: series });
  if (audience === "clients") return clientContacts(admin, orgId, null);
  const picks = Array.isArray(custom) ? custom : [];
  const subIds = picks.filter((p) => p?.type === "subscriber" && typeof p.id === "string").map((p) => p.id);
  const clientIds = picks.filter((p) => p?.type === "client" && typeof p.id === "string").map((p) => p.id);
  const [subs, clients] = await Promise.all([
    subIds.length ? subscriberContacts(admin, orgId, { ids: subIds }) : Promise.resolve([]),
    clientIds.length ? clientContacts(admin, orgId, clientIds) : Promise.resolve([]),
  ]);
  return [...subs, ...clients];
}

async function unsubscribedEmails(admin: Admin, orgId: string): Promise<string[]> {
  const { data, error } = await admin.from("email_unsubscribes").select("email").eq("org_id", orgId);
  if (error) throw new ListReadError("the unsubscribe list");
  return ((data ?? []) as { email: string }[]).map((r) => r.email);
}

async function planFor(
  admin: Admin,
  orgId: string,
  audience: Audience,
  custom: CustomContact[],
  testOnlyTo: Set<string>,
): Promise<PlannedRecipient[]> {
  const [contacts, gone] = await Promise.all([
    resolveAudience(admin, orgId, audience, custom),
    unsubscribedEmails(admin, orgId),
  ]);
  return planRecipients(contacts, gone, testOnlyTo);
}

// The composer's live count, from the same rules the send uses.
export async function previewAudience(orgId: string, audience: Audience, custom: CustomContact[]): Promise<AudienceCount> {
  const admin = createAdminClient();
  return countPlan(await planFor(admin, orgId, audience, custom, parseAllowlist(process.env.MESSAGING_TEST_ONLY_TO)));
}

// ── Send ────────────────────────────────────────────────────

export type SendOutcome = {
  ok: boolean;
  // sent: went out (maybe with failures). failed: nothing went out.
  // noop: already sent, nothing done. busy: another run has it.
  result: "sent" | "failed" | "noop" | "busy";
  sent: number;
  failed: number;
  skippedUnsubscribed: number;
  error: string | null;
};

const outcome = (result: SendOutcome["result"], error: string | null = null, counts?: Partial<SendOutcome>): SendOutcome => ({
  ok: result === "sent" || result === "noop",
  result,
  sent: 0,
  failed: 0,
  skippedUnsubscribed: 0,
  error,
  ...counts,
});

type PendingRow = { id: string; email: string; status: string; contact_type: "subscriber" | "client"; contact_id: string };

type MessageRow = {
  id: string;
  org_id: string;
  channel: string;
  audience: Audience;
  custom_contacts: CustomContact[];
  subject: string;
  body: string;
  status: string;
  sent_at: string | null;
  updated_at: string;
  popup_day_id: string | null;
  popup_day: { series: Series; starts_at: string; ends_at: string | null; location: string | null } | null;
};

export async function sendMessage(
  messageId: string,
  // resumeStale: pick a send back up that died partway (the cron's job).
  // retryFailed: on a message that went out, try again for only the people
  // whose copy did not send. Nobody is added and nobody gets it twice.
  opts: { actorId?: string | null; resumeStale?: boolean; retryFailed?: boolean } = {},
): Promise<SendOutcome> {
  const cfg = readConfig();
  if (!cfg.ok) return outcome("failed", cfg.error);
  const config = cfg.config;
  const admin = createAdminClient();

  const { data: found } = await admin
    .from("outbound_messages")
    .select("id, org_id, channel, audience, custom_contacts, subject, body, status, sent_at, updated_at, popup_day_id, popup_day:popup_days(series, starts_at, ends_at, location)")
    .eq("id", messageId)
    .maybeSingle();
  const message = found as unknown as MessageRow | null;
  if (!message) return outcome("failed", "That message was not found.");
  const retrying = message.status === "sent" && opts.retryFailed === true;
  if (message.status === "sent" && !retrying) return outcome("noop");
  if (message.channel !== "email") return outcome("failed", "Only email sends today.");
  if (!message.subject.trim() || !message.body.trim()) {
    return outcome("failed", "Add a subject and a message before sending.");
  }
  // A draft with a blank still in it, like "[START TIME]", never goes out,
  // whether a person pressed send or the schedule came due.
  const blank = findPlaceholder(message.subject, message.body);
  if (blank) return outcome("failed", `There is still a blank to fill in: ${blank}`);

  const hasRsvp = carriesRsvp(message.audience, message.popup_day?.series ?? null);
  const stale = parkEmailProblem(
    message.body,
    message.popup_day,
    hasRsvp && (message.audience !== "custom" || message.custom_contacts.every((c) => c.type === "subscriber")),
  );
  if (stale) return outcome("failed", stale);

  // Claim it. Whoever moves the row to 'sending' first sends; a racing run
  // finds nothing to claim and stops. A run that died mid-send is picked back
  // up only when asked (the cron does, once it has gone stale).
  const nowIso = new Date().toISOString();
  let claim = admin.from("outbound_messages").update({ status: "sending", updated_at: nowIso }).eq("id", messageId);
  const resuming = message.status === "sending" && opts.resumeStale === true;
  claim = resuming
    ? claim.eq("status", "sending").eq("updated_at", message.updated_at)
    : retrying
      ? claim.eq("status", "sent")
      : claim.in("status", ["draft", "scheduled", "failed"]);
  const { data: claimed } = await claim.select("id");
  if (!claimed || claimed.length === 0) return outcome("busy", "This message is already being sent.");

  // Until the first email leaves, any read or write that fails hands the
  // claim back: the message returns to where it was and nothing goes out.
  // "busy", not "failed": a scheduled message keeps its place and is tried
  // again on the next cron run instead of dropping off.
  const handBack = async (): Promise<SendOutcome> => {
    await admin
      .from("outbound_messages")
      .update({ status: retrying ? "sent" : message.status, updated_at: new Date().toISOString() })
      .eq("id", messageId)
      .eq("status", "sending");
    return outcome("busy", LIST_READ_FAILED);
  };

  // Who gets it. A retry adds nobody: it only works through the rows that
  // are already there. Otherwise rows written by an earlier run stay as they
  // are, so nobody who already got it gets it again.
  let plan: PlannedRecipient[] = [];
  let gone: string[] = [];
  try {
    if (!retrying) {
      plan = await planFor(admin, message.org_id, message.audience, message.custom_contacts, config.testOnlyTo);
    }
    gone = await unsubscribedEmails(admin, message.org_id);
  } catch {
    return handBack();
  }
  const rsvpDayId = hasRsvp ? message.popup_day_id : null;
  const inPlan = new Set(plan.map((p) => p.email));
  if (!retrying) {
    if (!resuming) {
      // The audience may have been changed since an earlier attempt. Anyone
      // still waiting from that attempt who is not in today's audience is
      // dropped, so the message only reaches the people now picked.
      const { data: waiting, error: waitingError } = await admin
        .from("outbound_message_recipients")
        .select("id, email")
        .eq("message_id", messageId)
        .in("status", ["queued", "failed"]);
      if (waitingError) return handBack();
      const leftover = ((waiting ?? []) as { id: string; email: string }[]).filter((r) => !inPlan.has(r.email));
      if (leftover.length > 0) {
        const { error: dropError } = await admin
          .from("outbound_message_recipients")
          .delete()
          .in("id", leftover.map((r) => r.id));
        if (dropError) return handBack();
      }
    }
    if (plan.length > 0) {
      const { error: planError } = await admin.from("outbound_message_recipients").upsert(
        plan.map((p) => ({ ...p, org_id: message.org_id, message_id: messageId })),
        { onConflict: "message_id,email", ignoreDuplicates: true },
      );
      if (planError) return handBack();
    }
  }

  // The unsubscribe check, again, against the rows themselves: someone who
  // unsubscribed after an earlier attempt is skipped on this one.
  const goneSet = new Set(gone.map(normalizeEmail));
  if (gone.length > 0) {
    const { error: skipError } = await admin
      .from("outbound_message_recipients")
      .update({ status: "skipped_unsubscribed", error: null, updated_at: nowIso })
      .eq("message_id", messageId)
      .in("status", ["queued", "failed"])
      .in("email", gone);
    if (skipError) return handBack();
  }

  const { data: pendingRows, error: pendingError } = await admin
    .from("outbound_message_recipients")
    .select("id, email, status, contact_type, contact_id")
    .eq("message_id", messageId)
    .in("status", ["queued", "failed"]);
  if (pendingError) return handBack();
  // The rows say who is waiting. The lists in hand have the last word: nobody
  // unsubscribed is sent to, and on a fresh send nobody outside today's
  // audience is, whatever the rows say.
  let pending = ((pendingRows ?? []) as PendingRow[]).filter(
    (r) => !goneSet.has(normalizeEmail(r.email)) && (retrying || resuming || inPlan.has(r.email)),
  );

  // Test mode holds everyone off the list, including rows from an earlier run.
  if (config.testOnlyTo.size > 0) {
    const held = pending.filter((r) => !config.testOnlyTo.has(r.email));
    if (held.length > 0) {
      await admin
        .from("outbound_message_recipients")
        .update({ status: "failed", error: TEST_MODE_HOLD, updated_at: nowIso })
        .in("id", held.map((r) => r.id));
    }
    pending = pending.filter((r) => config.testOnlyTo.has(r.email));
  }

  for (let i = 0; i < pending.length; i += BATCH_LIMIT) {
    const chunk = pending.slice(i, i + BATCH_LIMIT);
    const payload = chunk.map((r) => {
      const unsub = unsubscribeUrl(config, message.org_id, r.email, messageId);
      // A subscriber on a kids group's email gets their own answer link.
      const rsvpUrl =
        rsvpDayId && r.contact_type === "subscriber"
          ? `${config.appUrl}/popup/rsvp/${signRsvpToken({ dayId: rsvpDayId, subscriberId: r.contact_id }, config.unsubscribeSecret)}`
          : null;
      const { html, text } = renderEmail({ body: message.body, unsubscribeUrl: unsub, siteUrl: config.siteUrl, rsvpUrl });
      return {
        from: config.from,
        to: [r.email],
        ...(config.replyTo ? { reply_to: config.replyTo } : {}),
        subject: message.subject,
        html,
        text,
        headers: { "List-Unsubscribe": `<${unsub}>` },
      };
    });
    // The same message to the same addresses carries the same key, so a run
    // that died after Resend accepted a batch cannot send that batch twice.
    const key = createHash("sha256").update(`${messageId}:${chunk.map((r) => r.email).join(",")}`).digest("hex");

    let ids: (string | null)[] | null = null;
    let failure = "The send did not go through.";
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `message-${key}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { data?: { id?: string }[] } | null;
        ids = chunk.map((_, n) => json?.data?.[n]?.id ?? null);
      } else {
        failure = `Resend responded ${res.status}.`;
        // Status only. Never the body: it can echo recipient addresses.
        console.error("[messaging/sendEmail] batch failed", res.status);
      }
    } catch {
      console.error("[messaging/sendEmail] batch threw");
    }

    const at = new Date().toISOString();
    if (ids) {
      const sentIds = ids;
      // Resend has these. If the rows cannot be marked sent, a later run
      // would see them as still waiting, so try hard, then stop the run.
      let marked = false;
      for (let attempt = 0; attempt < 3 && !marked; attempt += 1) {
        const results = await Promise.all(
          chunk.map((r, n) =>
            admin
              .from("outbound_message_recipients")
              .update({ status: "sent", provider_id: sentIds[n], error: null, updated_at: at })
              .eq("id", r.id),
          ),
        );
        marked = results.every((r) => !r.error);
      }
      if (!marked) {
        // Left as 'sending'. The cron's resume sends the same batch with the
        // same key, which Resend drops as a repeat, and marks the rows then.
        console.error("[messaging/sendEmail] sent rows could not be marked", chunk.length);
        return outcome("busy", RESULTS_UNREAD);
      }
    } else {
      await admin
        .from("outbound_message_recipients")
        .update({ status: "failed", error: failure, updated_at: at })
        .in("id", chunk.map((r) => r.id));
    }
    // Still alive. The cron only resumes a send whose row has sat untouched,
    // so a long run that is still working is never picked up by a second one.
    await admin.from("outbound_messages").update({ updated_at: at }).eq("id", messageId).eq("status", "sending");
  }

  // The message's own status comes from what the rows say happened.
  const { data: finalRows, error: finalError } = await admin
    .from("outbound_message_recipients")
    .select("status")
    .eq("message_id", messageId);
  // No rows read is not "nobody was sent to". Left as 'sending' so the cron
  // picks it up and settles the status from the rows.
  if (finalError) return outcome("busy", RESULTS_UNREAD);
  const statuses = ((finalRows ?? []) as { status: string }[]).map((r) => r.status);
  const sent = statuses.filter((s) => SENT_STATUSES.includes(s)).length;
  const failed = statuses.filter((s) => s === "failed" || s === "bounced").length;
  const skippedUnsubscribed = statuses.filter((s) => s === "skipped_unsubscribed").length;
  const doneAt = new Date().toISOString();

  await admin
    .from("outbound_messages")
    .update(
      sent > 0
        ? { status: "sent", sent_at: message.sent_at ?? doneAt, recipient_count: sent, updated_at: doneAt }
        : { status: "failed", recipient_count: 0, updated_at: doneAt },
    )
    .eq("id", messageId);

  await auditLog({
    actorId: opts.actorId ?? null,
    orgId: message.org_id,
    action: "messages.send",
    entityTable: "outbound_messages",
    entityId: messageId,
    metadata: { sent, failed, skipped_unsubscribed: skippedUnsubscribed, test_mode: config.testOnlyTo.size > 0 },
  });

  const counts = { sent, failed, skippedUnsubscribed };
  if (sent === 0) {
    return outcome("failed", statuses.length === 0 ? "There is no one to send this to yet." : "Nothing went out. Check each person's status.", counts);
  }
  return outcome("sent", null, counts);
}

// ── Send test to me ─────────────────────────────────────────

export type TestOutcome = { ok: boolean; error: string | null };

// One copy, to one address, of exactly what the list would get. It is not
// recorded as a recipient and does not change the message. The unsubscribed
// rule still holds: an address that asked to stop gets nothing, test or not.
export async function sendTestEmail(input: {
  orgId: string;
  to: string;
  subject: string;
  body: string;
  // Show the "We'll be there" button, on a link that answers nothing.
  rsvp?: boolean;
  actorId?: string | null;
}): Promise<TestOutcome> {
  const cfg = readConfig();
  if (!cfg.ok) return { ok: false, error: cfg.error };
  const config = cfg.config;
  const to = normalizeEmail(input.to);
  if (!to) return { ok: false, error: "Your account has no email address to send a test to." };
  if (!input.subject.trim() || !input.body.trim()) return { ok: false, error: "Add a subject and a message first." };
  // Test mode holds every address off the list, and that includes this one.
  if (config.testOnlyTo.size > 0 && !config.testOnlyTo.has(to)) {
    return { ok: false, error: "Test mode is on and your address is not on its list, so nothing was sent." };
  }

  const admin = createAdminClient();
  const { data: gone, error: goneError } = await admin
    .from("email_unsubscribes")
    .select("id")
    .eq("org_id", input.orgId)
    .eq("email", to)
    .limit(1);
  if (goneError) return { ok: false, error: LIST_READ_FAILED };
  if (gone && gone.length > 0) return { ok: false, error: "That address has unsubscribed, so nothing was sent to it." };

  const unsub = unsubscribeUrl(config, input.orgId, to, null);
  const { html, text } = renderEmail({
    body: input.body,
    unsubscribeUrl: unsub,
    siteUrl: config.siteUrl,
    rsvpUrl: input.rsvp ? `${config.appUrl}/popup/rsvp/test` : null,
  });
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: config.from,
        to: [to],
        ...(config.replyTo ? { reply_to: config.replyTo } : {}),
        subject: `[Test] ${input.subject}`,
        html,
        text,
        headers: { "List-Unsubscribe": `<${unsub}>` },
      }),
    });
    if (!res.ok) {
      console.error("[messaging/sendEmail] test send failed", res.status);
      return { ok: false, error: `The test did not go through (Resend responded ${res.status}).` };
    }
  } catch {
    console.error("[messaging/sendEmail] test send threw");
    return { ok: false, error: "The test did not go through. Try again." };
  }

  await auditLog({
    actorId: input.actorId ?? null,
    orgId: input.orgId,
    action: "messages.send_test",
    entityTable: "outbound_messages",
    metadata: {},
  });
  return { ok: true, error: null };
}
