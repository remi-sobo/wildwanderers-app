import "server-only";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/auth/require-owner";
import { auditLog } from "@/lib/audit/log";
import { countRsvps, type RsvpCount } from "@/lib/popup/rsvp";
import { fitsSeries, SERIES, SERIES_KEYS, type Series } from "@/lib/popup/series";
import { holdsOn, isWaiverReady, waiverKind, type WaiverForm } from "@/lib/popup/waiver";

// The pop-up roll call (specs/popup-roll-call.md). Owner-only reads; owner
// RLS on every popup_* table is the real boundary, requireOwner is the door.

export type PopupDay = {
  id: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  here: number;
  free: number;
  rsvps: RsvpCount;
};

export async function getPopupDays(series: Series): Promise<PopupDay[]> {
  const supabase = await createClient();
  const [{ data: days }, { data: att }, { data: answers }] = await Promise.all([
    supabase
      .from("popup_days")
      .select("id, starts_at, ends_at, location")
      .eq("series", series)
      .order("starts_at", { ascending: true }),
    supabase.from("popup_attendance").select("popup_day_id, free_session"),
    supabase.from("popup_rsvps").select("popup_day_id, status, kids_count"),
  ]);
  const byDay = new Map<string, { status: string; kids_count: number }[]>();
  for (const r of (answers ?? []) as { popup_day_id: string; status: string; kids_count: number }[]) {
    byDay.set(r.popup_day_id, [...(byDay.get(r.popup_day_id) ?? []), r]);
  }
  const here = new Map<string, number>();
  const free = new Map<string, number>();
  for (const a of (att ?? []) as { popup_day_id: string; free_session: boolean }[]) {
    here.set(a.popup_day_id, (here.get(a.popup_day_id) ?? 0) + 1);
    if (a.free_session) free.set(a.popup_day_id, (free.get(a.popup_day_id) ?? 0) + 1);
  }
  return ((days ?? []) as Omit<PopupDay, "here" | "free" | "rsvps">[]).map((d) => ({
    ...d,
    here: here.get(d.id) ?? 0,
    free: free.get(d.id) ?? 0,
    rsvps: countRsvps(byDay.get(d.id) ?? []),
  }));
}

export type WaiverRecord = {
  signed_via: "self" | "paper";
  signed_at: string;
  signed_name: string | null;
  guardian_name: string | null;
  guardian_relationship: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  photo_ok: boolean | null;
};

// A group's waiver, for the owner's editor.
export async function getWaiverForm(series: Series): Promise<WaiverForm | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("forms")
    .select("id, title, body, version, valid_through, is_active")
    .eq("kind", waiverKind(series))
    .maybeSingle();
  return (data as WaiverForm | null) ?? null;
}

// One line on the roll. On Sunday, a person on the list who has never come or
// signed has no guest record yet (guestId null); tapping Here creates it. On
// a kids day there is one line per kid. A family on the list with no kid on
// file has a line of its own (guestId null) for adding the kid: the parent is
// never the one on the roll.
export type RollRow = {
  key: string;
  guestId: string | null;
  subscriberId: string | null;
  name: string;
  email: string;
  phone: string | null;
  // Kids days: the parent's name, or their email when we have no name.
  parent: string | null;
  age: number | null;
  here: boolean;
  broughtBy: string | null;
  free: boolean;
  friends: number;
  waiver: WaiverRecord | null;
  // Kids days: what the family answered. missing is how many of the kids they
  // said are not on file yet, on the family's own line.
  rsvp: { going: boolean; kids: number } | null;
  missing: number;
};

export type RollCall = {
  day: { id: string; series: Series; starts_at: string; ends_at: string | null; location: string | null; sign_token: string };
  rows: RollRow[];
  onList: number;
  rsvps: RsvpCount;
  waiverReady: boolean;
  signUrl: string;
  signQrSvg: string;
};

const DEFAULT_APP_URL = "https://app.wildwanderers.life";

// Which kids groups each family is signed up for, and each kid has come to.
async function kidsGroupsKnown(supabase: Awaited<ReturnType<typeof createClient>>) {
  const keys = SERIES_KEYS.filter((k) => SERIES[k].kids);
  const [{ data: lists }, { data: came }] = await Promise.all([
    supabase.from("list_memberships").select("list_key, library_subscribers!inner(email)").in("list_key", keys),
    supabase.from("popup_attendance").select("guest_id, popup_days!inner(series)").in("popup_days.series", keys),
  ]);
  const byEmail = new Map<string, Series[]>();
  for (const m of (lists ?? []) as unknown as { list_key: Series; library_subscribers: { email: string } }[]) {
    const email = m.library_subscribers.email.toLowerCase();
    byEmail.set(email, [...(byEmail.get(email) ?? []), m.list_key]);
  }
  const byGuest = new Map<string, Series[]>();
  for (const a of (came ?? []) as unknown as { guest_id: string; popup_days: { series: Series } }[]) {
    byGuest.set(a.guest_id, [...(byGuest.get(a.guest_id) ?? []), a.popup_days.series]);
  }
  return { byEmail, byGuest };
}

export async function getRollCall(dayId: string): Promise<RollCall | null> {
  const { userId, profile } = await requireOwner();
  const supabase = await createClient();

  const { data: day } = await supabase
    .from("popup_days")
    .select("id, series, starts_at, ends_at, location, sign_token")
    .eq("id", dayId)
    .maybeSingle();
  if (!day) return null;

  const series = day.series as Series;
  const { kids } = SERIES[series];

  const [form, { data: subs }, { data: guests }, { data: att }, { data: answers }, elsewhere] = await Promise.all([
    getWaiverForm(series),
    supabase
      .from("list_memberships")
      .select("library_subscribers!inner(id, email, name, phone)")
      .eq("list_key", series),
    supabase.from("popup_guests").select("id, full_name, email, phone, age_if_minor, subscriber_id"),
    supabase.from("popup_attendance").select("guest_id, brought_by, free_session").eq("popup_day_id", dayId),
    supabase
      .from("popup_rsvps")
      .select("status, kids_count, library_subscribers!inner(id, email, name, phone)")
      .eq("popup_day_id", dayId),
    kids ? kidsGroupsKnown(supabase) : null,
  ]);

  // Only a signature on the current version counts, and only through the date
  // it says it holds. A new version re-prompts.
  const waivers = new Map<string, WaiverRecord>();
  if (form) {
    const { data: ws } = await supabase
      .from("popup_waivers")
      .select(
        "guest_id, signed_via, signed_at, signed_name, guardian_name, guardian_relationship, emergency_name, emergency_phone, photo_ok, valid_through",
      )
      .eq("form_id", form.id)
      .eq("form_version", form.version);
    for (const w of (ws ?? []) as (WaiverRecord & { guest_id: string; valid_through: string | null })[]) {
      const { guest_id, valid_through, ...rest } = w;
      if (!holdsOn(valid_through, day.starts_at as string)) continue;
      waivers.set(guest_id, rest);
    }
  }

  const attendance = new Map<string, { brought_by: string | null; free_session: boolean }>();
  const friends = new Map<string, number>();
  for (const a of (att ?? []) as { guest_id: string; brought_by: string | null; free_session: boolean }[]) {
    attendance.set(a.guest_id, a);
    if (a.brought_by) friends.set(a.brought_by, (friends.get(a.brought_by) ?? 0) + 1);
  }

  type G = { id: string; full_name: string; email: string; phone: string | null; age_if_minor: number | null; subscriber_id: string | null };
  // This group's people: whoever fits its ages, plus anyone already marked.
  const fitting = ((guests ?? []) as G[]).filter((g) => fitsSeries(g.age_if_minor, series) || attendance.has(g.id));
  type S = { id: string; email: string; name: string | null; phone: string | null };
  const subRows = ((subs ?? []) as unknown as { library_subscribers: S }[]).map((m) => m.library_subscribers).filter(Boolean);
  // Families: the list, plus anyone who answered without being on it.
  type Answer = { status: string; kids_count: number; library_subscribers: S };
  const answerRows = (answers ?? []) as unknown as Answer[];
  const familyByEmail = new Map([...answerRows.map((r) => r.library_subscribers), ...subRows].map((s) => [s.email.toLowerCase(), s]));
  const answerByEmail = new Map(
    answerRows.map((r) => [r.library_subscribers.email.toLowerCase(), { going: r.status === "going", kids: r.kids_count }]),
  );

  // The kids groups share an age (5), so a kid whose family only does the
  // other group stays off this roll.
  const guestRows = fitting.filter((g) => {
    if (!elsewhere || attendance.has(g.id) || familyByEmail.has(g.email.toLowerCase())) return true;
    const groups = new Set([...(elsewhere.byEmail.get(g.email.toLowerCase()) ?? []), ...(elsewhere.byGuest.get(g.id) ?? [])]);
    return groups.size === 0 || groups.has(series);
  });

  const rows: RollRow[] = guestRows.map((g) => {
    const a = attendance.get(g.id);
    const waiver = waivers.get(g.id) ?? null;
    return {
      key: `g:${g.id}`,
      guestId: g.id,
      subscriberId: g.subscriber_id,
      name: g.full_name,
      email: g.email,
      phone: g.phone,
      parent: kids ? waiver?.guardian_name || familyByEmail.get(g.email.toLowerCase())?.name || g.email : null,
      age: g.age_if_minor,
      here: !!a,
      broughtBy: a?.brought_by ?? null,
      free: a?.free_session ?? false,
      friends: friends.get(g.id) ?? 0,
      waiver,
      rsvp: answerByEmail.get(g.email.toLowerCase()) ?? null,
      missing: 0,
    };
  });

  // The rest of the list. Sunday skips anyone already linked to a guest. A
  // kids day skips a family once their kids are on the roll: one, or as many as
  // they said they are bringing.
  const linked = new Set(((guests ?? []) as G[]).map((g) => g.subscriber_id).filter(Boolean));
  const kidsOnFile = new Map<string, number>();
  for (const g of guestRows) kidsOnFile.set(g.email.toLowerCase(), (kidsOnFile.get(g.email.toLowerCase()) ?? 0) + 1);
  for (const s of kids ? familyByEmail.values() : subRows) {
    const rsvp = answerByEmail.get(s.email.toLowerCase()) ?? null;
    const missing = Math.max(rsvp?.kids ?? 0, 1) - (kidsOnFile.get(s.email.toLowerCase()) ?? 0);
    if (kids ? missing <= 0 : linked.has(s.id)) continue;
    rows.push({
      key: `s:${s.id}`,
      guestId: null,
      subscriberId: s.id,
      name: s.name ?? "",
      email: s.email,
      phone: s.phone,
      parent: null,
      age: null,
      here: false,
      broughtBy: null,
      free: false,
      friends: 0,
      waiver: null,
      rsvp,
      missing: kids ? missing : 0,
    });
  }
  rows.sort((x, y) => (x.name || x.email).localeCompare(y.name || y.email, undefined, { sensitivity: "base" }));

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL).replace(/\/$/, "");
  const signUrl = `${appUrl}/popup/sign/${day.sign_token}`;
  const signQrSvg = await QRCode.toString(signUrl, { type: "svg", margin: 1, color: { dark: "#1e331f", light: "#fdfbf5" } });

  // Emergency contacts and minors' ages are on this screen: log the access.
  void auditLog({
    actorId: userId,
    orgId: profile.org_id,
    action: "popup.roll.view",
    entityTable: "popup_days",
    entityId: day.id,
  });

  return {
    day: day as RollCall["day"],
    rows,
    onList: subRows.length,
    rsvps: countRsvps(answerRows),
    waiverReady: isWaiverReady(form, day.starts_at as string),
    signUrl,
    signQrSvg,
  };
}
