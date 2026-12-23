-- List memberships (migration 20261210000001_list_memberships): a parent can
-- be on more than one list; join_list adds without changing or revealing an
-- existing row; the owner reads only their own org; nobody else reads a row.

\set ON_ERROR_STOP 1
\o /dev/null

insert into organizations (id, name, slug) values
  ('a0000000-0000-0000-0000-00000000000a', 'Org A', 'org-a'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B', 'org-b'),
  ('c0000000-0000-0000-0000-00000000000c', 'Org C', 'org-c');
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@ex.co', '{}'),
  ('00000000-0000-0000-0000-0000000000a2', 'coach@ex.co', '{}'),
  ('00000000-0000-0000-0000-0000000000a3', 'client@ex.co', '{}'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@ex.co', '{}');
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000a1';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'coach'  where id = '00000000-0000-0000-0000-0000000000a2';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'client' where id = '00000000-0000-0000-0000-0000000000a3';
update profiles set org_id = 'b0000000-0000-0000-0000-00000000000b', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000b1';

-- Orgs A and B have a public library; org C does not.
insert into posts (org_id, title, slug, category, body, audience, status) values
  ('a0000000-0000-0000-0000-00000000000a', 'A', 'a', 'podcasts', 'x', 'public', 'published'),
  ('b0000000-0000-0000-0000-00000000000b', 'B', 'b', 'podcasts', 'x', 'public', 'published');

create function pg_temp.as_user(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.lists_of(org uuid, e text) returns text
language sql as $$
  select coalesce(string_agg(m.list_key, ',' order by m.list_key), '')
  from list_memberships m join library_subscribers s on s.id = m.subscriber_id
  where s.org_id = org and lower(s.email) = lower(e);
$$;

-- ── 1. The old door: a direct insert lands on its source's list ──
begin;
set local role anon;
insert into library_subscribers (org_id, email, source) values
  ('a0000000-0000-0000-0000-00000000000a', 'sun@ex.co', 'saturday'),
  ('a0000000-0000-0000-0000-00000000000a', 'both@ex.co', 'kids_both');
insert into library_subscribers (org_id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'lib@ex.co');
reset role;
do $$ begin
  assert pg_temp.lists_of('a0000000-0000-0000-0000-00000000000a', 'sun@ex.co') = 'popup_sunday', '1: saturday is the Sunday list';
  assert pg_temp.lists_of('a0000000-0000-0000-0000-00000000000a', 'both@ex.co') = 'kids_3to5,kids_k2', '1: kids_both is two lists';
  assert pg_temp.lists_of('a0000000-0000-0000-0000-00000000000a', 'lib@ex.co') = 'library', '1: no source is the library';
end $$;
rollback;

-- ── 2. join_list: a Sunday parent joins a kids list ───────────
begin;
insert into library_subscribers (org_id, email, source, name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Pat@ex.co', 'saturday', 'Pat');
set local role anon;
do $$ begin
  assert (select public.join_list('a0000000-0000-0000-0000-00000000000a', 'pat@EX.CO ', 'Someone Else', '555', array['kids_3to5'])) = '{"ok": true}'::jsonb,
         '2: an existing person gets ok';
  assert (select public.join_list('a0000000-0000-0000-0000-00000000000a', 'new@ex.co', 'New', null, array['kids_k2', 'kids_k2'])) = '{"ok": true}'::jsonb,
         '2: a new person gets the same ok';
end $$;
reset role;
do $$ begin
  assert pg_temp.lists_of('a0000000-0000-0000-0000-00000000000a', 'pat@ex.co') = 'kids_3to5,popup_sunday', '2: Pat is on both lists';
  assert (select name from library_subscribers where email = 'Pat@ex.co') = 'Pat', '2: an existing row is never changed';
  assert (select phone from library_subscribers where email = 'Pat@ex.co') is null, '2: not even a blank phone';
  assert (select source from library_subscribers where email = 'new@ex.co') = 'kids_k2', '2: a new row records the door';
  assert pg_temp.lists_of('a0000000-0000-0000-0000-00000000000a', 'new@ex.co') = 'kids_k2', '2: and its one list';
  assert (select count(*) from library_subscribers where lower(email) = 'pat@ex.co') = 1, '2: still one row for Pat';
end $$;
rollback;

-- ── 3. join_list refuses bad input and orgs with no public library ──
begin;
set local role anon;
do $$ begin
  assert (public.join_list('c0000000-0000-0000-0000-00000000000c', 'x@ex.co', null, null, array['kids_k2']))->>'error' = 'invalid', '3: org without a library';
  assert (public.join_list(null, 'x@ex.co', null, null, array['kids_k2']))->>'error' = 'invalid', '3: no org';
  assert (public.join_list('a0000000-0000-0000-0000-00000000000a', 'not-an-email', null, null, array['kids_k2']))->>'error' = 'invalid', '3: bad email';
  assert (public.join_list('a0000000-0000-0000-0000-00000000000a', 'x@ex.co', null, null, array['vip']))->>'error' = 'invalid', '3: unknown list';
  assert (public.join_list('a0000000-0000-0000-0000-00000000000a', 'x@ex.co', null, null, array[]::text[]))->>'error' = 'invalid', '3: no list';
  assert (public.join_list('a0000000-0000-0000-0000-00000000000a', 'x@ex.co', repeat('n', 121), null, array['kids_k2']))->>'error' = 'invalid', '3: long name';
end $$;
reset role;
do $$ begin
  assert (select count(*) from library_subscribers) = 0, '3: nothing was written';
end $$;
rollback;

-- ── 4. Who reads and writes memberships ───────────────────────
begin;
insert into library_subscribers (id, org_id, email, source) values
  ('50000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'a@ex.co', 'kids_3to5'),
  ('50000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'b@ex.co', 'kids_k2');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select count(*) from list_memberships) = 1, '4: owner A sees one membership';
  assert (select list_key from list_memberships) = 'kids_3to5', '4: and it is org A''s';
  insert into list_memberships (org_id, subscriber_id, list_key)
  values ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a1', 'popup_sunday');
  begin
    insert into list_memberships (org_id, subscriber_id, list_key)
    values ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000b1', 'kids_3to5');
    assert false, '4: owner A cannot tie org B''s subscriber to org A';
  exception when insufficient_privilege then null; end;
  begin
    insert into list_memberships (org_id, subscriber_id, list_key)
    values ('b0000000-0000-0000-0000-00000000000b', '50000000-0000-0000-0000-0000000000b1', 'library');
    assert false, '4: owner A cannot write into org B';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare u uuid;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3']::uuid[]
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    assert (select count(*) from list_memberships) = 0, format('4: %s reads nothing', u);
    execute 'reset role';
  end loop;
end $$;
set local role anon;
do $$ begin
  begin
    perform count(*) from list_memberships;
    assert false, '4: anon cannot read memberships';
  exception when insufficient_privilege then null; end;
end $$;
rollback;

-- ── 5. A waiver opt-in from a kids parent adds the Sunday list ──
-- Uses the seeded Wild Wanderers org and its Dec 20 day, moved to tomorrow
-- inside this transaction so the test does not expire with the date.
begin;
insert into library_subscribers (org_id, email, source)
select id, 'kidsparent@ex.co', 'kids_3to5' from organizations where slug = 'wild-wanderers-fitness';
select set_config('test.token', d.sign_token, true) from popup_days d join organizations o on o.id = d.org_id
where o.slug = 'wild-wanderers-fitness' and (d.starts_at at time zone 'America/Los_Angeles')::date = date '2026-12-20';
update popup_days set starts_at = now() + interval '1 day', ends_at = null
where sign_token = current_setting('test.token');
-- Signing is server only since 20261126000001: the public role is refused,
-- and the site signs with the server's role.
set local role anon;
do $$ begin
  begin
    perform public.sign_popup_waiver(current_setting('test.token'), 'Kim Parent', 'kidsparent@ex.co', null, null, 'Em', '555', true,
            'Kim Parent', null, null, true, null, null);
    assert false, '5: anon cannot sign directly';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ begin
  assert (public.sign_popup_waiver(current_setting('test.token'), 'Kim Parent', 'kidsparent@ex.co', null, null, 'Em', '555', true,
          'Kim Parent', null, null, true, null, null))->>'ok' = 'true', '5: signs';
end $$;
reset role;
do $$ begin
  assert pg_temp.lists_of((select id from organizations where slug = 'wild-wanderers-fitness'), 'kidsparent@ex.co')
         = 'kids_3to5,popup_sunday', '5: now on both lists';
end $$;
rollback;
