"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { getMyClient } from "@/lib/data/training";
import { getQuickLibrary } from "@/lib/data/quick";
import {
  FOCUSES,
  HOME_EXTRAS,
  MINUTES,
  MOVES_PER_ROUND,
  ROUNDS_FOR,
  TIMINGS,
  WHERES,
  eligibleMoves,
  equipmentFor,
  formatFor,
  quickWorkoutName,
  type QuickChoices,
} from "@/lib/quick/rules";

export type QuickStartResult = { ok: true; circuitId: string } | { ok: false; error: string };

const TRY_AGAIN = "That did not save. Try again.";
const REBUILD = "The library changed while you were choosing. Build the workout again.";

// Shared by the client's Start and the coach's Save. Nothing the browser
// sends is trusted: the choices are checked against the fixed lists, and every
// move must be one the rules could have picked for those choices (in the
// library, with a clip, the equipment for that place, no jumping if asked),
// with no repeats and the right number per round.
async function checkWorkout(
  choices: QuickChoices,
  rounds: string[][],
): Promise<{ ok: true; clean: QuickChoices } | { ok: false; error: string }> {
  if (
    !choices ||
    !(WHERES as readonly unknown[]).includes(choices.where) ||
    !(MINUTES as readonly unknown[]).includes(choices.minutes) ||
    !(FOCUSES as readonly unknown[]).includes(choices.focus) ||
    !TIMINGS.some((t) => t.id === choices.timing) ||
    !Number.isInteger(choices.seed)
  ) {
    return { ok: false, error: TRY_AGAIN };
  }
  const clean: QuickChoices = {
    where: choices.where,
    homeExtras: HOME_EXTRAS.filter((e) => Array.isArray(choices.homeExtras) && choices.homeExtras.includes(e)),
    minutes: choices.minutes,
    focus: choices.focus,
    timing: choices.timing,
    noJumping: choices.noJumping === true,
    seed: choices.seed,
  };

  const want = ROUNDS_FOR[clean.minutes];
  if (!Array.isArray(rounds) || rounds.length !== want) return { ok: false, error: REBUILD };
  const ids = rounds.flat();
  if (
    rounds.some((r) => !Array.isArray(r) || r.length !== MOVES_PER_ROUND) ||
    ids.some((id) => typeof id !== "string") ||
    new Set(ids).size !== ids.length
  ) {
    return { ok: false, error: REBUILD };
  }
  const allowed = new Set(eligibleMoves(await getQuickLibrary(), clean).map((m) => m.id));
  if (ids.some((id) => !allowed.has(id))) return { ok: false, error: REBUILD };

  return { ok: true, clean };
}

// The client pressed Start on a quick workout. After the shared check, the
// workout is saved as a circuit made for this client, through their own
// RLS-scoped client.
export async function startQuickWorkout(
  choices: QuickChoices,
  rounds: string[][],
  saved: boolean,
): Promise<QuickStartResult> {
  const session = await getSessionProfile();
  if (!session?.profile || session.profile.role !== "client" || !session.profile.org_id) {
    return { ok: false, error: "Quick workouts are for clients." };
  }
  const client = await getMyClient();
  if (!client) return { ok: false, error: "You are signed out." };

  const checked = await checkWorkout(choices, rounds);
  if (!checked.ok) return checked;
  const clean = checked.clean;

  const supabase = await createClient();
  // Housekeeping: a quick workout the client did not keep is only needed for
  // the coach's weekly feed. Clear this client's older ones as they go.
  await supabase
    .from("circuits")
    .delete()
    .eq("source", "quick")
    .eq("created_for", client.id)
    .lt("created_at", new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString())
    .or("params->>saved.is.null,params->>saved.neq.true");

  const { data: circuit, error } = await supabase
    .from("circuits")
    .insert({
      org_id: session.profile.org_id,
      name: quickWorkoutName(clean.focus, clean.minutes),
      format: formatFor(clean.minutes, clean.timing),
      source: "quick",
      created_for: client.id,
      created_by: session.profile.id,
      params: {
        where: clean.where,
        equipment: equipmentFor(clean.where, clean.homeExtras),
        minutes: clean.minutes,
        focus: clean.focus,
        timing: clean.timing,
        no_jumping: clean.noJumping,
        seed: clean.seed,
        saved: saved === true,
      },
    })
    .select("id")
    .single();
  if (error || !circuit) return { ok: false, error: TRY_AGAIN };
  const circuitId = (circuit as { id: string }).id;

  const { error: itemsError } = await supabase.from("circuit_items").insert(
    rounds.flatMap((round, r) =>
      round.map((movementId, p) => ({
        org_id: session.profile!.org_id,
        circuit_id: circuitId,
        round: r + 1,
        position: p + 1,
        movement_id: movementId,
      })),
    ),
  );
  if (itemsError) {
    // Do not leave a workout with no moves behind.
    await supabase.from("circuits").delete().eq("id", circuitId);
    return { ok: false, error: TRY_AGAIN };
  }

  if (saved) revalidatePath("/training");
  return { ok: true, circuitId };
}

const NAME_MAX = 80;

// The coach built a workout with the same three choices and saved it. It is an
// ordinary coach workout: not shared until the coach shares it from Timed
// workouts, and never tied to one client. The choices are kept in params so
// the list can say how it was made.
export async function saveCoachWorkout(
  choices: QuickChoices,
  rounds: string[][],
  name: string,
): Promise<QuickStartResult> {
  const session = await getSessionProfile();
  const role = session?.profile?.role;
  if (!session?.profile?.org_id || (role !== "owner" && role !== "coach")) {
    return { ok: false, error: "Only a coach can save a workout here." };
  }
  const title = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (!title) return { ok: false, error: "Give the workout a name." };
  if (title.length > NAME_MAX) return { ok: false, error: `Keep the name under ${NAME_MAX} characters.` };

  const checked = await checkWorkout(choices, rounds);
  if (!checked.ok) return checked;
  const clean = checked.clean;

  const supabase = await createClient();
  const { data: circuit, error } = await supabase
    .from("circuits")
    .insert({
      org_id: session.profile.org_id,
      name: title,
      format: formatFor(clean.minutes, clean.timing),
      source: "coach",
      is_published: false,
      created_by: session.profile.id,
      params: {
        where: clean.where,
        equipment: equipmentFor(clean.where, clean.homeExtras),
        minutes: clean.minutes,
        focus: clean.focus,
        timing: clean.timing,
        no_jumping: clean.noJumping,
        seed: clean.seed,
      },
    })
    .select("id")
    .single();
  if (error || !circuit) return { ok: false, error: TRY_AGAIN };
  const circuitId = (circuit as { id: string }).id;

  const { error: itemsError } = await supabase.from("circuit_items").insert(
    rounds.flatMap((round, r) =>
      round.map((movementId, p) => ({
        org_id: session.profile!.org_id,
        circuit_id: circuitId,
        round: r + 1,
        position: p + 1,
        movement_id: movementId,
      })),
    ),
  );
  if (itemsError) {
    await supabase.from("circuits").delete().eq("id", circuitId);
    return { ok: false, error: TRY_AGAIN };
  }

  revalidatePath("/fitness/workouts");
  return { ok: true, circuitId };
}
