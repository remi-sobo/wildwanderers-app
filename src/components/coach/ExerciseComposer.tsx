"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UploadCloud } from "lucide-react";
import {
  createMovement,
  updateMovement,
  createUploadTicket,
  createClipUploadTicket,
  type MovementForm,
} from "@/lib/exercises/actions";
import {
  AREAS,
  AREA_LABEL,
  CLIP_BUCKET,
  EQUIPMENT,
  EQUIPMENT_LABEL,
  IMPACTS,
  IMPACT_LABEL,
  LEVELS,
  LEVEL_LABEL,
  POSTURES,
  POSTURE_LABEL,
  SIDES,
  SIDES_LABEL,
  isEquipment,
  isSlug,
  slugify,
} from "@/lib/exercises/library";
import { readClipSeconds } from "@/lib/exercises/clip-seconds";
import { createClient } from "@/lib/supabase/client";
import { VideoEmbed } from "@/components/ui/VideoEmbed";
import { resolveVideo } from "@/lib/media/video";

export type ComposerInitial = {
  id: string;
  title: string;
  kind: string;
  muscleGroup: string;
  equipment: string;
  defaultSets: string;
  defaultReps: string;
  cues: string;
  instructions: string;
  mediaUrl: string;
  slug: string;
  areas: string[];
  muscles: string;
  level: string;
  sides: string;
  substitutionId: string;
  substitutionNote: string;
  clipPath: string;
  posterPath: string;
  clipSeconds: number | null;
  impact: string;
  posture: string;
  // Short-lived signed links to the stored clip and poster, for the preview.
  clipUrl: string | null;
  posterUrl: string | null;
};

export type SubstitutionChoice = { id: string; title: string };

const EMPTY: ComposerInitial = {
  id: "",
  title: "",
  kind: "strength",
  muscleGroup: "",
  equipment: "",
  defaultSets: "",
  defaultReps: "",
  cues: "",
  instructions: "",
  mediaUrl: "",
  slug: "",
  areas: [],
  muscles: "",
  level: "",
  sides: "",
  substitutionId: "",
  substitutionNote: "",
  clipPath: "",
  posterPath: "",
  clipSeconds: null,
  impact: "",
  posture: "",
  clipUrl: null,
  posterUrl: null,
};

// The movement types, in a sensible working order. Values match the
// exercise_kind enum.
const KIND_OPTIONS: { value: string; label: string }[] = [
  { value: "strength", label: "Strength" },
  { value: "cardio", label: "Cardio" },
  { value: "mobility", label: "Mobility" },
  { value: "warmup", label: "Warm-up" },
  { value: "cooldown", label: "Cool-down" },
  { value: "skill", label: "Skill" },
];

const labelClass = "mb-2 block text-[12.5px] font-semibold tracking-[0.01em] text-ink";
const cardClass =
  "rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]";
const selectClass =
  "h-11 w-full rounded-xl border border-[color:var(--border-strong)] bg-card px-3 text-[16px] md:text-[14.5px] text-ink";

export function ExerciseComposer({
  mode,
  initial,
  substitutions = [],
}: {
  mode: "create" | "edit";
  initial?: ComposerInitial;
  substitutions?: SubstitutionChoice[];
}) {
  const router = useRouter();
  const start = initial ?? EMPTY;

  const [title, setTitle] = useState(start.title);
  const [kind, setKind] = useState(start.kind);
  const [muscleGroup, setMuscleGroup] = useState(start.muscleGroup);
  const [equipment, setEquipment] = useState(start.equipment);
  const [defaultSets, setDefaultSets] = useState(start.defaultSets);
  const [defaultReps, setDefaultReps] = useState(start.defaultReps);
  const [cues, setCues] = useState(start.cues);
  const [instructions, setInstructions] = useState(start.instructions);
  const [mediaUrl, setMediaUrl] = useState(start.mediaUrl);

  // The clip library. Equipment from the fixed list makes this a library
  // movement: it gets a slug, tags, and a private clip and poster.
  // An older movement (no slug) keeps its free-text equipment under "Something
  // else", even when the text happens to match the list, so editing it never
  // pulls it into the library by accident.
  const startListed = start.slug !== "" && isEquipment(start.equipment.toLowerCase());
  const [equipmentChoice, setEquipmentChoice] = useState(
    startListed ? start.equipment.toLowerCase() : start.equipment ? "other" : "",
  );
  const [slug, setSlug] = useState(start.slug);
  const [slugTouched, setSlugTouched] = useState(start.slug !== "");
  const [areas, setAreas] = useState<string[]>(start.areas);
  const [muscles, setMuscles] = useState(start.muscles);
  const [level, setLevel] = useState(start.level);
  const [sides, setSides] = useState(start.sides);
  const [impact, setImpact] = useState(start.impact);
  const [posture, setPosture] = useState(start.posture);
  const [substitutionId, setSubstitutionId] = useState(start.substitutionId);
  const [substitutionNote, setSubstitutionNote] = useState(start.substitutionNote);
  const [clipPath, setClipPath] = useState(start.clipPath);
  const [posterPath, setPosterPath] = useState(start.posterPath);
  const [clipSeconds, setClipSeconds] = useState<number | null>(start.clipSeconds);
  const [clipPreview, setClipPreview] = useState<string | null>(start.clipUrl);
  const [posterPreview, setPosterPreview] = useState<string | null>(start.posterUrl);
  const [libraryUploading, setLibraryUploading] = useState<"clip" | "poster" | null>(null);
  const clipRef = useRef<HTMLInputElement>(null);
  const posterRef = useRef<HTMLInputElement>(null);

  const inLibrary = isEquipment(equipmentChoice);
  // Until someone types a slug, it follows the name.
  const liveSlug = slugTouched ? slug : slugify(title);

  function toggleArea(area: string) {
    setAreas((cur) => (cur.includes(area) ? cur.filter((a) => a !== area) : [...cur, area]));
  }

  async function onPickLibraryFile(kind: "clip" | "poster", e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!isSlug(liveSlug)) {
      setError("Give the movement a name or a slug before uploading.");
      e.target.value = "";
      return;
    }
    setLibraryUploading(kind);
    try {
      const res = await createClipUploadTicket({
        slug: liveSlug,
        kind,
        sizeBytes: file.size,
        movementId: start.id || null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from(CLIP_BUCKET)
        .uploadToSignedUrl(res.ticket.path, res.ticket.token, file, {
          contentType: kind === "clip" ? "video/mp4" : "image/jpeg",
          upsert: true,
        });
      if (upErr) {
        setError("That upload did not finish. Try again.");
        return;
      }
      // The slug now names a stored file, so it stops following the name.
      setSlug(liveSlug);
      setSlugTouched(true);
      const local = URL.createObjectURL(file);
      if (kind === "clip") {
        setClipPath(res.ticket.path);
        setClipPreview(local);
        setClipSeconds(await readClipSeconds(file));
      } else {
        setPosterPath(res.ticket.path);
        setPosterPreview(local);
      }
    } catch {
      setError("That upload did not finish. Try again.");
    } finally {
      setLibraryUploading(null);
      e.target.value = "";
    }
  }

  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const preview = resolveVideo(mediaUrl);
  const linkTyped = mediaUrl.trim() !== "";

  async function onPickClip(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const ext = file.name.split(".").pop() ?? "";
    setUploading(true);
    try {
      const ticket = await createUploadTicket(ext, file.size);
      if (!ticket.ok) {
        setError(ticket.error);
        return;
      }
      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from("exercise-media")
        .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type });
      if (upErr) {
        setError("That upload did not finish. Try again.");
        return;
      }
      setMediaUrl(ticket.publicUrl);
    } catch {
      setError("That upload did not finish. Try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function form(): MovementForm {
    return {
      title,
      kind,
      muscleGroup,
      equipment: inLibrary ? equipmentChoice : equipmentChoice === "other" ? equipment : "",
      defaultSets,
      defaultReps,
      cues,
      instructions,
      mediaUrl,
      slug: inLibrary ? liveSlug : "",
      areas: inLibrary ? areas : [],
      muscles: inLibrary ? muscles : "",
      level: inLibrary ? level : "",
      sides: inLibrary ? sides : "",
      substitutionId: inLibrary ? substitutionId : "",
      substitutionNote: inLibrary ? substitutionNote : "",
      clipPath: inLibrary ? clipPath : "",
      posterPath: inLibrary ? posterPath : "",
      clipSeconds: inLibrary ? clipSeconds : null,
      impact: inLibrary ? impact : "",
      posture: inLibrary ? posture : "",
    };
  }

  function save() {
    setError(null);
    startSave(async () => {
      const res =
        mode === "edit" && start.id
          ? await updateMovement(start.id, form())
          : await createMovement(form());
      if (!res.ok) {
        setError(res.error ?? "Could not save that movement.");
        return;
      }
      router.push("/fitness/movements");
      router.refresh();
    });
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[color:var(--color-state-error)]/30 bg-[color:var(--color-state-error)]/8 px-4 py-3 text-[13.5px] leading-snug text-[color:var(--color-state-error)]"
        >
          {error}
        </p>
      ) : null}

      {/* The movement */}
      <div className={cardClass}>
        <p className="eyebrow text-bark">The movement</p>
        <div className="mt-4">
          <label htmlFor="title" className={labelClass}>
            Name
          </label>
          <input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Goblet Squat"
            className="ww-input"
          />
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="kind" className={labelClass}>
              Type
            </label>
            <select id="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={selectClass}>
              {KIND_OPTIONS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="muscle" className={labelClass}>
              Muscle group
            </label>
            <input
              id="muscle"
              value={muscleGroup}
              onChange={(e) => setMuscleGroup(e.target.value)}
              placeholder="Quads and glutes"
              className="ww-input"
            />
          </div>
          <div>
            <label htmlFor="equipment" className={labelClass}>
              Equipment
            </label>
            <select
              id="equipment"
              value={equipmentChoice}
              onChange={(e) => setEquipmentChoice(e.target.value)}
              className={selectClass}
            >
              {/* A movement already in the clip library stays in it: leaving
                  the list would drop its tags and its clip. */}
              {start.slug === "" ? <option value="">Not set</option> : null}
              {EQUIPMENT.map((eq) => (
                <option key={eq} value={eq}>
                  {EQUIPMENT_LABEL[eq]}
                </option>
              ))}
              {start.slug === "" ? <option value="other">Something else</option> : null}
            </select>
            {equipmentChoice === "other" ? (
              <input
                aria-label="Other equipment"
                value={equipment}
                onChange={(e) => setEquipment(e.target.value)}
                placeholder="Barbell"
                className="ww-input mt-2"
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* Clip library */}
      <div className={cardClass}>
        <p className="eyebrow text-bark">Clip library</p>
        {!inLibrary ? (
          <p className="mt-3 text-[13.5px] leading-[1.55] text-[color:var(--color-text-muted)]">
            Pick the equipment from the list above to tag this movement and give it a looping
            clip. Movements with other equipment stay in your list as they are.
          </p>
        ) : (
          <>
            <div className="mt-4">
              <label htmlFor="slug" className={labelClass}>
                Slug
              </label>
              <input
                id="slug"
                value={liveSlug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
                }}
                placeholder="glute-bridge-march"
                autoCapitalize="none"
                spellCheck={false}
                className="ww-input"
              />
              <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
                The short name the CSV import and the clip files use. Lowercase words joined by dashes.
              </p>
            </div>

            <fieldset className="mt-4">
              <legend className={labelClass}>Areas</legend>
              <div className="flex flex-wrap gap-2">
                {AREAS.map((a) => {
                  const on = areas.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleArea(a)}
                      className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors max-md:min-h-[44px] ${
                        on
                          ? "border-forest bg-forest text-bone"
                          : "border-[color:var(--border-strong)] bg-card text-ink hover:bg-inset"
                      }`}
                    >
                      {AREA_LABEL[a]}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="level" className={labelClass}>
                  Level
                </label>
                <select id="level" value={level} onChange={(e) => setLevel(e.target.value)} className={selectClass}>
                  <option value="">Not set</option>
                  {LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {LEVEL_LABEL[l]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="sides" className={labelClass}>
                  Sides
                </label>
                <select id="sides" value={sides} onChange={(e) => setSides(e.target.value)} className={selectClass}>
                  <option value="">Not set</option>
                  {SIDES.map((sd) => (
                    <option key={sd} value={sd}>
                      {SIDES_LABEL[sd]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="impact" className={labelClass}>
                  Impact
                </label>
                <select id="impact" value={impact} onChange={(e) => setImpact(e.target.value)} className={selectClass}>
                  <option value="">Not set</option>
                  {IMPACTS.map((v) => (
                    <option key={v} value={v}>
                      {IMPACT_LABEL[v]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="posture" className={labelClass}>
                  Position
                </label>
                <select id="posture" value={posture} onChange={(e) => setPosture(e.target.value)} className={selectClass}>
                  <option value="">Not set</option>
                  {POSTURES.map((v) => (
                    <option key={v} value={v}>
                      {POSTURE_LABEL[v]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="muscles" className={labelClass}>
                Muscles
              </label>
              <input
                id="muscles"
                value={muscles}
                onChange={(e) => setMuscles(e.target.value)}
                placeholder="glutes, hamstrings"
                autoCapitalize="none"
                className="ww-input"
              />
              <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">Separate with commas.</p>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="substitution" className={labelClass}>
                  No-equipment substitution
                </label>
                <select
                  id="substitution"
                  value={substitutionId}
                  onChange={(e) => setSubstitutionId(e.target.value)}
                  className={selectClass}
                >
                  <option value="">None</option>
                  {substitutions
                    .filter((o) => o.id !== start.id)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="subnote" className={labelClass}>
                  Substitution note
                </label>
                <input
                  id="subnote"
                  value={substitutionNote}
                  onChange={(e) => setSubstitutionNote(e.target.value)}
                  disabled={!substitutionId}
                  placeholder="No kettlebell? Hold a backpack."
                  className="ww-input disabled:opacity-60"
                />
              </div>
            </div>

            <div className="mt-5 grid gap-5 border-t border-[color:var(--border-hair)] pt-5 sm:grid-cols-2">
              <div>
                <span className={labelClass}>Looping clip</span>
                {clipPreview ? (
                  <video
                    src={clipPreview}
                    poster={posterPreview ?? undefined}
                    muted
                    loop
                    autoPlay
                    playsInline
                    className="mb-3 aspect-video w-full rounded-xl bg-forest-deep object-cover"
                  />
                ) : clipPath ? (
                  <p className="mb-3 text-[12.5px] text-[color:var(--color-text-muted)]">
                    A clip is saved. The preview link could not be made just now.
                  </p>
                ) : null}
                <input
                  ref={clipRef}
                  type="file"
                  accept="video/mp4,.mp4"
                  onChange={(e) => onPickLibraryFile("clip", e)}
                  disabled={libraryUploading !== null}
                  className="block w-full text-[13px] text-[color:var(--color-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-forest file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-bone hover:file:bg-forest-deep disabled:opacity-60"
                />
                <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
                  {libraryUploading === "clip"
                    ? "Uploading"
                    : clipPath
                      ? "MP4, up to 25MB. A new upload replaces this one."
                      : "MP4, up to 25MB."}
                </p>
              </div>
              <div>
                <span className={labelClass}>Poster</span>
                {posterPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={posterPreview}
                    alt=""
                    className="mb-3 aspect-video w-full rounded-xl bg-inset object-cover"
                  />
                ) : posterPath ? (
                  <p className="mb-3 text-[12.5px] text-[color:var(--color-text-muted)]">
                    A poster is saved. The preview link could not be made just now.
                  </p>
                ) : null}
                <input
                  ref={posterRef}
                  type="file"
                  accept="image/jpeg,.jpg,.jpeg"
                  onChange={(e) => onPickLibraryFile("poster", e)}
                  disabled={libraryUploading !== null}
                  className="block w-full text-[13px] text-[color:var(--color-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-forest file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-bone hover:file:bg-forest-deep disabled:opacity-60"
                />
                <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
                  {libraryUploading === "poster" ? "Uploading" : "JPG, up to 5MB. Shown before the clip loads."}
                </p>
              </div>
            </div>
            <p className="mt-4 text-[12px] leading-[1.5] text-[color:var(--color-text-faint)]">
              Clips are private. Adults only in movement clips. A first clip or poster is attached
              when you press {mode === "edit" ? "Save movement" : "Add movement"}. Replacing one that is
              already saved takes effect as soon as the upload finishes.
            </p>
          </>
        )}
      </div>

      {/* Prescription defaults */}
      <div className={cardClass}>
        <p className="eyebrow text-bark">Defaults and coaching</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sets" className={labelClass}>
              Default sets
            </label>
            <input
              id="sets"
              value={defaultSets}
              onChange={(e) => setDefaultSets(e.target.value.replace(/[^0-9]/g, ""))}
              inputMode="numeric"
              placeholder="3"
              className="ww-input"
            />
          </div>
          <div>
            <label htmlFor="reps" className={labelClass}>
              Default reps
            </label>
            <input
              id="reps"
              value={defaultReps}
              onChange={(e) => setDefaultReps(e.target.value)}
              placeholder="8-10 or 45 seconds"
              className="ww-input"
            />
          </div>
        </div>
        <div className="mt-4">
          <label htmlFor="cues" className={labelClass}>
            Coaching cues
          </label>
          <input
            id="cues"
            value={cues}
            onChange={(e) => setCues(e.target.value)}
            placeholder="Short, said mid-set. e.g. Brace, sit tall, drive through mid-foot."
            className="ww-input"
          />
        </div>
        <div className="mt-4">
          <label htmlFor="instructions" className={labelClass}>
            How to do it (optional)
          </label>
          <textarea
            id="instructions"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={3}
            placeholder="A fuller description if the cues are not enough on their own."
            className="w-full rounded-xl border border-[color:var(--border-strong)] bg-card p-3 text-[16px] leading-[1.55] text-ink md:text-[14.5px]"
          />
        </div>
      </div>

      {/* Demo video */}
      <div className={cardClass}>
        <p className="eyebrow text-bark">Demo video (optional)</p>
        <div className="mt-4">
          <label htmlFor="media" className={labelClass}>
            Video link
          </label>
          <input
            id="media"
            value={mediaUrl}
            onChange={(e) => setMediaUrl(e.target.value)}
            placeholder="Paste a YouTube, Vimeo, or video file link"
            inputMode="url"
            className="ww-input"
          />
          <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
            YouTube and Vimeo links play right in the app.
          </p>
        </div>
        <div className="mt-4 border-t border-[color:var(--border-hair)] pt-4">
          <span className={labelClass}>Or upload your own clip</span>
          <div className="flex items-center gap-3">
            <input
              ref={fileRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
              onChange={onPickClip}
              disabled={uploading}
              className="block text-[13px] text-[color:var(--color-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-forest file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-bone hover:file:bg-forest-deep disabled:opacity-60"
            />
            {uploading ? (
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-forest">
                <UploadCloud size={14} aria-hidden="true" /> Uploading
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
            MP4, WebM, or MOV, up to 200MB. It uploads and fills the link above.
          </p>
        </div>
        {linkTyped ? (
          <div className="mt-4">
            {preview.kind === "link" || preview.kind === "none" ? (
              <p className="text-[12.5px] text-[color:var(--color-text-muted)]">
                {preview.kind === "none"
                  ? "That does not look like a full link yet."
                  : "This will show as a link. YouTube, Vimeo, or a direct video file play inline."}
              </p>
            ) : (
              <VideoEmbed url={mediaUrl} title={title || "Movement demo"} />
            )}
          </div>
        ) : null}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={save}
          disabled={saving || libraryUploading !== null}
          className="inline-flex items-center gap-1.5 rounded-full bg-amber px-6 py-2.5 text-[14px] font-semibold text-[#23170c] shadow-[0_8px_20px_rgba(120,68,16,.22)] transition-colors hover:bg-amber-deep disabled:opacity-70 max-md:min-h-[44px]"
        >
          {saving ? "Saving" : mode === "edit" ? "Save movement" : "Add movement"}
        </button>
        <Link
          href="/fitness/movements"
          className="ww-link inline-flex items-center text-[13.5px] font-semibold text-forest max-md:min-h-[44px]"
        >
          Cancel
        </Link>
      </div>
    </div>
  );
}
