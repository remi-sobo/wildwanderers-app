-- ============================================================
-- Wild Wanderers — Pop-up days: the next two are Sundays
--
-- The pop-up moved from Saturday to Sunday. The dates were never in the
-- app's code: the screen reads popup_days, and the row said Saturday,
-- December 5. This moves that day to Sunday, December 6, 2026, and adds
-- Sunday, December 20. From here on, days are added in the app (Fitness →
-- Pop-ups → Pop-up days), not in a migration.
--
-- Wild Wanderers Fitness only. Times stay 8:00 to 9:30am Pacific, the time
-- already on the row, until Gabe sets the real start in the app.
--
-- Careful on purpose:
--   * The Dec 5 day moves only if nobody has been marked here on it. Its
--     waiver QR link (sign_token) stays the same.
--   * Dec 20 is added only if no day is already on Dec 19 or Dec 20.
--   * Safe to run twice.
-- ============================================================

update popup_days d
set starts_at = (date '2026-12-06' + (d.starts_at at time zone 'America/Los_Angeles')::time) at time zone 'America/Los_Angeles',
    ends_at = case
      when d.ends_at is null then null
      else (date '2026-12-06' + (d.ends_at at time zone 'America/Los_Angeles')::time) at time zone 'America/Los_Angeles'
    end
from organizations o
where o.id = d.org_id
  and o.slug = 'wild-wanderers-fitness'
  and (d.starts_at at time zone 'America/Los_Angeles')::date = date '2026-12-05'
  and not exists (select 1 from popup_attendance a where a.popup_day_id = d.id)
  and not exists (
    select 1 from popup_days x
    where x.org_id = d.org_id and (x.starts_at at time zone 'America/Los_Angeles')::date = date '2026-12-06'
  );

insert into popup_days (org_id, starts_at, ends_at)
select o.id,
  (date '2026-12-20' + time '08:00') at time zone 'America/Los_Angeles',
  (date '2026-12-20' + time '09:30') at time zone 'America/Los_Angeles'
from organizations o
where o.slug = 'wild-wanderers-fitness'
  and not exists (
    select 1 from popup_days x
    where x.org_id = o.id
      and (x.starts_at at time zone 'America/Los_Angeles')::date in (date '2026-12-19', date '2026-12-20')
  );
