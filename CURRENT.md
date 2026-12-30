# CURRENT.md — Wild Wanderers Platform status

A running log of where the build is. Update it at the end of every work session,
newest at the top. This is the fast answer to "where are we."

## Status
Plain words sweep, 2026-12-30 (PR on claude/project-thread-zdfncp, Remi's ask):
labels, empty screens, help text and the wording rules in Scout's prompts now
use everyday words, nothing poetic. New copy should match. Left alone on
purpose: "Alongside" (Gabe's word), "Strong hands, soft hearts." in the email
footer, the Trailhead Library name, waivers, posts and the consent details.
No migration.

iPhone Duo fit, 2026-12-27 (PR on claude/project-thread-c01ffg, plan approved
by Remi the same day). Anything that touches the edge of the screen uses the
`-safe-` utilities in globals.css, so nothing sits under the clock and camera
column of a closed iPhone Duo, a notch or the home bar. `short:` styles slim
the bars on a phone held sideways (36 percent of the height down to 12). Two
older bugs fixed on the way: the Add a task sheet was cut off by the top bar's
blur, and the tab bar covered the bottom of every drawer. No migration.
edges.test.ts fails if something new is pinned to an edge with a plain gap.
Checked in a browser set to the phone's sizes with made-up data. OWED: a look
in Apple's iPhone Duo simulator or on a real one.

What's new card, 2026-12-27 (specs/whats-new.md, Remi's ask): the owner and
coaches get a small card that offers a refresh when an update goes live, and
says what is new after it or at the next sign in. Notes are written by hand in
src/lib/whats-new/notes.ts. No migration.

Kids pop-ups phases 2 to 5, 2026-12-27 (PR on claude/project-thread-gy8qnv,
spec specs/kids-popups.md, approved Dec 10). Every pop-up day has a group:
Sunday, Kids 3 to 5, Kids K to 2nd. On a kids day Gabe can open a draft
email with that week's park, families answer "We'll be there" with how many
kids, and the roll has one line per kid. Kids have their own waiver, edited
on the Days tab (the Sunday waiver can be edited there now too). Boys
program forms no longer show the pop-up waivers.
**Deploy order: apply all five 20261227 migrations before merging**, file
000003 on its own before 000004 (a new enum value cannot be used in the
transaction that adds it). Live code keeps working with them; the new code
breaks without them. All five applied to production Dec 27 on
Remi's yes, PR 46 merged after, and the security advisor shows nothing new.
Checked: unit tests, npm run test:rls (kids_popups.test.sql), types, build,
and the screens at 390px and 1280px against a stand-in API with made-up
rows, not a real Supabase.
Waiting on Gabe: the kids waiver text (kids signing stays closed until it is
added), K to 2nd ages (built as 5 to 8) and session length, whether anyone
else takes roll (owner only now). The Sunday waiver runs through Dec 31,
2026, and signing closes after that until its date is updated.
Open: Palo Alto park permit rule R1-21; no written retention period yet for
the under-13 data these screens keep.

Kids pop-ups phase 1, lists a person can be on more than one of, 2026-12-10
(PR on claude/project-thread-c1g3xm, spec specs/kids-popups.md approved by
Remi Dec 10). Migration 20261210000001_list_memberships adds
list_memberships (popup_sunday, kids_3to5, kids_k2, library), backfilled
from source, a trigger so every old insert path still lands on a list, and
join_list, the public signup door that adds lists for someone already
signed up. Fixes a real gap: a Sunday parent who joined a kids list was
silently dropped from it. The Sunday email audience, roll call list,
Fitness Pop-up lists and Pick people now read memberships. Access tests:
supabase/tests/list_memberships.test.sql (npm run test:rls, all pass).
The marketing site (wildwanderers PR 15) calls join_list and falls back to
the old insert until the migration is live. **Deploy order: apply the
migration before merging this PR**, or the Sunday email and roll call read
an empty table. NOT applied to production yet. Open: the weekly library note
still goes to every subscriber, kids parents included (unchanged).

Kids lists in the email picker, 2026-12-10 (PR on claude/project-thread-c1g3xm):
the marketing site's new /kids signup tags library_subscribers.source as
kids_3to5, kids_k2 or kids_both. Fitness, Email, Pick people now shows those
as their own groups (Kids, ages 3 to 5 / K to 2nd / both groups), with a
Pick all or Clear button on every group. No schema change. A kids email
already on another list keeps its first source. Decided with Gabe Dec 10:
corporate paused, kids pop-ups are the focus. Open: Palo Alto park permit
(rule R1-21) and insurance for youth sessions.

Email test mode off, 2026-12-03: MESSAGING_TEST_ONLY_TO was removed from
Vercel Production and production redeployed, so a send from Fitness,
Email now reaches the real list. Checked first: the delivered Test 3
email carries an https unsubscribe link with no tracking rewrite, the
page confirms and writes the unsubscribe, and the composer then counts
that address as "1 unsubscribed skipped". The check's unsubscribe row
and blank draft were removed after. First real send: the Sunday pop-up
email went out at 3:47 PM PST to 10 addresses, 9 delivered, 1 permanent
bounce (one address on the list). Open: fix or remove that
bounced address; the links CNAME still fails in Resend, so opens do not
register.

Delete a timed workout, on branch coach/delete-workout, 2026-12-03 (not
pushed): Timed workouts gets a Delete button with a confirm step, on any
workout that is not shared. A shared one has to stop sharing first. A
client's own quick workout is never deleted from here. Moves go with the
workout (cascade); each delete is audited. No schema change. Types and
build pass; not tried in a browser. The coach builder merged as #35 and
was checked live with a test save, since removed.

Coach builder, on branch quick/coach-builder, 2026-12-02 (not pushed):
Gabe can build a workout himself at /fitness/workouts/new, from a Build a
workout button on Timed workouts. It is the client's Quick Workout builder
with a name field: same fixed rules, same swaps, no AI. Save and play
stores it as a coach workout (source coach, not shared) and opens the
player; he shares it from Timed workouts when it is ready. No schema
change. Not tried in a browser.

Player above the shell and eight music tracks, on branch
library/player-above-shell, 2026-12-02: the overlay port and music merged
as #33 with migration 20261203000003 applied to production (the clips
bucket takes MP3). Remi's first look showed the player's left side hidden:
its full-screen layers sat inside the shell's content column, a stacking
layer under the side rail and the phone's bottom bar. The player now
renders at the top of the page through a portal, with the org's colour
overrides passed back in. Music goes from three slots to eight, since
library songs run about three minutes. Gabe asked for lighter chill hop
and soft house (Dec 2); eight Epidemic Sound tracks are in
Videos/_app_media/music_chill. Artlist gave watermarked files only (no
subscription), so none are used. Still not tried on a device.

Player: overlay port, music and the X, on branch library/player-music,
2026-12-02 (not pushed, not deployed, migration 20261203000003 not
applied anywhere): the running screen is rebuilt element for element from
the approved grizzly-overlay.html (one unit is a 1920th of the screen),
with the current block filling as it runs. The org's music (up to three
MP3s beside the clips, uploaded on /fitness/workouts) plays in turn under
a workout at about a third volume through a gain node, quiet under the
outdoor welcome and fading at the end; a music button separate from the
beep mute, remembered on the device. An X stays top left through welcome,
workout and send-off: it pauses everything and asks End workout?, Keep
going resumes exactly there, End logs nothing. The start screen shows
equipment and the music choice. The welcome and send-off stay for outdoor
workouts only (Remi, Dec 2), so there is no per-circuit override. Not yet
tried on a device: sound on iPhone and iPad is the open question. The
five media files still need uploading by Remi.

Quick Workout merged (#32) and live, 2026-12-02 (migration 20261203000002
applied to production and verified): a
client picks where, how long, what to work and one of three work and rest
pairs at /training/quick, sees the workout by round, can swap or shuffle,
and presses Start. Fixed rules in src/lib/quick/rules.ts pick the moves
from the clip library; there is no AI in this path. Start saves a circuit
(source quick) made for that client and opens the player. The coach sees
the week's quick workouts on /fitness/workouts and clips per area on
Movements. Movements gain impact and posture; No jumping keeps only
moves marked low impact. Not built from the spec: the open-flag default
and line (no flags table in this repo), and the 45 minute cooldown offer.
The 36 Cooley clips are imported in production with clips and posters.
Not yet tried in a browser. See specs/WW_Quick_Workout_Spec.md (where it
says timed_workouts, read circuits).

Outdoor welcome and send-off, on branch library/outdoor-bookends,
2026-12-02 (not pushed, not deployed, no migration): the player's start
screen gains "I am training outside today" when the org has uploaded its
two clips, and it is on from the start for a quick workout built for
outside. On, the welcome plays with sound before the countdown and the
send-off after the last interval; both can be skipped and the clock never
runs during them. Staff upload the two clips on /fitness/workouts; they
live in the private movement-clips bucket at fixed names in the org's
folder. Not yet tried on a device, where sound on the send-off needs
checking. Next: Quick Workout (WW_Quick_Workout_Spec).

Workout player, Phase B merged (#31) and live, 2026-12-02 (migration
20261203000001 applied to production and verified): a
circuit plays live at /workout/[id] in the approved Grizzly layout, for
staff and clients alike (RLS decides who reaches it). The clock runs off
performance.now() through a pure timeline module, so a pause loses no
time; Web Audio beeps, a screen wake lock, the next clip loaded ahead,
skip, mute, and a no-equipment switch. Staff play and share circuits at
/fitness/workouts; a client sees shared ones on Training, and finishing
leaves a plain check-in. The Grizzly gets its nine moves in the video's
order. Not yet run on an iPad. The 36 Cooley clips are imported by
Remi from supabase/seed/cooley_library_import.csv, whose tags are a
draft for Gabe to correct.

Exercise library, Phase A merged (#30) and live, 2026-12-02 (migrations
20261130000004 and 20261130000005 applied to production and verified):
exercise_library gains the clip
library tags (slug, areas, muscles, level, sides, substitution, clip and
poster paths); it was extended, not replaced. The spec's workouts and
workout_items are circuits and circuit_items, because workouts already
means a plan day. Clips live in the private movement-clips bucket and are
read through one-hour signed links minted on the server. Add movement has
a Clip library card, and /fitness/movements/import loads a CSV with its
clips after a dry run. The Grizzly is seeded with its nine movements but
no items until Phase B. The screens have not been tried in a browser
yet. See specs/WW_Library_Builder_Content_Spec.md.

Email messaging and pop-ups in Fitness, merged (#28) and live, 2026-12-02,
in test mode (MESSAGING_TEST_ONLY_TO is set, nothing reaches the list):
Gabe writes, tests, schedules and sends email to the pop-up list or
clients from Fitness, Email, and sees who opened. One send path
(src/lib/messaging/sendEmail.ts): it drops anyone unsubscribed at send
time, sends one copy per address, does nothing on a message already
sent, and refuses a message with a bracketed blank left in it. New:
email_unsubscribes and a public /unsubscribe/[token] page (nothing
stored an unsubscribe before), /api/cron/messages every five minutes
behind CRON_SECRET, /api/webhooks/resend for delivered, opened and
bounced. Scheduling is refused 9pm to 8am Pacific. The outbound tables
are owner read-only; every write goes app-side through the service role.
Pop-ups moved from /business/popup to /fitness/popup with 301s. The next
pop-up days are Sunday Dec 6 and Sunday Dec 20 (a data migration; the
date was never in code). A Dec 6 draft is in Fitness, Email,
8:00 to 9:30, no blanks, not sent.
Resend is the only send path (no Google Workspace send).
Cron path: the Vercel cron in vercel.json (the team is on Pro), seen
running every five minutes. Checked live: a test send delivered, the
delivered status came back through the webhook, a scheduled message went
out on the next cron run, pop-ups under Fitness with the old URL
redirecting, phone-size screens. The production Supabase service role key
was another project's and was replaced on 2026-12-02. Open: the
unsubscribe link went out without https:// (fixed in Messaging 9, not yet
deployed), so unsubscribe and the skip after it are not checked; opens
cannot register until the links CNAME for wildwanderers.life verifies in
Resend; NEXT_PUBLIC_APP_URL in Vercel needs https:// (password reset
links, inquiry alerts and the waiver QR read it too). Then remove
MESSAGING_TEST_ONLY_TO and redeploy for Gabe to send. SMS waits on
Twilio. Local SQL tests need Postgres 16 (brew, PG_BIN and
LC_ALL=en_US.UTF-8).

Schedule one-day moves, Phase 4b on branch, 2026-10-22: dragging or
resizing a repeating block moves just that day (schedule_block_overrides),
with Every week and Undo in the toast. Non-weekly repeats now recur on the
right weeks (anchor_week; a null anchor keeps the old every-week
behavior). Adds a hatched Busy hold type, a week stepper with dates, and
an overlap note that names the block. Today follows one-day moves. See
specs/schedule-overrides.md. Next: customer fitness, after its open
decisions (specs/QUEUE.md).

Week, Phase 4a merged (#24) and live, 2026-10-22: My three on Today (up to three
real tasks for the local day, separate from pins, From yesterday to
pick again) and This Week's Five at /week (a suggested five to edit,
From last week to carry or let go, the rest of the week's due tasks).
day_focus and week_plans point at business_tasks, caps in the schema,
replaced through invoker functions so RLS checks every pick. The HQ
Week tab opens /week. See specs/week.md. Next: one-day schedule
overrides (4b).

Advisor Calls, Phase 3 on branch, 2026-10-22: paste a call transcript,
propose items with their source quotes through the AI chokepoint,
review in four groups, and send once (advisor_send_call). Transcripts
are kept 90 days (hidden on expiry, then purged), only the advisor
deletes, and the owner never reads transcripts or proposals. Prep the
next call drafts an agenda from real work. See specs/advisor-calls.md.

Advisor, Phase 2 on branch, 2026-10-21: the advisor role with no org,
relationships and shares managed by the owner, private and shared
advisor items, a masked advisor_tasks() projection, and retry-safe
advisor_assign_task(). Routing no longer lets any role fall through to
the client home. Owner: Advisor access in Settings, From your advisor
on /tasks, Share with your advisor in the task drawer. Advisor: /advisor
Work (Mine, the owner's, Waiting on). SQL tests prove zero reads of
every existing table and the masking. See specs/advisor.md. Next:
Calls (Phase 3).

Owner HQ, Phase 0 and 1 on branch, 2026-10-21 (not merged, not deployed):
the approved redesign's owner layout behind OWNER_HQ (off by default).
Flag on, the owner gets Today, Week, Business, Messages on phone and
desktop, a Business launchpad with editable Quick access, Numbers at
/business/numbers, and Today reading real pinned and due tasks plus the
day's blocks and sessions. Flag off is the production app unchanged,
locked by nav tests for all four roles. Also new: vitest (npm test), a
local Postgres access-test harness (npm run test:rls), and a profiles
guard migration so nobody can set their own role or org (the gap was
live; applied to production 2026-10-21 and verified).
See specs/owner-hq.md. Next: review, then Phase 2 (advisor role and
RLS).

Schedule shipped, 2026-08-31 (design_handoff_schedule): Gabe's recurring
work week as a time grid at /schedule, staff nav. Template-week model:
schedule_blocks (grp ties one event across days, day 0 Monday, minutes
from midnight), schedule_block_tasks publishing tasks into Work blocks
per real week keyed by the local Monday (fresh week, empty blocks; the
blocks persist), schedule_settings per staff profile. All three carry
org_id (tenancy rule; a deliberate addition to the handoff schema) and
staff-only RLS in the business_tasks shape, verified live: a client
reads zero rows everywhere, task links refuse non-Work blocks. The
grid: drag to draw (amber dashed draft), drag to move across days,
resize, tap to edit in the centered editor (group-synced fields, day
membership squares, repeats, group delete behind a confirm). Fill this
block lists open tasks pinned first; a task lives on one block per
week, moving on tap; on-block checkboxes complete through the existing
tasks action; expired Work blocks roll open tasks to the next one.
Travel buffer suggests after session blocks, confirm before it lands.
Settings card: grid hours, buffer, new-block defaults, block colors
from the earthy palette. Seeded with Gabe's real week, client names as
labeled placeholders he edits in-app. Also today: /tasks gained a
Timeline view (phase band M1 to M6, this week / next week / later, M2
to M5 phase names still labeled placeholders pending confirmation).

Task programs and client homework shipped, 2026-08-31: the task system grew
a program dimension and the homework loop opened. business_tasks carries
program (fitness, boys, general) and bucket_id; task_buckets are org-scoped
rows Gabe renames freely (eleven seeded, with the 44 real tasks from the
six-month build, org-scoped and owner-created; category stays untouched, the
UI stopped using it). /tasks runs on program tabs with open counts, bucket
cards, and a per-bucket drill-in; the All tab groups program then bucket;
pin-today and due behavior hold everywhere (overdue first, pinned and
due-today next). Adding a task anywhere asks for a program and offers its
buckets; lead-linked tasks file themselves by lead interest (boys enrollment
or fitness sales) via a trigger, and the recurrence spawn carries program
and bucket. Client homework: the coach assigns from the client profile
(title, optional details and due date), the client's Homework screen shows
open first, one tap done, an optional "how did it go" note saveable after
the fact, done collapsed below. client_homework RLS verified live with
simulated roles: staff full within the org; a client reads only their own
rows and may update only status, completed_at, and completion_note (guard
trigger, 42501 otherwise); cross-client update hits zero rows; client
insert refused; anon reaches nothing. Homework is not the training plan and
prospects get none; completion notes are the client's own words, no AI on
them. Homework due-date nudges deliberately not built; watch real use two
weeks first.

Unified tasks shipped, 2026-08-11 (specs/unified-tasks.md): one task system
for the whole app. Tasks link to leads, clients, customers, and the boys
program, carry an assignee, recurrence (done spawns the next occurrence,
verified live and rolled back), and comments. The lead's next action IS a
task now: at most one open next-step task per lead (schema-enforced), set
and completed in the lead drawer (completing reveals set-the-next-one),
shown on the card and the dashboard attention list, cancelled when a lead
closes; the leads.next_action columns are migrated then dropped (part-2
migration, applied with the deploy, count-checked in-transaction before
the drop). The /tasks surface is top-level staff nav: quick add, category
and link filters, Overdue / Today / This week / Later / Done groups, a
task popout with comments, and a lazy sweep on load that grows follow-up
tasks for stale working leads and set-the-next-step tasks for leads
without one, dedupe-guarded. Add-a-task-from-anywhere: the top bar icon
(staff only), each client's page, each customer row, the boys program
header, all pre-linked. /business/tasks redirects to /tasks; goals moved
to /business/goals. Access is staff-wide: owner sees all, a coach sees
assigned-or-created (policy-verified only, no coach account exists yet),
a client reads zero tasks and zero comments (verified live).

Ring 4 follow-up shipped, 2026-08-10 (second pass): convert now bridges the
CRM to the Program roster. The root cause it fixes: customers (Ring 4
business layer) and clients (Ring 0 program layer) were never linked, so a
converted lead never appeared on Program and never moved the active-clients
metric. Convert now also creates the linked clients row and sets
customers.client_id; boys program leads except themselves (the family
enrolls through Dads & Kids, customer record only, said in the drawer).
Customer rows show On Program (deep link) or a one-tap Add to roster, the
catch-up for anyone converted before the bridge. Login setup stays a
separate step on the client's page. No schema change; the client_id FK
existed from Ring 4. Build and types green.

Ring 4 follow-up shipped, 2026-08-10: the lead popout. A lead on the
pipeline board now opens as a drawer that is the lead's whole workspace:
details and notes edit in place, stage moves and the big actions (convert
to customer, mark lost with a reason kept on the timeline) sit at the top,
tasks that belong to the lead list beside a quick add, and the timeline
shows every touch with a composer. One small migration, applied and
verified live: business_tasks gains lead_id (set-null, partial index),
covered by the existing owner-only RLS, and a simulated client still sees
zero business rows. The card slims to the map view (name, value, next
action, last touch, open-task count) and its inline stage and convert
controls move into the drawer. Build and types green.

Ring 6 follow-up shipped, 2026-07-19: bands by coach judgment. The assessment
spec always allowed a band set from Gabe's simple per-test target or by his
own judgment on the day; the second path now exists. A test can be flagged
judgment-banded in the catalog editor (Overhead reach is the first), the
coach's record panel and the boys' Experiences tab offer the three-band read
on the day for those tests, and thresholds still outrank everyone where they
can compute. The same migration closed a real gap: the band trigger did not
fire on direct band writes, so a client could update band on their own row and
hand themselves "healthy." It now fires on band writes, recomputes where
thresholds decide, and clears any non-staff band. Applied and verified on the
live DB with simulated roles; build and types green. No other gaps against the
assessment-and-longevity build spec: the engine, both expressions, the movement
library and demo video path (Ring 9), and the coach-accountability card (Ring
12, "Alongside") are all live. The spec's "healthy habits pulled from Ring 2"
stays manual entry on purpose, since Ring 2 habits are checkoffs, not steps,
water, or protein quantities; noted as a possible later wiring if those become
tracked numbers.

Mobile upgrade shipped, 2026-07-08: the app is now genuinely phone-first, not a
desktop layout squeezed onto a phone. The old collapsed icon rail gave every
phone page a 271px column; it is gone. Phones get the full viewport, a
forest-deep bottom tab bar carries each role's daily loop (client: Home,
Training, Log, Messages; owner: Program, Fitness, Business, Messages; coach
swaps Business for Dads & Kids; parent: Family, Alongside, Library), and the
rest of the map lives one tap away in a More sheet with account and sign out.
Nav items come from one shared source (shell/nav.ts) so the sidebar and the tab
bar cannot drift. Safe-area insets run end to end for the installed PWA, the
org mark rides the mobile top bar, and the floating buttons lift above the tab
bar. Under it: a 16px floor on every form field so iOS stops zooming on focus
(desktop density unchanged via md: step-backs), a 44px touch target on every
interactive control across all four surfaces, the plan builder and the client
workout builder rebuilt as mobile grids with sets, reps, and load aligned, the
messages card sized to the phone so the keyboard cannot hide the composer, and
overflow-proofing on the rows that could blow out a 375px card. Four commits,
one per layer: shell, client surface, back office and workspace, coach surface.
Verified: typecheck and production build green, auth surface confirmed at 390px
with zero horizontal overflow. The authed surfaces are code-reviewed but not
device-tested; a pass on Gabe's phone is the natural next check. Merged over
Ring 13: its per-day client workouts, the day builder, the new-message button,
and the parent's Messages entry all carry the same mobile treatment, and the
parent's tab bar gained Messages. Ring 13's new surfaces (the drafts inbox,
plan comments and swaps) have not had their own mobile audit yet; that is the
one known follow-up.

Ring 13 built, 2026-07-07: closing the loop on reusable training, plus open
messaging. Five pieces. The drafts inbox at /program/drafts shows every
resting draft org-wide, client-sent work first, with a live count on Program.
Plan comments and swaps (forked from Team Esface) make the review say
something: Gabe comments on a plan or one exercise and suggests a swap with a
reason; the client answers on Training, and acceptance rewrites exactly the
one agreed exercise row through a guarded definer RPC, audit-logged, the only
path a swap touches plan content. Short client plans: the client builder takes
up to seven days (plan_type 'short'), My workouts renders by day with per-day
movement logging, Ring 11 invariants untouched. Shared templates: a per-
template Share with clients toggle, default off; a shared one prefills the
client's own builder and what they save stays in their lane. Open messaging:
threads generalize to a client or a family on the far end, Gabe starts a
conversation with anyone from /messages (every client, every family with a
login), and a client or family member starts theirs with one button, past the
fork's coach-only creation, with sender identity pinned and a directory helper
exposing staff first names only (which also names Gabe instead of "Your
coach"). Never member to member, anywhere. Verified live: a client starts a
thread with the owner but cannot open one for another client or speak as the
coach; the swap loop ran end to end on a real plan and was restored; the wrong
client cannot answer a swap and sees zero of another's conversation; a shared
template is visible to a client (unshared, none are) and an eight-day self
plan is refused. The guardian lane is policy-verified only: no family login
exists on the live DB yet to exercise it. See RING13_SPEC.md; decision 6
resolved as one ring, all five phases.

Rings 0 through 12 built. Ring 12 is coach accountability, "Alongside": the coach
shares his own week back, so the coaching runs both ways. At /alongside Gabe
writes a short note in his voice with a tone (a win, a lesson, a tough day), an
optional photo, an optional line on what he moved, an audience (clients and
families, or clients only), draft or publish. Clients and families read it at
/from-your-coach and on a Home card, and send back a wordless "walking with you";
its count is the mutual accountability, true and never leaking identity. Owner
and coach compose; a client sees any published note, a family only the everyone
tier. Schema (coach_shares, coach_share_acks with a count trigger, the public
coach-media bucket) applied and verified on the live DB: a client reads published
notes not drafts, can ack a published note, and is blocked from acking a draft.
Photo upload needs SUPABASE_SERVICE_ROLE_KEY and degrades until then. No
fabricated coach voice; the only seed is one labeled sample. Scope held out of
this ring: a full mirror of the plan engine for Gabe's own lifts, and the
client-autonomy arc (its own future ring). See RING12_SPEC.md. Scout draft-assist
is included: a "Shape with Scout" button turns Gabe's rough words into a short
first-person note, inventing nothing, his voice always final, off until the key
is set.

Ring 11 built, 2026-07-07: self-directed client workouts, the Phase C that
Ring 10 specified and deferred. A client builds their own workout by hand from
the movement library at /training/build (no AI anywhere in that path, by the
Coach AI guardrail) and it lives in "My workouts" beside the coach's plan,
never replacing it: plan_type 'workout', initiated_by 'client', resting at
draft or pending_review, and activate_plan_atomic refuses client-initiated
plans outright so nothing can displace the coach's active plan from any
surface. The client checks movements off the same way, optionally sends a
workout to Gabe for a look (it appears in the Drafts list badged From the
client, with Mark reviewed in place of Activate and Discard, stamping
coach_approved_at/by and handing it back), and when a workout is done, logs it
as movement with their own minutes through the existing audited logActivity
path, so the wellness movement input gets a client-entered number, never a
fabricated one. RLS forked from the Team Esface self-directed policies,
retargeted to clients: create, update (status locked to the two resting
states), and delete their own lane plus the workout tree under it. Verified
live: the client creates, sends, and deletes their own workout; forcing it
active fails at the policy and at the RPC for client and owner both; another
client sees none of it; grafting rows onto an active coach plan fails; the
coach's list shows a sent workout and never a client's private draft.

Ring 10 (phases A and B) built, 2026-07-07: reusable training, coach side.
Drafts now rest. A plan saves as a draft or creates-and-activates from the
builder; Scout's drafted plan is saved as a real draft row with the ask it came
from (no more sessionStorage handoff), and each client's Program page has a
Drafts list to review, activate, or discard. Activation stamps who approved and
when (coach_approved_at/by). The leak this closed: with drafts resting, the old
client fallback could have shown one, so the client read policy and
getPlanForClient both exclude draft and pending_review, verified on the live DB
(client sees zero drafts and zero templates, own active plan untouched; owner
sees and saves both; the template RPC writes under RLS). Plan templates are
net-new dedicated tables (plan_templates, template_workouts,
template_workout_exercises), staff-only with no client policy at all: save as a
template from the builder, start a client's plan from one (it lands as a
resting draft, one review path), manage at /program/templates. Phase C (client
self-directed workouts, no AI in that path) is specified in RING10_SPEC.md and
deferred to its own ring. This ring was renumbered from 9 mid-build when the
Movements work below claimed Ring 9 on the live DB first; the two merged clean,
and both rings' migrations are applied live.

Ring 9 is the Movements manager and real video: Gabe
edits the exercise library himself at /fitness/movements, adding movements,
arranging them, retiring or deleting (deletes blocked while a plan uses one), and
attaching a demo video. Video is real, not a bare link: a YouTube or Vimeo link,
a hosted file, or a clip Gabe uploads to the exercise-media bucket all play
inline, and the client sees it expand right on the Training surface. Owner and
coach both manage it, on the exercise_library staff-manage RLS already in place;
clients read only active movements, so a retired one never reaches them. No
fabricated demos; the seeded movements keep empty video until Gabe fills them.
Schema (sort_order + the public exercise-media bucket) applied and verified on
the live DB. Uploads need SUPABASE_SERVICE_ROLE_KEY set in Vercel and degrade to
a "paste a link" message until then. See RING9_SPEC.md.

Ring 8 is the Trailhead Library: Gabe's living content engine, one shared feed
for the boys program and fitness both. Posts in six categories (podcasts,
fitness updates, assessment breakdowns, child development and play, camping and
the outdoors, research and field notes), a weekly challenge with a true
completion count, and a public tier the marketing site reads and visitors see
without signing in, plus a weekly email to a public subscriber list. The owner
composes and publishes; members (clients and families) read member posts;
anyone reads public ones. The assistant is named Scout in every client-facing
string.

Ring 7 completes the boys program the way a family joins
one: a guardians family model that owns the kids (with medical, emergency
contacts, and pickup authorization), versioned forms with a waiver that gates a
session, a warmer enrollment path (request a spot, waitlist, offer, enroll) tied
to the Ring 4 boys_program offering and one owner-only revenue event, and an
adventure log (nature journal, check-ins, private mentor notes) surfaced to the
family read-only alongside forms still to sign. Private mentor notes never cross
to the family. Parent-own-child and client isolation verified on the live DB.
Mentor onboarding is split to Ring 8. No fabricated families; only the form
catalog is seeded, as placeholders Gabe replaces before any family signs.

Ring 6 is the Assessment and Longevity system: one
shared engine (an assessments catalog and assessment_results) expressed two ways.
Adults get a longevity profile on Progress and on each client's Fitness page, the
seven pillars with each test's latest band and its trend, beside the daily
wellness ring, never merged into it. Boys get the same movements as earned
experiences on the program, the animal-named versions (Tree climber, Heron
balance, Redwood endurance), recorded quietly and surfaced as encouragement,
never a test to fail. A before-insert trigger stamps the human band (healthy,
improving, needs attention) from the catalog's own editable thresholds, so a
client can never set their own. Body fat and progress photos are opt-in, private,
and off by default. Strict RLS from the first migration, verified on the live DB.
Gabe tunes the tests and bands in a staff catalog editor. No fabricated results;
the only seeds are the catalog, the animal movements, and the demo client's
mid-journey profile. Next up: the boys-program completions (family-first
onboarding, forms and waivers, enrollment, the adventure log, mentor onboarding).

Rings 0 through 4 are on main; Ring 5 is built and
verified on the branch, ready to merge. Ring 5 is the boys program (Dads &
Kids), run the way a nonprofit runs an after-school program, minus impact,
evaluation, and fundraising: staff create programs and cohorts, build the roster
of kids and parents, schedule sessions, take attendance, and award a light
motivational badge. Parents get their own read-only view of their own kids'
schedule, attendance, and badges, behind an invite-and-login flow. The road to
resale is folded in: the owner edits the org's white-label fields (name, logo,
colors) and invites a second coach, and the shell now shows the org name.
Everything is staff-only or parent-own-child, verified on the live DB (a client
sees zero kid data; a parent sees only their own child). No fabricated kids;
only the badge catalog is seeded.

Ring 4 is the business switch,
Gabe's owner-only back office: a command dashboard (active clients, revenue this
month, open pipeline, follow-ups due, goals with live progress), a light CRM and
pipeline (add a lead, move it through stages, convert to a customer), finance
(offerings with prices Gabe sets, revenue and expenses with month totals), and
tasks with pin-for-today plus goals the dashboard measures. Every business table
is RLS-gated to the owner from the first migration; a client sees zero of all of
them, verified on the live DB. No fabricated financials: business opens empty
and only the offerings catalog is seeded, with placeholder prices.

Ring 3 is Coach AI: a floating
Coach button on the coach shell opens a drawer where Gabe summarizes a client
or drafts a workout (Coach drafts from the exercise library, it opens pre-filled
in the plan builder, Gabe reviews and activates, nothing auto-goes-live).
Clients leave text or voice check-ins on their Log surface; Coach structures
them into a fast read Gabe keeps. Every Claude call goes through one chokepoint
that budgets ($25/mo cap), sweeps the Wild Wanderers voice, and logs to sealed
ledgers (ai_calls, voice_violations). Coach lights up when ANTHROPIC_API_KEY is
set in Vercel; voice needs DEEPGRAM_API_KEY. Until then everything degrades to a
friendly not-configured state. The ledgers, check-in, and voice-audio paths are
verified under RLS on the live project.

Ring 2 is the wellness tracker: a
client consents once (plain, not-medical), then logs weight and measurements,
checks off habits, logs movement, and logs food from their phone on the Log
surface. Progress shows the graphs and a transparent wellness score (a warm
fern-to-amber ring, consistency 0.5 / movement 0.25 / habits 0.25, always with
its progress-not-medical note). Gabe coaches off it on Fitness, per client,
with a summary on each client's Program page. Food search hits two free
providers (USDA FoodData Central + Open Food Facts) and caches to food_items.
All body/food tables have strict RLS from the first migration, access appends
to a sealed audit ledger, and isolation is verified on the live project
(other client sees zero and is blocked from the score; owner sees the org).
Notes: inviting a client login and writing audit rows both need
SUPABASE_SERVICE_ROLE_KEY in Vercel; set FDC_API_KEY for reliable food search.
Coach AI (Ring 3) will draft workouts and structure the check_ins captured here.

## Demo client (standing practice)
`demo.client@wildwanderers.life` is a clearly-labeled demo account so Gabe can
walk the client side and see a fully built-out, mid-plan client. It is the one
place we seed sample data; real client records are never fabricated. Every ring,
extend `supabase/seed/demo_client.sql` to fill the demo client's new surfaces
with that ring's functionality (training plan and workouts at Ring 1;
measurements, habits, wellness score at Ring 2; and so on). Ring 0 populated its
profile, goal, and a coaching group.

## The rings (from docs/master-spec.md)
- Ring 0: the shell. Fork schema, retarget names, seed one org, auth, RLS, role
  routing, app shell in the Wild Wanderers aesthetic. Nearly done, deployed.
- Ring 1: the spine. One client, a hand-built training plan, today's workout,
  completion, messaging, the next session. Done, deployed. Plus Ring 1.5, an
  exercise library the plan builder pulls from.
- Ring 2: the wellness tracker. Measurements, graphs, habits, the wellness score,
  food and activity logging. Done, on the branch. PWA install deferred to a
  later pass so it can be tested on a device.
- Ring 3: Coach AI. The chokepoint (budget, voice sweep, sealed ledgers), the
  coach-only Coach FAB and drawer, client summaries, workout drafting (draft to
  approve), text and voice check-in structuring. Done, on the branch.
- Ring 4: the business switch. Owner-only command dashboard, CRM and pipeline,
  offerings, revenue and expenses (manual now, Stripe reserved), tasks with
  pin-for-today, and goals. Done, on the branch. Deferred: the Stripe webhook
  ingest, the public website-inquiry lead capture, payroll and commissions.
- Ring 5: the boys program (Dads & Kids) and the road to resale. Programs,
  cohorts, roster, schedule, attendance, badges, the family-facing parent view,
  and the white-label settings plus coach invite. Done, on the branch. No
  evaluation or fundraising, by design.
- Ring 6: the Assessment and Longevity system. One shared engine (assessments +
  assessment_results), a longevity profile for adults beside the wellness ring,
  the same movements as earned experiences for the boys, human three-band scoring
  via a trigger, a staff catalog editor, opt-in body composition, the not-medical
  guardrail throughout. Built and verified on the live DB. See RING6_SPEC.md.
- Ring 7: the boys-program completions. A guardians family model, medical and
  emergency contacts, versioned forms with a waiver gate, the enrollment path tied
  to the Ring 4 offerings, and the adventure log with the extended family view.
  Built and verified on the live DB. See RING7_SPEC.md.
- Ring 8: the Trailhead Library. One shared content feed for the boys program and
  fitness, six categories, a weekly challenge with a true completion count, a
  public tier the marketing site reads, and a weekly email to a public subscriber
  list. The assistant was renamed Coach to Scout in client-facing copy. Built and
  on main.
- Ring 9: the Movements manager and real video. Gabe edits the exercise library
  himself, arranges and retires movements, and attaches a demo video (YouTube,
  Vimeo, a hosted file, or an uploaded clip) that plays inline for the client.
  Built and verified on the live DB. See RING9_SPEC.md.
- Ring 10: reusable training, coach side. Plans rest as drafts with a per-client
  review list, activation stamps who approved and when, and plan templates to
  start a client's plan from. Built and verified on the live DB. See
  RING10_SPEC.md.
- Ring 11: self-directed client workouts. A client builds their own workout by
  hand from the movement library (no AI in that path), kept beside the coach's
  plan and never replacing it, optionally sent to Gabe for a look. Built and
  verified on the live DB. See RING10_SPEC.md.
- Ring 12: coach accountability ("Alongside"). Gabe shares his own week back, a
  short note with a tone, an optional photo, and what he moved; clients and
  families read it and send a wordless "walking with you", with optional Scout
  draft-assist. Built and verified on the live DB. See RING12_SPEC.md.

## Decisions locked
- Fork the Team Esface backend, rebuild the UI in the Wild Wanderers aesthetic.
- Multi-tenant schema now, one org live (Wild Wanderers Fitness).
- Coach AI scoped to programming, habits, and summarizing. Gabe approves plans.
- Wellness score is motivational, not medical.

## Open
- Mentor onboarding is still pending. It was tentatively "Ring 8" when split out
  of Ring 7, but the Ring 8 slot went to the Trailhead Library instead; this is
  now a future ring, not yet spec'd: mentor profile, certifications, background
  check status, first aid, availability, the training track (philosophy, safety,
  child development, emotional intelligence, outdoor skills, leadership), and the
  brotherhood layer (book club, accountability, service, retreats) as simple
  records.
- Movement demo uploads (Ring 9) and coach-share photos (Ring 12) both need
  SUPABASE_SERVICE_ROLE_KEY in Vercel. Link video and text-only notes work
  without it.
- The client-autonomy arc (help people coach themselves, need less direction)
  is the principle behind Ring 12 and its own future ring: self-directed
  logging, client-led check-ins. Not yet spec'd.
- Alongside for a second coach: today every client and family in the org sees
  the owner's notes. When a second coach joins, decide whether a client sees
  only their assigned coach's notes. Noted, not urgent (one org now).
- Follow-up: audit privileged reads of medical data to the sealed ledger, as the
  wellness data already is. RLS is the protection today and is verified.
- PWA install shell (manifest, service worker, icons), a later pass.
- Vercel env vars: ANTHROPIC_API_KEY (Coach), DEEPGRAM_API_KEY (voice check-ins),
  FDC_API_KEY (food search), SUPABASE_SERVICE_ROLE_KEY (audit writes, voice
  playback, invite-by-email). Coach and voice degrade gracefully until set.

## Log
- 2026-08-31 Schedule (four commits, from design_handoff_schedule): the
  schema with Gabe's seeded week (applied and verified live), the data
  and action layer, the /schedule grid with the editor, task fill,
  rollover, and travel toast, and the Settings card plus docs.
- 2026-08-31 Tasks Timeline view (one commit): the Buckets · List ·
  Timeline toggle on /tasks, the six-month phase band, due columns by
  week, undated collapsed. M2 to M5 phase names are labeled
  placeholders until confirmed.
- 2026-08-31 Task programs and client homework (four commits): the schema
  (task_program, task_buckets, business_tasks program and bucket_id,
  client_homework with the client column guard, seeds, applied and
  cross-role verified live), the /tasks program-and-bucket surface, the
  coach Homework panel on the client profile, and the client Homework
  screen with nav.
- 2026-08-11 Unified tasks (five commits, spec first): the schema pair
  (additive live + the destructive next-action merge held for deploy), the
  data and action layer with every next_action reference replaced, the
  /tasks surface with the task popout and the sweep, add-from-anywhere,
  and this final pass. See specs/unified-tasks.md.
- 2026-08-10 Ring 4 follow-up (three commits): the lead popout. The
  lead_id column on business_tasks with its partial index (applied and
  verified on the live DB, owner wall re-checked with a simulated client),
  the data layer's getLeadWorkspace plus updateLead and markLeadLost
  actions, and the LeadDrawer wired into a slimmed pipeline card.
- 2026-07-19 Ring 6 follow-up (three commits): bands by coach judgment. The
  use_coach_judgment flag on the catalog with Overhead reach seeded, the band
  trigger rewritten to honor a staff read only where thresholds cannot decide
  and to fire on band writes (closing the client PATCH-your-own-band gap,
  verified live with simulated client and owner roles), the record actions and
  catalog readers carrying the flag, and the three staff surfaces offering the
  read on the day. Client self-report still never sets a band.
- 2026-07-07 Ring 12 built (six commits): coach accountability, "Alongside".
  Schema (coach_shares + coach_share_acks + the ack-count trigger + RLS + the
  coach-media bucket + a labeled sample) applied and verified live (Phase 1); the
  data layer and actions with the photo chokepoint and the member ack toggle
  (Phase 2); the /alongside composer and manage list with a cadence line (Phase
  3); the /from-your-coach reader, the Home and family teasers, and the "walking
  with you" ack (Phase 4); the demo client acks the sample, docs, and live
  verification (Phase 5). Verified on the live DB under a simulated client: reads
  published notes not drafts, acks a published note (the trigger increments the
  count), and is blocked from acking a draft. Parent/everyone filter is policy
  correct but not yet live-testable (no parent account). Spec confirmed and built
  same day; name "Alongside" taken as the recommended default. Scout draft-assist
  added on request: a "Shape with Scout" button turns Gabe's rough words into a
  short first-person note, inventing nothing, his voice always final, off until
  the API key is set.
- 2026-07-07 Ring 9 built (six commits): the Movements manager and real video.
  Schema (sort_order + public exercise-media bucket) applied and verified on the
  live DB (Phase 1); the staff data layer and write actions with usage-aware
  delete and audit (Phase 2); the /fitness/movements manager UI and composer
  with entry points from Fitness and the plan builder (Phase 3); inline video on
  the client Training surface and a video badge in the plan builder (Phase 4);
  browser-direct clip uploads via a staff-minted signed URL (Phase 5); docs and
  the exercise_library RLS re-verified intact, no policy change (Phase 6). Also
  reconciled this file: Ring 8 (Trailhead Library) and the Scout rename had not
  been recorded, and the stale "Ring 8 = mentor onboarding" note is corrected.
- 2026-07-06 Ring 8 built (four commits): the Trailhead Library content schema,
  the composer, the in-app reader surface, and the weekly email; then the
  assistant was renamed Coach to Scout in client-facing copy. On main.
- 2026-07-04 Ring 7 built (six commits): the family, forms, enrollment, and
  adventure schema with RLS (7.1), family-first intake (7.2), forms and the waiver
  gate (7.3), the enrollment path tied to Ring 4 (7.4), the adventure log and
  extended family view (7.5), and the final pass (7.6). Parent-own-child isolation,
  the private-mentor-note filter, and client isolation verified on the live DB. No
  fabricated families; only the form catalog is seeded, as placeholders. Mentor
  onboarding split to Ring 8.
- 2026-07-04 Ring 7 spec drafted (RING7_SPEC.md), then confirmed and built the
  same day.
- 2026-07-04 Ring 6 built (five commits): the assessment schema + RLS + band
  trigger + seeded catalog and animal movements (6.1), the client longevity
  profile (6.2), the coach panel and catalog editor (6.3), the boys' earned
  experiences (6.4), and the final pass (6.5). Band computation, client and
  cross-client isolation, the write block, and the participant path all verified
  on the live DB. No fabricated results; catalog, animal movements, and the demo
  client's profile are the only seeds.
- 2026-07-04 Ring 6 spec drafted (RING6_SPEC.md): the Assessment and Longevity
  system, one shared engine expressed two ways, then confirmed and built the same
  day.
- 2026-07-04 Ring 5 built (six commits): boys program schema + staff/parent RLS
  + badge seed, the Dads & Kids shell and programs list, the program detail
  (roster, schedule, attendance, badges), the family-facing parent view, the
  white-label settings and coach invite, final pass. Staff, write-path, and
  parent isolation verified on the live DB. No fabricated kids.
- 2026-07-04 Ring 4 built (six commits): business schema + owner-only RLS +
  offerings seed, the owner-guarded business shell and command dashboard, the
  pipeline and CRM, finance, tasks and goals, final pass. Owner-only isolation
  and every write path verified on the live DB. No demo seeding (Gabe's real
  data); no fabricated financials.
- 2026-07-03 Ring 3 built (six commits): sealed AI ledgers + chokepoint (budget,
  voice sweep), the coach-only Coach FAB and drawer, client summaries, workout
  drafting, text and voice (Deepgram) check-in structuring, final pass. Ledgers
  sealed and check-in/voice-audio paths verified under RLS on the live DB.
- 2026-07-03 Ring 2 built (six commits): wellness schema + RLS + score function
  + demo seed, consent gate and Log, Progress graphs and score, Coach Fitness,
  food logging (USDA + Open Food Facts), final pass. Verified on the live DB.
- 2026-07-03 Ring 0 built: foundation migration (applied + verified), auth
  plumbing, login screen with the golden-hour trail hero, coach and client
  shells with role routing, owner and first-client seeded. Deployed to Vercel.
- (date) Repo created, docs staged. Ready for Ring 0.
