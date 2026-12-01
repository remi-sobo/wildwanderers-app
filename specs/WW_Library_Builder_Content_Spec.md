# Wild Wanderers App: Library, Workout Player, AI Builder, Content Home
Spec v1 · Nov 30, 2026 · wildwanderers-app repo
Source: Nov 30 working session with Gabe. Builds after the messaging build (WW_Messaging_Build_Prompt_Nov30). Phased, one change per commit, reversible.

**Decided today:** Resend sends all list email (no Google Workspace send path). Workspace is optional, only if Gabe wants a real gabe@wildwanderers.life inbox.

## What Gabe gets
- **A library** of his own movement clips, tagged so anyone can find "core, no equipment" in two taps.
- **A workout player** in the app that runs any workout Grizzly-style, live: clips, countdown, beeps, round and set, and an up-next preview. No video rendering needed.
- **An AI builder**: a client asks for "full body, skip arms, 30 minutes," AI drafts it from his library only, and Gabe approves it with one tap.
- **Trailhead as his content home**: thought clips, mini pods, and workouts all in one place, with one featured in the newsletter each week.

---

## Phase A. Exercise library (build before Wednesday's footage lands)

### A1. Tagging scheme (lock this before Wednesday)
Every movement gets:
- **area** (one or more): feet · ankles · knees · posterior_chain · core · upper_push · upper_pull · full_body. The first five are the Ground Up series.
- **muscles** (free list): calves, tibialis, quads, glutes, hamstrings, abs, obliques, chest, shoulders, triceps, back, biceps.
- **equipment**: none · dumbbell · kettlebell · band · step (a step, bench, or book).
- **substitution**: a link to the no-equipment version of the movement (another library row), plus a short note ("no kettlebell? hold a backpack").
- **level**: foundation · build · challenge.
- **sides**: both · alternating · left_right (left_right means the player splits the interval in half and says "switch").

### A2. Schema (Commit A1)
- `movements`: id, org_id, slug (unique, e.g. `glute-bridge-march`), name, areas text[], muscles text[], equipment text, level text, sides text, substitution_id fk null, substitution_note text null, coaching_cue text null (Gabe's words only, null until he writes one), clip_path text, poster_path text, clip_seconds numeric, active boolean, created_at.
- `workouts`: id, org_id, name, description, format jsonb (`{rounds, sets_per_round, work_s, rest_s, round_rest_s, ready_s}`), equipment text[] (derived), source ('coach' | 'ai_draft' | 'ai_approved'), created_for client_id null, approved_by null, approved_at null, created_at.
- `workout_items`: workout_id, round int, position int, movement_id.
- RLS: org members read and write. Clients read only the workouts assigned to them, plus any published library workouts.
- Seed The Grizzly as workout #1: 3 rounds × (3 movements × 3 sets), 45s work / 15s rest, 60s round rest, 15s get-ready.

### A3. Clip storage and ingest (Commit A2)
- A private Supabase Storage bucket `movement-clips`, read through signed URLs.
- Clips arrive already graded and trimmed from SOBO's pipeline (the same grade as The Grizzly): 1280×720 H.264, about 12 seconds each, a clean loop, no audio, plus a poster JPG. Roughly 3 to 5 MB each, about 250 MB for 50.
- An admin-only "Add movement" screen: upload clip and poster, fill in the tags, save.
- Also a bulk import from a CSV (slug, name, areas, muscles, equipment, level, sides, substitution_slug, clip_filename), so SOBO can load all 50 at once after Wednesday.

### A4. Library browse (Commit A3, Fitness → Library)
- Grid of looping posters. Filters: area, equipment, level. Search by name.
- Tapping a movement shows the clip looping, its tags, the substitution, and the coaching cue (if Gabe wrote one).
- Mobile-first.

---

## Phase B. In-app workout player (Commit B1)
The Grizzly's on-screen design, rebuilt as a live web player instead of a rendered video.

- **Input:** a workout (format + items).
- **Output:** a full-screen landscape player.
- **Screen:** the same layout as the approved Grizzly design:
  - timer block: forest when working, amber when resting, with a draining ring
  - WORK / REST / GET READY / ROUND REST label, with round and set underneath
  - movement number and name, top right
  - 27-block progress bar (or however many intervals the workout has), with leaf markers at round breaks
  - UP NEXT with the next clip playing during rests, and the "Round N complete · Breathe. Grab some water." panel during round rests
- **Sound:** synthesized with Web Audio. 3-2-1 ticks before each interval starts and ends, a high tone on go, a low tone on stop. Same tones as The Grizzly. A mute toggle for beeps.
- **Clips:** loop the current movement's clip during work. Preload the next one.
- **Controls:** pause/resume, skip back/forward an interval, and a "use substitution" toggle that swaps in each movement's no-equipment version.
- **Screen and stats:** a Screen Wake Lock so the screen never sleeps. Show the total time remaining.
- **Accuracy:** the timer runs off `performance.now()` deltas, not setInterval counting, so it doesn't drift over 30 minutes.
- **Completion:** log a `check_ins` entry ("completed The Grizzly, 29 min") so it shows up in the client's history. Training data only, never body metrics.
- **Done when:** The Grizzly plays start to finish in the app on Gabe's iPad. The beeps land on the clock at minutes 0, 10, and 20 (check against a phone stopwatch), and pausing for 2 minutes then resuming loses no time.

---

## Phase C. AI workout builder (Commits C1–C2)
**Decision (recommended, confirm with Gabe):** Gabe stays in the loop. AI drafts, Gabe approves, the client receives. That keeps it his coaching, not a generator.

- **Client side:** a "Request a workout" form with:
  - time available (15 / 20 / 30 / 45)
  - focus (full body / lower / upper / core / pick areas)
  - skip list (e.g. arms, jumping)
  - equipment on hand
  - an optional note
- **AI call:** through the app's existing AI chokepoint.
  - The model gets the request and the **library catalog** (ids, names, tags), plus the client's coach-set limitations if the plan has any.
  - It returns JSON only: `{name, format, items:[{round, position, movement_id}], rationale}`.
- **Server validation:**
  - every movement_id must exist in the library and be active
  - equipment must match what the client has (substitute automatically otherwise)
  - the duration must add up to the requested time within ±2 minutes
  - If validation fails, retry once, then fall back to a rule-based assembly (balanced areas, no repeats within a round).
- **The AI never invents a movement and never gives medical guidance.** The rationale is for Gabe's eyes only.
- **Gabe's side:** an approval queue in Fitness. Each item shows the request, the drafted workout, and the rationale. He can approve, swap a movement (the picker is filtered by the same tags), or reject with a note. Approved workouts go to the client's plan and notify them by email via the messaging chokepoint.
- **Coach-built workouts:** Gabe can build a workout himself with the same picker. That's also how future library workouts (and YouTube renders) get made: a workout in the app becomes the timeline that SOBO's render pipeline reads.
- **Done when:** a test client requests "20 min, core, no equipment." The draft uses only library core movements and adds up to 20 minutes. Gabe approves it, the client gets an email, and the workout plays in the player.

---

## Phase D. Trailhead becomes Gabe's content home (Commits D1–D2)
**Open question to settle first (15 minutes with Gabe):** do shorts live on Trailhead as posts, or only on social with Trailhead linking out? Recommended: every short also lives on Trailhead as a post, so the library is complete and searchable. Social is just where people find it.

- `content_items`:
  - id, org_id, type ('thought' | 'mini_pod' | 'workout' | 'short' | 'share'), title, body, media_path, external_url (e.g. the YouTube link), workout_id null, tags text[] (same area tags as the library, plus topics such as 'nutrition', 'recovery', 'mindset'), series ('ground_up' etc.)
  - status ('draft' | 'published'), published_at, featured_week date null (the one item the newsletter features that week)
- Trailhead shows Gabe's published items first, newest first, filterable by type and tag. Other people's podcasts move to a "Gabe recommends" section (type 'share').
- "Feature in newsletter": one tap on any item pre-fills a Thought Email draft in Messages with the title, intro, video card, and link.
- **Done when:** the feet video is on Trailhead as a published post. Featuring it creates a newsletter draft, and that draft sends through Messages.

---

## Phase E. Messaging, second pass (Commits E1–E3)
- **E1 click tracking:** handle the Resend `email.clicked` webhook. Message detail shows clicks per link: "Join a pop-up: 3 clicks."
- **E2 "Help me write":** a button in the composer that drafts the subject and body through the AI chokepoint in Gabe's voice. The prompt carries the brain's voice guide: plain, warm, calm, never salesy, no em dashes. Gabe always edits and sends himself; nothing sends automatically.
- **E3 texting:** WW_SMS_Messaging_Spec v1.1 Phases 2–3 once Twilio's A2P approval lands. The first use is the "we missed you, come to the next one" text to people who signed up but didn't attend. That needs pop-up attendance logged at check-in (already in the check-in flow).

---

## Phase F. Posting to social from the app (later, outline only)
- **Prerequisites (Gabe's side, no passwords shared):**
  - a Meta Business account, with Instagram (wild_wanderers_life) and a Facebook Page connected, and SOBO added as a partner
  - the YouTube channel renamed to Wild Wanderers
  - LinkedIn stays his personal profile, so it gets manual posting or the LinkedIn share API
- **Scope when ready:**
  - schedule a short to Instagram, Facebook and YouTube Shorts from a `content_items` row
  - pull comments into a simple inbox
  - reply from the app
- Needs Meta app review (weeks, not days). Start the paperwork once the posting rhythm has run for a month.

---

## Build order
1. **Tonight/tomorrow:** Phase A (Commits A1–A2), so the library and CSV import are ready when Wednesday's clips arrive.
2. **Thursday–Friday:** A3 browse + Phase B player (The Grizzly plays in the app).
3. **Next week:** Phase C builder, then Phase D Trailhead (after Gabe settles the shorts question).
4. **As ready:** E1 → E2 → E3 (after Twilio), then F (after a month of steady posting).

## Guardrails (hold hard)
- AI picks only from Gabe's library and never invents movements, cues, or medical advice. Coaching cues are Gabe's words or empty.
- Health and limitation data stays inside the app and goes to the AI only through the chokepoint, never into logs.
- Points and stats are about consistency, never the body.
- Boys program: no faces in library media without a signed release (adults only in movement clips).
- No credentials over email or text. Platform access goes through partner and admin roles.

---

## Claude Code prompt: Phase A (paste this first)

> In the wildwanderers-app repo. Build the exercise library foundation from `WW_Library_Builder_Content_Spec.md` Phase A (put the spec in `docs/specs/`). Diagnose first: show me the existing fitness tables (training_plans, habits, check_ins), the storage buckets, and how the AI chokepoint is structured, and make no changes until I say go. Then:
> Commit A1, the migration for `movements`, `workouts`, `workout_items` with the RLS described, plus a seed for The Grizzly as a workout. The Grizzly's movement rows exist with null clip_path until clips upload.
> Commit A2, the private `movement-clips` bucket, signed-URL reads, the admin "Add movement" screen, and the CSV bulk import (dry-run preview first, then import, reporting rows created, updated, skipped).
> Done when: I can import a 3-row test CSV with clips, see the rows in the database with signed URLs that play on my phone, and the Grizzly workout row references its nine movements. Show me the diff summary after each commit.

## Claude Code prompt: Phase B (after A is merged)

> Same repo. Build the in-app workout player from the spec's Phase B. Match the approved Grizzly design exactly: forest #1E331F, amber #D98A3A, bone #F6F1E7, bark #6B4A2E, Fraunces numerals and headings, Plus Jakarta Sans labels. I'll put the reference overlay HTML at `design-handoff/grizzly-overlay.html`; port its layout into the player component, don't iframe it. The timer must be computed from performance.now() deltas. Use Web Audio for the beeps (tick 1000Hz 130ms, go 1500Hz 550ms, stop 740Hz 550ms), Screen Wake Lock, and preload the next clip. Done when The Grizzly plays end to end on an iPad, stays in sync with a stopwatch at 10 and 20 minutes, and survives a 2-minute pause. One commit.

---

## Appendix: Wednesday shoot at Cooley Landing (noon)

### Filming protocol
- **Turn HDR video off** on any iPhone used (Settings > Camera > Record Video). Remi's camera: 1080p or 4K at 30fps, landscape.
- **Framing:** full body in frame with space around Gabe, camera on a tripod at hip height, about 10 to 12 feet back. Keep the same spot and framing for a whole group so clips feel like one library.
- **Light:** sun behind or beside the camera, never behind Gabe.
- **Each movement:** start in position, do 12 to 15 seconds of clean reps, and end back in the start position (that makes the loop clean). One good take, then move on.
- **Slate:** before each movement, Gabe holds up the list number on his fingers, or says it, so clips match the sheet.
- **Order:** shoot grouped by equipment (bodyweight first, then dumbbell, kettlebell, band) so gear changes happen once.
- **Time:** about 2 minutes per movement including resets, so 50 movements is about 1h45. Wrap by 1:45 for the 2pm swim lessons. If time runs short, shoot the Ground Up five areas first.
- **Also grab:** a 30-second "the library is coming" piece to camera for the teaser posts, plus a minute of b-roll (walking in, setting down gear, the bay).

### Starter movement list (DRAFT for Gabe to edit; his list replaces this)
These are standard foundational movements, a starting point so Wednesday isn't blank. Gabe chooses, renames, cuts, and adds. This list makes no coaching claims.

| # | Area | Movement | Equipment | Swap |
|---|---|---|---|---|
| 1 | feet | Short foot hold | none | |
| 2 | feet | Toe spread and lift | none | |
| 3 | feet | Calf raise | none | |
| 4 | feet | Single-leg calf raise | step | #3 |
| 5 | feet | Toe walks | none | |
| 6 | ankles | Ankle circles | none | |
| 7 | ankles | Tibialis raise | none | |
| 8 | ankles | Single-leg balance | none | |
| 9 | ankles | Knee-to-wall ankle rock | none | |
| 10 | ankles | Heel walks | none | |
| 11 | knees | Bodyweight squat | none | |
| 12 | knees | Split squat | none | |
| 13 | knees | Step-up | step | #12 |
| 14 | knees | Wall sit | none | |
| 15 | knees | Back lunge | none | |
| 16 | knees | Goblet squat | dumbbell | #11 |
| 17 | knees | Backwards walk | none | |
| 18 | posterior_chain | Glute bridge | none | |
| 19 | posterior_chain | Glute bridge march | none | |
| 20 | posterior_chain | Single-leg glute bridge | none | #18 |
| 21 | posterior_chain | Hip hinge | none | |
| 22 | posterior_chain | Romanian deadlift | dumbbell | #21 |
| 23 | posterior_chain | Kettlebell swing | kettlebell | #21 |
| 24 | posterior_chain | Band good morning | band | #21 |
| 25 | posterior_chain | Hamstring walkout | none | |
| 26 | core | Dead bugs | none | |
| 27 | core | Plank | none | |
| 28 | core | Side plank | none | |
| 29 | core | Bird dog | none | |
| 30 | core | Ab bikes | none | |
| 31 | core | Kickouts | none | |
| 32 | core | Hollow hold | none | |
| 33 | core | Suitcase carry | dumbbell | #28 |
| 34 | core | Band anti-rotation press | band | #28 |
| 35 | upper_push | Push-up | none | |
| 36 | upper_push | Incline push-up | step | #35 |
| 37 | upper_push | Shoulder taps | none | |
| 38 | upper_push | Dumbbell overhead press | dumbbell | #35 |
| 39 | upper_push | Bench dip | step | #35 |
| 40 | upper_pull | Dumbbell row | dumbbell | #42 |
| 41 | upper_pull | Band pull-apart | band | #42 |
| 42 | upper_pull | Prone Y-T raise | none | |
| 43 | upper_pull | Band row | band | #42 |
| 44 | full_body | Inchworm | none | |
| 45 | full_body | T rotation | none | |
| 46 | full_body | Squat jump | none | #11 |
| 47 | full_body | Mountain climbers | none | |
| 48 | full_body | Burpee | none | #47 |
| 49 | full_body | Bear crawl | none | |
| 50 | full_body | Dumbbell thruster | dumbbell | #11 |

The Grizzly's nine moves are in here (#15, 19, 26, 30, 31, 37, 44, 45, 46). Re-shooting them at Cooley gives the library consistent footage, and The Grizzly can be re-cut later with outdoor clips if Gabe wants.
