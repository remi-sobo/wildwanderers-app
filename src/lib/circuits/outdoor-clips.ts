import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { signClipPaths } from "@/lib/exercises/clips";
import { CLIP_BUCKET, OUTDOOR_CLIPS, outdoorClipPath } from "@/lib/exercises/library";

// The org's outdoor intro and outro: two short pieces to camera kept beside
// the movement clips in the private bucket, at fixed names in the org's own
// folder. They carry no client data, so anyone signed in to the org may play
// them; the links are still signed and short-lived like every other clip.
export type OutdoorClipUrls = { introUrl: string | null; outroUrl: string | null };

const NONE: OutdoorClipUrls = { introUrl: null, outroUrl: null };

export async function getOutdoorClips(orgId: string | null): Promise<OutdoorClipUrls> {
  if (!orgId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return NONE;
  try {
    const admin = createAdminClient();
    // Only sign what is really there, so the player never offers a dead clip.
    const { data } = await admin.storage.from(CLIP_BUCKET).list(orgId, { limit: 20, search: "_outdoor-" });
    const present = new Set((data ?? []).map((o) => o.name));
    const intro = present.has(OUTDOOR_CLIPS.intro) ? outdoorClipPath(orgId, "intro") : null;
    const outro = present.has(OUTDOOR_CLIPS.outro) ? outdoorClipPath(orgId, "outro") : null;
    if (!intro && !outro) return NONE;
    const urls = await signClipPaths(orgId, [intro, outro]);
    return {
      introUrl: intro ? (urls.get(intro) ?? null) : null,
      outroUrl: outro ? (urls.get(outro) ?? null) : null,
    };
  } catch {
    return NONE;
  }
}
