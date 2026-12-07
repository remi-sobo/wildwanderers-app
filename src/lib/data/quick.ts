import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { signClipPaths } from "@/lib/exercises/clips";
import { readParams, type QuickMove } from "@/lib/quick/rules";

// The library Quick Workout draws from: active movements in the clip library
// that have a clip. Read through the viewer's own client, so RLS scopes it to
// their org (and, for a client, to active movements).
export async function getQuickLibrary(): Promise<QuickMove[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("exercise_library")
    .select("id, title, areas, equipment, impact, posture")
    .eq("is_active", true)
    .not("slug", "is", null)
    .not("clip_path", "is", null)
    .order("id", { ascending: true })
    .limit(1000);
  const rows =
    (data as { id: string; title: string; areas: string[] | null; equipment: string | null; impact: string | null; posture: string | null }[] | null) ??
    [];
  return rows.map((r) => ({
    id: r.id,
    name: r.title,
    areas: r.areas ?? [],
    equipment: r.equipment ?? "none",
    impact: r.impact,
    posture: r.posture,
  }));
}

// Short-lived signed links to each move's poster, for the preview.
export async function getQuickPosters(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("exercise_library").select("id, poster_path").in("id", ids);
  const rows = (data as { id: string; poster_path: string | null }[] | null) ?? [];
  const session = await getSessionProfile();
  const urls = await signClipPaths(
    session?.profile?.org_id ?? null,
    rows.map((r) => r.poster_path),
  );
  const out: Record<string, string> = {};
  for (const r of rows) {
    const url = r.poster_path ? urls.get(r.poster_path) : undefined;
    if (url) out[r.id] = url;
  }
  return out;
}

export type QuickFeedItem = {
  id: string;
  clientName: string;
  focus: string;
  minutes: number;
  where: string;
  createdAt: string;
  completedAt: string | null;
};

// What clients built this week, for the coach. Staff only by RLS: a client
// calling this sees just their own.
export async function getQuickFeed(days = 7): Promise<QuickFeedItem[]> {
  const supabase = await createClient();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from("circuits")
    .select("id, params, created_for, created_at, completed_at")
    .eq("source", "quick")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(200);
  const rows =
    (data as { id: string; params: unknown; created_for: string | null; created_at: string; completed_at: string | null }[] | null) ?? [];
  if (rows.length === 0) return [];

  const clientIds = [...new Set(rows.map((r) => r.created_for).filter((v): v is string => !!v))];
  const { data: clients } = await supabase.from("clients").select("id, first_name, last_name").in("id", clientIds);
  const names = new Map(
    ((clients as { id: string; first_name: string; last_name: string }[] | null) ?? []).map((c) => [
      c.id,
      [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || "Client",
    ]),
  );

  const out: QuickFeedItem[] = [];
  for (const r of rows) {
    const p = readParams(r.params);
    if (!p) continue;
    out.push({
      id: r.id,
      clientName: (r.created_for && names.get(r.created_for)) || "Client",
      focus: p.focus,
      minutes: p.minutes,
      where: p.where,
      createdAt: r.created_at,
      completedAt: r.completed_at,
    });
  }
  return out;
}
