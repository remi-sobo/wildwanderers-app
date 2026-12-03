"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createImportUploadTickets,
  previewMovementImport,
  runMovementImport,
  type ImportReport,
  type ImportRowReport,
} from "@/lib/exercises/import-actions";
import { createClient } from "@/lib/supabase/client";
import { CLIP_BUCKET, CSV_COLUMNS } from "@/lib/exercises/library";
import { readClipSeconds } from "@/lib/exercises/clip-seconds";

const labelClass = "mb-2 block text-[12.5px] font-semibold tracking-[0.01em] text-ink";
const cardClass =
  "rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]";
const fileClass =
  "block w-full text-[13px] text-[color:var(--color-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-forest file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-bone hover:file:bg-forest-deep disabled:opacity-60";

type Done = Extract<ImportReport, { ok: true }>;

const ACTION_LABEL: Record<ImportRowReport["action"], string> = {
  create: "New",
  update: "Update",
  skip: "Skip",
};
const RESULT_LABEL: Record<ImportRowReport["action"], string> = {
  create: "Created",
  update: "Updated",
  skip: "Skipped",
};

function ActionTag({ action, done }: { action: ImportRowReport["action"]; done: boolean }) {
  const tone =
    action === "skip"
      ? "bg-inset text-[color:var(--color-text-muted)]"
      : action === "create"
        ? "bg-forest text-bone"
        : "bg-[color:var(--color-sand,#E7D9BF)] text-ink";
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${tone}`}>
      {done ? RESULT_LABEL[action] : ACTION_LABEL[action]}
    </span>
  );
}

function Totals({ report, done }: { report: Done; done: boolean }) {
  const items = done
    ? [
        [report.created, "created"],
        [report.updated, "updated"],
        [report.skipped, "skipped"],
      ]
    : [
        [report.created, "new"],
        [report.updated, "to update"],
        [report.skipped, "to skip"],
      ];
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-2">
      {items.map(([n, label]) => (
        <div key={label as string} className="flex items-baseline gap-2">
          <dd className="font-[family-name:var(--font-display)] text-[26px] leading-none text-forest-deep">{n}</dd>
          <dt className="text-[13px] text-[color:var(--color-text-muted)]">{label}</dt>
        </div>
      ))}
    </dl>
  );
}

function RowList({ rows, done }: { rows: ImportRowReport[]; done: boolean }) {
  return (
    <ul className="mt-4 divide-y divide-[color:var(--border-hair)]">
      {rows.map((r) => (
        <li key={r.line} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-4">
          <div className="flex items-center gap-2 sm:w-28 sm:shrink-0">
            <ActionTag action={r.action} done={done} />
            <span className="text-[11.5px] text-[color:var(--color-text-faint)]">Line {r.line}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-ink">
              {r.name || "No name"}
              {r.slug ? (
                <span className="ml-2 font-normal text-[color:var(--color-text-muted)]">{r.slug}</span>
              ) : null}
            </p>
            {r.action !== "skip" && !done ? (
              <p className="text-[12.5px] text-[color:var(--color-text-muted)]">
                {r.hasClipFile ? "Clip ready" : "No clip"}
                {r.hasClipFile ? (r.hasPosterFile ? ", poster ready" : ", no poster") : ""}
              </p>
            ) : null}
            {r.notes.map((n, i) => (
              <p key={`${i}-${n}`} className="text-[12.5px] leading-snug text-[color:var(--color-text-muted)]">
                {n}
              </p>
            ))}
            {done && r.clipUrl ? (
              <video
                src={r.clipUrl}
                poster={r.posterUrl ?? undefined}
                muted
                loop
                playsInline
                controls
                preload="none"
                className="mt-2 aspect-video w-full max-w-xs rounded-xl bg-forest-deep object-cover"
              />
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MovementImport() {
  const router = useRouter();
  const [csvName, setCsvName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<Done | null>(null);
  const [result, setResult] = useState<Done | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadNotes, setUploadNotes] = useState<string[]>([]);

  function reset() {
    setPreview(null);
    setResult(null);
    setError(null);
    setUploadNotes([]);
  }

  async function onPickCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    reset();
    if (!file) {
      setCsvName(null);
      setCsvText(null);
      return;
    }
    setCsvName(file.name);
    setCsvText(await file.text());
  }

  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    reset();
    setFiles(Array.from(e.target.files ?? []));
  }

  async function check() {
    if (!csvText) return;
    reset();
    setBusy("Checking the file");
    try {
      const res = await previewMovementImport(
        csvText,
        files.map((f) => f.name),
      );
      if (!res.ok) setError(res.error);
      else setPreview(res);
    } catch {
      setError("Could not check that file. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    if (!csvText || !preview) return;
    setError(null);
    setUploadNotes([]);
    const notes: string[] = [];
    const uploaded: string[] = [];
    const seconds: Record<string, number> = {};

    try {
      if (files.length > 0) {
        setBusy("Getting the uploads ready");
        const tickets = await createImportUploadTickets(
          csvText,
          files.map((f) => ({ name: f.name, size: f.size })),
        );
        if (!tickets.ok) {
          setError(tickets.error);
          return;
        }
        for (const r of tickets.refused) notes.push(`${r.fileName}: ${r.reason}`);

        const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
        const supabase = createClient();
        let n = 0;
        for (const t of tickets.tickets) {
          n += 1;
          setBusy(`Uploading ${n} of ${tickets.tickets.length}`);
          const file = byName.get(t.fileName.toLowerCase());
          if (!file) continue;
          const isClip = t.storedName.endsWith(".mp4");
          const { error: upErr } = await supabase.storage
            .from(CLIP_BUCKET)
            .uploadToSignedUrl(t.path, t.token, file, {
              contentType: isClip ? "video/mp4" : "image/jpeg",
              upsert: true,
            });
          if (upErr) {
            notes.push(`${t.fileName}: the upload did not finish.`);
            continue;
          }
          uploaded.push(t.storedName);
          if (isClip) {
            const s = await readClipSeconds(file);
            if (s) seconds[t.storedName.replace(/\.mp4$/, "")] = s;
          }
        }
      }

      setBusy("Saving the movements");
      const res = await runMovementImport(csvText, uploaded, seconds);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setUploadNotes(notes);
      setPreview(null);
      setResult(res);
      router.refresh();
    } catch {
      setError("The import stopped partway. Check the file again to see what is left, then run it again.");
    } finally {
      setBusy(null);
    }
  }

  const toWrite = preview ? preview.created + preview.updated : 0;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[color:var(--color-state-error)]/30 bg-[color:var(--color-state-error)]/8 px-4 py-3 text-[13.5px] leading-snug text-[color:var(--color-state-error)]"
        >
          {error}
        </p>
      ) : null}

      <div className={cardClass}>
        <p className="eyebrow text-bark">1. Pick the files</p>
        <div className="mt-4">
          <label htmlFor="csv" className={labelClass}>
            The movement list (CSV)
          </label>
          <input id="csv" type="file" accept=".csv,text/csv" onChange={onPickCsv} disabled={busy !== null} className={fileClass} />
          <p className="mt-2 text-[12px] leading-[1.5] text-[color:var(--color-text-faint)]">
            Columns: {CSV_COLUMNS.join(", ")}. Optional: impact (low or high) and posture
            (standing or floor). For more than one area or muscle in a cell, separate
            them with a | mark. A blank muscles, level, sides or substitution cell leaves that
            field as it is on a movement already in the library.
          </p>
        </div>
        <div className="mt-5">
          <label htmlFor="clips" className={labelClass}>
            Clips and posters (optional)
          </label>
          <input
            id="clips"
            type="file"
            multiple
            accept="video/mp4,image/jpeg,.mp4,.jpg,.jpeg"
            onChange={onPickFiles}
            disabled={busy !== null}
            className={fileClass}
          />
          <p className="mt-2 text-[12px] leading-[1.5] text-[color:var(--color-text-faint)]">
            Pick every MP4 named in clip_filename. A poster is a JPG with the same name as its
            clip, so back-lunge.mp4 goes with back-lunge.jpg. {files.length > 0 ? `${files.length} picked.` : ""}
          </p>
        </div>
        <div className="mt-5">
          <button
            type="button"
            onClick={check}
            disabled={!csvText || busy !== null}
            className="inline-flex items-center rounded-full border border-[color:var(--border-strong)] px-5 py-2.5 text-[13.5px] font-semibold text-forest transition-colors hover:bg-inset disabled:opacity-60 max-md:min-h-[44px]"
          >
            Check the file
          </button>
          {csvName && !preview && !result && !busy ? (
            <span className="ml-3 text-[12.5px] text-[color:var(--color-text-muted)]">{csvName}</span>
          ) : null}
        </div>
      </div>

      {busy ? (
        <p role="status" className="text-[13.5px] font-semibold text-forest">
          {busy}
        </p>
      ) : null}

      {preview ? (
        <div className={cardClass}>
          <p className="eyebrow text-bark">2. What will happen</p>
          <p className="mt-2 text-[13px] text-[color:var(--color-text-muted)]">Nothing is saved yet.</p>
          <div className="mt-4">
            <Totals report={preview} done={false} />
          </div>
          <RowList rows={preview.rows} done={false} />
          <div className="mt-5">
            <button
              type="button"
              onClick={runImport}
              disabled={busy !== null || toWrite === 0}
              className="inline-flex items-center rounded-full bg-amber px-6 py-2.5 text-[14px] font-semibold text-[#23170c] shadow-[0_8px_20px_rgba(120,68,16,.22)] transition-colors hover:bg-amber-deep disabled:opacity-60 max-md:min-h-[44px]"
            >
              {toWrite === 0
                ? "Nothing to import"
                : `Import ${toWrite} ${toWrite === 1 ? "movement" : "movements"}`}
            </button>
          </div>
        </div>
      ) : null}

      {result ? (
        <div className={cardClass}>
          <p className="eyebrow text-bark">Import finished</p>
          <div className="mt-4">
            <Totals report={result} done />
          </div>
          {uploadNotes.length > 0 ? (
            <div className="mt-4 rounded-xl bg-inset px-4 py-3">
              <p className="text-[12.5px] font-semibold text-ink">Files that did not upload</p>
              {uploadNotes.map((n) => (
                <p key={n} className="text-[12.5px] text-[color:var(--color-text-muted)]">
                  {n}
                </p>
              ))}
            </div>
          ) : null}
          <RowList rows={result.rows} done />
          <p className="mt-4 text-[12px] text-[color:var(--color-text-faint)]">
            Clip links here last about an hour. Reload a movement to get a fresh one.
          </p>
        </div>
      ) : null}
    </div>
  );
}
