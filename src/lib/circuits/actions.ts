"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { requireOwnerOrCoach } from "@/lib/auth/require-owner-or-coach";
import { getMyClient } from "@/lib/data/training";
import { getPlayableCircuit } from "@/lib/data/circuits";
import { auditLog } from "@/lib/audit/log";
import { buildTimeline, wholeMinutes, type CircuitFormat } from "@/lib/circuits/timeline";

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
    .select("id, name, format")
    .eq("id", circuitId)
    .maybeSingle();
  if (!circuit) return { logged: false };
  const c = circuit as { id: string; name: string; format: CircuitFormat };

  // The same moves the player ran: only the ones this client can read.
  const playable = await getPlayableCircuit(c.id);
  const timeline = buildTimeline(
    c.format,
    (playable?.moves ?? []).map((m) => ({ round: m.round, position: m.position, movementId: m.movementId })),
  );
  if (timeline.workBlocks === 0) return { logged: false };

  const body = `Completed ${c.name}, ${wholeMinutes(timeline.totalMs)} min.`;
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
