-- Kids pop-ups (migrations 20261227000001 to 20261227000004): days belong to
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
    foreach fn in array array['popup_waiver_for_token(text)', 'popup_open_waiver(uuid, text)', 'popup_series_ages(text)',
      'sign_popup_waiver(text, text, text, text, int, text, text, boolean, text, text, text, boolean, text, text)'] loop
      assert not has_function_privilege(r, 'public.' || fn, 'execute'), format('8: %s cannot run %s', r, fn);
    end loop;
  end loop;
end $$;
