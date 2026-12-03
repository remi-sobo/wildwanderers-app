"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Leaf, Pause, Play, Repeat2, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import {
  buildCues,
  buildTimeline,
  clockAt,
  cuesBetween,
  formatClock,
  skipTarget,
  wholeMinutes,
  type CueKind,
  type Segment,
} from "@/lib/circuits/timeline";
import { logCircuitCompletion } from "@/lib/circuits/actions";
import type { PlayableCircuit, PlayableClip, PlayableMove } from "@/lib/data/circuits";

// The in-app workout player: the approved Grizzly video's screen, run live
// from a circuit instead of a rendered file.
//
// Time comes from performance.now() deltas, never from counting ticks, so the
// clock cannot drift over a long workout and a pause loses nothing. The
// timeline module decides what is on screen for any elapsed time; this
// component only measures time, draws, and plays the sounds.

const LABEL: Record<Segment["kind"], string> = {
  ready: "Get ready",
  work: "Work",
  rest: "Rest",
  round_rest: "Round rest",
};

// The Grizzly's tones.
const TONES: Record<CueKind, { hz: number; ms: number }[]> = {
  tick: [{ hz: 1000, ms: 130 }],
  go: [{ hz: 1500, ms: 550 }],
  stop: [{ hz: 740, ms: 550 }],
  switch: [
    { hz: 1000, ms: 110 },
    { hz: 1000, ms: 110 },
  ],
};

// "opening" and "closing" are the org's own intro and outro to camera, played
// with sound around an outdoor workout. The clock never runs during them.
type Phase = "intro" | "opening" | "running" | "closing" | "done";

export type OutdoorClips = { introUrl: string | null; outroUrl: string | null };

const OUTSIDE_KEY = "ww.player.outside";

type WakeLockSentinelLike = { release: () => Promise<void> };

function shown(move: PlayableMove, useSubstitution: boolean): PlayableClip {
  return useSubstitution && move.substitution ? move.substitution : move;
}

export function WorkoutPlayer({
  circuit,
  backHref,
  canLog,
  outdoor,
  startOutside = false,
}: {
  circuit: PlayableCircuit;
  backHref: string;
  // True for a client: finishing leaves a check-in in their history.
  canLog: boolean;
  // The org's outdoor intro and outro, when it has uploaded them.
  outdoor?: OutdoorClips;
  // True when the workout was built for outside, which turns the switch on.
  startOutside?: boolean;
}) {
  const [useSub, setUseSub] = useState(false);
  const timeline = useMemo(
    () =>
      buildTimeline(
        circuit.format,
        circuit.moves.map((m) => ({ round: m.round, position: m.position, movementId: m.movementId })),
      ),
    [circuit],
  );
  // timeline.moves is sorted by round then position, the same order the data
  // layer returns, but match by slot so the two can never disagree.
  const moveAt = useCallback(
    (index: number): PlayableMove | undefined => {
      const slot = timeline.moves[index];
      return slot ? circuit.moves.find((m) => m.round === slot.round && m.position === slot.position) : undefined;
    },
    [timeline, circuit],
  );
  const cues = useMemo(() => {
    const switches = new Set<number>();
    timeline.segments.forEach((s, i) => {
      const m = moveAt(s.moveIndex);
      if (s.kind === "work" && m && shown(m, useSub).sides === "left_right") switches.add(i);
    });
    return buildCues(timeline, switches);
  }, [timeline, moveAt, useSub]);

  const [phase, setPhase] = useState<Phase>("intro");
  const hasOutdoorClips = !!(outdoor?.introUrl || outdoor?.outroUrl);
  const [outside, setOutside] = useState(false);
  // The intro or outro could not start with sound on its own: ask for a tap.
  const [needsTap, setNeedsTap] = useState(false);
  const bookendRef = useRef<HTMLVideoElement>(null);
  const outsideRef = useRef(false);

  // Remember the last answer on this device.
  useEffect(() => {
    if (!hasOutdoorClips) return;
    try {
      const saved = startOutside || window.localStorage.getItem(OUTSIDE_KEY) === "1";
      outsideRef.current = saved;
      setOutside(saved);
    } catch {
      // Private mode: nothing remembered, so only a workout built for outside turns it on.
      outsideRef.current = startOutside;
      setOutside(startOutside);
    }
  }, [hasOutdoorClips, startOutside]);
  const chooseOutside = useCallback((value: boolean) => {
    outsideRef.current = value;
    setOutside(value);
    try {
      window.localStorage.setItem(OUTSIDE_KEY, value ? "1" : "0");
    } catch {
      // Not saved; it still applies to this workout.
    }
  }, []);

  const playBookend = useCallback((url: string) => {
    const v = bookendRef.current;
    if (!v) return;
    setNeedsTap(false);
    v.src = url;
    v.muted = false;
    v.currentTime = 0;
    v.play().catch(() => setNeedsTap(true));
  }, []);
  const stopBookend = useCallback(() => {
    const v = bookendRef.current;
    if (!v) return;
    v.pause();
    v.removeAttribute("src");
    v.load();
    setNeedsTap(false);
  }, []);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [logged, setLogged] = useState(false);

  // The clock: time banked before the current run, plus the run in progress.
  const bankedRef = useRef(0);
  const runStartRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);
  const mutedRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<WakeLockSentinelLike | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const loggedRef = useRef(false);

  const now = useCallback(
    () => bankedRef.current + (runStartRef.current === null ? 0 : performance.now() - runStartRef.current),
    [],
  );

  const beep = useCallback((kind: CueKind) => {
    const ctx = audioRef.current;
    if (!ctx || mutedRef.current) return;
    let at = ctx.currentTime;
    for (const tone of TONES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const len = tone.ms / 1000;
      osc.type = "sine";
      osc.frequency.value = tone.hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.5, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + len + 0.02);
      at += len + 0.07;
    }
  }, []);

  const holdScreen = useCallback(async () => {
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> } })
        .wakeLock;
      if (!wl || wakeRef.current) return;
      const lock = await wl.request("screen");
      // Paused or finished while the request was in flight: let it go.
      if (runStartRef.current === null || wakeRef.current) lock.release().catch(() => {});
      else wakeRef.current = lock;
    } catch {
      // Not supported or refused: the workout still runs.
    }
  }, []);
  const releaseScreen = useCallback(() => {
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  }, []);

  const finish = useCallback(() => {
    bankedRef.current = timeline.totalMs;
    runStartRef.current = null;
    setElapsed(timeline.totalMs);
    releaseScreen();
    if (canLog && !loggedRef.current) {
      loggedRef.current = true;
      logCircuitCompletion(circuit.id)
        .then((r) => setLogged(r.logged))
        .catch(() => {});
    }
    // The workout is done and logged either way; the outro is a send-off.
    if (outsideRef.current && outdoor?.outroUrl) {
      setPhase("closing");
      playBookend(outdoor.outroUrl);
    } else {
      setPhase("done");
    }
  }, [timeline, canLog, circuit.id, releaseScreen, outdoor, playBookend]);

  const endClosing = useCallback(() => {
    stopBookend();
    setPhase("done");
  }, [stopBookend]);

  // The frame loop. Only runs while the workout is running and not paused.
  useEffect(() => {
    if (phase !== "running" || paused) return;
    let frame = 0;
    const tick = () => {
      const e = now();
      for (const cue of cuesBetween(cues, lastTickRef.current, e)) beep(cue.kind);
      lastTickRef.current = e;
      if (e >= timeline.totalMs) {
        finish();
        return;
      }
      setElapsed(e);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, paused, now, cues, beep, timeline, finish]);

  // Coming back to the tab: take the screen lock again and resync the clock
  // display. Cues missed while hidden are dropped, not played late.
  useEffect(() => {
    if (phase !== "running") return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      wakeRef.current = null;
      if (!paused) holdScreen();
      lastTickRef.current = now();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [phase, paused, holdScreen, now]);

  useEffect(
    () => () => {
      releaseScreen();
      audioRef.current?.close().catch(() => {});
    },
    [releaseScreen],
  );

  const start = useCallback(() => {
    // Sound and the screen lock both need this tap to be allowed.
    try {
      const Ctx =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx && !audioRef.current) audioRef.current = new Ctx();
      audioRef.current?.resume().catch(() => {});
    } catch {
      // No sound on this device: the workout still runs.
    }
    loggedRef.current = false;
    setLogged(false);
    bankedRef.current = 0;
    lastTickRef.current = -1;
    runStartRef.current = null;
    setElapsed(0);
    setPaused(false);
    if (outsideRef.current && outdoor?.introUrl) {
      // Played from inside this tap, which is what lets it start with sound.
      setPhase("opening");
      playBookend(outdoor.introUrl);
      return;
    }
    // No intro to play, but an outro is coming: touch the video element now,
    // inside the tap, so it is allowed to play with sound later.
    if (outsideRef.current && outdoor?.outroUrl && bookendRef.current) {
      const v = bookendRef.current;
      v.src = outdoor.outroUrl;
      v.muted = true;
      v.play()
        .then(() => v.pause())
        .catch(() => {});
    }
    runStartRef.current = performance.now();
    holdScreen();
    setPhase("running");
  }, [holdScreen, outdoor, playBookend]);

  // The intro ended or was skipped: now the clock starts, from zero.
  const beginAfterOpening = useCallback(() => {
    const v = bookendRef.current;
    if (v) v.pause();
    setNeedsTap(false);
    bankedRef.current = 0;
    lastTickRef.current = -1;
    runStartRef.current = performance.now();
    holdScreen();
    setPhase("running");
  }, [holdScreen]);

  const pause = useCallback(() => {
    if (runStartRef.current === null) return;
    bankedRef.current = now();
    runStartRef.current = null;
    setElapsed(bankedRef.current);
    setPaused(true);
    releaseScreen();
  }, [now, releaseScreen]);

  const resume = useCallback(() => {
    if (runStartRef.current !== null) return;
    audioRef.current?.resume().catch(() => {});
    lastTickRef.current = bankedRef.current;
    runStartRef.current = performance.now();
    setPaused(false);
    holdScreen();
  }, [holdScreen]);

  const skip = useCallback(
    (dir: -1 | 1) => {
      const target = skipTarget(timeline, now(), dir);
      if (target >= timeline.totalMs) {
        finish();
        return;
      }
      bankedRef.current = target;
      // One millisecond back, so a "go" sitting exactly on the landing point plays.
      lastTickRef.current = target - 1;
      if (runStartRef.current !== null) runStartRef.current = performance.now();
      setElapsed(target);
    },
    [timeline, now, finish],
  );

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      mutedRef.current = !m;
      return !m;
    });
  }, []);

  useEffect(() => {
    if (phase !== "running") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        if (paused) resume();
        else pause();
      } else if (e.key === "ArrowRight") skip(1);
      else if (e.key === "ArrowLeft") skip(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, paused, pause, resume, skip]);

  const state = clockAt(timeline, elapsed);

  // The clip follows the pause button, including a clip that just changed.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.pause();
    else v.play().catch(() => {});
  }, [paused, state.index, useSub]);
  const seg = state.segment;
  const hasSubstitutions = circuit.moves.some((m) => m.substitution);
  const minutes = wholeMinutes(timeline.totalMs);

  // One video element for the intro and the outro, kept mounted through every
  // phase so the tap on Start covers both.
  const bookendOn = phase === "opening" || phase === "closing";
  const bookend = (
    <div
      className={
        bookendOn ? "fixed inset-0 z-[80] flex items-center justify-center bg-forest-deep" : "pointer-events-none fixed h-px w-px opacity-0"
      }
      aria-hidden={!bookendOn}
    >
      <video
        ref={bookendRef}
        playsInline
        preload="auto"
        onEnded={phase === "opening" ? beginAfterOpening : phase === "closing" ? endClosing : undefined}
        onError={phase === "opening" ? beginAfterOpening : phase === "closing" ? endClosing : undefined}
        className={bookendOn ? "h-full w-full object-contain" : "h-px w-px"}
      />
      {bookendOn ? (
        <div className="absolute inset-x-0 bottom-[max(5vw,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-center gap-4 px-6">
          {needsTap ? (
            <button
              type="button"
              onClick={() => {
                setNeedsTap(false);
                bookendRef.current?.play().catch(() => setNeedsTap(true));
              }}
              className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-amber px-8 text-[16px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
            >
              <Play size={18} aria-hidden="true" />
              {phase === "opening" ? "Play the welcome" : "Play the send-off"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={phase === "opening" ? beginAfterOpening : endClosing}
            className="inline-flex min-h-[44px] items-center rounded-full bg-bone/15 px-6 text-[14px] font-semibold text-bone backdrop-blur transition-colors hover:bg-bone/25"
          >
            {phase === "opening" ? "Skip to the workout" : "Skip"}
          </button>
        </div>
      ) : null}
    </div>
  );

  // ── Before the workout ─────────────────────────────────────
  if (phase === "intro" || phase === "opening" || !seg) {
    const empty = timeline.workBlocks === 0;
    return (
      <>
      {bookend}
      <div className="fixed inset-0 z-[70] overflow-y-auto bg-forest-deep text-bone">
        <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center gap-6 px-6 py-10">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-amber">Timed workout</p>
            <h1 className="mt-2 font-[family-name:var(--font-display)] text-[40px] leading-[1.05]">{circuit.name}</h1>
            {!empty ? (
              <p className="mt-3 text-[15px] text-bone/80">
                {minutes} min, {timeline.rounds.length} {timeline.rounds.length === 1 ? "round" : "rounds"},{" "}
                {circuit.format.work_s} seconds on and {circuit.format.rest_s} off.
              </p>
            ) : null}
          </div>

          {empty ? (
            <p className="text-[15px] leading-relaxed text-bone/85">
              This workout has no moves yet. Once its moves are added it will play here.
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
              {timeline.rounds.map((r, i) => (
                <li key={r} className="rounded-2xl bg-bone/8 px-5 py-4">
                  <p className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-amber">Round {i + 1}</p>
                  <p className="mt-1 text-[15.5px] leading-snug">
                    {circuit.moves
                      .filter((m) => m.round === r)
                      .map((m) => shown(m, useSub).name)
                      .join(", ")}
                  </p>
                </li>
              ))}
            </ol>
          )}

          {!empty && hasSubstitutions ? (
            <label className="flex items-center gap-3 text-[14px] text-bone/90">
              <input
                type="checkbox"
                checked={useSub}
                onChange={(e) => setUseSub(e.target.checked)}
                className="h-5 w-5 accent-[color:var(--color-amber)]"
              />
              Use the no-equipment versions
            </label>
          ) : null}

          {!empty && hasOutdoorClips ? (
            <label className="flex items-center gap-3 text-[14px] text-bone/90">
              <input
                type="checkbox"
                checked={outside}
                onChange={(e) => chooseOutside(e.target.checked)}
                className="h-5 w-5 accent-[color:var(--color-amber)]"
              />
              I am training outside today
            </label>
          ) : null}

          <div className="flex flex-wrap items-center gap-5">
            {!empty ? (
              <button
                type="button"
                onClick={start}
                className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-amber px-8 text-[16px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
              >
                <Play size={18} aria-hidden="true" />
                Start
              </button>
            ) : null}
            <Link href={backHref} className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-bone/85 underline-offset-4 hover:underline">
              Back
            </Link>
          </div>
          {!empty ? (
            <p className="text-[12.5px] leading-relaxed text-bone/60">
              Turn your phone sideways for the full view. The screen stays awake while the workout runs.
            </p>
          ) : null}
        </div>
      </div>      </>
    );
  }

  // ── After the workout ──────────────────────────────────────
  if (phase === "done" || phase === "closing") {
    return (
      <>
      {bookend}
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-forest-deep px-6 text-center text-bone">
        <div className="flex max-w-xl flex-col items-center gap-4">
          <Leaf size={28} className="text-amber" aria-hidden="true" />
          <h1 className="font-[family-name:var(--font-display)] text-[44px] leading-[1.05]">That is the workout.</h1>
          <p className="font-[family-name:var(--font-display)] text-[20px] italic text-amber">
            {circuit.name}, {minutes} min.
          </p>
          {logged ? <p className="text-[14px] text-bone/75">Saved to your history.</p> : null}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-5">
            <Link
              href={backHref}
              className="inline-flex min-h-[52px] items-center rounded-full bg-amber px-8 text-[16px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
            >
              Done
            </Link>
            <button
              type="button"
              onClick={() => setPhase("intro")}
              className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-bone/85 underline-offset-4 hover:underline"
            >
              Run it again
            </button>
          </div>
        </div>
      </div>      </>
    );
  }

  // ── The workout ────────────────────────────────────────────
  const move = moveAt(seg.moveIndex);
  const clip = move ? shown(move, useSub) : null;
  const slot = timeline.moves[seg.moveIndex];
  const working = seg.kind === "work";
  const roundNumber = timeline.rounds.indexOf(seg.round) + 1;
  const ringFraction = seg.durationMs > 0 ? state.leftMs / seg.durationMs : 0;
  const CIRC = 2 * Math.PI * 42;

  // The clip after the one on screen, loaded ahead of time.
  let nextClip: PlayableClip | null = null;
  for (let i = state.index + 1; i < timeline.segments.length; i++) {
    const m = moveAt(timeline.segments[i].moveIndex);
    if (m && timeline.segments[i].moveIndex !== seg.moveIndex) {
      nextClip = shown(m, useSub);
      break;
    }
  }

  const switching =
    working && clip?.sides === "left_right" && state.intoMs >= seg.durationMs / 2 && state.intoMs < seg.durationMs / 2 + 3000;

  const nextRound = seg.kind === "round_rest" ? timeline.rounds[roundNumber] : undefined;
  const nextRoundNames =
    nextRound !== undefined
      ? circuit.moves.filter((m) => m.round === nextRound).map((m) => shown(m, useSub).name)
      : [];

  const ctl =
    "flex h-11 w-11 items-center justify-center rounded-full bg-forest-deep/80 text-bone backdrop-blur transition-colors hover:bg-forest-deep";

  return (
    <>
    {bookend}
    <div className="fixed inset-0 z-[70] select-none overflow-hidden bg-[#efe6d6] text-ink">
      {/* The clip: the move being done, or the one coming up. */}
      {clip?.clipUrl ? (
        <video
          key={clip.clipUrl}
          ref={videoRef}
          src={clip.clipUrl}
          poster={clip.posterUrl ?? undefined}
          muted
          loop
          autoPlay
          playsInline
          preload="auto"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : clip?.posterUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={clip.posterUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-sand">
          <p className="px-8 text-center font-[family-name:var(--font-display)] text-[clamp(28px,6vw,64px)] leading-tight text-forest-deep/80">
            {clip?.name}
          </p>
        </div>
      )}
      {nextClip?.clipUrl && nextClip.clipUrl !== clip?.clipUrl ? (
        <video
          key={`pre-${nextClip.clipUrl}`}
          src={nextClip.clipUrl}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          tabIndex={-1}
          className="pointer-events-none absolute h-px w-px opacity-0"
        />
      ) : null}

      {/* Round rest: the forest panel over the next round's first move. */}
      {seg.kind === "round_rest" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-forest-deep/92 px-6 text-center text-bone">
          <p className="font-[family-name:var(--font-display)] text-[clamp(34px,6.5vw,76px)] leading-[1.05]">
            Round {roundNumber} complete
          </p>
          <p className="mt-2 font-[family-name:var(--font-display)] text-[clamp(17px,2.6vw,30px)] italic text-amber">
            Breathe. Grab some water.
          </p>
          {nextRoundNames.length > 0 ? (
            <p className="mt-5 text-[clamp(10.5px,1.4vw,15px)] font-semibold uppercase tracking-[0.16em]">
              Round {roundNumber + 1}
              <span className="mx-2 text-bone/60">·</span>
              <span className="text-amber">{nextRoundNames.join(" · ")}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Timer block, top left. Forest when working, amber when resting. */}
      <div
        className="absolute left-[2.5vw] top-[max(2.5vw,env(safe-area-inset-top))] w-[clamp(92px,15.5vw,170px)] overflow-hidden rounded-[10px] shadow-[0_10px_30px_rgba(30,51,31,.28)]"
        role="timer"
        aria-label={`${LABEL[seg.kind]}, ${state.secondsShown} seconds`}
      >
        <div className={`relative aspect-square ${working ? "bg-forest-deep" : "bg-amber"}`}>
          <svg viewBox="0 0 100 100" className="absolute inset-[9%] h-[82%] w-[82%] -rotate-90">
            <circle cx="50" cy="50" r="42" fill="none" strokeWidth="5" className={working ? "stroke-bone/15" : "stroke-forest-deep/20"} />
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={CIRC}
              strokeDashoffset={CIRC * (1 - ringFraction)}
              className={working ? "stroke-amber" : "stroke-forest-deep"}
            />
          </svg>
          <span
            className={`absolute inset-0 flex items-center justify-center font-[family-name:var(--font-display)] text-[clamp(38px,6.6vw,74px)] leading-none tabular-nums ${
              working ? "text-bone" : "text-forest-deep"
            }`}
          >
            {state.secondsShown}
          </span>
        </div>
        <div className="bg-bone px-1 py-[0.5em] text-center text-[clamp(10px,1.45vw,16px)]">
          <p className="font-bold uppercase tracking-[0.14em] text-forest-deep">{LABEL[seg.kind]}</p>
        </div>
        <div className="border-t border-forest-deep/10 bg-bone px-1 py-[0.45em] text-center text-[clamp(7.5px,0.95vw,11px)] font-semibold uppercase tracking-[0.14em] text-bark">
          {seg.kind === "round_rest" ? `Round ${roundNumber} complete` : `Round ${roundNumber} · Set ${seg.set}`}
        </div>
      </div>

      {/* Work: the move, top right. */}
      {working && clip ? (
        <div className="absolute right-[2.5vw] top-[max(2.5vw,env(safe-area-inset-top))] max-w-[46vw] rounded-[8px] bg-bone/95 px-[1.4em] py-[0.6em] text-right text-[clamp(13px,2vw,24px)] shadow-[0_8px_24px_rgba(30,51,31,.18)]">
          <p className="font-[family-name:var(--font-display)] text-[1.25em] leading-none text-amber">{slot?.number}</p>
          <p className="mt-[0.2em] font-bold uppercase leading-tight tracking-[0.06em] text-forest-deep">{clip.name}</p>
        </div>
      ) : null}

      {/* Rest and get ready: up next, with the move named low on the screen. */}
      {(seg.kind === "rest" || seg.kind === "ready") && clip ? (
        <>
          <div className="absolute left-1/2 top-[max(3vw,env(safe-area-inset-top))] -translate-x-1/2 rounded-[8px] bg-forest-deep px-[1.3em] py-[0.45em] text-[clamp(13px,2.1vw,26px)] font-bold uppercase tracking-[0.16em] text-bone">
            Up next
          </div>
          <div className="absolute bottom-[clamp(86px,15vh,150px)] left-1/2 flex max-w-[86vw] -translate-x-1/2 items-stretch overflow-hidden rounded-[8px] text-[clamp(14px,2.2vw,26px)] shadow-[0_8px_24px_rgba(30,51,31,.2)]">
            <span className="flex items-center bg-forest-deep px-[0.7em] font-[family-name:var(--font-display)] text-[1.2em] text-amber">
              {slot?.number}
            </span>
            <span className="bg-bone/95 px-[0.9em] py-[0.45em] font-bold uppercase tracking-[0.06em] text-forest-deep">
              {clip.name}
            </span>
          </div>
        </>
      ) : null}

      {switching ? (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[10px] bg-amber px-[1.2em] py-[0.5em] text-[clamp(18px,3.4vw,40px)] font-bold uppercase tracking-[0.12em] text-forest-deep shadow-[0_10px_30px_rgba(30,51,31,.3)]">
          Switch sides
        </div>
      ) : null}

      {/* Paused. */}
      {paused ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-forest-deep/88 px-6 text-center text-bone">
          <p className="font-[family-name:var(--font-display)] text-[clamp(30px,5vw,56px)] leading-none">Paused</p>
          <p className="text-[14px] text-bone/75">{formatClock(state.totalLeftMs)} left. Pick up where you stopped.</p>
          <div className="flex flex-wrap items-center justify-center gap-5">
            <button
              type="button"
              onClick={resume}
              className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-amber px-8 text-[16px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
            >
              <Play size={18} aria-hidden="true" />
              Resume
            </button>
            <Link href={backHref} className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-bone/85 underline-offset-4 hover:underline">
              End workout
            </Link>
          </div>
        </div>
      ) : null}

      {/* Controls and the progress bar, along the bottom. */}
      <div className="absolute inset-x-[2.5vw] bottom-[max(2vw,env(safe-area-inset-bottom))] flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button type="button" onClick={pause} aria-label="Pause, with the choice to end" className={ctl}>
              <X size={18} aria-hidden="true" />
            </button>
            <button type="button" onClick={toggleMute} aria-label={muted ? "Turn beeps on" : "Turn beeps off"} aria-pressed={muted} className={ctl}>
              {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </button>
            {hasSubstitutions ? (
              <button
                type="button"
                onClick={() => setUseSub((v) => !v)}
                aria-label="Use the no-equipment versions"
                aria-pressed={useSub}
                className={`${ctl} ${useSub ? "!bg-amber !text-forest-deep" : ""}`}
              >
                <Repeat2 size={18} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-forest-deep/80 px-3 py-2 text-[12.5px] font-semibold tabular-nums text-bone backdrop-blur">
              {formatClock(state.totalLeftMs)} left
            </span>
            <button type="button" onClick={() => skip(-1)} aria-label="Back one interval" className={ctl}>
              <SkipBack size={18} aria-hidden="true" />
            </button>
            <button type="button" onClick={paused ? resume : pause} aria-label={paused ? "Resume" : "Pause"} className={ctl}>
              {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
            </button>
            <button type="button" onClick={() => skip(1)} aria-label="Forward one interval" className={ctl}>
              <SkipForward size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          className="flex items-center gap-[3px] rounded-[7px] bg-bone/92 p-[5px] shadow-[0_6px_18px_rgba(30,51,31,.16)]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={timeline.workBlocks}
          aria-valuenow={seg.block}
          aria-label="Intervals done"
        >
          {Array.from({ length: timeline.workBlocks }, (_, i) => (
            <span key={i} className="contents">
              {timeline.roundStarts.includes(i) ? (
                <span className="flex h-[clamp(10px,1.6vw,16px)] w-[clamp(12px,1.8vw,18px)] shrink-0 items-center justify-center rounded-[3px] border border-forest-deep/25 bg-bone">
                  <Leaf className="h-[70%] w-[70%] text-amber" aria-hidden="true" />
                </span>
              ) : null}
              <span
                className={`h-[clamp(8px,1.3vw,13px)] min-w-0 flex-1 rounded-[2px] ${
                  i < seg.block ? "bg-forest-deep" : i === seg.block && working ? "bg-amber" : "bg-sand"
                }`}
              />
            </span>
          ))}
        </div>
      </div>
    </div>
    </>
  );
}
