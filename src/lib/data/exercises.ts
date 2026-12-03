import { createClient } from "@/lib/supabase/server";
import type { ExerciseKind } from "@/lib/data/plans";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { signClipPaths } from "@/lib/exercises/clips";

export type LibraryItem = {
  id: string;
  title: string;
  kind: ExerciseKind;
  muscle_group: string | null;
  equipment: string | null;
  media_url: string | null;
  default_sets: number | null;
  default_reps: string | null;
  cues: string | null;
};

// The org's active exercise library, for the plan builder's picker. RLS scopes
// it to the org. Ordered by Gabe's arrangement (sort_order), then title.
export async function getExerciseLibrary(): Promise<LibraryItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("exercise_library")
    .select("id, title, kind, muscle_group, equipment, media_url, default_sets, default_reps, cues")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });
  return (data as LibraryItem[] | null) ?? [];
}

// The full movement, active and retired, for the Movements manager. Carries the
// staff-only fields (is_active, sort_order, instructions) the picker omits.
export type ManagedMovement = LibraryItem & {
  instructions: string | null;
  is_active: boolean;
  sort_order: number;
  // How many workout prescriptions point at this movement. When > 0 we retire
  // rather than delete, so plan history keeps its link.
  usage_count: number;
  // The clip library's tags (null or empty on an ordinary movement).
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

// One movement for the edit screen, with short-lived signed links to its clip
// and poster when it has them.
export type EditableMovement = ManagedMovement & { clip_url: string | null; poster_url: string | null };

const MANAGED_COLUMNS =
  "id, title, kind, muscle_group, equipment, media_url, default_sets, default_reps, cues, instructions, is_active, sort_order, slug, areas, muscles, level, sides, substitution_id, substitution_note, clip_path, poster_path, clip_seconds, impact, posture";

// Every movement in the org, staff-facing. RLS lets owner and coach read the
// full library (active and retired); a client never reaches this path.
export async function getManagedMovements(): Promise<ManagedMovement[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("exercise_library")
    .select(MANAGED_COLUMNS)
    .order("is_active", { ascending: false })
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });
  const rows = (data as Omit<ManagedMovement, "usage_count">[] | null) ?? [];
  if (rows.length === 0) return [];

  // One grouped read of how many workout prescriptions reference each movement,
  // so the manager can offer delete only when a movement is truly unused.
  const ids = rows.map((r) => r.id);
  const { data: refs } = await supabase
    .from("workout_exercises")
    .select("library_item_id")
    .in("library_item_id", ids);
  const counts = new Map<string, number>();
  for (const r of (refs as { library_item_id: string | null }[] | null) ?? []) {
    if (r.library_item_id) counts.set(r.library_item_id, (counts.get(r.library_item_id) ?? 0) + 1);
  }
  return rows.map((r) => ({ ...r, usage_count: counts.get(r.id) ?? 0 }));
}

// A single movement for the edit screen. Returns null if it is not in the
// caller's org (RLS) or does not exist.
export async function getMovement(id: string): Promise<EditableMovement | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("exercise_library")
    .select(MANAGED_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const row = data as Omit<ManagedMovement, "usage_count">;
  const { count } = await supabase
    .from("workout_exercises")
    .select("id", { count: "exact", head: true })
    .eq("library_item_id", id);
  const session = await getSessionProfile();
  const urls = await signClipPaths(session?.profile?.org_id ?? null, [row.clip_path, row.poster_path]);
  return {
    ...row,
    usage_count: count ?? 0,
    clip_url: row.clip_path ? (urls.get(row.clip_path) ?? null) : null,
    poster_url: row.poster_path ? (urls.get(row.poster_path) ?? null) : null,
  };
}

// The tagged movements a substitution can point at: the library rows with a
// slug. RLS scopes it to the org.
export type SubstitutionOption = { id: string; title: string; equipment: string | null };
export async function getSubstitutionOptions(): Promise<SubstitutionOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("exercise_library")
    .select("id, title, equipment")
    .not("slug", "is", null)
    .eq("is_active", true)
    .order("title", { ascending: true });
  return (data as SubstitutionOption[] | null) ?? [];
}
