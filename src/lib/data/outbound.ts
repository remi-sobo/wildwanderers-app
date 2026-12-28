import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Audience } from "@/lib/messaging/audiences";
import type { Series } from "@/lib/popup/series";
import { emailsForUsers, type CustomContact } from "@/lib/messaging/sendEmail";

// Reads for the Email screens under Fitness. Owner-only RLS on the
// outbound_* tables is the boundary; the pages call requireOwner at the door.

export type MessageStatus = "draft" | "scheduled" | "sending" | "sent" | "failed";

export type OutboundMessage = {
  id: string;
  audience: Audience;
  custom_contacts: CustomContact[];
  subject: string;
  body: string;
  status: MessageStatus;
  scheduled_for: string | null;
  sent_at: string | null;
  recipient_count: number;
  created_at: string;
  updated_at: string;
  // The pop-up day this email is about, when it was started from one.
  popup_day: { id: string; series: Series; starts_at: string; ends_at: string | null; location: string | null } | null;
};

export type MessageTally = { sent: number; opened: number; failed: number; skipped: number };
export type MessageSummary = OutboundMessage & { tally: MessageTally };

const MESSAGE_COLS =
  "id, audience, custom_contacts, subject, body, status, scheduled_for, sent_at, recipient_count, created_at, updated_at, popup_day:popup_days(id, series, starts_at, ends_at, location)";

function tallyOf(statuses: string[]): MessageTally {
  return {
    sent: statuses.filter((s) => s === "sent" || s === "delivered" || s === "opened").length,
    opened: statuses.filter((s) => s === "opened").length,
    failed: statuses.filter((s) => s === "failed" || s === "bounced").length,
    skipped: statuses.filter((s) => s === "skipped_unsubscribed").length,
  };
}

export async function getOutboundMessages(): Promise<MessageSummary[]> {
  const supabase = await createClient();
  const [{ data: messages }, { data: recipients }] = await Promise.all([
    supabase.from("outbound_messages").select(MESSAGE_COLS).eq("channel", "email").order("created_at", { ascending: false }),
    supabase.from("outbound_message_recipients").select("message_id, status"),
  ]);
  const byMessage = new Map<string, string[]>();
  for (const r of (recipients ?? []) as { message_id: string; status: string }[]) {
    byMessage.set(r.message_id, [...(byMessage.get(r.message_id) ?? []), r.status]);
  }
  return ((messages ?? []) as unknown as OutboundMessage[]).map((m) => ({ ...m, tally: tallyOf(byMessage.get(m.id) ?? []) }));
}

export async function getOutboundMessage(id: string): Promise<OutboundMessage | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("outbound_messages").select(MESSAGE_COLS).eq("id", id).maybeSingle();
  return (data as unknown as OutboundMessage | null) ?? null;
}

// The newest email about a pop-up day, for the line on its page.
export type DayEmail = { id: string; status: MessageStatus; sent_at: string | null; scheduled_for: string | null; recipient_count: number };
export async function getDayEmail(dayId: string): Promise<DayEmail | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("outbound_messages")
    .select("id, status, sent_at, scheduled_for, recipient_count")
    .eq("popup_day_id", dayId)
    .order("created_at", { ascending: false })
    .limit(1);
  return ((data ?? []) as DayEmail[])[0] ?? null;
}

export type RecipientRow = {
  id: string;
  email: string;
  name: string | null;
  status: "queued" | "sent" | "delivered" | "opened" | "bounced" | "failed" | "skipped_unsubscribed";
  opened_at: string | null;
  error: string | null;
};

export async function getMessageRecipients(messageId: string): Promise<{ rows: RecipientRow[]; tally: MessageTally }> {
  const supabase = await createClient();
  const [{ data: recipients }, { data: subs }] = await Promise.all([
    supabase
      .from("outbound_message_recipients")
      .select("id, email, status, opened_at, error")
      .eq("message_id", messageId)
      .order("email", { ascending: true }),
    supabase.from("library_subscribers").select("email, name"),
  ]);
  const names = new Map(
    ((subs ?? []) as { email: string; name: string | null }[]).map((s) => [s.email.toLowerCase(), s.name]),
  );
  const rows = ((recipients ?? []) as Omit<RecipientRow, "name">[]).map((r) => ({ ...r, name: names.get(r.email) ?? null }));
  return { rows, tally: tallyOf(rows.map((r) => r.status)) };
}

export type PickablePerson = {
  type: "subscriber" | "client";
  id: string;
  label: string; // name when we have one, else the email
  email: string;
  group: SubscriberGroup | "Clients";
};

// The lists a subscriber is on (list_memberships). A parent on two lists
// shows under both groups; picking them in either picks the same person.
export type SubscriberGroup = "Kids, ages 3 to 5" | "Kids, K to 2nd" | "Pop-up list" | "Library list";
const GROUP_BY_LIST: Record<string, SubscriberGroup> = {
  kids_3to5: "Kids, ages 3 to 5",
  kids_k2: "Kids, K to 2nd",
  popup_sunday: "Pop-up list",
  library: "Library list",
};

// Everyone the owner can pick by hand: both subscriber lists, and clients who
// have a login (a client's email lives on their login, nowhere else). Call
// only after an owner check; the client emails come through the service role.
export async function getPickablePeople(orgId: string): Promise<{ people: PickablePerson[]; clientsWithoutEmail: number }> {
  const supabase = await createClient();
  const [{ data: subs }, { data: clients }] = await Promise.all([
    supabase
      .from("list_memberships")
      .select("list_key, library_subscribers!inner(id, email, name, created_at)")
      .order("created_at", { ascending: true }),
    supabase.from("clients").select("id, first_name, last_name, user_id").eq("status", "active").order("first_name", { ascending: true }),
  ]);

  type MembershipRow = { list_key: string; library_subscribers: { id: string; email: string; name: string | null } };
  const people: PickablePerson[] = ((subs ?? []) as unknown as MembershipRow[]).flatMap((m) => {
    const s = m.library_subscribers;
    const group = GROUP_BY_LIST[m.list_key];
    return s && group ? [{ type: "subscriber" as const, id: s.id, label: s.name || s.email, email: s.email, group }] : [];
  });

  const clientRows = (clients ?? []) as { id: string; first_name: string; last_name: string; user_id: string | null }[];
  const withLogin = clientRows.filter((c) => c.user_id);
  let emails = new Map<string, string>();
  if (withLogin.length > 0) {
    const admin = createAdminClient();
    // Only this org's client logins are kept from the page.
    const { data: orgProfiles } = await admin.from("profiles").select("id").eq("org_id", orgId);
    const inOrg = new Set(((orgProfiles ?? []) as { id: string }[]).map((p) => p.id));
    // A failed read leaves clients out of the picker. It never breaks the page.
    try {
      emails = await emailsForUsers(
        admin,
        withLogin.map((c) => c.user_id as string).filter((uid) => inOrg.has(uid)),
      );
    } catch {
      emails = new Map();
    }
  }
  let clientsWithoutEmail = clientRows.length - withLogin.length;
  for (const c of withLogin) {
    const email = emails.get(c.user_id as string);
    if (!email) {
      clientsWithoutEmail += 1;
      continue;
    }
    people.push({
      type: "client",
      id: c.id,
      label: [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || email,
      email,
      group: "Clients",
    });
  }
  return { people, clientsWithoutEmail };
}
