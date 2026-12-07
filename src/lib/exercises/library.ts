// The clip library's tagging scheme and the CSV import's planning logic.
// Pure: no database, no storage, safe to import on the client and in tests.
// The lists here mirror the check constraints in
// supabase/migrations/20261130000004_library_tags_and_circuits.sql.

export const CLIP_BUCKET = "movement-clips";

export const AREAS = [
  "feet",
  "ankles",
  "knees",
  "posterior_chain",
  "core",
  "upper_push",
  "upper_pull",
  "full_body",
] as const;
export const EQUIPMENT = ["none", "dumbbell", "kettlebell", "band", "step"] as const;
export const LEVELS = ["foundation", "build", "challenge"] as const;
export const SIDES = ["both", "alternating", "left_right"] as const;
// What Quick Workout reads: "No jumping" leaves out high impact, and a round
// is ordered standing first so people get down to the floor once.
export const IMPACTS = ["low", "high"] as const;
export const POSTURES = ["standing", "floor"] as const;
export const IMPACT_LABEL: Record<(typeof IMPACTS)[number], string> = { low: "Low, no jumping", high: "High, it has jumping" };
export const POSTURE_LABEL: Record<(typeof POSTURES)[number], string> = { standing: "Standing", floor: "On the floor" };

export type Area = (typeof AREAS)[number];
export type Equipment = (typeof EQUIPMENT)[number];
export type Level = (typeof LEVELS)[number];
export type Sides = (typeof SIDES)[number];

export const AREA_LABEL: Record<Area, string> = {
  feet: "Feet",
  ankles: "Ankles",
  knees: "Knees",
  posterior_chain: "Posterior chain",
  core: "Core",
  upper_push: "Upper push",
  upper_pull: "Upper pull",
  full_body: "Full body",
};
export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  none: "None needed",
  dumbbell: "Dumbbell",
  kettlebell: "Kettlebell",
  band: "Band",
  step: "Step, bench, or book",
};
export const LEVEL_LABEL: Record<Level, string> = {
  foundation: "Foundation",
  build: "Build",
  challenge: "Challenge",
};
export const SIDES_LABEL: Record<Sides, string> = {
  both: "Both sides together",
  alternating: "Alternating",
  left_right: "Left, then right",
};

export const MAX_CLIP_BYTES = 25 * 1024 * 1024;
export const MAX_POSTER_BYTES = 5 * 1024 * 1024;

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isSlug(value: string): boolean {
  return value.length <= 80 && SLUG_RE.test(value);
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function isEquipment(value: string): value is Equipment {
  return (EQUIPMENT as readonly string[]).includes(value);
}

// Where a movement's files live. One clip and one poster per slug, so a new
// upload replaces the old one.
export function clipPathFor(orgId: string, slug: string): string {
  return `${orgId}/${slug}.mp4`;
}
export function posterPathFor(orgId: string, slug: string): string {
  return `${orgId}/${slug}.jpg`;
}

// An org's own clips that are not movements: the short pieces to camera that
// open and close an outdoor workout. The leading underscore keeps them clear
// of every movement file, since a slug can never contain one.
export const OUTDOOR_CLIPS = { intro: "_outdoor-intro.mp4", outro: "_outdoor-outro.mp4" } as const;
export type OutdoorClipKind = keyof typeof OUTDOOR_CLIPS;
export function outdoorClipPath(orgId: string, kind: OutdoorClipKind): string {
  return `${orgId}/${OUTDOOR_CLIPS[kind]}`;
}

// The org's music for the player: up to eight tracks it plays in turn. Eight
// songs of about three minutes cover a half hour workout without a repeat.
export const MUSIC_TRACKS = [
  "_music-1.mp3",
  "_music-2.mp3",
  "_music-3.mp3",
  "_music-4.mp3",
  "_music-5.mp3",
  "_music-6.mp3",
  "_music-7.mp3",
  "_music-8.mp3",
] as const;
export function musicPath(orgId: string, slot: number): string | null {
  const name = MUSIC_TRACKS[slot - 1];
  return name ? `${orgId}/${name}` : null;
}

// A stored path is only ever signed for the org that owns its folder.
export function pathBelongsToOrg(path: string, orgId: string): boolean {
  if (!orgId || path.includes("..")) return false;
  const parts = path.split("/");
  return parts.length === 2 && parts[0] === orgId && parts[1].length > 0;
}

// The poster travels with its clip: same file name, .jpg.
export function posterNameFor(clipFilename: string): string {
  return clipFilename.replace(/\.[^.]+$/, "") + ".jpg";
}

// ── CSV ─────────────────────────────────────────────────────

export const CSV_COLUMNS = [
  "slug",
  "name",
  "areas",
  "muscles",
  "equipment",
  "level",
  "sides",
  "substitution_slug",
  "clip_filename",
] as const;

// Two more columns the file may carry. Older files without them still import.
export const CSV_OPTIONAL_COLUMNS = ["impact", "posture"] as const;

export const MAX_IMPORT_ROWS = 500;

// A small RFC 4180 reader: quoted cells, doubled quotes, commas and line
// breaks inside quotes, CRLF, and a leading byte order mark.
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// A list inside one cell: "core|full_body", "core; full_body" or "core, full_body".
function splitList(cell: string): string[] {
  const seen = new Set<string>();
  for (const part of cell.split(/[|;,]/)) {
    const v = part.trim().toLowerCase().replace(/\s+/g, "_");
    if (v) seen.add(v);
  }
  return [...seen];
}

export type ImportRow = {
  line: number; // the line in the file, counting the header as 1
  slug: string;
  name: string;
  areas: string[];
  muscles: string[];
  equipment: string;
  level: string | null;
  sides: string | null;
  substitutionSlug: string | null;
  clipFilename: string | null;
  impact: string | null;
  posture: string | null;
};

export type ParsedImport =
  | { ok: true; rows: ImportRow[] }
  | { ok: false; error: string };

export function parseImportCsv(text: string): ParsedImport {
  const table = parseCsv(text);
  if (table.length === 0) return { ok: false, error: "That file is empty." };

  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) {
    return { ok: false, error: `The header row is missing: ${missing.join(", ")}.` };
  }
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    return { ok: false, error: `That file has more than ${MAX_IMPORT_ROWS} rows. Split it and import in parts.` };
  }
  const at = (row: string[], col: (typeof CSV_COLUMNS)[number] | (typeof CSV_OPTIONAL_COLUMNS)[number]) => {
    const i = header.indexOf(col);
    return i === -1 ? "" : (row[i] ?? "").trim();
  };

  const rows: ImportRow[] = table.slice(1).map((r, i) => ({
    line: i + 2,
    slug: at(r, "slug").toLowerCase(),
    name: at(r, "name"),
    areas: splitList(at(r, "areas")),
    muscles: splitList(at(r, "muscles")),
    equipment: at(r, "equipment").toLowerCase(),
    level: at(r, "level").toLowerCase() || null,
    sides: at(r, "sides").toLowerCase().replace(/[\s-]+/g, "_") || null,
    substitutionSlug: at(r, "substitution_slug").toLowerCase() || null,
    clipFilename: at(r, "clip_filename") || null,
    impact: at(r, "impact").toLowerCase() || null,
    posture: at(r, "posture").toLowerCase() || null,
  }));
  return { ok: true, rows };
}

// ── The plan: what an import would do, row by row ───────────

export type ExistingMovement = {
  id: string;
  title: string;
  slug: string | null;
  areas: string[];
  muscles: string[];
  equipment: string | null;
  level: string | null;
  sides: string | null;
  substitution_id: string | null;
  clip_path: string | null;
  poster_path: string | null;
  impact?: string | null;
  posture?: string | null;
};

export type PlannedRow = {
  line: number;
  slug: string;
  name: string;
  action: "create" | "update" | "skip";
  // For an update: the existing row. Null for a create or a skip.
  targetId: string | null;
  // Plain sentences for the person importing. A skip always has at least one.
  notes: string[];
  row: ImportRow;
  // Whether a clip or poster for this row is among the files on hand.
  hasClipFile: boolean;
  hasPosterFile: boolean;
};

export type ImportPlan = {
  rows: PlannedRow[];
  created: number;
  updated: number;
  skipped: number;
};

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
}

function rowProblems(row: ImportRow): string[] {
  const out: string[] = [];
  if (!row.slug) out.push("The slug is blank.");
  else if (!isSlug(row.slug)) out.push("The slug needs lowercase letters, numbers and dashes only.");
  if (!row.name) out.push("The name is blank.");
  else if (row.name.length > 120) out.push("The name is too long.");
  if (row.areas.length === 0) out.push("Add at least one area.");
  const badAreas = row.areas.filter((a) => !(AREAS as readonly string[]).includes(a));
  if (badAreas.length > 0) out.push(`Unknown area: ${badAreas.join(", ")}.`);
  if (!row.equipment) out.push("The equipment is blank. Use none if the movement needs nothing.");
  else if (!isEquipment(row.equipment)) out.push(`Unknown equipment: ${row.equipment}.`);
  if (row.level && !(LEVELS as readonly string[]).includes(row.level)) out.push(`Unknown level: ${row.level}.`);
  if (row.sides && !(SIDES as readonly string[]).includes(row.sides)) out.push(`Unknown sides: ${row.sides}.`);
  if (row.impact && !(IMPACTS as readonly string[]).includes(row.impact)) out.push(`Unknown impact: ${row.impact}.`);
  if (row.posture && !(POSTURES as readonly string[]).includes(row.posture)) out.push(`Unknown posture: ${row.posture}.`);
  if (row.substitutionSlug && row.substitutionSlug === row.slug) out.push("A movement cannot be its own substitution.");
  if (row.clipFilename && !/\.mp4$/i.test(row.clipFilename)) out.push("The clip needs to be an MP4 file.");
  return out;
}

export type OnHand = (row: ImportRow) => { clip: boolean; poster: boolean };

// For the preview: the files picked in the browser, matched to a row by its
// clip_filename without regard to case. The poster shares the clip's name.
export function onHandByFilename(names: string[]): OnHand {
  const set = new Set(names.map((f) => f.toLowerCase()));
  return (row) => ({
    clip: !!row.clipFilename && set.has(row.clipFilename.toLowerCase()),
    poster: !!row.clipFilename && set.has(posterNameFor(row.clipFilename).toLowerCase()),
  });
}

// For the real run: the objects this import just uploaded, named by slug.
export function onHandByStoredName(names: string[]): OnHand {
  const set = new Set(names);
  return (row) => ({ clip: set.has(`${row.slug}.mp4`), poster: set.has(`${row.slug}.jpg`) });
}

// Decide what each row would do. `onHand` says whether a new clip or poster
// for a row is ready to attach. Nothing is written here.
export function planImport(rows: ImportRow[], existing: ExistingMovement[], onHand: OnHand): ImportPlan {
  const bySlug = new Map<string, ExistingMovement>();
  const byTitle = new Map<string, ExistingMovement>();
  for (const e of existing) {
    if (e.slug) bySlug.set(e.slug, e);
    byTitle.set(e.title.trim().toLowerCase(), e);
  }

  const slugCount = new Map<string, number>();
  for (const r of rows) if (r.slug) slugCount.set(r.slug, (slugCount.get(r.slug) ?? 0) + 1);

  const nameCount = new Map<string, number>();
  for (const r of rows) {
    const key = r.name.trim().toLowerCase();
    if (key) nameCount.set(key, (nameCount.get(key) ?? 0) + 1);
  }

  // First pass: which rows are sound on their own.
  const first = rows.map((row) => {
    const notes = rowProblems(row);
    if (row.slug && (slugCount.get(row.slug) ?? 0) > 1) notes.push("This slug appears more than once in the file.");
    if (row.name && (nameCount.get(row.name.trim().toLowerCase()) ?? 0) > 1) {
      notes.push("This name appears more than once in the file.");
    }
    return { row, notes };
  });
  const soundSlugs = new Set(first.filter((f) => f.notes.length === 0).map((f) => f.row.slug));

  const planned: PlannedRow[] = first.map(({ row, notes }) => {
    const { clip: hasClipFile, poster: hasPosterFile } = onHand(row);
    const base = { line: row.line, slug: row.slug, name: row.name, row, hasClipFile, hasPosterFile };
    if (notes.length > 0) return { ...base, action: "skip", targetId: null, notes };

    if (row.substitutionSlug && !soundSlugs.has(row.substitutionSlug) && !bySlug.has(row.substitutionSlug)) {
      return {
        ...base,
        action: "skip",
        targetId: null,
        notes: [`The substitution ${row.substitutionSlug} is not in this file or the library.`],
      };
    }

    const info: string[] = [];
    const alreadyHasClip = !!bySlug.get(row.slug)?.clip_path;
    if (row.clipFilename && !hasClipFile && !alreadyHasClip) info.push(`No clip file named ${row.clipFilename} yet.`);
    if (hasClipFile && !hasPosterFile) info.push(`No poster named ${posterNameFor(row.clipFilename!)} yet.`);

    const match = bySlug.get(row.slug);
    const titleHolder = byTitle.get(row.name.trim().toLowerCase());

    if (!match) {
      if (titleHolder && titleHolder.slug) {
        return {
          ...base,
          action: "skip",
          targetId: null,
          notes: [`The name ${row.name} already belongs to ${titleHolder.slug}.`],
        };
      }
      if (titleHolder) {
        return {
          ...base,
          action: "update",
          targetId: titleHolder.id,
          notes: ["Matches an existing movement by name. It gains this slug and these tags.", ...info],
        };
      }
      return { ...base, action: "create", targetId: null, notes: info };
    }

    if (titleHolder && titleHolder.id !== match.id) {
      return {
        ...base,
        action: "skip",
        targetId: null,
        notes: [`Another movement is already named ${row.name}.`],
      };
    }

    // A blank muscles, level, sides or substitution cell leaves that field as
    // it is on an existing movement, so a thin file never wipes what was set
    // by hand.
    const subTarget = row.substitutionSlug ? bySlug.get(row.substitutionSlug) : undefined;
    const substitutionSame =
      !row.substitutionSlug || (subTarget !== undefined && subTarget.id === match.substitution_id);
    const unchanged =
      match.title === row.name &&
      sameSet(match.areas, row.areas) &&
      (row.muscles.length === 0 || sameSet(match.muscles, row.muscles)) &&
      match.equipment === row.equipment &&
      (row.level === null || match.level === row.level) &&
      (row.sides === null || match.sides === row.sides) &&
      (row.impact === null || (match.impact ?? null) === row.impact) &&
      (row.posture === null || (match.posture ?? null) === row.posture) &&
      substitutionSame &&
      !hasClipFile &&
      !hasPosterFile;
    if (unchanged) {
      return { ...base, action: "skip", targetId: match.id, notes: ["Already in the library with these tags.", ...info] };
    }
    return { ...base, action: "update", targetId: match.id, notes: info };
  });

  return {
    rows: planned,
    created: planned.filter((p) => p.action === "create").length,
    updated: planned.filter((p) => p.action === "update").length,
    skipped: planned.filter((p) => p.action === "skip").length,
  };
}
