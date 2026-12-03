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

// The client pressed Start on a quick workout. Nothing the browser sends is
// trusted: the choices are checked against the fixed lists, and every move
// must be one the rules could have picked for those choices (in the library,
// with a clip, equipment the client has, no jumping if they asked), with no
// repeats and the right number per round. The workout is then saved as a
// circuit made for this client, through their own RLS-scoped client.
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
