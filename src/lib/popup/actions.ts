"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { auditLog } from "@/lib/audit/log";
import { fitsSeries, isSeries, SERIES, type Series } from "@/lib/popup/series";
import { hasWaiverText, isWaiverReady, waiverKind, type WaiverForm } from "@/lib/popup/waiver";

// The roll call's write path. Every action re-checks the owner (a hidden
// button is not a permission); owner RLS and the same-org trigger behind it
// are the real boundary.

export type PopupResult = { error: string | null };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A case-insensitive exact match for ilike: escape its wildcards so an email
// like a_b@x.com never matches acb@x.com.
function exact(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}

async function ownerContext() {
  const session = await getSessionProfile();
  if (!session?.profile || session.profile.role !== "owner" || !session.profile.org_id) return null;
  return { userId: session.userId, orgId: session.profile.org_id };
}

type Db = Awaited<ReturnType<typeof createClient>>;

// The day's group and date. Owner RLS means another org's day reads as none.
async function dayInfo(supabase: Db, dayId: string): Promise<{ series: Series; startsAt: string } | null> {
  const { data } = await supabase.from("popup_days").select("series, starts_at").eq("id", dayId).maybeSingle();
  return data && isSeries(data.series) ? { series: data.series, startsAt: data.starts_at as string } : null;
}

function refresh(dayId?: string) {
  revalidatePath("/fitness/popup");
  if (dayId) revalidatePath(`/fitness/popup/${dayId}`);
}

export async function createPopupDay(input: {
  series: Series;
  starts_at: string;
  ends_at: string | null;
  location: string;
}): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  if (!isSeries(input.series)) return { error: "Pick a group." };
  const start = new Date(input.starts_at);
  if (Number.isNaN(start.getTime())) return { error: "Pick a date and start time." };
  const end = input.ends_at ? new Date(input.ends_at) : null;
  if (end && (Number.isNaN(end.getTime()) || end <= start)) return { error: "The end needs to be after the start." };

  const supabase = await createClient();
  const { error } = await supabase.from("popup_days").insert({
    org_id: ctx.orgId,
    series: input.series,
    starts_at: start.toISOString(),
    ends_at: end ? end.toISOString() : null,
    location: input.location.trim() || null,
    created_by: ctx.userId,
  });
  if (error) return { error: "That day did not save. Try again." };
  refresh();
  return { error: null };
}

export async function updatePopupLocation(dayId: string, location: string): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("popup_days")
    .update({ location: location.trim() || null })
    .eq("id", dayId);
  if (error) return { error: "The location did not save." };
  refresh(dayId);
  return { error: null };
}

// A person on the pop-up list who has never come gets a guest record the
// first time they are marked here. Reuses a guest with the same email and
// name if one exists.
async function guestForSubscriber(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ctx: { userId: string; orgId: string },
  subscriberId: string,
): Promise<string | null> {
  const { data: sub } = await supabase
    .from("library_subscribers")
    .select("id, email, name, phone")
    .eq("id", subscriberId)
    .maybeSingle();
  if (!sub) return null;
  const name = (sub.name as string | null)?.trim() || (sub.email as string);

  const { data: existing } = await supabase
    .from("popup_guests")
    .select("id, subscriber_id")
    .ilike("email", exact(sub.email as string))
    .ilike("full_name", exact(name))
    .is("age_if_minor", null)
    .maybeSingle();
  if (existing) {
    if (!existing.subscriber_id) {
      await supabase.from("popup_guests").update({ subscriber_id: sub.id }).eq("id", existing.id);
    }
    return existing.id as string;
  }

  const { data: created } = await supabase
    .from("popup_guests")
    .insert({
      org_id: ctx.orgId,
      full_name: name,
      email: sub.email,
      phone: sub.phone,
      subscriber_id: sub.id,
      created_by: ctx.userId,
    })
    .select("id")
    .single();
  return (created?.id as string | undefined) ?? null;
}

export async function setHere(
  dayId: string,
  who: { guestId: string | null; subscriberId: string | null },
  here: boolean,
): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const supabase = await createClient();

  let guestId = who.guestId;
  if (!guestId && who.subscriberId && here) {
    const day = await dayInfo(supabase, dayId);
    if (!day) return { error: "Could not mark them here. Try again." };
    // The list row is the parent. The roll on a kids day is the kids.
    if (SERIES[day.series].kids) return { error: "Add their kid first, then mark the kid here." };
  }
  if (!guestId && who.subscriberId && here) {
    guestId = await guestForSubscriber(supabase, ctx, who.subscriberId);
  }
  if (!guestId) return here ? { error: "Could not mark them here. Try again." } : { error: null };

  if (here) {
    const { error } = await supabase
      .from("popup_attendance")
      .upsert(
        { org_id: ctx.orgId, popup_day_id: dayId, guest_id: guestId, marked_by: ctx.userId },
        { onConflict: "popup_day_id,guest_id", ignoreDuplicates: true },
      );
    if (error) return { error: "Could not mark them here. Try again." };
  } else {
    // Anyone they brought stays here; the link just clears.
    await supabase.from("popup_attendance").update({ brought_by: null }).eq("popup_day_id", dayId).eq("brought_by", guestId);
    const { error } = await supabase.from("popup_attendance").delete().eq("popup_day_id", dayId).eq("guest_id", guestId);
    if (error) return { error: "Could not undo that. Try again." };
  }
  refresh(dayId);
  return { error: null };
}

export async function setCameWith(dayId: string, guestId: string, broughtBy: string | null): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  if (broughtBy === guestId) return { error: "Pick someone else." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("popup_attendance")
    .update({ brought_by: broughtBy })
    .eq("popup_day_id", dayId)
    .eq("guest_id", guestId);
  if (error) return { error: "That did not save. Try again." };
  refresh(dayId);
  return { error: null };
}

export async function setFreeSession(dayId: string, guestId: string, free: boolean): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("popup_attendance")
    .update({ free_session: free })
    .eq("popup_day_id", dayId)
    .eq("guest_id", guestId);
  if (error) return { error: "That did not save. Try again." };
  refresh(dayId);
  return { error: null };
}

// Record that the guest signed the paper copy of this group's waiver. Stamps
// the current version, and only when that waiver covers the day;
// the details (emergency contact, photos) stay on the paper.
async function recordPaperWaiver(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ctx: { userId: string; orgId: string },
  guestId: string,
  day: { series: Series; startsAt: string },
): Promise<string | null> {
  const { data } = await supabase
    .from("forms")
    .select("id, title, body, version, valid_through, is_active")
    .eq("kind", waiverKind(day.series))
    .maybeSingle();
  const form = data as WaiverForm | null;
  if (!form || !isWaiverReady(form, day.startsAt)) return "This group's waiver is not ready for that day. Update it on the Days tab.";
  const { error } = await supabase.from("popup_waivers").upsert(
    {
      org_id: ctx.orgId,
      guest_id: guestId,
      form_id: form.id,
      form_version: form.version,
      valid_through: form.valid_through,
      signed_via: "paper",
      recorded_by: ctx.userId,
    },
    { onConflict: "guest_id,form_id,form_version", ignoreDuplicates: true },
  );
  return error ? "The waiver did not save. Try again." : null;
}

export async function markPaperWaiver(dayId: string, guestId: string): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  const supabase = await createClient();
  const day = await dayInfo(supabase, dayId);
  if (!day) return { error: "That day was not found." };
  const error = await recordPaperWaiver(supabase, ctx, guestId, day);
  if (error) return { error };
  refresh(dayId);
  return { error: null };
}

export type WalkUpInput = {
  name: string;
  email: string;
  phone: string;
  age: string;
  cameWith: string | null;
  joinList: boolean;
  paperWaiver: boolean;
};

// Someone who shows up without signing up first. Email is required (it is
// how the next spot is shared). On a kids day the name and age are the kid's
// and the email is the parent's. They join the group's email list only if
// they said yes. Marked here in the same step.
export async function addWalkUp(dayId: string, input: WalkUpInput): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };

  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  if (!name || name.length > 120) return { error: "Add their name." };
  if (!EMAIL_RE.test(email) || email.length > 254) return { error: "Check the email address." };

  const supabase = await createClient();
  const day = await dayInfo(supabase, dayId);
  if (!day) return { error: "That day was not found." };
  const group = SERIES[day.series];

  let age: number | null = null;
  if (input.age.trim() || group.kids) {
    age = input.age.trim() ? Number(input.age) : NaN;
    if (!Number.isInteger(age) || age > 17 || !fitsSeries(age, day.series)) {
      return {
        error: group.kids
          ? `Add their age. This group is for ages ${group.minAge} to ${group.maxAge}.`
          : "Pop-ups are for ages 10 and up. Leave age empty for adults.",
      };
    }
  }

  let subscriberId: string | null = null;
  if (input.joinList) {
    const { data: sub } = await supabase.from("library_subscribers").select("id").ilike("email", exact(email)).maybeSingle();
    if (sub) {
      subscriberId = sub.id as string;
      // Already on another list (kids, library): add this group's list too.
      // The trigger on library_subscribers covers a new row below.
      await supabase
        .from("list_memberships")
        .upsert(
          { org_id: ctx.orgId, subscriber_id: subscriberId, list_key: day.series },
          { onConflict: "subscriber_id,list_key", ignoreDuplicates: true },
        );
    } else {
      const { data: created, error } = await supabase
        .from("library_subscribers")
        .insert({
          org_id: ctx.orgId,
          email,
          source: group.kids ? day.series : "saturday",
          name: age === null ? name : null,
          phone: phone || null,
          added_by: ctx.userId,
        })
        .select("id")
        .single();
      if (error) return { error: "Could not add them to the list. Try again." };
      subscriberId = created.id as string;
    }
  }

  // Reuse the guest if this email and name already came before.
  const { data: existing } = await supabase
    .from("popup_guests")
    .select("id")
    .ilike("email", exact(email))
    .ilike("full_name", exact(name))
    // A parent and kid can share a name. They are two people.
    .filter("age_if_minor", age === null ? "is" : "not.is", null)
    .maybeSingle();
  let guestId = existing?.id as string | undefined;
  // Kids have birthdays: keep the age they gave today.
  if (guestId && group.kids) {
    const { error } = await supabase.from("popup_guests").update({ age_if_minor: age }).eq("id", guestId);
    if (error) return { error: "Could not add them. Try again." };
  }
  if (!guestId) {
    // A minor never links to the list row: it is the parent's.
    let link: string | null = age === null ? subscriberId : null;
    if (link) {
      const { data: taken } = await supabase.from("popup_guests").select("id").eq("subscriber_id", link).maybeSingle();
      if (taken) link = null;
    }
    const { data: created, error } = await supabase
      .from("popup_guests")
      .insert({
        org_id: ctx.orgId,
        full_name: name,
        email,
        phone: phone || null,
        age_if_minor: age,
        subscriber_id: link,
        created_by: ctx.userId,
      })
      .select("id")
      .single();
    if (error) return { error: "Could not add them. Try again." };
    guestId = created.id as string;
  }

  const { error: attErr } = await supabase.from("popup_attendance").upsert(
    {
      org_id: ctx.orgId,
      popup_day_id: dayId,
      guest_id: guestId,
      brought_by: input.cameWith && input.cameWith !== guestId ? input.cameWith : null,
      marked_by: ctx.userId,
    },
    { onConflict: "popup_day_id,guest_id" },
  );
  if (attErr) return { error: "Added, but could not mark them here. Tap Here on their row." };

  if (input.paperWaiver) {
    const wErr = await recordPaperWaiver(supabase, ctx, guestId, day);
    if (wErr) return { error: `Marked here. ${wErr}` };
  }

  refresh(dayId);
  return { error: null };
}

export type WaiverInput = { title: string; body: string; validThrough: string };

// The owner's own waiver for a group. Saving real text opens signing for that
// group. Changing the words or the end date makes a new version, so everyone
// signs again: a signature is never carried onto text the person did not see.
export async function saveWaiver(series: Series, input: WaiverInput): Promise<PopupResult> {
  const ctx = await ownerContext();
  if (!ctx) return { error: "You are signed out." };
  if (!isSeries(series)) return { error: "Pick a group." };
  const title = String(input.title ?? "").trim();
  const body = String(input.body ?? "").replace(/\r\n?/g, "\n").trim();
  const validThrough = String(input.validThrough ?? "").trim() || null;
  if (!title || title.length > 200) return { error: "Add a title." };
  if (body.length > 20_000) return { error: "That text is too long." };
  if (!hasWaiverText(body)) return { error: "Paste the full waiver, with no blanks in [brackets] left to fill in." };
  if (validThrough && (!/^\d{4}-\d{2}-\d{2}$/.test(validThrough) || Number.isNaN(Date.parse(validThrough)))) {
    return { error: "Check the end date." };
  }

  const supabase = await createClient();
  const { data, error: readError } = await supabase
    .from("forms")
    .select("id, title, body, version, valid_through, is_active")
    .eq("kind", waiverKind(series))
    .maybeSingle();
  if (readError) return { error: "The waiver did not save. Try again." };
  const current = data as WaiverForm | null;
  const changed = !current || body !== (current.body ?? "").trim() || validThrough !== current.valid_through;
  const row = { title, body, valid_through: validThrough, is_active: true, updated_at: new Date().toISOString() };
  // The update only lands on the version we read. No row back means someone
  // else saved first, and this text did not go in.
  const { data: saved, error } = current
    ? await supabase
        .from("forms")
        .update({ ...row, version: changed ? current.version + 1 : current.version })
        .eq("id", current.id)
        .eq("version", current.version)
        .select("id")
    : await supabase
        .from("forms")
        .insert({ ...row, org_id: ctx.orgId, kind: waiverKind(series), is_required: false })
        .select("id");
  if (error) return { error: "The waiver did not save. Try again." };
  if (!saved || saved.length === 0) return { error: "The waiver changed in another window. Refresh, then save again." };
  void auditLog({
    actorId: ctx.userId,
    orgId: ctx.orgId,
    action: "popup.waiver.update",
    entityTable: "forms",
    entityId: current?.id ?? null,
    metadata: { kind: waiverKind(series), new_version: changed },
  });
  refresh();
  return { error: null };
}
