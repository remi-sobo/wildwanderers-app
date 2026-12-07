import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLIP_BUCKET, pathBelongsToOrg } from "@/lib/exercises/library";

// How long a signed clip link lasts. Long enough for a workout, short enough
// that a copied link stops working the same day.
const SIGNED_SECONDS = 60 * 60;

// Signed read URLs for objects in the private movement-clips bucket.
//
// The bucket has no browser-facing policies, so the service role signs. That
// makes this the boundary: callers pass paths they read from exercise_library
// through the signed-in user's own RLS-scoped client, plus that user's org,
// and a path outside the org's folder is never signed. Returns path -> url;
// a path that could not be signed is simply absent.
export async function signClipPaths(
  orgId: string | null,
  paths: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!orgId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return out;
  const wanted = [...new Set(paths.filter((p): p is string => !!p && pathBelongsToOrg(p, orgId)))];
  if (wanted.length === 0) return out;
  try {
    const admin = createAdminClient();
    const { data } = await admin.storage.from(CLIP_BUCKET).createSignedUrls(wanted, SIGNED_SECONDS);
    for (const row of data ?? []) {
      if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
    }
  } catch {
    // A movement without a playable clip still renders; never throw here.
  }
  return out;
}
