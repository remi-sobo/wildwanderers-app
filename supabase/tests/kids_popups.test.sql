-- Kids pop-ups (migrations 20261227000001 to 20261227000005): days belong to
-- a group, an email's day stays in its org, the kids waiver is closed until it
-- has real text, each group holds its own ages, and only the server signs.

\set ON_ERROR_STOP 1
\o /dev/null

insert into organizations (id, name, slug) values
  ('a0000000-0000-0000-0000-00000000000a', 'Org A', 'org-a'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B', 'org-b');
insert into popup_days (id, org_id, starts_at, series, sign_token) values
  ('d0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', now(), 'kids_3to5', 'tok-3to5'),
  ('d0000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', now(), 'kids_k2', 'tok-k2'),
  ('d0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', now(), 'kids_3to5', 'tok-b');
insert into popup_days (id, org_id, starts_at, sign_token) values
  ('d0000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', now(), 'tok-sun');
insert into forms (org_id, kind, title, body, is_required, is_active) values
  ('a0000000-0000-0000-0000-00000000000a', 'popup_waiver', 'Adult', '1. Adult words.', false, true),
  ('a0000000-0000-0000-0000-00000000000a', 'kids_popup_waiver', 'Kids', '[PLACEHOLDER: not written yet.]', false, true);

create function pg_temp.sign(tok text, who text, age int, guardian text, optin boolean default false) returns jsonb
language sql as $$
  select public.sign_popup_waiver(tok, who, 'parent@ex.co', null, age, 'Em', '555', true, 'Pat Parent',
                                  guardian, case when guardian is null then null else 'Parent' end, optin, null, null);
$$;

-- ── 1. A day with no group is a Sunday; a made-up group is refused ──
do $$ begin
  assert (select series from popup_days where sign_token = 'tok-sun') = 'popup_sunday', '1: default group';
  begin
    update popup_days set series = 'vip' where sign_token = 'tok-sun';
    assert false, '1: unknown group is refused';
  exception when check_violation then null; end;
end $$;

-- ── 2. Kids audiences, and an email's day stays in its org ──
begin;
do $$ begin
  insert into outbound_messages (id, org_id, audience, popup_day_id) values
    ('30000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'kids_3to5', 'd0000000-0000-0000-0000-0000000000a1');
  begin
    insert into outbound_messages (org_id, audience, popup_day_id) values
      ('a0000000-0000-0000-0000-00000000000a', 'kids_3to5', 'd0000000-0000-0000-0000-0000000000b1');
    assert false, '2: org A''s email cannot be about org B''s day';
  exception when foreign_key_violation then null; end;
  delete from popup_days where id = 'd0000000-0000-0000-0000-0000000000a1';
  assert (select org_id is not null and popup_day_id is null from outbound_messages where id = '30000000-0000-0000-0000-0000000000a1'),
         '2: the email outlives its day';
end $$;
rollback;

-- ── 3. No kids waiver text, no signing. Even when switched on ──
begin;
set local role service_role;
do $$ begin
  assert (select count(*) from public.popup_waiver_for_token('tok-3to5')) = 0, '3: the page has nothing to show';
  assert (select series from public.popup_waiver_for_token('tok-sun')) = 'popup_sunday', '3: Sunday still opens';
end $$;
reset role;
do $$ begin
  assert pg_temp.sign('tok-3to5', 'Kit', 4, 'Pat Parent')->>'error' = 'no_waiver', '3: signing is refused';
  assert (select count(*) from popup_guests) = 0, '3: nothing was written';
end $$;
rollback;

-- ── 4. The seeded kids waiver is off, not required, and a placeholder ──
do $$ begin
  assert (select not f.is_active and not f.is_required and f.body like '[PLACEHOLDER%' from forms f
          join organizations o on o.id = f.org_id
          where o.slug = 'wild-wanderers-fitness' and f.kind = 'kids_popup_waiver'), '4: seed';
end $$;

-- ── 5. With real text: each group's ages, a guardian every time ──
begin;
update forms set body = '1. Kids words.' where org_id = 'a0000000-0000-0000-0000-00000000000a' and kind = 'kids_popup_waiver';
do $$ begin
  assert (select title from public.popup_waiver_for_token('tok-3to5')) = 'Kids', '5: a kids day shows the kids waiver';
  assert (select title from public.popup_waiver_for_token('tok-sun')) = 'Adult', '5: Sunday shows the adult one';
  assert (select count(*) from public.popup_waiver_for_token('tok-b')) = 0, '5: another org has no waiver of its own';

  assert pg_temp.sign('tok-3to5', 'Kit', 2, 'Pat Parent')->>'error' = 'wrong_age', '5: 2 is too young for 3 to 5';
  assert pg_temp.sign('tok-3to5', 'Kit', 6, 'Pat Parent')->>'error' = 'wrong_age', '5: 6 is too old for 3 to 5';
  assert pg_temp.sign('tok-3to5', 'Pat Parent', null, null)->>'error' = 'wrong_age', '5: an adult does not sign in as a kid';
  assert pg_temp.sign('tok-k2', 'Kit', 4, 'Pat Parent')->>'error' = 'wrong_age', '5: 4 is too young for K to 2nd';
  assert pg_temp.sign('tok-k2', 'Kit', 9, 'Pat Parent')->>'error' = 'wrong_age', '5: 9 is too old for K to 2nd';
  assert pg_temp.sign('tok-3to5', 'Kit', 4, null)->>'error' = 'guardian_required', '5: a guardian is always needed';
  assert (select count(*) from popup_guests) = 0, '5: none of those wrote a row';

  assert pg_temp.sign('tok-3to5', 'Kit', 3, 'Pat Parent', true) = '{"ok": true, "here": true}'::jsonb, '5: 3 signs';
  assert pg_temp.sign('tok-3to5', 'Sam', 5, 'Pat Parent', true)->>'ok' = 'true', '5: a second kid, same email';
  assert pg_temp.sign('tok-k2', 'Lou', 8, 'Pat Parent', true)->>'ok' = 'true', '5: 8 signs for K to 2nd';
  assert (select count(*) from popup_guests where email = 'parent@ex.co') = 3, '5: one row per kid';
  assert (select count(*) from popup_guests where subscriber_id is not null) = 0, '5: a kid never links to the parent''s list row';
  assert (select count(*) from popup_waivers w join forms f on f.id = w.form_id where f.kind = 'kids_popup_waiver' and w.guardian_name = 'Pat Parent') = 3,
         '5: each on the kids waiver, with the guardian';
  assert (select string_agg(m.list_key, ',' order by m.list_key) from list_memberships m
          join library_subscribers s on s.id = m.subscriber_id where s.email = 'parent@ex.co') = 'kids_3to5,kids_k2',
         '5: opting in adds that day''s group, and never Sunday';
  assert (select name from library_subscribers where email = 'parent@ex.co') = 'Pat Parent', '5: the list row is the parent';
end $$;
rollback;

-- ── 6. Sunday keeps its own rule: 10 and up, adults welcome ──
begin;
do $$ begin
  assert pg_temp.sign('tok-sun', 'Kit', 9, 'Pat Parent')->>'error' = 'too_young', '6: 9 is refused';
  assert pg_temp.sign('tok-sun', 'Kit', 10, 'Pat Parent')->>'ok' = 'true', '6: 10 signs';
  assert pg_temp.sign('tok-sun', 'Pat Parent', null, null, true)->>'ok' = 'true', '6: an adult signs';
  assert (select string_agg(list_key, ',') from list_memberships m join library_subscribers s on s.id = m.subscriber_id
          where s.email = 'parent@ex.co') = 'popup_sunday', '6: onto the Sunday list';
end $$;
rollback;

-- ── 7. A waiver past its date closes ───────────────────────
begin;
update forms set valid_through = current_date - 2 where org_id = 'a0000000-0000-0000-0000-00000000000a' and kind = 'popup_waiver';
do $$ begin
  assert (select count(*) from public.popup_waiver_for_token('tok-sun')) = 0, '7: the page closes';
  assert pg_temp.sign('tok-sun', 'Pat Parent', null, null)->>'error' = 'no_waiver', '7: signing closes';
end $$;
rollback;

-- ── 8. Only the server can call any of it ──────────────────
do $$
declare r text; fn text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    foreach fn in array array['popup_waiver_for_token(text)', 'popup_open_waiver(uuid, text, timestamptz)', 'popup_series_ages(text)',
      'sign_popup_waiver(text, text, text, text, int, text, text, boolean, text, text, text, boolean, text, text)'] loop
      assert not has_function_privilege(r, 'public.' || fn, 'execute'), format('8: %s cannot run %s', r, fn);
    end loop;
  end loop;
end $$;

-- ── 9. RSVPs: one answer per family per day, in one org ─────
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@ex.co', '{}'),
  ('00000000-0000-0000-0000-0000000000a2', 'coach@ex.co', '{}'),
  ('00000000-0000-0000-0000-0000000000a3', 'client@ex.co', '{}'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@ex.co', '{}');
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000a1';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'coach'  where id = '00000000-0000-0000-0000-0000000000a2';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'client' where id = '00000000-0000-0000-0000-0000000000a3';
update profiles set org_id = 'b0000000-0000-0000-0000-00000000000b', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000b1';
insert into library_subscribers (id, org_id, email, source) values
  ('50000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'fam@ex.co', 'kids_3to5'),
  ('50000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'fam-b@ex.co', 'kids_3to5');

begin;
set local role service_role;
do $$
declare d uuid := 'd0000000-0000-0000-0000-0000000000a1'; s uuid := '50000000-0000-0000-0000-0000000000a1';
begin
  assert public.record_popup_rsvp(d, s, true, 2)->>'ok' = 'true', '9: a family answers';
  assert public.record_popup_rsvp(d, s, true, 0)->>'error' = 'invalid', '9: coming with no kids is refused';
  assert public.record_popup_rsvp(d, s, true, 11)->>'error' = 'invalid', '9: too many is refused';
  assert public.record_popup_rsvp(d, s, null, 1)->>'error' = 'invalid', '9: no answer is refused';
  assert public.record_popup_rsvp(d, '50000000-0000-0000-0000-0000000000b1', true, 1)->>'error' = 'closed', '9: another org''s family is refused';
  assert public.record_popup_rsvp('d0000000-0000-0000-0000-0000000000a3', s, true, 1)->>'error' = 'closed', '9: Sundays take no RSVPs';
end $$;
reset role;
do $$ begin
  assert (select kids_count from popup_rsvps) = 2, '9: two kids';
  perform public.record_popup_rsvp('d0000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-0000000000a1', false, 0);
  assert (select status || kids_count from popup_rsvps) = 'not_going0', '9: changing an answer replaces it';
  update popup_days set starts_at = now() - interval '1 day' where sign_token = 'tok-3to5';
  assert public.record_popup_rsvp('d0000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-0000000000a1', true, 1)->>'error' = 'closed', '9: a past day is closed';
  delete from library_subscribers where id = '50000000-0000-0000-0000-0000000000a1';
  assert (select count(*) from popup_rsvps) = 0, '9: removing a family removes its answers';
end $$;
rollback;

-- ── 10. Who reads RSVPs, and nobody writes one directly ─────
begin;
select public.record_popup_rsvp('d0000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-0000000000a1', true, 2);
do $$
declare u text; n int;
begin
  foreach u in array array['a1', 'a2', 'a3', 'b1'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || u, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into n from popup_rsvps;
    assert n = (case when u = 'a1' then 1 else 0 end), format('10: %s reads %s', u, n);
    begin
      insert into popup_rsvps (org_id, popup_day_id, subscriber_id, status, kids_count) values
        ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a2', '50000000-0000-0000-0000-0000000000a1', 'going', 1);
      assert false, '10: no app role writes';
    exception when insufficient_privilege then null; end;
    execute 'reset role';
  end loop;
  assert not has_table_privilege('anon', 'popup_rsvps', 'select'), '10: anon reads nothing';
  assert not has_function_privilege('anon', 'public.record_popup_rsvp(uuid, uuid, boolean, int)', 'execute'), '10: anon cannot answer directly';
  assert not has_function_privilege('authenticated', 'public.record_popup_rsvp(uuid, uuid, boolean, int)', 'execute'), '10: nor can a signed-in user';
end $$;
rollback;

-- ── 11. A waiver must still hold on the day, not just today ─
begin;
update forms set valid_through = current_date + 2 where org_id = 'a0000000-0000-0000-0000-00000000000a' and kind = 'popup_waiver';
do $$ begin
  assert (select count(*) from public.popup_waiver_for_token('tok-sun')) = 1, '11: open for a day it covers';
  update popup_days set starts_at = now() + interval '10 days' where sign_token = 'tok-sun';
  assert (select count(*) from public.popup_waiver_for_token('tok-sun')) = 0, '11: closed for a day past its end';
  assert pg_temp.sign('tok-sun', 'Ann Early', null, null)->>'error' = 'no_waiver', '11: and it cannot be signed';
end $$;
rollback;

-- ── 12. A parent and kid with one name stay two people ──────
begin;
do $$ begin
  assert (pg_temp.sign('tok-sun', 'Sam Same', null, null)->>'ok')::boolean, '12: the parent signs';
  assert (pg_temp.sign('tok-sun', 'Sam Same', 12, 'Sam Same')->>'ok')::boolean, '12: the kid signs';
  assert (pg_temp.sign('tok-sun', 'sam same', 13, 'Sam Same')->>'ok')::boolean, '12: the kid again, a year on';
  assert (select array_agg(age_if_minor order by age_if_minor) from popup_guests where lower(full_name) = 'sam same') = array[13, null]::int[],
         '12: one adult, one kid';
end $$;
rollback;
