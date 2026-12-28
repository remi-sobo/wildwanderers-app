"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Leaf, Music, Pause, Play, Repeat2, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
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
import { EQUIPMENT_LABEL, isEquipment } from "@/lib/exercises/library";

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
// Music sits well under the beeps, lower still under the coach's voice.
const MUSIC_KEY = "ww.player.music";
const MUSIC_LEVEL = 0.35;
const MUSIC_UNDER_VOICE = 0.12;

// The overlay is drawn in units of a 1920th of the screen (see the running
// view). The floor keeps it readable on a phone held upright.
const STAGE = { "--u": "max(min(100vw / 1920, 100vh / 1080), 0.34px)" } as React.CSSProperties;
const u = (n: number) => `calc(${n} * var(--u))`;
// The ring's circumference in the overlay's own 256 unit drawing.
const RING = 2 * Math.PI * 116;

type Phase = "intro" | "opening" | "running" | "closing" | "done";

export type OutdoorClips = { introUrl: string | null; outroUrl: string | null };


type WakeLockSentinelLike = { release: () => Promise<void> };

function shown(move: PlayableMove, useSubstitution: boolean): PlayableClip {
  return useSubstitution && move.substitution ? move.substitution : move;
}

type PlayerProps = {
  circuit: PlayableCircuit;
  backHref: string;
  // True for a client: finishing leaves a check-in in their history.
  canLog: boolean;
  // The org's outdoor intro and outro, when it has uploaded them.
  outdoor?: OutdoorClips;
  // True when the workout was built for outside, which turns the switch on.
  startOutside?: boolean;
  // Signed links to the org's music tracks, played in turn under the workout.
  music?: string[];
};

const noSubscribe = () => () => {};

// The player takes the whole screen, so it is drawn at the top of the page,
// outside the app shell. Inside the shell its layers sat under the side rail
// and the phone's bottom bar, which hid the left of the stage and the bar.
// The org's colour overrides live on the shell, so they are passed back in.
export function WorkoutPlayer({ theme, ...props }: PlayerProps & { theme?: React.CSSProperties }) {
  const onClient = useSyncExternalStore(noSubscribe, () => true, () => false);
  if (!onClient) return null;
  return createPortal(
    <div className="contents" style={theme}>
      <PlayerScreens {...props} />
    </div>,
    document.body,
  );
}

function PlayerScreens({
  circuit,
  backHref,
  canLog,
  outdoor,
  startOutside = false,
  music = [],
}: PlayerProps) {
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

  // Outside is a choice for this workout only: on when it was built for
  // outside, otherwise off until ticked. It is not carried to the next one.
  useEffect(() => {
    outsideRef.current = hasOutdoorClips && startOutside;
    setOutside(hasOutdoorClips && startOutside);
  }, [hasOutdoorClips, startOutside]);
  const chooseOutside = useCallback((value: boolean) => {
    outsideRef.current = value;
    setOutside(value);
  }, []);

  // A play() the phone refused needs a tap. One that was merely interrupted
  // (the X paused it mid-load) does not.
  const tapIfBlocked = useCallback((e: unknown) => {
    if ((e as { name?: string } | null)?.name === "NotAllowedError") setNeedsTap(true);
  }, []);

  const playBookend = useCallback((url: string) => {
    const v = bookendRef.current;
    if (!v) return;
    setNeedsTap(false);
    v.src = url;
    v.muted = false;
    v.currentTime = 0;
    v.play().catch(tapIfBlocked);
  }, [tapIfBlocked]);
  const stopBookend = useCallback(() => {
    const v = bookendRef.current;
    if (!v) return;
    v.pause();
    v.removeAttribute("src");
    v.load();
    setNeedsTap(false);
  }, []);
  // ── Music ──────────────────────────────────────────────────
  // The org's tracks, played in turn under the workout. One <audio> element,
  // started by the Start tap (phones only allow sound that a tap began) and
  // routed through a gain node, because phones ignore an element's own
  // volume. It has its own switch, separate from the beeps.
  const hasMusic = music.length > 0;
  const [musicOn, setMusicOn] = useState(true);
  const musicOnRef = useRef(true);
  const musicRef = useRef<HTMLAudioElement>(null);
  const musicGainRef = useRef<GainNode | null>(null);
  const musicIndexRef = useRef(0);
  const musicLevelRef = useRef(MUSIC_LEVEL);
  // Tracks that failed in a row. Once every track has failed (an expired
  // link, a missing file) the music stops trying instead of looping.
  const musicErrorsRef = useRef(0);
  const musicBlockedRef = useRef(false);

  // Remember the last choice on this device.
  useEffect(() => {
    try {
      const on = window.localStorage.getItem(MUSIC_KEY) !== "0";
      musicOnRef.current = on;
      setMusicOn(on);
    } catch {
      // Private mode: music starts on.
    }
  }, []);

  const setMusicLevel = useCallback((level: number, seconds: number) => {
    musicLevelRef.current = level;
    const ctx = audioRef.current;
    const gain = musicGainRef.current;
    if (ctx && gain) {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(level, t + Math.max(0.05, seconds));
    } else if (musicRef.current) {
      musicRef.current.volume = level;
    }
  }, []);

  const playMusic = useCallback(() => {
    const el = musicRef.current;
    if (!el || !musicOnRef.current || music.length === 0 || musicBlockedRef.current) return;
    if (!el.src) el.src = music[musicIndexRef.current % music.length];
    el.play().catch(() => {});
  }, [music]);
  const pauseMusic = useCallback(() => {
    musicRef.current?.pause();
  }, []);

  // Called from inside the Start tap. Wires the element to the gain node once,
  // picks a track to open with, and starts it at the given level.
  const startMusic = useCallback(
    (level: number) => {
      const el = musicRef.current;
      const ctx = audioRef.current;
      if (!el || music.length === 0) return;
      if (ctx && !musicGainRef.current) {
        try {
          const gain = ctx.createGain();
          // Set before anything plays, so it never opens at full volume.
          gain.gain.value = level;
          ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination);
          musicGainRef.current = gain;
        } catch {
          // Already wired, or not supported: the element's own volume is used.
        }
      }
      if (!musicGainRef.current) {
        // No gain node. Some phones also ignore an element's own volume, and
        // music at full volume over the beeps and the coach is worse than none.
        el.volume = 0.5;
        if (el.volume !== 0.5) {
          musicBlockedRef.current = true;
          return;
        }
      }
      musicErrorsRef.current = 0;
      musicIndexRef.current = Math.floor(Math.random() * music.length);
      el.src = music[musicIndexRef.current];
      setMusicLevel(level, 0.05);
      playMusic();
    },
    [music, setMusicLevel, playMusic],
  );

  const nextTrack = useCallback(() => {
    const el = musicRef.current;
    if (!el || music.length === 0) return;
    musicIndexRef.current = (musicIndexRef.current + 1) % music.length;
    el.src = music[musicIndexRef.current];
    if (musicOnRef.current) el.play().catch(() => {});
  }, [music]);

  const onMusicError = useCallback(() => {
    musicErrorsRef.current += 1;
    if (musicErrorsRef.current >= music.length) {
      musicBlockedRef.current = true;
      return;
    }
    nextTrack();
  }, [music.length, nextTrack]);
  const onMusicPlaying = useCallback(() => {
    musicErrorsRef.current = 0;
  }, []);

  // Let the music go quietly, then stop it.
  const fadeOutMusic = useCallback(
    (seconds: number) => {
      setMusicLevel(0, seconds);
      window.setTimeout(() => {
        if (musicLevelRef.current === 0) pauseMusic();
      }, seconds * 1000 + 100);
    },
    [setMusicLevel, pauseMusic],
  );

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
      fadeOutMusic(5);
      setPhase("closing");
      playBookend(outdoor.outroUrl);
    } else {
      fadeOutMusic(2);
      setPhase("done");
    }
  }, [timeline, canLog, circuit.id, releaseScreen, outdoor, playBookend, fadeOutMusic]);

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
      musicRef.current?.pause();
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
      startMusic(MUSIC_UNDER_VOICE);
      setPhase("opening");
      playBookend(outdoor.introUrl);
      return;
    }
    startMusic(MUSIC_LEVEL);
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
  }, [holdScreen, outdoor, playBookend, startMusic]);

  // The intro ended or was skipped: now the clock starts, from zero.
  const beginAfterOpening = useCallback(() => {
    const v = bookendRef.current;
    if (v) v.pause();
    setNeedsTap(false);
    bankedRef.current = 0;
    lastTickRef.current = -1;
    runStartRef.current = performance.now();
    holdScreen();
    setMusicLevel(MUSIC_LEVEL, 1.5);
    playMusic();
    setPhase("running");
  }, [holdScreen, setMusicLevel, playMusic]);

  const pause = useCallback(() => {
    if (runStartRef.current === null) return;
    bankedRef.current = now();
    runStartRef.current = null;
    setElapsed(bankedRef.current);
    setPaused(true);
    pauseMusic();
    releaseScreen();
  }, [now, releaseScreen, pauseMusic]);

  const resume = useCallback(() => {
    if (runStartRef.current !== null) return;
    audioRef.current?.resume().catch(() => {});
    lastTickRef.current = bankedRef.current;
    runStartRef.current = performance.now();
    setPaused(false);
    playMusic();
    holdScreen();
  }, [holdScreen, playMusic]);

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

  const toggleMusic = useCallback(() => {
    const on = !musicOnRef.current;
    musicOnRef.current = on;
    setMusicOn(on);
    try {
      window.localStorage.setItem(MUSIC_KEY, on ? "1" : "0");
    } catch {
      // Not remembered; it still applies now.
    }
    // Only sound while something is actually playing on screen.
    const live = runStartRef.current !== null || (bookendRef.current ? !bookendRef.current.paused : false);
    if (on && live) playMusic();
    else if (!on) pauseMusic();
  }, [playMusic, pauseMusic]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      mutedRef.current = !m;
      return !m;
    });
  }, []);

  // ── The X ──────────────────────────────────────────────────
  // Always on screen once a workout has started, the welcome and send-off
  // included. It stops everything where it is and asks. "Keep going" picks up
  // exactly there; "End" leaves, and an unfinished workout logs nothing.
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  // What the X interrupted, so "Keep going" restarts only that.
  const heldRef = useRef({ clock: false, bookend: false, music: false });
  const askingRef = useRef(false);

  const askToEnd = useCallback(() => {
    // Already asking: a second press must not forget what was interrupted.
    if (askingRef.current) return;
    askingRef.current = true;
    const v = bookendRef.current;
    const m = musicRef.current;
    const bookendPlaying = !!v && !!v.getAttribute("src") && !v.paused;
    heldRef.current = {
      clock: runStartRef.current !== null,
      bookend: bookendPlaying,
      music: !!m && !m.paused && musicLevelRef.current > 0,
    };
    if (heldRef.current.clock) pause();
    if (bookendPlaying) v!.pause();
    pauseMusic();
    setAsking(true);
  }, [pause, pauseMusic]);

  const keepGoing = useCallback(() => {
    if (!askingRef.current) return;
    askingRef.current = false;
    setAsking(false);
    const held = heldRef.current;
    heldRef.current = { clock: false, bookend: false, music: false };
    // resume() restarts the music itself; otherwise restart it only if it was
    // playing, and never a track that has already faded to silence.
    if (held.clock) resume();
    else if (held.music && musicLevelRef.current > 0) playMusic();
    if (held.bookend) bookendRef.current?.play().catch(tapIfBlocked);
  }, [resume, playMusic, tapIfBlocked]);

  const endWorkout = useCallback(() => {
    pauseMusic();
    stopBookend();
    releaseScreen();
    router.push(backHref);
  }, [pauseMusic, stopBookend, releaseScreen, router, backHref]);

  useEffect(() => {
    if (phase !== "running" && phase !== "opening" && phase !== "closing") return;
    const onKey = (e: KeyboardEvent) => {
      // While the dialog is up the workout takes no keys; Escape answers it.
      if (askingRef.current) {
        if (e.key === "Escape") keepGoing();
        return;
      }
      if (e.key === "Escape") {
        askToEnd();
        return;
      }
      // The rest are for the workout itself, not the welcome or send-off.
      if (phase !== "running") return;
      if (e.key === " ") {
        e.preventDefault();
        if (paused) resume();
        else pause();
      } else if (e.key === "ArrowRight") skip(1);
      else if (e.key === "ArrowLeft") skip(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, paused, pause, resume, skip, askToEnd, keepGoing]);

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
  const live = phase === "opening" || phase === "running" || phase === "closing";
  const bookend = (
    <>
    {live ? (
      <button
        type="button"
        onClick={askToEnd}
        aria-label="Close"
        className="fixed z-[90] flex h-11 w-11 items-center justify-center rounded-full bg-forest-deep/85 text-bone shadow-[0_4px_14px_rgba(0,0,0,.25)] backdrop-blur transition-colors hover:bg-forest-deep"
        style={
          phase === "running"
            ? // Beside the timer block, which holds the corner itself.
              { ...STAGE, left: `calc(max(${u(48)}, env(safe-area-inset-left)) + ${u(300)} + 10px)`, top: `max(${u(48)}, env(safe-area-inset-top))` }
            : { left: "max(14px, env(safe-area-inset-left))", top: "max(14px, env(safe-area-inset-top))" }
        }
      >
        <X size={20} aria-hidden="true" />
      </button>
    ) : null}
    {asking ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-workout-title"
        className="fixed inset-0 z-[95] flex items-center justify-center bg-forest-deep/92 px-6 text-center text-bone"
      >
        <div className="flex max-w-md flex-col items-center gap-5">
          <p id="end-workout-title" className="font-[family-name:var(--font-display)] text-[clamp(30px,5vw,52px)] leading-none">
            End workout?
          </p>
          <p className="text-[14px] text-bone/75">Everything is paused. Keep going and you pick up right where you stopped.</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={keepGoing}
              autoFocus
              className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-amber px-8 text-[16px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
            >
              <Play size={18} aria-hidden="true" />
              Keep going
            </button>
            <button
              type="button"
              onClick={endWorkout}
              className="inline-flex min-h-[52px] items-center rounded-full border border-bone/40 px-8 text-[16px] font-semibold text-bone transition-colors hover:bg-bone/10"
            >
              End
            </button>
          </div>
        </div>
      </div>
    ) : null}
    {hasMusic ? (
      // eslint-disable-next-line jsx-a11y/media-has-caption
      <audio ref={musicRef} crossOrigin="anonymous" preload="auto" onEnded={nextTrack} onError={onMusicError} onPlaying={onMusicPlaying} className="hidden" />
    ) : null}
    <div
      className={
        bookendOn ? "fixed inset-0 z-[80] flex items-center justify-center bg-forest-deep" : "pointer-events-none fixed h-px w-px opacity-0"
      }
      aria-hidden={!bookendOn}
      inert={asking}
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
                bookendRef.current?.play().catch(tapIfBlocked);
                if (musicLevelRef.current > 0) playMusic();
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
    </>
  );

  // ── Before the workout ─────────────────────────────────────
  if (phase === "intro" || phase === "opening" || !seg) {
    const empty = timeline.workBlocks === 0;
    // What to have on hand, from the moves as they will be shown.
    const gear = [
      ...new Set(
        circuit.moves
          .map((m) => (shown(m, useSub).equipment ?? "").toLowerCase())
          .filter((e) => isEquipment(e) && e !== "none"),
      ),
    ].map((e) => (isEquipment(e) ? EQUIPMENT_LABEL[e].toLowerCase() : e));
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
            {!empty ? (
              <p className="mt-1 text-[15px] text-bone/80">
                {gear.length === 0 ? "No equipment needed." : `You will need: ${gear.join(", ")}.`}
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

          {!empty && hasMusic ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[14px] text-bone/90">Music</span>
              <div className="inline-flex rounded-full bg-bone/10 p-1" role="group" aria-label="Music">
                {[true, false].map((want) => (
                  <button
                    key={String(want)}
                    type="button"
                    aria-pressed={musicOn === want}
                    onClick={() => {
                      if (musicOn !== want) toggleMusic();
                    }}
                    className={`min-h-[40px] rounded-full px-5 text-[14px] font-semibold transition-colors ${
                      musicOn === want ? "bg-bone text-forest-deep" : "text-bone/80 hover:text-bone"
                    }`}
                  >
                    {want ? "On" : "Off"}
                  </button>
                ))}
              </div>
            </div>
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
  // How far through the current work interval, for the block that fills.
  const blockFraction = working && seg.durationMs > 0 ? Math.min(1, state.intoMs / seg.durationMs) : 0;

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
    <div
      className="fixed inset-0 z-[70] select-none overflow-hidden bg-[#efe6d6] text-ink"
      style={STAGE}
      inert={asking}
    >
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

      {/* Everything below is the approved Grizzly overlay
          (Videos/_app_media/grizzly-overlay.html), ported element for element.
          That file is drawn on a 1920 by 1080 frame; here one unit (--u) is a
          1920th of the screen, so the layout keeps its proportions on any
          screen and never shrinks below a readable size on a phone. */}

      {/* Rest and get ready: a light veil over the next move's clip. */}
      {seg.kind === "rest" || seg.kind === "ready" ? <div className="absolute inset-0 bg-bone/[0.18]" /> : null}

      {/* Round rest: the forest panel over the next round's first move. */}
      {seg.kind === "round_rest" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-forest-deep/90 px-6 text-center">
          <p className="font-[family-name:var(--font-display)] font-semibold leading-[1.05] text-bone" style={{ fontSize: u(120) }}>
            Round {roundNumber} complete
          </p>
          <p className="font-[family-name:var(--font-display)] italic text-amber" style={{ fontSize: u(56), marginTop: u(26) }}>
            Breathe. Grab some water.
          </p>
          {nextRoundNames.length > 0 ? (
            <p className="font-bold uppercase tracking-[0.14em] text-bone/85" style={{ fontSize: u(30), marginTop: u(64) }}>
              Round {roundNumber + 1}
              <span className="mx-[0.6em]">·</span>
              <b className="font-extrabold text-amber">{nextRoundNames.join("  ·  ")}</b>
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Timer block, top left. Forest when working, amber otherwise. */}
      <div
        className="absolute z-[5]"
        style={{ left: `max(${u(48)}, env(safe-area-inset-left))`, top: `max(${u(48)}, env(safe-area-inset-top))`, width: u(300) }}
        role="timer"
        aria-label={`${LABEL[seg.kind]}, ${state.secondsShown} seconds`}
      >
        <div
          className={`relative flex items-center justify-center ${working ? "bg-forest-deep" : "bg-amber"}`}
          style={{ width: u(300), height: u(300), borderRadius: `${u(22)} ${u(22)} 0 0` }}
        >
          <svg viewBox="0 0 256 256" className="absolute" style={{ inset: u(22) }}>
            <circle cx="128" cy="128" r="116" fill="none" strokeWidth="14" stroke={working ? "rgba(246,241,231,.18)" : "rgba(30,51,31,.18)"} />
            <circle
              cx="128"
              cy="128"
              r="116"
              fill="none"
              strokeWidth="14"
              strokeLinecap="round"
              transform="rotate(-90 128 128)"
              strokeDasharray={RING}
              strokeDashoffset={RING * (1 - ringFraction)}
              stroke={working ? "#D98A3A" : "#1E331F"}
            />
          </svg>
          <span
            className={`relative font-[family-name:var(--font-display)] font-semibold leading-none tabular-nums lining-nums ${
              working ? "text-bone" : "text-forest-deep"
            }`}
            style={{ fontSize: u(150), marginTop: u(-8) }}
          >
            {state.secondsShown}
          </span>
        </div>
        <div
          className="whitespace-nowrap bg-bone text-center font-extrabold uppercase tracking-[0.14em] text-forest-deep"
          style={
            LABEL[seg.kind].length > 6
              ? { fontSize: u(32), padding: `${u(20)} 0 ${u(14)}` }
              : { fontSize: u(42), padding: `${u(14)} 0 ${u(10)}` }
          }
        >
          {LABEL[seg.kind]}
        </div>
        <div
          className="whitespace-nowrap border-t-2 border-forest-deep/[0.12] bg-bone text-center font-bold uppercase tracking-[0.12em] text-bark"
          style={{ fontSize: u(24), padding: `${u(12)} 0 ${u(16)}`, borderRadius: `0 0 ${u(22)} ${u(22)}` }}
        >
          {seg.kind === "round_rest" ? `Round ${roundNumber} complete` : `Round ${roundNumber} · Set ${seg.set}`}
        </div>
      </div>

      {/* Work: the move's number and name, top right. */}
      {working && clip ? (
        <div
          className="absolute bg-bone/[0.94] text-right"
          style={{
            right: `max(${u(48)}, env(safe-area-inset-right))`,
            top: `max(${u(48)}, env(safe-area-inset-top))`,
            borderRadius: u(22),
            padding: `${u(26)} ${u(44)} ${u(30)}`,
            minWidth: `min(${u(420)}, calc(100vw - ${u(348)} - 76px - env(safe-area-inset-left) - env(safe-area-inset-right)))`,
            maxWidth: `min(58vw, calc(100vw - ${u(348)} - 76px - env(safe-area-inset-left) - env(safe-area-inset-right)))`,
          }}
        >
          <p className="font-[family-name:var(--font-display)] font-semibold leading-none text-amber" style={{ fontSize: u(76) }}>
            {slot?.number}
          </p>
          <p className="font-extrabold uppercase leading-tight tracking-[0.03em] text-forest-deep" style={{ fontSize: u(50), marginTop: u(8) }}>
            {clip.name}
          </p>
        </div>
      ) : null}

      {/* Rest and get ready: up next, with the move named low on the screen. */}
      {(seg.kind === "rest" || seg.kind === "ready") && clip ? (
        <>
          <div
            className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap bg-forest-deep font-extrabold uppercase tracking-[0.16em] text-bone"
            style={{ top: `max(${u(70)}, env(safe-area-inset-top))`, fontSize: u(56), padding: `${u(22)} ${u(80)} ${u(18)}`, borderRadius: u(18) }}
          >
            Up next
          </div>
          <div
            className="absolute left-1/2 flex max-w-[92vw] -translate-x-1/2 items-stretch overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,.18)]"
            style={{ bottom: `max(${u(150)}, 112px)`, borderRadius: u(18) }}
          >
            <span
              className="flex items-center bg-forest-deep font-[family-name:var(--font-display)] font-semibold text-amber"
              style={{ fontSize: u(76), padding: `${u(12)} ${u(40)}` }}
            >
              {slot?.number}
            </span>
            <span
              className="flex items-center bg-bone font-extrabold uppercase tracking-[0.04em] text-forest-deep"
              style={{ fontSize: u(50), padding: `0 ${u(56)}` }}
            >
              {clip.name}
            </span>
          </div>
        </>
      ) : null}

      {switching ? (
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap bg-amber font-extrabold uppercase tracking-[0.12em] text-forest-deep shadow-[0_10px_30px_rgba(30,51,31,.3)]"
          style={{ fontSize: u(64), padding: `${u(20)} ${u(56)}`, borderRadius: u(18) }}
        >
          Switch sides
        </div>
      ) : null}

      {/* The brand mark, bottom right above the bar. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/mark-forest.png"
        alt=""
        aria-hidden="true"
        className="absolute z-[5] opacity-85 max-sm:hidden"
        style={{ right: `max(${u(56)}, env(safe-area-inset-right))`, bottom: u(124), width: u(96) }}
      />

      {/* Paused. */}
      {paused && !asking ? (
        <div className="absolute inset-0 z-[6] flex flex-col items-center justify-center gap-5 bg-forest-deep/88 px-6 text-center text-bone">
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
          </div>
        </div>
      ) : null}

      {/* Controls, in a row just above the bar. They are the one thing here
          that is not in the video: it had no buttons. */}
      <div
        className="absolute z-[7] flex items-center justify-between gap-2"
        style={{ left: `max(${u(48)}, env(safe-area-inset-left))`, right: `max(${u(48)}, env(safe-area-inset-right))`, bottom: `calc(max(${u(44)}, env(safe-area-inset-bottom)) + ${u(60)} + 8px)` }}
      >
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => skip(-1)} aria-label="Back one interval" className={ctl}>
            <SkipBack size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={paused ? resume : pause} aria-label={paused ? "Resume" : "Pause"} className={ctl}>
            {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
          </button>
          <button type="button" onClick={() => skip(1)} aria-label="Forward one interval" className={ctl}>
            <SkipForward size={18} aria-hidden="true" />
          </button>
          <span className="rounded-full bg-forest-deep/80 px-3 py-2 text-[12.5px] font-semibold tabular-nums text-bone backdrop-blur">
            {formatClock(state.totalLeftMs)} left
          </span>
        </div>
        <div className="flex items-center gap-2 sm:mr-[calc(110*var(--u))]">
          <button type="button" onClick={toggleMute} aria-label={muted ? "Turn beeps on" : "Turn beeps off"} aria-pressed={muted} className={ctl}>
            {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
          </button>
          {hasMusic ? (
            <button
              type="button"
              onClick={toggleMusic}
              aria-label={musicOn ? "Turn music off" : "Turn music on"}
              aria-pressed={musicOn}
              className={`${ctl} ${musicOn ? "" : "!text-bone/45"}`}
            >
              <Music size={18} aria-hidden="true" />
            </button>
          ) : null}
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
      </div>

      {/* The bar: one block per work interval, the current one filling as it
          runs, a leaf marker where each new round begins. */}
      <div
        className="absolute z-[5] flex items-center bg-bone/[0.92]"
        style={{
          left: `max(${u(48)}, env(safe-area-inset-left))`,
          right: `max(${u(48)}, env(safe-area-inset-right))`,
          bottom: `max(${u(44)}, env(safe-area-inset-bottom))`,
          height: u(60),
          borderRadius: u(14),
          gap: u(6),
          padding: `0 ${u(14)}`,
        }}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={timeline.workBlocks}
        aria-valuenow={seg.block}
        aria-label="Intervals done"
      >
        {Array.from({ length: timeline.workBlocks }, (_, i) => {
          const done = i < seg.block;
          const now = i === seg.block && working;
          return (
            <span key={i} className="contents">
              {timeline.roundStarts.includes(i) ? (
                <span
                  className={`flex shrink-0 items-center justify-center border-2 border-forest-deep ${seg.block >= i ? "bg-forest-deep" : ""}`}
                  style={{ width: u(54), height: u(40), borderRadius: u(8) }}
                >
                  <svg viewBox="0 0 24 24" style={{ width: u(24), height: u(24) }} aria-hidden="true">
                    <path d="M12 3c-3 4-6 7-6 11a6 6 0 0012 0c0-4-3-7-6-11z" fill="#D98A3A" />
                  </svg>
                </span>
              ) : null}
              <span
                className="min-w-0 flex-1"
                style={{
                  height: u(34),
                  borderRadius: u(5),
                  background: done
                    ? "#1E331F"
                    : now
                      ? `linear-gradient(90deg, #D98A3A ${(blockFraction * 100).toFixed(1)}%, rgba(30,51,31,.14) ${(blockFraction * 100).toFixed(1)}%)`
                      : "rgba(30,51,31,.14)",
                }}
              />
            </span>
          );
        })}
      </div>
    </div>
    </>
  );
}
