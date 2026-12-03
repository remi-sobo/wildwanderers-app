# Wild Wanderers App: Quick Workout ("Build my workout")
Spec v1 · Dec 2, 2026 · wildwanderers-app repo
Builds on: WW_Library_PhaseA_v2_Prompt (library + timed workouts) and Phase B of WW_Library_Builder_Content_Spec (the Grizzly-style player). Replaces Phase C (AI builder) for client self-serve.

## The idea
A client taps **Where → How long → What to work**, sees their workout, and presses **Start**. The Grizzly player runs it live: Gabe's clips, the countdown, the beeps, round and set, up next.

There is **no AI in this path**, matching the existing self-builder ("There is no AI in this path, on purpose"). Workouts are assembled by rules Gabe approves once, from his library only. This keeps the guardrail that every AI-drafted workout needs Gabe's approval: nothing here is AI-drafted, and the rules themselves are his.

## The flow (client side, Training → Quick workout)
1. **Where are you?** Home · Gym · Outside
   - Where sets the equipment:
     - Home: bodyweight, plus toggles for dumbbells, bands, kettlebell (defaults: bodyweight only)
     - Gym: everything
     - Outside: bodyweight, bands, step or bench
   - The toggles remember the client's last answer.
2. **How long?** 10 · 20 · 30 · 45 minutes
3. **What do you want to work?**
   - Full body · Lower · Upper · Core
   - From the Ground Up: Feet & ankles · Knees & hips · Posterior chain
   - Plus a **No jumping** toggle (on by default for anyone whose profile has an open flag)
4. **Your workout** (preview)
   - the moves by round, each with its poster
   - tap any move to **swap** it (same area and equipment, picker filtered)
   - **Shuffle** for a fresh set
   - total time, and the equipment it uses
5. **Start** → the player. On finish, log a check-in: "Quick workout, Lower, 20 min, done." That's training data only, never body data.
6. **Save to my workouts** (optional): stores it as a `timed_workouts` row `created_for` the client, so they can run it again.

## The rules (constants file, Gabe reviews before launch)
Every format is the Grizzly rhythm: **45s work / 15s rest**, 3 moves per round, each round's circuit run 3 times, and **60s round rest**. The first round gets a 15s get-ready.

| Time | Rounds | Notes |
|---|---|---|
| 10 min | 1 | 9:00 of work + get-ready |
| 20 min | 2 | about 19:30 |
| 30 min | 3 | The Grizzly format, about 29:15 |
| 45 min | 4 | about 40:30. Offer a 5:00 cooldown flow if the library has stretches (G21 couch stretch, G26 elephant walks). |

**Picking moves for each round** (by area tags):

| Focus | Each round draws |
|---|---|
| Full body | 1 lower (knees or posterior_chain) + 1 core + 1 upper or full_body |
| Lower | 2 lower + 1 core |
| Upper | 2 upper (push + pull when possible) + 1 core |
| Core | 2 core + 1 full_body |
| Feet & ankles | 2 feet/ankles + 1 core (unlocks when those clips exist) |
| Knees & hips | 2 knees + 1 posterior_chain |
| Posterior chain | 2 posterior_chain + 1 core |

**Hard filters:**
- only published library rows **with a clip**
- equipment must be in the client's set
- **no repeats** in a workout
- "No jumping" excludes `impact = high`: squat jump, burpee, mountain climbers
- left_right moves are fine; the player says "switch" at the halfway point

**Order within a round:** standing before floor where possible, to save getting up and down.

**Determinism:** the same inputs plus a seed give the same workout. Shuffle changes the seed. The seed is saved with the workout so it can be replayed.

**Not enough moves** for a filter combo: fall back by widening the area (Lower falls back to Full body), and tell the client in one plain line. Never repeat a move to fill a gap.

## Data additions (on top of Phase A v2)
- `exercise_library.impact` text: low · high. Seed high for S11, S12, S13.
- `timed_workouts.source` gains `quick`. Add a `params` jsonb column: `{where, equipment[], minutes, focus, no_jumping, seed}`.
- No new tables.

## Gabe's side
- **Fitness → Library** shows which moves are published, plus a count per area, so he sees gaps ("Feet & ankles: 0 clips").
- **Fitness → Quick workouts**: a read-only feed of what clients ran this week (name, focus, minutes, completed). It's coaching context for him; clients aren't told it's a report.

## Guardrails (hold hard)
- No AI calls anywhere in this flow.
- Only Gabe's movements, with Gabe's cues verbatim. Nothing invented.
- No medical claims or advice. If a client has an open flag, show one neutral line: "Check with Gabe before trying new moves." No automatic medical logic.
- Points and streaks, if they're ever added here, count consistency, never the body.

## Build order (Claude Code)
1. **Phase A v2** (library columns, timed tables, CSV import, attach clips). Use the existing **`exercise-media`** bucket, not a new one.
2. **Attach the 42 clips** from `Videos/_library` (filenames start with the shoot ID, e.g. `G13_full-knee-bend-squat.mp4`). Skip files marked `_ALT` for v1.
3. **Phase B**: the player (The Grizzly plays in the app).
4. **This spec**: Quick workout, in three commits:
   - (a) the rules module + unit tests that prove every filter
   - (b) the flow UI
   - (c) save, log, and Gabe's feed

## Done when
- A client on a phone picks Outside, 20 min, Lower, no jumping, and gets 6 distinct moves:
  - all lower or core
  - no dumbbells or kettlebell
  - no squat jump, burpee, or mountain climbers
- Start runs it to the end with beeps on the clock.
- The check-in logs.
- Gabe sees it in his feed.
- The unit tests cover every focus × time × where combination, and none of them can produce a repeat or a move outside the client's equipment.
