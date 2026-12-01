-- Pop-up Sunday dates (migration 20261130000003_popup_sunday_dates). The
-- migrations seed the Wild Wanderers org and its pop-up days, so the
-- template database already shows what production gets: the Dec 5 day is
-- now Sunday Dec 6 with its time kept, and Sunday Dec 20 is there once.
-- The later cases run the migration file again (\ir), the same SQL
-- production gets, to prove it is careful.

\set ON_ERROR_STOP 1
\o /dev/null

create function pg_temp.days_on(d date) returns int language sql as $$
  select count(*)::int from popup_days p join organizations o on o.id = p.org_id
  where o.slug = 'wild-wanderers-fitness' and (p.starts_at at time zone 'America/Los_Angeles')::date = d;
$$;
create function pg_temp.wwf() returns uuid language sql as $$
  select id from organizations where slug = 'wild-wanderers-fitness';
$$;

-- ── 1. What the migrations leave behind ───────────────────────
do $$ begin
  assert pg_temp.days_on('2026-12-05') = 0, '1: no day left on Saturday Dec 5';
  assert (select to_char(p.starts_at at time zone 'America/Los_Angeles', 'Dy HH24:MI') || ' to ' ||
                 to_char(p.ends_at at time zone 'America/Los_Angeles', 'HH24:MI')
          from popup_days p where p.org_id = pg_temp.wwf()
            and (p.starts_at at time zone 'America/Los_Angeles')::date = date '2026-12-06') = 'Sun 08:00 to 09:30',
         '1: Dec 6 is a Sunday, 8:00 to 9:30';
  assert (select to_char(p.starts_at at time zone 'America/Los_Angeles', 'Dy HH24:MI')
          from popup_days p where p.org_id = pg_temp.wwf()
            and (p.starts_at at time zone 'America/Los_Angeles')::date = date '2026-12-20') = 'Sun 08:00',
         '1: Dec 20 is a Sunday, 8:00';
  assert pg_temp.days_on('2026-11-21') = 1, '1: a past day is untouched';
end $$;

-- ── 2. Running it again changes nothing ───────────────────────
begin;
\ir ../migrations/20261130000003_popup_sunday_dates.sql
do $$ begin
  assert pg_temp.days_on('2026-12-06') = 1 and pg_temp.days_on('2026-12-20') = 1, '2: still one day each';
end $$;
rollback;

-- ── 3. A Saturday day moves with its QR link kept; one with people
--       already marked here stays put ────────────────────────────
begin;
delete from popup_days where org_id = pg_temp.wwf()
  and (starts_at at time zone 'America/Los_Angeles')::date in (date '2026-12-06', date '2026-12-20');
insert into popup_days (id, org_id, starts_at, ends_at, sign_token) values
  ('d0000000-0000-0000-0000-000000000001', pg_temp.wwf(),
   timestamp '2026-12-05 07:30' at time zone 'America/Los_Angeles',
   timestamp '2026-12-05 08:30' at time zone 'America/Los_Angeles', 'tok-dec5');
\ir ../migrations/20261130000003_popup_sunday_dates.sql
do $$ begin
  assert (select to_char(starts_at at time zone 'America/Los_Angeles', 'Dy YYYY-MM-DD HH24:MI') || ' ' || sign_token
          from popup_days where id = 'd0000000-0000-0000-0000-000000000001') = 'Sun 2026-12-06 07:30 tok-dec5',
         '3: moved to Sunday, its own time and QR link kept';
  assert pg_temp.days_on('2026-12-20') = 1, '3: Dec 20 added back';
end $$;
rollback;

begin;
delete from popup_days where org_id = pg_temp.wwf()
  and (starts_at at time zone 'America/Los_Angeles')::date = date '2026-12-06';
insert into popup_days (id, org_id, starts_at) values
  ('d0000000-0000-0000-0000-000000000001', pg_temp.wwf(), timestamp '2026-12-05 08:00' at time zone 'America/Los_Angeles');
insert into popup_guests (id, org_id, full_name, email) values
  ('e0000000-0000-0000-0000-000000000001', pg_temp.wwf(), 'Test Guest', 'guest@test');
insert into popup_attendance (org_id, popup_day_id, guest_id) values
  (pg_temp.wwf(), 'd0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001');
\ir ../migrations/20261130000003_popup_sunday_dates.sql
do $$ begin
  assert pg_temp.days_on('2026-12-05') = 1 and pg_temp.days_on('2026-12-06') = 0, '3: a day with attendance is not moved';
end $$;
rollback;

-- ── 4. Another org's days are never touched ───────────────────
begin;
insert into organizations (id, name, slug) values ('b0000000-0000-0000-0000-00000000000b', 'Org B', 'org-b');
insert into popup_days (id, org_id, starts_at) values
  ('d0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b',
   timestamp '2026-12-05 08:00' at time zone 'America/Los_Angeles');
\ir ../migrations/20261130000003_popup_sunday_dates.sql
do $$ begin
  assert (select to_char(starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') from popup_days
          where id = 'd0000000-0000-0000-0000-0000000000b1') = '2026-12-05', '4: org B keeps its day';
  assert (select count(*) from popup_days where org_id = 'b0000000-0000-0000-0000-00000000000b') = 1, '4: and gets no new one';
end $$;
rollback;

-- ── 5. The Dec 6 draft is waiting, as a draft, with its blank ──
do $$ begin
  assert (select count(*) from outbound_messages where org_id = pg_temp.wwf() and status = 'draft'
            and audience = 'popup_list' and body like '%[START TIME, Gabe fills in]%') = 1,
         '5: one seeded draft for the pop-up list';
end $$;
