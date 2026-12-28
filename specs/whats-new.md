# Spec: the What's new card

Status: built 2026-12-27 on Remi's ask. No migration.

## The ask
Remi, 2026-12-27: an update prompt when an update goes through, "so that when
he logs in, it says what he can now do, and that there was an update and to
refresh." Read as Gabe, in this app. Keystone got the same card the same day.

## What it does
One small card above the Coach button. It never takes the cursor, covers the
page or refreshes by itself. It says one of two things:

1. **The app was updated.** A newer version went live while the page was open.
   It names what is new, says to finish anything half written, and offers
   Refresh and Later. Later is quiet until the next update.
2. **New in your app.** On the first page after that, or at the next sign in:
   a sentence or two per new thing, a link to it, and Got it. A note shows
   until it is answered, once per browser, for 14 days.

The build stamps a fingerprint of the shipped code (`next.config.mjs`), so a
merge that only changes docs or tests asks nobody to refresh. An open page asks
`/api/whats-new` every five minutes and when the tab comes back into view.

## Who sees it
The owner and coaches, on the coach surface. Clients, parents and advisors
never do, and the route refuses them. A note about an owner-only screen is
marked `ownerOnly` and never reaches a coach's browser. What someone has seen
is kept in their browser (note ids only).

## Adding a note
In the pull request that ships the feature, in `src/lib/whats-new/notes.ts`.

## Done when
An open page offers the refresh after a deploy, the note shows once after it,
and a client gets nothing. Checked at 390px.
