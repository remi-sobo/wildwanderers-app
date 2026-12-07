"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { requireOwnerOrCoach } from "@/lib/auth/require-owner-or-coach";
import { getMyClient } from "@/lib/data/training";
import { getPlayableCircuit } from "@/lib/data/circuits";
import { auditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CLIP_BUCKET,
  MAX_CLIP_BYTES,
  MUSIC_TRACKS,
  musicPath,
  outdoorClipPath,
  type OutdoorClipKind,
} from "@/lib/exercises/library";
import { buildTimeline, wholeMinutes, type CircuitFormat } from "@/lib/circuits/timeline";
import { FOCUS_LABEL, readParams } from "@/lib/quick/rules";

export type CircuitResult = { ok: boolean; error: string | null };

// Publish or unpublish a circuit. Published, every client in the org can read
// and play it. Staff only; RLS on circuits is the real boundary.
export async function setCircuitPublished(id: string, published: boolean): Promise<CircuitResult> {
  const { profile } = await requireOwnerOrCoach();
  const supabase = await createClient();
  if (published) {
    // A circuit made for one client, or an AI draft nobody has approved, is
    // never shared with everyone, whatever the screen offered.
    const { data: row } = await supabase.from("circuits").select("source, created_for").eq("id", id).maybeSingle();
    const c = row as { source: string; created_for: string | null } | null;
    if (!c) return { ok: false, error: "Could not find that workout." };
    if (c.created_for) return { ok: false, error: "This one was made for a single client, so it stays with them." };
    if (c.source === "ai_draft") return { ok: false, error: "Approve this draft before sharing it." };
  }
  const { data, error } = await supabase
    .from("circuits")
    .update({ is_published: published, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, error: "That did not save. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: published ? "circuit.publish" : "circuit.unpublish",
    entityTable: "circuits",
    entityId: id,
  });
  revalidatePath("/fitness/workouts");
  revalidatePath("/training");
  return { ok: true, error: null };
}

// Delete a circuit for good, with its moves. Staff only; RLS on circuits is
// the real boundary. A shared workout is never deleted from under clients:
// the coach stops sharing it first.
export async function deleteCircuit(id: string): Promise<CircuitResult> {
  const { profile } = await requireOwnerOrCoach();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Could not find that workout." };
  const supabase = await createClient();
  const { data: row } = await supabase.from("circuits").select("is_published, source").eq("id", id).maybeSingle();
  const c = row as { is_published: boolean; source: string } | null;
  // A client's own quick workout is theirs: it never shows in the coach's
  // list, so it is never deleted from here.
  if (!c || c.source === "quick") return { ok: false, error: "Could not find that workout." };
  if (c.is_published) return { ok: false, error: "Stop sharing this workout first, then delete it." };

  // The unpublished check rides on the delete too, so a workout shared in the
  // moment between the read and the delete stays put.
  const { data, error } = await supabase
    .from("circuits")
    .delete()
    .eq("id", id)
    .eq("is_published", false)
    .neq("source", "quick")
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, error: "That did not delete. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: "circuit.delete",
    entityTable: "circuits",
    entityId: id,
  });
  revalidatePath("/fitness/workouts");
  revalidatePath("/training");
  return { ok: true, error: null };
}

export type OutdoorTicket = { ok: true; path: string; token: string } | { ok: false; error: string };

// A one-time signed upload link for the org's outdoor intro or outro. Staff
// only, and the path is fixed inside the caller's own org folder, so a new
// upload replaces the old clip and nothing else can be written.
export async function createOutdoorClipTicket(kind: OutdoorClipKind, sizeBytes: number): Promise<OutdoorTicket> {
  const { profile } = await requireOwnerOrCoach();
  if (!profile.org_id) return { ok: false, error: "Your account is not attached to an org yet." };
  if (kind !== "intro" && kind !== "outro") return { ok: false, error: "Could not start the upload. Try again." };
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return { ok: false, error: "That file looked empty." };
  if (sizeBytes > MAX_CLIP_BYTES) return { ok: false, error: "That clip is over 25MB. Keep it short, around 15 seconds." };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "Uploads are not set up yet." };

  const path = outdoorClipPath(profile.org_id, kind);
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(CLIP_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) return { ok: false, error: "Could not start the upload. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: `outdoor_clip.upload_${kind}`,
    entityTable: "storage.objects",
  });
  return { ok: true, path, token: data.token };
}

// The same, for one of the org's music tracks (slot 1 to 3).
export async function createMusicTicket(slot: number, sizeBytes: number): Promise<OutdoorTicket> {
  const { profile } = await requireOwnerOrCoach();
  if (!profile.org_id) return { ok: false, error: "Your account is not attached to an org yet." };
  if (!Number.isInteger(slot) || slot < 1 || slot > MUSIC_TRACKS.length) {
    return { ok: false, error: "Could not start the upload. Try again." };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return { ok: false, error: "That file looked empty." };
  if (sizeBytes > MAX_CLIP_BYTES) return { ok: false, error: "That track is over 25MB. Export it as a smaller MP3." };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "Uploads are not set up yet." };

  const path = musicPath(profile.org_id, slot)!;
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(CLIP_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) return { ok: false, error: "Could not start the upload. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: "player_music.upload",
    entityTable: "storage.objects",
    metadata: { slot },
  });
  return { ok: true, path, token: data.token };
}

export type CompletionResult = { logged: boolean };

// A client finished a circuit in the player. Leaves a plain check-in in their
// history: the workout's name and its length, nothing about the body. The
// sentence is built here from the circuit the client can read, never from
// text the browser sends. Staff trying a workout log nothing.
export async function logCircuitCompletion(circuitId: string): Promise<CompletionResult> {
  const session = await getSessionProfile();
  if (!session?.profile || session.profile.role !== "client") return { logged: false };
  const client = await getMyClient();
  if (!client) return { logged: false };

  const supabase = await createClient();
  const { data: circuit } = await supabase
    .from("circuits")
    .select("id, name, format, source, params")
    .eq("id", circuitId)
    .maybeSingle();
  if (!circuit) return { logged: false };
  const c = circuit as { id: string; name: string; format: CircuitFormat; source: string; params: unknown };

  // The same moves the player ran: only the ones this client can read.
  const playable = await getPlayableCircuit(c.id);
  const timeline = buildTimeline(
    c.format,
    (playable?.moves ?? []).map((m) => ({ round: m.round, position: m.position, movementId: m.movementId })),
  );
  if (timeline.workBlocks === 0) return { logged: false };

  // A quick workout reads as the choices the client made; any other circuit
  // by its name and length. Training data only, nothing about the body.
  const quick = c.source === "quick" ? readParams(c.params) : null;
  const body = quick
    ? `Quick workout, ${FOCUS_LABEL[quick.focus]}, ${quick.minutes} min, done.`
    : `Completed ${c.name}, ${wholeMinutes(timeline.totalMs)} min.`;
  if (c.source === "quick") {
    // Stamp it for the coach's feed. RLS lets a client update only their own
    // quick workout; a failure here never blocks the check-in.
    await supabase.from("circuits").update({ completed_at: new Date().toISOString() }).eq("id", c.id);
  }
  // One finish, one line: the same workout cannot be logged again for ten
  // minutes, however many times this is called.
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: recent } = await supabase
    .from("check_ins")
    .select("id")
    .eq("client_id", client.id)
    .eq("body", body)
    .gte("created_at", since)
    .limit(1);
  if (((recent as { id: string }[] | null) ?? []).length > 0) return { logged: true };

  const { error } = await supabase.from("check_ins").insert({
    org_id: session.profile.org_id,
    client_id: client.id,
    kind: "text",
    body,
    status: "open",
  });
  if (error) return { logged: false };

  revalidatePath("/log");
  return { logged: true };
}
