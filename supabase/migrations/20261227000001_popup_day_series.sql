-- ============================================================
-- Kids pop-ups, phase 2: every pop-up day belongs to a group
-- (specs/kids-popups.md)
--
--   popup_sunday  the adult pop-ups. The default, so every day already on
--                 the calendar stays exactly what it was.
--   kids_3to5     Kids, ages 3 to 5 (Thursdays)
--   kids_k2       Kids, K to 2nd (Saturdays)
--
-- The same keys as list_memberships.list_key, so a group's days and its
-- list line up by name. RLS is unchanged: popup_days stays owner-only.
-- No kids dates are seeded. Gabe adds them in the app.
--
-- ORDER: apply before the code that reads series ships. The live code
-- ignores the new column.
-- ============================================================

alter table popup_days
  add column series text not null default 'popup_sunday'
    check (series in ('popup_sunday', 'kids_3to5', 'kids_k2'));

create index popup_days_series_idx on popup_days (org_id, series, starts_at);
