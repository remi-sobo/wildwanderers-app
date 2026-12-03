"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOwnerOrCoach } from "@/lib/auth/require-owner-or-coach";
import { auditLog } from "@/lib/audit/log";
import { signClipPaths } from "@/lib/exercises/clips";
import {
  CLIP_BUCKET,
  MAX_CLIP_BYTES,
  MAX_POSTER_BYTES,
  clipPathFor,
  onHandByFilename,
  onHandByStoredName,
  parseImportCsv,
  planImport,
  posterNameFor,
  posterPathFor,
  type ExistingMovement,
  type ImportPlan,
} from "@/lib/exercises/library";

// The CSV bulk import for the clip library. Three steps, each re-reading the
// CSV on the server so nothing the browser says about a row is trusted:
//   1. previewMovementImport: a dry run. Writes nothing.
//   2. createImportUploadTickets: signed upload URLs for the picked files
//      that belong to rows the import will write.
//   3. runMovementImport: writes the rows through the caller's own
//      RLS-scoped client and reports created, updated and skipped.
// Staff only. RLS on exercise_library is the real boundary for the rows; the
// private bucket is reached only through the org-bound paths minted here.

const EXISTING_COLUMNS =
  "id, title, slug, areas, muscles, equipment, level, sides, substitution_id, clip_path, poster_path, impact, posture";

const MAX_CSV_CHARS = 500_000;

export type ImportRowReport = {
  line: number;
  slug: string;
  name: string;
  action: "create" | "update" | "skip";
  notes: string[];
  clipFilename: string | null;
  hasClipFile: boolean;
  hasPosterFile: boolean;
  // Only after a real run: short-lived links to what is now stored.
  clipUrl?: string | null;
  posterUrl?: string | null;
};

export type ImportReport =
  | { ok: true; created: number; updated: number; skipped: number; rows: ImportRowReport[] }
  | { ok: false; error: string };

type Ctx = { orgId: string; profileId: string };

async function staffContext(): Promise<Ctx | string> {
  const { profile } = await requireOwnerOrCoach();
  if (!profile.org_id) return "Your account is not attached to an org yet.";
  return { orgId: profile.org_id, profileId: profile.id };
}

// The whole library, read a page at a time so a large one is never cut short
// by the API's row cap.
async function loadExisting(): Promise<ExistingMovement[] | null> {
  const supabase = await createClient();
  const all: ExistingMovement[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await supabase
      .from("exercise_library")
      .select(EXISTING_COLUMNS)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) return null;
    const page = (data as ExistingMovement[] | null) ?? [];
    all.push(...page);
    if (page.length < 1000) break;
  }
  return all.map((e) => ({
    ...e,
    areas: e.areas ?? [],
    muscles: e.muscles ?? [],
  }));
}

function report(plan: ImportPlan): ImportRowReport[] {
  return plan.rows.map((p) => ({
    line: p.line,
    slug: p.slug,
    name: p.name,
    action: p.action,
    notes: p.notes,
    clipFilename: p.row.clipFilename,
    hasClipFile: p.hasClipFile,
    hasPosterFile: p.hasPosterFile,
  }));
}

function parseOrError(csvText: string) {
  if (typeof csvText !== "string" || csvText.length > MAX_CSV_CHARS) {
    return { ok: false as const, error: "That file is too large to be a movement list." };
  }
  return parseImportCsv(csvText);
}

// Step 1. The dry run: what the import would do, with nothing written.
export async function previewMovementImport(csvText: string, fileNames: string[]): Promise<ImportReport> {
  const ctx = await staffContext();
  if (typeof ctx === "string") return { ok: false, error: ctx };
  const parsed = parseOrError(csvText);
  if (!parsed.ok) return parsed;
  const existing = await loadExisting();
  if (!existing) return { ok: false, error: "Could not read the library. Try again." };

  const names = Array.isArray(fileNames) ? fileNames.filter((n) => typeof n === "string").slice(0, 2000) : [];
  const plan = planImport(parsed.rows, existing, onHandByFilename(names));
  return { ok: true, created: plan.created, updated: plan.updated, skipped: plan.skipped, rows: report(plan) };
}

export type ImportTicket = {
  fileName: string; // the picked file this ticket is for
  storedName: string; // {slug}.mp4 or {slug}.jpg
  path: string;
  token: string;
};
export type ImportTicketsResult =
  | { ok: true; tickets: ImportTicket[]; refused: { fileName: string; reason: string }[] }
  | { ok: false; error: string };

// Step 2. Upload tickets, only for files that match a row the import will
// create or update. The stored name comes from the row's slug, decided here.
export async function createImportUploadTickets(
  csvText: string,
  files: { name: string; size: number }[],
): Promise<ImportTicketsResult> {
  const ctx = await staffContext();
  if (typeof ctx === "string") return { ok: false, error: ctx };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "Uploads are not set up yet." };
  const parsed = parseOrError(csvText);
  if (!parsed.ok) return parsed;
  const existing = await loadExisting();
  if (!existing) return { ok: false, error: "Could not read the library. Try again." };

  const picked = new Map<string, { name: string; size: number }>();
  for (const f of Array.isArray(files) ? files.slice(0, 2000) : []) {
    if (f && typeof f.name === "string" && typeof f.size === "number") picked.set(f.name.toLowerCase(), f);
  }
  const plan = planImport(parsed.rows, existing, onHandByFilename([...picked.keys()]));

  const admin = createAdminClient();
  const tickets: ImportTicket[] = [];
  const refused: { fileName: string; reason: string }[] = [];

  for (const p of plan.rows) {
    if (p.action === "skip" || !p.row.clipFilename) continue;
    const wanted: { file: { name: string; size: number } | undefined; kind: "clip" | "poster" }[] = [
      { file: p.hasClipFile ? picked.get(p.row.clipFilename.toLowerCase()) : undefined, kind: "clip" },
      { file: p.hasPosterFile ? picked.get(posterNameFor(p.row.clipFilename).toLowerCase()) : undefined, kind: "poster" },
    ];
    for (const { file, kind } of wanted) {
      if (!file) continue;
      const max = kind === "clip" ? MAX_CLIP_BYTES : MAX_POSTER_BYTES;
      if (!(file.size > 0)) {
        refused.push({ fileName: file.name, reason: "That file looked empty." });
        continue;
      }
      if (file.size > max) {
        refused.push({ fileName: file.name, reason: kind === "clip" ? "Over 25MB." : "Over 5MB." });
        continue;
      }
      const path = kind === "clip" ? clipPathFor(ctx.orgId, p.slug) : posterPathFor(ctx.orgId, p.slug);
      const { data, error } = await admin.storage.from(CLIP_BUCKET).createSignedUploadUrl(path, { upsert: true });
      if (error || !data) {
        refused.push({ fileName: file.name, reason: "Could not start the upload." });
        continue;
      }
      tickets.push({
        fileName: file.name,
        storedName: `${p.slug}.${kind === "clip" ? "mp4" : "jpg"}`,
        path,
        token: data.token,
      });
    }
  }
  return { ok: true, tickets, refused };
}

// Which of the names the browser says it uploaded are really in the org's
// folder. The claim alone never sets a clip path.
async function confirmStored(orgId: string, claimed: string[]): Promise<string[]> {
  const wanted = new Set(claimed.filter((n) => typeof n === "string" && /^[a-z0-9-]+\.(mp4|jpg)$/.test(n)));
  if (wanted.size === 0 || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
  const admin = createAdminClient();
  const found: string[] = [];
  for (let offset = 0; offset < 10_000; offset += 1000) {
    const { data, error } = await admin.storage.from(CLIP_BUCKET).list(orgId, { limit: 1000, offset });
    if (error || !data) break;
    for (const obj of data) if (wanted.has(obj.name)) found.push(obj.name);
    if (data.length < 1000) break;
  }
  return found;
}

// Step 3. The real import. `uploaded` is the stored names the browser just
// uploaded; `clipSeconds` is each new clip's length by slug, read in the
// browser (a missing or odd value is left null).
export async function runMovementImport(
  csvText: string,
  uploaded: string[],
  clipSeconds: Record<string, number>,
): Promise<ImportReport> {
  const ctx = await staffContext();
  if (typeof ctx === "string") return { ok: false, error: ctx };
  const parsed = parseOrError(csvText);
  if (!parsed.ok) return parsed;
  const existing = await loadExisting();
  if (!existing) return { ok: false, error: "Could not read the library. Try again." };

  const stored = await confirmStored(ctx.orgId, Array.isArray(uploaded) ? uploaded.slice(0, 2000) : []);
  const plan = planImport(parsed.rows, existing, onHandByStoredName(stored));
  const rows = report(plan);
  const supabase = await createClient();
  const now = new Date().toISOString();
  const written: { index: number; id: string }[] = [];

  for (let i = 0; i < plan.rows.length; i++) {
    const p = plan.rows[i];
    if (p.action === "skip") continue;

    const fields: Record<string, unknown> = {
      title: p.row.name,
      slug: p.row.slug,
      areas: p.row.areas,
      equipment: p.row.equipment,
    };
    // On an existing movement a blank cell leaves the field as it is.
    if (p.action === "create" || p.row.muscles.length > 0) fields.muscles = p.row.muscles;
    if (p.action === "create" || p.row.level !== null) fields.level = p.row.level;
    if (p.action === "create" || p.row.sides !== null) fields.sides = p.row.sides;
    if (p.row.impact !== null) fields.impact = p.row.impact;
    if (p.row.posture !== null) fields.posture = p.row.posture;
    if (p.hasClipFile) {
      fields.clip_path = clipPathFor(ctx.orgId, p.slug);
      const secs = clipSeconds && typeof clipSeconds === "object" ? clipSeconds[p.slug] : undefined;
      fields.clip_seconds =
        typeof secs === "number" && Number.isFinite(secs) && secs > 0 && secs < 3600
          ? Math.round(secs * 100) / 100
          : null;
    }
    if (p.hasPosterFile) fields.poster_path = posterPathFor(ctx.orgId, p.slug);

    let id: string | null = null;
    let failed: { code?: string } | null = null;
    if (p.action === "create") {
      const { data, error } = await supabase
        .from("exercise_library")
        .insert({ org_id: ctx.orgId, created_by: ctx.profileId, sort_order: 0, is_active: true, ...fields })
        .select("id")
        .single();
      id = (data as { id: string } | null)?.id ?? null;
      failed = error;
    } else {
      const { data, error } = await supabase
        .from("exercise_library")
        .update({ ...fields, updated_at: now })
        .eq("id", p.targetId!)
        .select("id")
        .maybeSingle();
      id = (data as { id: string } | null)?.id ?? null;
      failed = error;
    }

    if (!id) {
      rows[i] = {
        ...rows[i],
        action: "skip",
        notes: [
          failed?.code === "23505"
            ? "Another movement already uses this name or slug."
            : "Could not save this row. Try the import again.",
        ],
      };
      continue;
    }
    written.push({ index: i, id });
  }

  // Substitutions go in once every row exists, so a row can point at another
  // row from the same file. A blank substitution_slug leaves the link alone.
  const freshRows = ((await loadExisting()) ?? []).filter(
    (r): r is ExistingMovement & { slug: string } => r.slug !== null,
  );
  const idBySlug = new Map(freshRows.map((r) => [r.slug, r.id]));
  const freshById = new Map(freshRows.map((r) => [r.id, r]));

  for (const w of written) {
    const p = plan.rows[w.index];
    if (!p.row.substitutionSlug) continue;
    const target = idBySlug.get(p.row.substitutionSlug) ?? null;
    if (!target) {
      rows[w.index].notes = [...rows[w.index].notes, `The substitution ${p.row.substitutionSlug} was not saved, so the link was left off.`];
      continue;
    }
    if ((freshById.get(w.id)?.substitution_id ?? null) === target) continue;
    // The note described the old substitution, so it goes when the link changes.
    const { error } = await supabase
      .from("exercise_library")
      .update({ substitution_id: target, substitution_note: null, updated_at: now })
      .eq("id", w.id);
    if (error) rows[w.index].notes = [...rows[w.index].notes, "The substitution link did not save."];
  }

  // Signed links to what the written rows now hold, so the result can be
  // played and checked straight away.
  const paths = written.flatMap((w) => {
    const r = freshById.get(w.id);
    return [r?.clip_path ?? null, r?.poster_path ?? null];
  });
  const urls = await signClipPaths(ctx.orgId, paths);
  for (const w of written) {
    const r = freshById.get(w.id);
    rows[w.index].clipUrl = r?.clip_path ? (urls.get(r.clip_path) ?? null) : null;
    rows[w.index].posterUrl = r?.poster_path ? (urls.get(r.poster_path) ?? null) : null;
  }

  const created = rows.filter((r) => r.action === "create").length;
  const updated = rows.filter((r) => r.action === "update").length;
  const skipped = rows.filter((r) => r.action === "skip").length;

  await auditLog({
    actorId: ctx.profileId,
    orgId: ctx.orgId,
    action: "movement.import",
    entityTable: "exercise_library",
    metadata: { created, updated, skipped, clips: stored.filter((n) => n.endsWith(".mp4")).length },
  });

  revalidatePath("/fitness/movements");
  return { ok: true, created, updated, skipped, rows };
}
