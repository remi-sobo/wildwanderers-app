import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { signClipPaths } from "@/lib/exercises/clips";
import { CLIP_BUCKET, MUSIC_TRACKS, OUTDOOR_CLIPS, musicPath, outdoorClipPath } from "@/lib/exercises/library";

// The org's own media for the player: the outdoor welcome and send-off, and
// its music. All of it sits beside the movement clips in the private bucket,
// at fixed names in the org's own folder. None of it carries client data, so
// anyone signed in to the org may play it; the links are still signed and
// short-lived like every other clip.
export type PlayerMedia = {
  introUrl: string | null;
  outroUrl: string | null;
  // The org's music tracks that exist, in slot order. Each entry keeps its
  // slot so the upload screen can show which are filled.
  music: { slot: number; url: string }[];
};

const NONE: PlayerMedia = { introUrl: null, outroUrl: null, music: [] };

export async function getPlayerMedia(orgId: string | null): Promise<PlayerMedia> {
  if (!orgId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return NONE;
  try {
    const admin = createAdminClient();
    // Only sign what is really there, so the player never offers a dead file.
    // Two narrow searches, so these files are found however many movement
    // clips share the folder. Names are then matched exactly.
    const [outdoorList, musicList] = await Promise.all([
      admin.storage.from(CLIP_BUCKET).list(orgId, { limit: 20, search: "_outdoor-" }),
      admin.storage.from(CLIP_BUCKET).list(orgId, { limit: 20, search: "_music-" }),
    ]);
    const present = new Set([...(outdoorList.data ?? []), ...(musicList.data ?? [])].map((o) => o.name));
    const intro = present.has(OUTDOOR_CLIPS.intro) ? outdoorClipPath(orgId, "intro") : null;
    const outro = present.has(OUTDOOR_CLIPS.outro) ? outdoorClipPath(orgId, "outro") : null;
    const tracks = MUSIC_TRACKS.map((name, i) => ({ slot: i + 1, path: present.has(name) ? musicPath(orgId, i + 1) : null }));
    const urls = await signClipPaths(orgId, [intro, outro, ...tracks.map((t) => t.path)]);
    return {
      introUrl: intro ? (urls.get(intro) ?? null) : null,
      outroUrl: outro ? (urls.get(outro) ?? null) : null,
      music: tracks.flatMap((t) => {
        const url = t.path ? urls.get(t.path) : undefined;
        return url ? [{ slot: t.slot, url }] : [];
      }),
    };
  } catch {
    return NONE;
  }
}
