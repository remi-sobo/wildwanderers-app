import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A closed iPhone Duo keeps its clock and camera in a column down the right
// side, and other phones keep a notch or a home bar. Anything pinned to the
// edge of the screen has to use the -safe- utilities in globals.css, or its
// buttons end up underneath.

function tsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const child = join(dir, e.name);
    return e.isDirectory() ? tsx(child) : e.name.endsWith(".tsx") ? [child] : [];
  });
}

// Every quoted run of classes that pins something to the screen.
const pinned = tsx("src").flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(/["'`]([^"'`\n]*)["'`]/g)]
    .map((m) => m[1].split(/\s+/))
    .filter((c) => c.includes("fixed") && !c.includes("pointer-events-none"))
    .map((classes) => ({ file, classes })),
);

describe("screen edges", () => {
  it("finds the pinned elements", () => {
    expect(pinned.length).toBeGreaterThan(5);
  });

  it("pins nothing to the right or bottom edge with a plain gap", () => {
    const bad = pinned
      .map(({ file, classes }) => ({
        file,
        classes: classes.filter((c) => /^(?:[a-z-]+:)*(?:right|bottom|inset-x|inset-y)-[1-9]/.test(c)),
      }))
      .filter((p) => p.classes.length > 0);
    expect(bad).toEqual([]);
  });
});
