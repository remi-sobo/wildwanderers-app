"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOwnerOrCoach } from "@/lib/auth/require-owner-or-coach";
import { auditLog } from "@/lib/audit/log";
import type { ExerciseKind } from "@/lib/data/plans";
import {
  AREAS,
  CLIP_BUCKET,
  IMPACTS,
  POSTURES,
  LEVELS,
  MAX_CLIP_BYTES,
  MAX_POSTER_BYTES,
  SIDES,
  clipPathFor,
  isEquipment,
  isSlug,
  pathBelongsToOrg,
  posterPathFor,
} from "@/lib/exercises/library";

const MEDIA_BUCKET = "exercise-media";
const ALLOWED_VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v"]);
const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200MB, plenty for a short demo

// The Movements manager write path. Every action re-checks the caller with
// requireOwnerOrCoach (a hidden button is not a permission); RLS on
// exercise_library (owner+coach manage, scoped to org) is the real boundary.

export type MovementResult = { ok: boolean; error: string | null; movementId?: string };

const KINDS: ExerciseKind[] = ["strength", "cardio", "mobility", "warmup", "cooldown", "skill"];

// The editable fields, as strings off the composer. Blanks become null.
export type MovementForm = {
  title: string;
  kind: string;
  muscleGroup: string;
  equipment: string;
  defaultSets: string;
  defaultReps: string;
  cues: string;
  instructions: string;
  mediaUrl: string;
  // The clip library's tags. A movement with a slug is part of the library:
  // it uses the fixed equipment list and can carry a clip and a poster.
  slug: string;
  areas: string[];
  muscles: string;
  level: string;
  sides: string;
  substitutionId: string;
  substitutionNote: string;
  clipPath: string;
  posterPath: string;
  clipSeconds: number | null;
  impact: string;
  posture: string;
};

type ParsedMovement = {
  title: string;
  kind: ExerciseKind;
  muscle_group: string | null;
  equipment: string | null;
  default_sets: number | null;
  default_reps: string | null;
  cues: string | null;
  instructions: string | null;
  media_url: string | null;
  slug: string | null;
  areas: string[];
  muscles: string[];
  level: string | null;
  sides: string | null;
  substitution_id: string | null;
  substitution_note: string | null;
  clip_path: string | null;
  poster_path: string | null;
  clip_seconds: number | null;
  impact: string | null;
  posture: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clean(v: string | undefined): string {
  return (v ?? "").trim();
}
function orNull(v: string | undefined): string | null {
  const t = clean(v);
  return t === "" ? null : t;
}

// `saved` is the clip and poster the movement already holds (both null while
// creating). A path is accepted only when it is this slug's own path or the
// one already saved, so a movement can never be pointed at another's file.
function parseMovement(
  form: MovementForm,
  orgId: string,
  selfId: string | null,
  saved: { clip: string | null; poster: string | null },
): ParsedMovement | string {
  const title = clean(form.title);
  if (!title) return "Give the movement a name.";
  if (title.length > 120) return "That name is too long.";

  const kind = clean(form.kind) as ExerciseKind;
  if (!KINDS.includes(kind)) return "Pick a movement type.";

  let default_sets: number | null = null;
  const setsRaw = clean(form.defaultSets);
  if (setsRaw !== "") {
    const n = Number(setsRaw);
    if (!Number.isInteger(n) || n < 0 || n > 99) return "Default sets should be a small whole number.";
    default_sets = n;
  }

  const mediaUrl = orNull(form.mediaUrl);
  if (mediaUrl && !/^https?:\/\//i.test(mediaUrl)) {
    return "The video link needs to start with http:// or https://";
  }

  // The library tags. Without a slug the movement stays an ordinary one and
  // carries none of them.
  const slug = clean(form.slug).toLowerCase();
  let equipment = orNull(form.equipment);
  const areas = [...new Set((form.areas ?? []).map((a) => clean(a)))].filter(Boolean);
  const level = orNull(form.level);
  const sides = orNull(form.sides);
  const substitutionId = orNull(form.substitutionId);
  const clipPath = orNull(form.clipPath);
  const posterPath = orNull(form.posterPath);

  if (!slug) {
    if (areas.length > 0 || level || sides || substitutionId || clipPath || posterPath) {
      return "Add a slug before tagging this movement or attaching a clip.";
    }
  } else {
    if (!isSlug(slug)) return "The slug needs lowercase letters, numbers and dashes only.";
    const listed = (equipment ?? "").toLowerCase();
    if (!isEquipment(listed)) return "Pick the equipment from the list for a library movement.";
    equipment = listed;
    if (areas.length === 0) return "Pick at least one area.";
    if (areas.some((a) => !(AREAS as readonly string[]).includes(a))) return "One of those areas is not on the list.";
    if (level && !(LEVELS as readonly string[]).includes(level)) return "Pick a level from the list.";
    if (sides && !(SIDES as readonly string[]).includes(sides)) return "Pick how the sides work from the list.";
    if (substitutionId && (!UUID_RE.test(substitutionId) || substitutionId === selfId)) {
      return "Pick a different movement as the substitution.";
    }
    if (clipPath && !(pathBelongsToOrg(clipPath, orgId) && (clipPath === clipPathFor(orgId, slug) || clipPath === saved.clip))) {
      return "That clip did not upload properly. Upload it again.";
    }
    if (posterPath && !(pathBelongsToOrg(posterPath, orgId) && (posterPath === posterPathFor(orgId, slug) || posterPath === saved.poster))) {
      return "That poster did not upload properly. Upload it again.";
    }
  }
  const impact = slug ? orNull(form.impact) : null;
  const posture = slug ? orNull(form.posture) : null;
  if (impact && !(IMPACTS as readonly string[]).includes(impact)) return "Pick the impact from the list.";
  if (posture && !(POSTURES as readonly string[]).includes(posture)) return "Pick standing or floor from the list.";
  const muscles = slug
    ? [...new Set(clean(form.muscles).toLowerCase().split(/[|;,]/).map((m) => m.trim()).filter(Boolean))]
    : [];
  const seconds = form.clipSeconds;
  const clip_seconds =
    slug && clipPath && typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
      ? Math.round(seconds * 100) / 100
      : null;

  return {
    title,
    kind,
    muscle_group: orNull(form.muscleGroup),
    equipment,
    default_sets,
    default_reps: orNull(form.defaultReps),
    cues: orNull(form.cues),
    instructions: orNull(form.instructions),
    media_url: mediaUrl,
    slug: slug || null,
    areas: slug ? areas : [],
    muscles,
    level: slug ? level : null,
    sides: slug ? sides : null,
    substitution_id: slug ? substitutionId : null,
    substitution_note: slug && substitutionId ? orNull(form.substitutionNote) : null,
    clip_path: slug ? clipPath : null,
    poster_path: slug ? posterPath : null,
    clip_seconds,
    impact,
    posture,
  };
}

// A unique clash is either the name or the slug; say which.
function clashMessage(message: string | undefined): string {
  return (message ?? "").includes("slug")
    ? "Another movement already uses that slug."
    : "A movement with that name already exists.";
}

function refresh() {
  revalidatePath("/fitness/movements");
}

export type UploadTicket =
  | { ok: true; path: string; token: string; publicUrl: string }
  | { ok: false; error: string };

// Mint a one-time signed upload URL so a clip goes straight from the browser to
// Storage, never through a server-action body limit. Staff-only, and bound to
// the caller's org folder. The composer uploads to it, then saves the returned
// public URL as the movement's media_url. Degrades to a clear message when the
// service key is not set in the deployment.
export async function createUploadTicket(ext: string, sizeBytes: number): Promise<UploadTicket> {
  const { profile } = await requireOwnerOrCoach();
  const orgId = profile.org_id;
  if (!orgId) return { ok: false, error: "Your account is not attached to an org yet." };

  const clean = ext.replace(/^\./, "").toLowerCase();
  if (!ALLOWED_VIDEO_EXT.has(clean)) {
    return { ok: false, error: "Upload an MP4, WebM, or MOV clip." };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "That file looked empty." };
  }
  if (sizeBytes > MAX_VIDEO_BYTES) {
    return { ok: false, error: "That clip is over 200MB. Trim it or link it from YouTube instead." };
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: "Uploads are not set up yet. Paste a YouTube or Vimeo link for now." };
  }

  const admin = createAdminClient();
  const path = `${orgId}/${crypto.randomUUID()}.${clean}`;
  const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Could not start the upload. Try again." };

  const { data: pub } = admin.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return { ok: true, path: data.path, token: data.token, publicUrl: pub.publicUrl };
}

export type ClipTicket = { kind: "clip" | "poster"; path: string; token: string };
export type ClipTicketResult = { ok: true; ticket: ClipTicket } | { ok: false; error: string };

// Mint a one-time signed upload URL into the PRIVATE movement-clips bucket, at
// the one path a slug owns ({org}/{slug}.mp4 or .jpg), so a new upload
// replaces the old file. Staff-only and bound to the caller's org folder.
// movementId is the movement being edited (null while creating): a slug that
// already belongs to a different movement is refused, so one movement's
// upload can never overwrite another's clip.
export async function createClipUploadTicket(input: {
  slug: string;
  kind: "clip" | "poster";
  sizeBytes: number;
  movementId: string | null;
}): Promise<ClipTicketResult> {
  const { profile } = await requireOwnerOrCoach();
  const orgId = profile.org_id;
  if (!orgId) return { ok: false, error: "Your account is not attached to an org yet." };

  const slug = (input.slug ?? "").trim().toLowerCase();
  if (!isSlug(slug)) return { ok: false, error: "Give the movement a slug first: lowercase letters, numbers and dashes." };
  if (input.kind !== "clip" && input.kind !== "poster") return { ok: false, error: "Could not start the upload. Try again." };
  const max = input.kind === "clip" ? MAX_CLIP_BYTES : MAX_POSTER_BYTES;
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) return { ok: false, error: "That file looked empty." };
  if (input.sizeBytes > max) {
    return {
      ok: false,
      error: input.kind === "clip" ? "That clip is over 25MB. Library clips are short loops." : "That poster is over 5MB.",
    };
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "Uploads are not set up yet." };

  const supabase = await createClient();
  const { data: holder } = await supabase.from("exercise_library").select("id").eq("slug", slug).maybeSingle();
  if (holder && (holder as { id: string }).id !== input.movementId) {
    return { ok: false, error: "Another movement already uses that slug." };
  }

  const path = input.kind === "clip" ? clipPathFor(orgId, slug) : posterPathFor(orgId, slug);
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(CLIP_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) return { ok: false, error: "Could not start the upload. Try again." };
  return { ok: true, ticket: { kind: input.kind, path, token: data.token } };
}

export async function createMovement(form: MovementForm): Promise<MovementResult> {
  const { profile } = await requireOwnerOrCoach();
  const orgId = profile.org_id;
  if (!orgId) return { ok: false, error: "Your account is not attached to an org yet." };

  const parsed = parseMovement(form, orgId, null, { clip: null, poster: null });
  if (typeof parsed === "string") return { ok: false, error: parsed };

  const supabase = await createClient();
  // New movements sort to the top (0) until arranged, the "add it, then place
  // it" flow the seed backfill preserves.
  const { data, error } = await supabase
    .from("exercise_library")
    .insert({ org_id: orgId, created_by: profile.id, sort_order: 0, is_active: true, ...parsed })
    .select("id")
    .single();

  if (error || !data) {
    if (error?.code === "23505") return { ok: false, error: clashMessage(error.message) };
    return { ok: false, error: "Could not save that movement. Try again." };
  }

  await auditLog({
    actorId: profile.id,
    orgId,
    action: "movement.create",
    entityTable: "exercise_library",
    entityId: data.id,
    metadata: { kind: parsed.kind, has_media: parsed.media_url !== null, has_clip: parsed.clip_path !== null },
  });

  refresh();
  return { ok: true, error: null, movementId: data.id };
}

export async function updateMovement(id: string, form: MovementForm): Promise<MovementResult> {
  const { profile } = await requireOwnerOrCoach();
  const orgId = profile.org_id;
  if (!orgId) return { ok: false, error: "Your account is not attached to an org yet." };

  const supabase = await createClient();
  const { data: current } = await supabase
    .from("exercise_library")
    .select("clip_path, poster_path")
    .eq("id", id)
    .maybeSingle();
  if (!current) return { ok: false, error: "Could not find that movement." };
  const held = current as { clip_path: string | null; poster_path: string | null };

  const parsed = parseMovement(form, orgId, id, { clip: held.clip_path, poster: held.poster_path });
  if (typeof parsed === "string") return { ok: false, error: parsed };

  const { error } = await supabase
    .from("exercise_library")
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    if (error.code === "23505") return { ok: false, error: clashMessage(error.message) };
    return { ok: false, error: "Could not save that movement. Try again." };
  }

  await auditLog({
    actorId: profile.id,
    orgId,
    action: "movement.update",
    entityTable: "exercise_library",
    entityId: id,
    metadata: { kind: parsed.kind, has_media: parsed.media_url !== null, has_clip: parsed.clip_path !== null },
  });

  refresh();
  return { ok: true, error: null, movementId: id };
}

// Retire (hide from the picker and client) or restore, without deleting, so a
// movement referenced by past plans keeps its link.
export async function setMovementActive(id: string, active: boolean): Promise<MovementResult> {
  const { profile } = await requireOwnerOrCoach();
  const supabase = await createClient();
  const { error } = await supabase
    .from("exercise_library")
    .update({ is_active: active, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, error: "That did not save. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: active ? "movement.restore" : "movement.retire",
    entityTable: "exercise_library",
    entityId: id,
  });

  refresh();
  return { ok: true, error: null, movementId: id };
}

// Delete only when nothing references it. A referenced movement is retired
// instead (the caller is told to), so plan history never loses its link.
export async function deleteMovement(id: string): Promise<MovementResult> {
  const { profile } = await requireOwnerOrCoach();
  const supabase = await createClient();

  const { count } = await supabase
    .from("workout_exercises")
    .select("id", { count: "exact", head: true })
    .eq("library_item_id", id);
  if ((count ?? 0) > 0) {
    return {
      ok: false,
      error: "This movement is used in a plan. Retire it instead so past plans keep it.",
    };
  }

  const { error } = await supabase.from("exercise_library").delete().eq("id", id);
  if (error) return { ok: false, error: "Could not delete that movement. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: "movement.delete",
    entityTable: "exercise_library",
    entityId: id,
  });

  refresh();
  return { ok: true, error: null };
}

// Persist a new arrangement. orderedIds is the movements in the order Gabe set;
// each row's sort_order becomes its index. RLS scopes every write to the org.
export async function reorderMovements(orderedIds: string[]): Promise<MovementResult> {
  const { profile } = await requireOwnerOrCoach();
  const supabase = await createClient();

  const updates = await Promise.all(
    orderedIds.map((id, i) =>
      supabase.from("exercise_library").update({ sort_order: i + 1 }).eq("id", id),
    ),
  );
  if (updates.some((u) => u.error)) return { ok: false, error: "Could not save the new order. Try again." };

  await auditLog({
    actorId: profile.id,
    orgId: profile.org_id,
    action: "movement.reorder",
    entityTable: "exercise_library",
    metadata: { count: orderedIds.length },
  });

  refresh();
  return { ok: true, error: null };
}
