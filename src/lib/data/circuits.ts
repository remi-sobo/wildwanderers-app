import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { signClipPaths } from "@/lib/exercises/clips";
import type { CircuitFormat } from "@/lib/circuits/timeline";

// Circuits are the timed, round-based workouts the player runs (the spec's
// "workouts"; `workouts` in this schema is a plan day). Every read here goes
// through the signed-in user's own client, so RLS decides what comes back:
// staff see their org's circuits, a client sees published ones and their own.

export type CircuitSummary = {
  id: string;
  name: string;
  description: string | null;
  format: CircuitFormat;
  is_published: boolean;
  source: string;
  created_for: string | null;
  moveCount: number;
  // The rounds that actually have moves, which is what the player runs.
  roundCount: number;
};

// A quick workout shows in a list only when its maker chose to keep it.
function keptOrNotQuick(row: { source: string; params?: unknown }): boolean {
  if (row.source !== "quick") return true;
  const p = row.params as { saved?: unknown } | null;
  return !!p && typeof p === "object" && p.saved === true;
}

// `includeQuick` false leaves out every client-built quick workout (the staff
// list, where they belong in the feed instead). True keeps the ones their
// maker chose to save (a client's own Training page).
export async function listCircuits(opts: { includeQuick: boolean } = { includeQuick: true }): Promise<CircuitSummary[]> {
  const supabase = await createClient();
  // The quick filter runs in the database, so a pile of unsaved quick
  // workouts can never push real ones off the end of the list.
  let query = supabase
    .from("circuits")
    .select("id, name, description, format, is_published, source, created_for, created_at, params");
  query = opts.includeQuick ? query.or("source.neq.quick,params->>saved.eq.true") : query.neq("source", "quick");
  const { data } = await query.order("created_at", { ascending: false }).limit(200);
  const rows = (
    (data as (Omit<CircuitSummary, "moveCount" | "roundCount"> & { params?: unknown })[] | null) ?? []
  )
    .filter((r) => (opts.includeQuick ? keptOrNotQuick(r) : r.source !== "quick"))
    .reverse();
  if (rows.length === 0) return [];

  const { data: items } = await supabase
    .from("circuit_items")
    .select("circuit_id, round")
    .in(
      "circuit_id",
      rows.map((r) => r.id),
    );
  const counts = new Map<string, number>();
  const rounds = new Map<string, Set<number>>();
  for (const it of (items as { circuit_id: string; round: number }[] | null) ?? []) {
    counts.set(it.circuit_id, (counts.get(it.circuit_id) ?? 0) + 1);
    rounds.set(it.circuit_id, (rounds.get(it.circuit_id) ?? new Set()).add(it.round));
  }
  return rows.map((r) => ({ ...r, moveCount: counts.get(r.id) ?? 0, roundCount: rounds.get(r.id)?.size ?? 0 }));
}

export type PlayableClip = {
  name: string;
  // From the library's fixed list for a tagged movement; null otherwise.
  equipment: string | null;
  // "left_right" moves get a switch at the halfway point.
  sides: string | null;
  clipUrl: string | null;
  posterUrl: string | null;
};

export type PlayableMove = PlayableClip & {
  round: number;
  position: number;
  movementId: string;
  // The no-equipment version, when the movement has one the viewer can read.
  substitution: PlayableClip | null;
};

export type PlayableCircuit = {
  id: string;
  name: string;
  format: CircuitFormat;
  moves: PlayableMove[];
};

type MovementRow = {
  id: string;
  title: string;
  sides: string | null;
  equipment: string | null;
  substitution_id: string | null;
  clip_path: string | null;
  poster_path: string | null;
};

const MOVEMENT_COLUMNS = "id, title, sides, equipment, substitution_id, clip_path, poster_path";

// One circuit, ready to play: its moves in order with short-lived signed links
// to each clip and poster. Returns null when the circuit does not exist or the
// viewer may not read it. A move whose movement the viewer cannot read (a
// retired one, for a client) is left out so the player never shows a blank.
export async function getPlayableCircuit(id: string): Promise<PlayableCircuit | null> {
  const supabase = await createClient();
  const { data: circuit } = await supabase
    .from("circuits")
    .select("id, name, format")
    .eq("id", id)
    .maybeSingle();
  if (!circuit) return null;
  const c = circuit as { id: string; name: string; format: CircuitFormat };

  const { data: itemRows } = await supabase
    .from("circuit_items")
    .select("round, position, movement_id")
    .eq("circuit_id", id)
    .order("round", { ascending: true })
    .order("position", { ascending: true });
  const items = (itemRows as { round: number; position: number; movement_id: string }[] | null) ?? [];
  if (items.length === 0) return { id: c.id, name: c.name, format: c.format, moves: [] };

  const { data: movementRows } = await supabase
    .from("exercise_library")
    .select(MOVEMENT_COLUMNS)
    .in("id", [...new Set(items.map((i) => i.movement_id))]);
  const movements = new Map(((movementRows as MovementRow[] | null) ?? []).map((m) => [m.id, m]));

  const subIds = [...new Set([...movements.values()].map((m) => m.substitution_id).filter((v): v is string => !!v))];
  const subs = new Map<string, MovementRow>();
  if (subIds.length > 0) {
    const { data: subRows } = await supabase.from("exercise_library").select(MOVEMENT_COLUMNS).in("id", subIds);
    for (const s of (subRows as MovementRow[] | null) ?? []) subs.set(s.id, s);
  }

  const session = await getSessionProfile();
  const all = [...movements.values(), ...subs.values()];
  const urls = await signClipPaths(
    session?.profile?.org_id ?? null,
    all.flatMap((m) => [m.clip_path, m.poster_path]),
  );
  const clipOf = (m: MovementRow): PlayableClip => ({
    name: m.title,
    equipment: m.equipment,
    sides: m.sides,
    clipUrl: m.clip_path ? (urls.get(m.clip_path) ?? null) : null,
    posterUrl: m.poster_path ? (urls.get(m.poster_path) ?? null) : null,
  });

  const moves: PlayableMove[] = [];
  for (const it of items) {
    const m = movements.get(it.movement_id);
    if (!m) continue;
    const sub = m.substitution_id ? subs.get(m.substitution_id) : undefined;
    moves.push({
      ...clipOf(m),
      round: it.round,
      position: it.position,
      movementId: m.id,
      substitution: sub ? clipOf(sub) : null,
    });
  }
  return { id: c.id, name: c.name, format: c.format, moves };
}
