import { describe, expect, it } from "vitest";
import {
  onHandByFilename,
  onHandByStoredName,
  parseCsv,
  parseImportCsv,
  pathBelongsToOrg,
  planImport,
  posterNameFor,
  slugify,
  type ExistingMovement,
  type ImportRow,
} from "./library";

const HEADER = "slug,name,areas,muscles,equipment,level,sides,substitution_slug,clip_filename";

function rowsOf(csv: string): ImportRow[] {
  const parsed = parseImportCsv(csv);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.rows;
}

const existing = (over: Partial<ExistingMovement> & { id: string; title: string }): ExistingMovement => ({
  slug: null,
  areas: [],
  muscles: [],
  equipment: null,
  level: null,
  sides: null,
  substitution_id: null,
  clip_path: null,
  poster_path: null,
  ...over,
});

const none = onHandByFilename([]);

describe("slugify", () => {
  it("makes a clean slug from a name", () => {
    expect(slugify("  Glute Bridge March ")).toBe("glute-bridge-march");
    expect(slugify("90/90 Hip Switch!")).toBe("90-90-hip-switch");
  });
});

describe("pathBelongsToOrg", () => {
  it("accepts only a file directly inside the org's own folder", () => {
    expect(pathBelongsToOrg("org-a/plank.mp4", "org-a")).toBe(true);
    expect(pathBelongsToOrg("org-b/plank.mp4", "org-a")).toBe(false);
    expect(pathBelongsToOrg("org-a/../org-b/plank.mp4", "org-a")).toBe(false);
    expect(pathBelongsToOrg("org-a/deep/plank.mp4", "org-a")).toBe(false);
    expect(pathBelongsToOrg("org-a/", "org-a")).toBe(false);
  });
});

describe("parseCsv", () => {
  it("reads quoted cells, doubled quotes, CRLF and a byte order mark", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });
});

describe("parseImportCsv", () => {
  it("names the missing columns", () => {
    const parsed = parseImportCsv("slug,name\nplank,Plank");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("areas");
  });

  it("reads lists split by pipe, semicolon or comma, in any column order", () => {
    const [row] = rowsOf(
      "name,slug,areas,muscles,equipment,level,sides,substitution_slug,clip_filename\n" +
        'Plank,Plank,"core, full_body",Abs|Obliques,None,Foundation,left right,,plank.mp4',
    );
    expect(row).toMatchObject({
      line: 2,
      slug: "plank",
      name: "Plank",
      areas: ["core", "full_body"],
      muscles: ["abs", "obliques"],
      equipment: "none",
      level: "foundation",
      sides: "left_right",
      substitutionSlug: null,
      clipFilename: "plank.mp4",
    });
  });
});

describe("planImport", () => {
  it("creates new rows, and notes a clip that is not on hand", () => {
    const rows = rowsOf(`${HEADER}\nplank,Plank,core,abs,none,foundation,both,,plank.mp4`);
    const plan = planImport(rows, [], none);
    expect(plan).toMatchObject({ created: 1, updated: 0, skipped: 0 });
    expect(plan.rows[0].notes).toEqual(["No clip file named plank.mp4 yet."]);
  });

  it("matches picked files by clip_filename, poster by the same name", () => {
    const rows = rowsOf(`${HEADER}\nplank,Plank,core,,none,,,,Plank_Final.MP4`);
    const plan = planImport(rows, [], onHandByFilename(["plank_final.mp4", "Plank_Final.jpg"]));
    expect(plan.rows[0]).toMatchObject({ action: "create", hasClipFile: true, hasPosterFile: true, notes: [] });
    expect(posterNameFor("Plank_Final.MP4")).toBe("Plank_Final.jpg");
  });

  it("skips a row with a bad tag and says why", () => {
    const rows = rowsOf(
      `${HEADER}\nBad Slug!,Thing,elbows,,barbell,expert,sideways,,clip.mov\n,,,,,,,,x`,
    );
    const plan = planImport(rows, [], none);
    expect(plan).toMatchObject({ created: 0, skipped: 2 });
    expect(plan.rows[0].notes).toEqual([
      "The slug needs lowercase letters, numbers and dashes only.",
      "Unknown area: elbows.",
      "Unknown equipment: barbell.",
      "Unknown level: expert.",
      "Unknown sides: sideways.",
      "The clip needs to be an MP4 file.",
    ]);
  });

  it("skips both rows when a slug repeats", () => {
    const rows = rowsOf(`${HEADER}\nplank,Plank,core,,none,,,,\nplank,Plank two,core,,none,,,,`);
    expect(planImport(rows, [], none)).toMatchObject({ created: 0, skipped: 2 });
  });

  it("skips both rows when a name repeats, so two rows never land on one movement", () => {
    const rows = rowsOf(`${HEADER}\ndead-bugs,Dead bugs,core,,none,,,,\ndead-bug-2,dead bugs,core,,none,,,,`);
    const plan = planImport(rows, [existing({ id: "7", title: "Dead bugs" })], none);
    expect(plan.rows.map((r) => r.action)).toEqual(["skip", "skip"]);
  });

  it("treats a blank level, sides, muscles or substitution cell as no change", () => {
    const lib = [
      existing({ id: "1", title: "Squat", slug: "squat", equipment: "none", areas: ["knees"] }),
      existing({
        id: "7", title: "Plank", slug: "plank", equipment: "none", areas: ["core"],
        level: "build", sides: "both", muscles: ["abs"], substitution_id: "1",
      }),
    ];
    const rows = rowsOf(`${HEADER}\nplank,Plank,core,,none,,,,`);
    expect(planImport(rows, lib, none).rows[0].action).toBe("skip");
  });

  it("accepts a substitution from the same file or the library, and refuses an unknown one", () => {
    const rows = rowsOf(
      `${HEADER}\n` +
        "goblet-squat,Goblet squat,knees,,dumbbell,,,bodyweight-squat,\n" +
        "bodyweight-squat,Bodyweight squat,knees,,none,,,,\n" +
        "step-up,Step-up,knees,,step,,,split-squat,\n" +
        "swing,Kettlebell swing,posterior_chain,,kettlebell,,,ghost,",
    );
    const lib = [existing({ id: "1", title: "Split squat", slug: "split-squat", equipment: "none", areas: ["knees"] })];
    const plan = planImport(rows, lib, none);
    expect(plan.rows.map((r) => r.action)).toEqual(["create", "create", "create", "skip"]);
    expect(plan.rows[3].notes).toEqual(["The substitution ghost is not in this file or the library."]);
  });

  it("adopts an older movement with the same name and no slug", () => {
    const rows = rowsOf(`${HEADER}\nplank,plank,core,,none,,,,`);
    const plan = planImport(rows, [existing({ id: "7", title: "Plank", equipment: "Bodyweight" })], none);
    expect(plan.rows[0]).toMatchObject({ action: "update", targetId: "7" });
  });

  it("refuses a name another tagged movement already holds", () => {
    const rows = rowsOf(`${HEADER}\nfront-plank,Plank,core,,none,,,,`);
    const plan = planImport(rows, [existing({ id: "7", title: "Plank", slug: "plank", equipment: "none" })], none);
    expect(plan.rows[0].action).toBe("skip");
  });

  it("skips a row that is already in the library unchanged, and updates when a tag differs", () => {
    const lib = [
      existing({ id: "7", title: "Plank", slug: "plank", equipment: "none", areas: ["core"], level: "foundation", clip_path: "o/plank.mp4" }),
    ];
    const same = rowsOf(`${HEADER}\nplank,Plank,core,,none,foundation,,,plank.mp4`);
    expect(planImport(same, lib, none).rows[0]).toMatchObject({
      action: "skip",
      notes: ["Already in the library with these tags."],
    });
    const changed = rowsOf(`${HEADER}\nplank,Plank,core,,none,build,,,plank.mp4`);
    expect(planImport(changed, lib, none).rows[0].action).toBe("update");
  });

  it("updates an unchanged row when a new clip was just uploaded", () => {
    const lib = [existing({ id: "7", title: "Plank", slug: "plank", equipment: "none", areas: ["core"] })];
    const rows = rowsOf(`${HEADER}\nplank,Plank,core,,none,,,,whatever.mp4`);
    const plan = planImport(rows, lib, onHandByStoredName(["plank.mp4"]));
    expect(plan.rows[0]).toMatchObject({ action: "update", hasClipFile: true, hasPosterFile: false });
  });
});
