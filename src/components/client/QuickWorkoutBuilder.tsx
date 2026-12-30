"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play, Shuffle } from "lucide-react";
import { saveCoachWorkout, startQuickWorkout } from "@/lib/quick/actions";
import { buildTimeline, wholeMinutes } from "@/lib/circuits/timeline";
import { EQUIPMENT_LABEL, type Equipment } from "@/lib/exercises/library";
import {
  DEFAULT_TIMING,
  FOCUSES,
  FOCUS_LABEL,
  GROUND_UP,
  HOME_EXTRAS,
  HOME_EXTRA_LABEL,
  MINUTES,
  TIMINGS,
  WHERES,
  WHERE_LABEL,
  buildQuickWorkout,
  focusOpen,
  swapOptions,
  type Focus,
  type Minutes,
  type QuickChoices,
  type QuickMove,
  type TimingId,
  type Where,
} from "@/lib/quick/rules";

const STORE_KEY = "ww.quick.choices";

const cardClass = "rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)]";
const stepLabel = "eyebrow text-bark";

function Chip({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-[44px] rounded-full border px-4 py-2 text-[14px] font-semibold transition-colors disabled:opacity-45 ${
        on ? "border-forest bg-forest text-bone" : "border-[color:var(--border-strong)] bg-card text-ink hover:bg-inset"
      }`}
    >
      {children}
    </button>
  );
}

function newSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000);
}

export function QuickWorkoutBuilder({
  library,
  posters,
  coach = false,
}: {
  library: QuickMove[];
  posters: Record<string, string>;
  // True on the coach's side: the workout gets a name and is saved as one of
  // the coach's own timed workouts, to play and then share.
  coach?: boolean;
}) {
  const router = useRouter();
  const [where, setWhere] = useState<Where>("home");
  const [homeExtras, setHomeExtras] = useState<string[]>([]);
  const [minutes, setMinutes] = useState<Minutes>(20);
  const [focus, setFocus] = useState<Focus>("full_body");
  const [timing, setTiming] = useState<TimingId>(DEFAULT_TIMING);
  const [noJumping, setNoJumping] = useState(false);
  const [seed, setSeed] = useState(1);
  const [swaps, setSwaps] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState<string | null>(null);
  const [keep, setKeep] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();

  // Pick up where they left off last time, then start from a fresh shuffle.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      const saved = raw ? (JSON.parse(raw) as Partial<QuickChoices>) : null;
      if (saved) {
        if ((WHERES as readonly unknown[]).includes(saved.where)) setWhere(saved.where as Where);
        if (Array.isArray(saved.homeExtras)) setHomeExtras(saved.homeExtras.filter((e) => typeof e === "string"));
        if ((MINUTES as readonly unknown[]).includes(saved.minutes)) setMinutes(saved.minutes as Minutes);
        if ((FOCUSES as readonly unknown[]).includes(saved.focus) && focusOpen(library, saved.focus as Focus)) {
          setFocus(saved.focus as Focus);
        }
        if (TIMINGS.some((t) => t.id === saved.timing)) setTiming(saved.timing as TimingId);
        if (typeof saved.noJumping === "boolean") setNoJumping(saved.noJumping);
      }
    } catch {
      // Nothing saved, or private mode: the defaults stand.
    }
    setSeed(newSeed());
  }, [library]);

  const choices: QuickChoices = useMemo(
    () => ({ where, homeExtras, minutes, focus, timing, noJumping, seed }),
    [where, homeExtras, minutes, focus, timing, noJumping, seed],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({ where, homeExtras, minutes, focus, timing, noJumping }));
    } catch {
      // Not remembered; nothing else depends on it.
    }
  }, [where, homeExtras, minutes, focus, timing, noJumping]);

  // Any change to the moves the rules would pick clears the hand swaps.
  useEffect(() => {
    setSwaps({});
    setPicking(null);
    setError(null);
  }, [where, homeExtras, minutes, focus, noJumping, seed]);

  const built = useMemo(() => buildQuickWorkout(library, choices), [library, choices]);
  const byId = useMemo(() => new Map(library.map((m) => [m.id, m])), [library]);

  // The workout on screen: the rules' picks with the client's swaps applied.
  const rounds: QuickMove[][] = useMemo(() => {
    if (!built.ok) return [];
    return built.rounds.map((round, r) => round.map((m, p) => byId.get(swaps[`${r}-${p}`] ?? "") ?? m));
  }, [built, swaps, byId]);

  const totalMinutes = useMemo(() => {
    if (!built.ok) return 0;
    const items = rounds.flatMap((round, r) => round.map((m, p) => ({ round: r + 1, position: p + 1, movementId: m.id })));
    return wholeMinutes(buildTimeline(built.format, items).totalMs);
  }, [built, rounds]);
  const equipmentUsed = [...new Set(rounds.flat().map((m) => m.equipment))].filter((e) => e !== "none");

  function toggleExtra(extra: string) {
    setHomeExtras((cur) => (cur.includes(extra) ? cur.filter((e) => e !== extra) : [...cur, extra]));
  }

  function start() {
    if (!built.ok) return;
    if (coach && !name.trim()) {
      setError("Give the workout a name.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const ids = rounds.map((round) => round.map((m) => m.id));
      const res = coach ? await saveCoachWorkout(choices, ids, name) : await startQuickWorkout(choices, ids, keep);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.push(`/workout/${res.circuitId}${where === "outside" ? "?outside=1" : ""}`);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={cardClass}>
        <p className={stepLabel}>{coach ? "1. Where is it for?" : "1. Where are you?"}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {WHERES.map((w) => (
            <Chip key={w} on={where === w} onClick={() => setWhere(w)}>
              {WHERE_LABEL[w]}
            </Chip>
          ))}
        </div>
        {where === "home" ? (
          <div className="mt-4">
            <p className="text-[12.5px] text-[color:var(--color-text-muted)]">Anything on hand? Leave these off for bodyweight only.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {HOME_EXTRAS.map((e) => (
                <Chip key={e} on={homeExtras.includes(e)} onClick={() => toggleExtra(e)}>
                  {HOME_EXTRA_LABEL[e]}
                </Chip>
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-[12.5px] text-[color:var(--color-text-muted)]">
            {where === "gym" ? "Everything in the library is open." : "Bodyweight, bands, and a step or bench."}
          </p>
        )}
      </div>

      <div className={cardClass}>
        <p className={stepLabel}>2. How long?</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {MINUTES.map((m) => (
            <Chip key={m} on={minutes === m} onClick={() => setMinutes(m)}>
              {m} min
            </Chip>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] font-semibold text-ink">Work and rest</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {TIMINGS.map((t) => (
            <Chip key={t.id} on={timing === t.id} onClick={() => setTiming(t.id)}>
              {t.label}
            </Chip>
          ))}
        </div>
      </div>

      <div className={cardClass}>
        <p className={stepLabel}>3. What do you want to work?</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {FOCUSES.filter((f) => !GROUND_UP.includes(f)).map((f) => (
            <Chip key={f} on={focus === f} disabled={!focusOpen(library, f)} onClick={() => setFocus(f)}>
              {FOCUS_LABEL[f]}
            </Chip>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] font-semibold text-ink">From the Ground Up</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {GROUND_UP.map((f) => (
            <Chip key={f} on={focus === f} disabled={!focusOpen(library, f)} onClick={() => setFocus(f)}>
              {FOCUS_LABEL[f]}
            </Chip>
          ))}
        </div>
        {FOCUSES.some((f) => !focusOpen(library, f)) ? (
          <p className="mt-2 text-[12px] text-[color:var(--color-text-faint)]">
            {coach ? "You can pick a greyed-out choice once the library has clips for it." : "You can pick a greyed-out choice once your coach adds clips for it."}
          </p>
        ) : null}
        <label className="mt-4 flex min-h-[44px] items-center gap-3 text-[14px] text-ink">
          <input
            type="checkbox"
            checked={noJumping}
            onChange={(e) => setNoJumping(e.target.checked)}
            className="h-5 w-5 accent-[color:var(--color-forest)]"
          />
          No jumping
        </label>
      </div>

      <div className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className={stepLabel}>Your workout</p>
            {built.ok ? (
              <p className="mt-1 text-[13.5px] text-[color:var(--color-text-muted)]">
                About {totalMinutes} min.{" "}
                {equipmentUsed.length === 0
                  ? "No equipment."
                  : `You will need: ${equipmentUsed.map((e) => EQUIPMENT_LABEL[e as Equipment]?.toLowerCase() ?? e).join(", ")}.`}
              </p>
            ) : null}
          </div>
          {built.ok ? (
            <button
              type="button"
              onClick={() => setSeed(newSeed())}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 text-[13.5px] font-semibold text-forest transition-colors hover:bg-inset"
            >
              <Shuffle size={15} aria-hidden="true" />
              Shuffle
            </button>
          ) : null}
        </div>

        {!built.ok ? (
          <p className="mt-3 text-[14px] leading-[1.55] text-[color:var(--color-text-muted)]">
            There are not enough moves in the library for that length with this equipment yet. Try a shorter
            workout, or add what you have on hand.
          </p>
        ) : (
          <>
            {built.widened ? (
              <p className="mt-3 rounded-xl bg-inset px-4 py-3 text-[13px] leading-snug text-ink">
                The library is short on {FOCUS_LABEL[focus].toLowerCase()} moves for
                this length, so we added other moves from the library.
              </p>
            ) : null}
            <ol className="mt-4 flex flex-col gap-4">
              {rounds.map((round, r) => (
                <li key={r}>
                  <p className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-bark">Round {r + 1}</p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {round.map((m, p) => {
                      const key = `${r}-${p}`;
                      const options = picking === key ? swapOptions(library, choices, rounds, m) : [];
                      return (
                        <li key={key} className="rounded-xl border border-[color:var(--border-hair)]">
                          <div className="flex items-center gap-3 p-2.5">
                            {posters[m.id] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={posters[m.id]} alt="" className="h-14 w-24 shrink-0 rounded-lg bg-inset object-cover" />
                            ) : (
                              <span className="h-14 w-24 shrink-0 rounded-lg bg-inset" />
                            )}
                            <p className="min-w-0 flex-1 text-[14.5px] font-semibold leading-snug text-ink">{m.name}</p>
                            <button
                              type="button"
                              onClick={() => setPicking(picking === key ? null : key)}
                              aria-expanded={picking === key}
                              className="min-h-[44px] shrink-0 px-2 text-[13px] font-semibold text-forest underline-offset-4 hover:underline"
                            >
                              {picking === key ? "Close" : "Swap"}
                            </button>
                          </div>
                          {picking === key ? (
                            <div className="border-t border-[color:var(--border-hair)] p-2.5">
                              {options.length === 0 ? (
                                <p className="text-[13px] text-[color:var(--color-text-muted)]">
                                  Nothing else fits this spot with your equipment.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  {options.map((o) => (
                                    <button
                                      key={o.id}
                                      type="button"
                                      onClick={() => {
                                        setSwaps((cur) => ({ ...cur, [key]: o.id }));
                                        setPicking(null);
                                      }}
                                      className="min-h-[40px] rounded-full border border-[color:var(--border-strong)] bg-card px-3.5 text-[13px] font-semibold text-ink transition-colors hover:bg-inset"
                                    >
                                      {o.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>

            {coach ? (
              <label className="mt-5 block text-[13.5px] font-semibold text-ink">
                Name this workout
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  placeholder="The name clients will see"
                  className="mt-2 block min-h-[44px] w-full max-w-md rounded-xl border border-[color:var(--border-hair)] bg-white px-4 text-[15px] font-normal text-ink outline-none focus:border-forest"
                />
                <span className="mt-2 block text-[12.5px] font-normal text-[color:var(--color-text-faint)]">
                  It saves to Timed workouts, not shared. Play it, then share it when it is ready.
                </span>
              </label>
            ) : (
              <label className="mt-5 flex min-h-[44px] items-center gap-3 text-[14px] text-ink">
                <input
                  type="checkbox"
                  checked={keep}
                  onChange={(e) => setKeep(e.target.checked)}
                  className="h-5 w-5 accent-[color:var(--color-forest)]"
                />
                Keep this in my workouts
              </label>
            )}

            {error ? (
              <p role="alert" className="mt-3 text-[13.5px] text-[color:var(--color-state-error)]">
                {error}
              </p>
            ) : null}

            <button
              type="button"
              onClick={start}
              disabled={starting}
              className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-amber px-8 text-[16px] font-semibold text-[#23170c] shadow-[0_8px_20px_rgba(120,68,16,.22)] transition-colors hover:bg-amber-deep disabled:opacity-70 sm:w-auto"
            >
              <Play size={18} aria-hidden="true" />
              {starting ? "Getting it ready" : coach ? "Save and play" : "Start"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
