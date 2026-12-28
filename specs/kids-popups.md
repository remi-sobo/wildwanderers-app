# Spec: Kids pop-ups in the app (groups, weekly park email, RSVP, roll call)

Status: **approved by Remi 2026-12-10.** Phase 1 is live. Phases 2 to 5 are
built (2026-12-27) and wait on their migrations and Gabe's answers below.

## Problem statement

Gabe is starting kids fitness pop-ups (decided with Remi Dec 10):

- **Ages 3 to 5**: Thursdays, 11:00 AM, 30 minutes, $25 a session.
- **K to 2nd**: Saturdays, 11:00 AM. Length and price not set yet.
- Same day and time every week. The park changes, always in Palo Alto or
  Menlo Park. The park is only shared by email, never on the website.
- A parent stays for the whole session.

Parents join from wildwanderers.life/kids (PR 15 on the site). Each week Gabe
needs to:

1. See who is on each group's list.
2. Send that group the week's park.
3. Know roughly who is coming.
4. On the day, take roll per kid and know every kid has a parent-signed
   waiver.

Today the app does the adult version of this (Sunday pop-ups) and can email
the kids lists by hand through Pick people (PR 39). It cannot do the rest.

## What exists today (verified in code)

- **Lists**: `library_subscribers`, one row per email, with a free-text
  `source`. The kids form writes `kids_3to5`, `kids_k2` or `kids_both`.
  Unique per `(org_id, lower(email))`, and **the first source wins**: a
  parent already on the Sunday list who joins a kids list stays `saturday`,
  and the kids signup is silently dropped (the site treats the duplicate as
  success).
- **Pop-up days and roll call** (`specs/popup-roll-call.md`): `popup_days`,
  `popup_guests`, `popup_waivers`, `popup_attendance`, owner-only RLS, the
  waiver QR, walk-ups, bring-a-friend. Built for one series of adult days.
- **Single-series assumptions** in the code:
  - The email audience `popup_list` and the roll call's "on the list" both
    mean `source = 'saturday'`
    (`src/lib/messaging/sendEmail.ts:154`, `src/lib/data/popup.ts:95`).
  - Walk-ups and self-signers are added as `saturday`
    (`src/lib/popup/actions.ts:258`, `sign_popup_waiver`).
  - `popup_days` has no series, so every day is in one list.
  - `forms` is unique per `(org_id, kind)`. The one `popup_waiver` form is
    the adult waiver ("ages 10 and up").
  - Under 10 is refused in four places: the `age_if_minor` check (10 to 17),
    `sign_popup_waiver`, `addWalkUp`, and `sign-action.ts:49`.
- **No RSVP** exists anywhere. It was out of scope for the adult pop-ups.

## Scope

**In:**
- Lists a parent can be on more than one of, so no kids signup is lost.
- A group on every pop-up day: Sunday (adults, today's days), Kids 3 to 5,
  Kids K to 2nd.
- An email audience per group, and a "Send this week's park" button on a
  kids day that opens a filled-in draft for Gabe to check and send.
- A one-tap RSVP link in that email ("We'll be there", with how many kids).
- Roll call per kid, filtered to the day's group, with RSVPs at the top.
- A kids waiver, signed by the parent on paper or on their phone through the
  QR, with age rules per group.

**Out (v1):**
- Payment. Gabe takes the $25 the way he does today.
- Text messages. Email only until Twilio is live in the app.
- Showing the park anywhere public. It stays in the email.
- Kid accounts or kid logins. Kids never sign in.
- Bring-a-friend for kids, unless Gabe wants it (open question 4).

## Data model

One migration per phase. Every new table is org-scoped with owner-only RLS
and the same-org trigger, matching the adult pop-up tables.

1. **`list_memberships`** (`subscriber_id`, `list_key`, `created_at`),
   unique per subscriber per list. `list_key` is one of `popup_sunday`,
   `kids_3to5`, `kids_k2`, `library`. Backfilled from today's `source`
   (`kids_both` becomes two rows). `source` stays as "how they first found
   us". Public signup goes through a SECURITY DEFINER function
   `join_list(org, email, name, phone, list_keys[])` that adds the person if
   new and adds the memberships either way. anon gets execute on the
   function and loses its direct insert on `library_subscribers`.
2. **`popup_days.series`**: `popup_sunday` (default, so every existing day
   stays as it is), `kids_3to5`, `kids_k2`.
3. **Email audiences**: `outbound_messages.audience` adds `kids_3to5` and
   `kids_k2`; `popup_list` reads the `popup_sunday` membership. Unsubscribes
   still apply to every send.
4. **`popup_rsvps`** (`popup_day_id`, `subscriber_id`, `kids_count`,
   `status` going or not_going, `responded_at`), unique per day per
   subscriber. Each send to a kids audience for a day carries a signed
   per-recipient RSVP link. A public page records the answer through a
   SECURITY DEFINER function, the same pattern as the waiver signing. The
   page shows the day and time, never the park.
5. **Kids waiver**: a new form kind `kids_popup_waiver`, so it sits beside
   the adult one without changing the `forms` uniqueness. `age_if_minor`
   widens to 2 to 17, and the age rule moves into the per-series check:
   Sunday stays 10 and up, Kids 3 to 5 takes ages 3 to 5, Kids K to 2nd
   takes the ages in open question 3. A kids signature always needs the
   parent or guardian's name, relationship, and an emergency contact.
   **The waiver text is Gabe's.** Until he provides it the form is seeded
   with a labeled placeholder and the signing page refuses to open, so no
   one signs a document that does not exist.

## Surfaces

- **Fitness, Pop-up**: a group switcher at the top (Sunday, Kids 3 to 5,
  Kids K to 2nd). Each group shows its list, its days, and "Add a day" with
  the group's day and time filled in, so Gabe only picks the date and park.
- **A kids day**: the park, the RSVP count ("6 families, 8 kids coming"),
  **Send this week's park** (opens the composer with the group audience,
  date, time, park, what to bring, the RSVP link, and the usual unsubscribe
  footer; nothing sends until Gabe presses Send), and **Take roll**.
- **Roll call on a kids day**: RSVPs first, then the rest of the group's
  list, then walk-ups. One row per kid, with the parent's name under it.
  Add a walk-up takes the parent's email, the kid's name and age. The
  waiver chip works as it does for adults.
- **Public pages**: `/popup/rsvp/[token]` (new) and the existing
  `/popup/sign/[token]`, which shows the kids waiver on a kids day.

## Build order (one commit each, each one reversible)

1. `list_memberships`, backfill, `join_list`. Then the marketing site's
   kids and Sunday forms call `join_list`. Fixes the lost-signup problem on
   its own, so it can ship first.
2. `popup_days.series` and the group switcher on Fitness, Pop-up.
3. Kids audiences in the composer and "Send this week's park".
4. Kids waiver kind, age rules per group, roll call per group.
5. RSVP link, page, and counts.

## Definition of done

Gabe opens Kids 3 to 5 on his phone, adds Thursday with the park, presses
Send this week's park, checks the draft, and sends it to only that group. A
parent taps "We'll be there, 2 kids". On Thursday the roll call shows that
family first, Gabe taps both kids here, and sees whether their waiver is on
file. A parent on two lists gets each group's email. Build and types pass,
RLS verified with simulated roles (client, coach, anon and another org's
owner read zero rows), no park appears on a public page, and no waiver text,
date, or count is invented.

## Failure modes

- **A parent is on two groups.** They get both groups' emails. RSVPs are per
  day, so the counts stay right.
- **Wrong group sent the park.** The composer shows the audience and the
  recipient count above Send, the same as today.
- **The RSVP link is forwarded.** Anyone with it can answer for that one
  family and that one day, and can see the day and time only. Worst case is
  a wrong count.
- **Spotty signal in the park.** Same as the adult roll call: each tap
  saves on its own and a failed save shows a retry on the row.
- **No waiver text yet.** Signing stays closed. Paper is the fallback once
  Gabe has his own paper form.

## Open questions (for Remi and Gabe)

1. **Kids waiver text.** Gabe needs a parent waiver for ages 3 to 8. It
   should be his document, ideally reviewed, and it ties to the open
   insurance question for youth sessions.
2. **RSVP in v1?** Recommended yes, since the park changes weekly and a
   headcount helps. It is the last phase, so it can be cut without
   touching the rest.
3. **K to 2nd ages.** Is it ages 5 to 8, or by grade only?
   Built with 5 to 8 as a working default until Gabe answers
   (`src/lib/popup/series.ts` and `popup_series_ages`, change both).
4. **Bring-a-friend for kids?** The adult offer is "bring two friends and
   yours is free". Default for kids: off.
5. **Who takes roll?** Today roll call is owner-only (Gabe and Sara). If
   Gabe's sister or Keontae will coach a group, they need a coach view of
   that day's roll call, which widens access to kids' names and emergency
   contacts. Default: owner-only until Gabe asks.
6. **First dates.** Gabe adds them in the app. Nothing is seeded.

## Flags

- Palo Alto park rule R1-21 bars commercial activity in city parks without
  a permit tied to a City program. The app does not solve this, and Gabe
  should settle it before the first paid session in a Palo Alto park.
- The app does not claim the kids waiver is attorney-reviewed.
