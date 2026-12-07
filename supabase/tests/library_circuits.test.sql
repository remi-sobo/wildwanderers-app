-- Library tags and circuits (migration 20261130000004_library_tags_and_circuits):
-- staff manage their own org and only it; a client reads a circuit only when it
-- is published or made for them and approved; no client writes; a row cannot
-- point at another org's movement; the Grizzly seed is what the spec states.

\set ON_ERROR_STOP 1
\o /dev/null

insert into organizations (id, name, slug) values
  ('a0000000-0000-0000-0000-00000000000a', 'Org A', 'org-a'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B', 'org-b');
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test', '{}'),
  ('00000000-0000-0000-0000-0000000000a2', 'coach@test', '{}'),
  ('00000000-0000-0000-0000-0000000000a3', 'client@test', '{}'),
  ('00000000-0000-0000-0000-0000000000a4', 'parent@test', '{}'),
  ('00000000-0000-0000-0000-0000000000a5', 'client2@test', '{}'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@test', '{}'),
  ('00000000-0000-0000-0000-0000000000b3', 'client-b@test', '{}'),
  ('00000000-0000-0000-0000-0000000000e1', 'advisor@test', '{}');
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000a1';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'coach'  where id = '00000000-0000-0000-0000-0000000000a2';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'client' where id = '00000000-0000-0000-0000-0000000000a3';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'parent' where id = '00000000-0000-0000-0000-0000000000a4';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'client' where id = '00000000-0000-0000-0000-0000000000a5';
update profiles set org_id = 'b0000000-0000-0000-0000-00000000000b', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000b1';
update profiles set org_id = 'b0000000-0000-0000-0000-00000000000b', role = 'client' where id = '00000000-0000-0000-0000-0000000000b3';
update profiles set role = 'advisor' where id = '00000000-0000-0000-0000-0000000000e1';
insert into advisor_relationships (advisor_id, org_id) values ('00000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-00000000000a');

insert into clients (id, org_id, user_id, first_name, last_name) values
  ('c0000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a3', 'Test', 'One'),
  ('c0000000-0000-0000-0000-0000000000a5', 'a0000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a5', 'Test', 'Two'),
  ('c0000000-0000-0000-0000-0000000000b3', 'b0000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b3', 'Test', 'Bee');

insert into exercise_library (id, org_id, title, slug, areas, equipment) values
  ('e0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Move A', 'move-a', array['core'], 'none'),
  ('e0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'Move B', 'move-b', array['core'], 'none');

-- Org A: one of each kind a client might or might not read. Org B: published.
insert into circuits (id, org_id, name, format, source, created_for, is_published, approved_by, approved_at) values
  ('d0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'A private',   '{"rounds":1,"sets_per_round":1,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}', 'coach', null, false, null, null),
  ('d0000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'A published', '{"rounds":1,"sets_per_round":1,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}', 'coach', null, true, null, null),
  ('d0000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'A for one',   '{"rounds":1,"sets_per_round":1,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}', 'coach', 'c0000000-0000-0000-0000-0000000000a3', false, null, null),
  ('d0000000-0000-0000-0000-0000000000a4', 'a0000000-0000-0000-0000-00000000000a', 'A draft for one', '{"rounds":1,"sets_per_round":1,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}', 'ai_draft', 'c0000000-0000-0000-0000-0000000000a3', false, null, null),
  ('d0000000-0000-0000-0000-0000000000a5', 'a0000000-0000-0000-0000-00000000000a', 'A approved for one', '{"rounds":1,"sets_per_round":1,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}', 'ai_approved', 'c0000000-0000-0000-0000-0000000000a3', false, '00000000-0000-0000-0000-0000000000a1', now()),
  ('d0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'B published', '{"rounds":1,"sets_per_round":1,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}', 'coach', null, true, null, null);
insert into circuit_items (org_id, circuit_id, round, position, movement_id)
select c.org_id, c.id, 1, 1,
       case when c.org_id = 'a0000000-0000-0000-0000-00000000000a'
            then 'e0000000-0000-0000-0000-0000000000a1'::uuid
            else 'e0000000-0000-0000-0000-0000000000b1'::uuid end
from circuits c
where c.org_id in ('a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b');

create function pg_temp.as_user(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── 1. Staff read and write their own org, and only it ────────
begin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select count(*) from circuits) = 5, '1: owner A sees org A''s five circuits';
  assert (select count(*) from circuits where org_id <> 'a0000000-0000-0000-0000-00000000000a') = 0, '1: and none from another org';
  assert (select count(*) from circuit_items) = 5, '1: owner A sees org A''s items';
  insert into circuits (org_id, name, format) values
    ('a0000000-0000-0000-0000-00000000000a', 'New', '{"rounds":1,"sets_per_round":1,"work_s":30,"rest_s":10,"round_rest_s":30,"ready_s":10}');
  update circuits set is_published = true where id = 'd0000000-0000-0000-0000-0000000000a1';
  assert (select is_published from circuits where id = 'd0000000-0000-0000-0000-0000000000a1'), '1: owner A can publish';
  begin
    insert into circuits (org_id, name, format) values
      ('b0000000-0000-0000-0000-00000000000b', 'Sneak', '{"rounds":1,"sets_per_round":1,"work_s":30,"rest_s":10,"round_rest_s":30,"ready_s":10}');
    assert false, '1: owner A cannot insert into org B';
  exception when insufficient_privilege then null; end;
  update circuits set name = 'Hijack' where id = 'd0000000-0000-0000-0000-0000000000b1';
  delete from circuit_items where org_id = 'b0000000-0000-0000-0000-00000000000b';
end $$;
reset role;
do $$ begin
  assert (select name from circuits where id = 'd0000000-0000-0000-0000-0000000000b1') = 'B published', '1: org B''s circuit is untouched';
  assert (select count(*) from circuit_items where org_id = 'b0000000-0000-0000-0000-00000000000b') = 1, '1: org B''s item is untouched';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$ begin
  assert (select count(*) from circuits) = 6, '1: the coach sees org A''s circuits too';
  insert into circuit_items (org_id, circuit_id, round, position, movement_id) values
    ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a1', 1, 2, 'e0000000-0000-0000-0000-0000000000a1');
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  assert (select count(*) from circuits) = 1, '1: owner B sees only org B''s circuit';
  assert (select count(*) from circuit_items) = 1, '1: and only its item';
end $$;
rollback;

-- ── 2. A client reads published and their own approved, nothing else ──
begin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  assert (select array_agg(name order by name) from circuits)
       = array['A approved for one', 'A for one', 'A published'], '2: client one reads published, theirs, and their approved one';
  assert (select count(*) from circuits where source = 'ai_draft') = 0, '2: an unapproved draft stays hidden from the client it is for';
  assert (select count(*) from circuit_items) = 3, '2: and only those circuits'' items';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$ begin
  assert (select array_agg(name) from circuits) = array['A published'], '2: client two reads only the published one';
  assert (select count(*) from circuit_items) = 1, '2: and only its item';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
do $$ begin
  assert (select array_agg(name) from circuits) = array['B published'], '2: a client in org B never sees org A';
  assert (select count(*) from circuit_items) = 1, '2: nor its items';
end $$;
rollback;

-- ── 3. No client writes ───────────────────────────────────────
begin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  begin
    insert into circuits (org_id, name, format, created_for) values
      ('a0000000-0000-0000-0000-00000000000a', 'Mine', '{"rounds":1,"sets_per_round":1,"work_s":30,"rest_s":10,"round_rest_s":30,"ready_s":10}', 'c0000000-0000-0000-0000-0000000000a3');
    assert false, '3: a client cannot insert a circuit';
  exception when insufficient_privilege then null; end;
  begin
    insert into circuit_items (org_id, circuit_id, round, position, movement_id) values
      ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a3', 2, 1, 'e0000000-0000-0000-0000-0000000000a1');
    assert false, '3: a client cannot insert an item';
  exception when insufficient_privilege then null; end;
  update circuits set name = 'Edited', is_published = true;
  delete from circuits;
  delete from circuit_items;
  update exercise_library set clip_path = 'x' where id = 'e0000000-0000-0000-0000-0000000000a1';
end $$;
reset role;
do $$ begin
  assert (select count(*) from circuits where org_id = 'a0000000-0000-0000-0000-00000000000a') = 5, '3: a client deletes nothing';
  assert (select count(*) from circuits where name = 'Edited') = 0, '3: and edits nothing';
  assert (select count(*) from circuit_items where org_id = 'a0000000-0000-0000-0000-00000000000a') = 5, '3: items are intact';
  assert (select clip_path from exercise_library where id = 'e0000000-0000-0000-0000-0000000000a1') is null, '3: a client cannot edit a movement';
end $$;
rollback;

-- ── 4. Parent, advisor and anon read nothing ──────────────────
begin;
do $$
declare u uuid;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000e1']::uuid[]
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    assert (select count(*) from circuits) + (select count(*) from circuit_items) = 0, format('4: %s reads nothing', u);
    execute 'reset role';
  end loop;
end $$;
set local role anon;
do $$ begin
  begin
    perform count(*) from circuits;
    assert false, '4: anon cannot read circuits';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from circuit_items;
    assert false, '4: anon cannot read items';
  exception when insufficient_privilege then null; end;
end $$;
rollback;

-- ── 5. Links never cross orgs, even for the table owner ───────
begin;
do $$ begin
  begin
    insert into circuit_items (org_id, circuit_id, round, position, movement_id) values
      ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a1', 3, 1, 'e0000000-0000-0000-0000-0000000000b1');
    assert false, '5: an item cannot use another org''s movement';
  exception when foreign_key_violation then null; end;
  begin
    insert into circuit_items (org_id, circuit_id, round, position, movement_id) values
      ('b0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-0000000000a1', 3, 1, 'e0000000-0000-0000-0000-0000000000b1');
    assert false, '5: an item cannot sit in another org''s circuit';
  exception when foreign_key_violation then null; end;
  begin
    update exercise_library set substitution_id = 'e0000000-0000-0000-0000-0000000000b1'
    where id = 'e0000000-0000-0000-0000-0000000000a1';
    assert false, '5: a substitution cannot point at another org''s movement';
  exception when foreign_key_violation then null; end;
  begin
    delete from exercise_library where id = 'e0000000-0000-0000-0000-0000000000a1';
    assert false, '5: a movement used in a circuit cannot be deleted';
  exception when foreign_key_violation then null; end;
end $$;
rollback;

-- ── 6. The tag rules hold ─────────────────────────────────────
begin;
do $$ begin
  begin
    insert into exercise_library (org_id, title, slug, equipment) values ('a0000000-0000-0000-0000-00000000000a', 'Bad gear', 'bad-gear', 'Barbell');
    assert false, '6: a tagged movement uses the fixed equipment list';
  exception when check_violation then null; end;
  begin
    insert into exercise_library (org_id, title, areas) values ('a0000000-0000-0000-0000-00000000000a', 'Bad area', array['elbows']);
    assert false, '6: areas come from the fixed list';
  exception when check_violation then null; end;
  begin
    insert into exercise_library (org_id, title, slug, equipment) values ('a0000000-0000-0000-0000-00000000000a', 'Twin', 'move-a', 'none');
    assert false, '6: a slug is unique inside an org';
  exception when unique_violation then null; end;
  begin
    insert into circuits (org_id, name, format) values ('a0000000-0000-0000-0000-00000000000a', 'No format', '{"rounds":3}');
    assert false, '6: a circuit needs the whole format';
  exception when check_violation then null; end;
  begin
    update circuits set is_published = true where id = 'd0000000-0000-0000-0000-0000000000a4';
    assert false, '6: an AI draft cannot be published';
  exception when check_violation then null; end;
  -- An older movement with free-text equipment and no slug is still fine,
  -- and the same slug is allowed in another org.
  insert into exercise_library (org_id, title, equipment) values ('a0000000-0000-0000-0000-00000000000a', 'Old style', 'Barbell');
  insert into exercise_library (org_id, title, slug, equipment) values ('b0000000-0000-0000-0000-00000000000b', 'Move A', 'move-a', 'none');
  -- Deleting a substitution clears the link and keeps the row's org.
  insert into exercise_library (id, org_id, title, slug, equipment, substitution_id) values
    ('e0000000-0000-0000-0000-0000000000a9', 'a0000000-0000-0000-0000-00000000000a', 'With swap', 'with-swap', 'band',
     (select id from exercise_library where title = 'Old style'));
  delete from exercise_library where title = 'Old style';
  assert (select substitution_id is null and org_id = 'a0000000-0000-0000-0000-00000000000a'
          from exercise_library where id = 'e0000000-0000-0000-0000-0000000000a9'), '6: a deleted swap clears the link only';
end $$;
rollback;

-- ── 7. The Grizzly seed is what the spec states, and no more ──
do $$
declare ww uuid := (select id from organizations where slug = 'wild-wanderers-fitness');
begin
  assert (select count(*) from exercise_library where org_id = ww and slug is not null) = 9, '7: nine Grizzly movements';
  assert (select count(*) from exercise_library
          where org_id = ww and slug is not null
            and (cues is not null or clip_path is not null or poster_path is not null
                 or level is not null or sides is not null or muscles <> '{}')) = 0,
         '7: no cue, clip, level, sides or muscles was made up';
  assert (select format from circuits where org_id = ww and slug = 'the-grizzly')
       = '{"rounds":3,"sets_per_round":3,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}'::jsonb, '7: the Grizzly format';
  assert (select not is_published and source = 'coach' from circuits where org_id = ww and slug = 'the-grizzly'), '7: seeded unpublished, as the coach''s';
end $$;

-- ── 8. The clip bucket is private and no browser role reaches it ──
-- (migration 20261130000005_movement_clips_bucket)
do $$ begin
  assert (select not public from storage.buckets where id = 'movement-clips'), '8: movement-clips is private';
  assert (select allowed_mime_types @> array['video/mp4', 'image/jpeg', 'audio/mpeg'] from storage.buckets where id = 'movement-clips'), '8: it takes clips, posters and music';
  assert (select count(*) from pg_policies
          where schemaname = 'storage' and tablename = 'objects'
            and (coalesce(qual, '') || coalesce(with_check, '')) like '%movement-clips%') = 0,
         '8: no storage policy opens the bucket to a browser role';
end $$;

-- ── 9. The Grizzly's moves, in the published order ────────────
-- (migration 20261203000001_grizzly_items)
do $$
declare ww uuid := (select id from organizations where slug = 'wild-wanderers-fitness');
begin
  assert (select string_agg(e.slug, ',' order by i.round, i.position)
          from circuit_items i
          join circuits c on c.id = i.circuit_id
          join exercise_library e on e.id = i.movement_id
          where c.org_id = ww and c.slug = 'the-grizzly')
       = 'inchworm,glute-bridge-march,shoulder-taps,back-lunge,dead-bugs,kickouts,t-rotation,squat-jump,ab-bikes',
         '9: nine moves, three per round, in the video''s order';
  assert (select count(*) from circuit_items i join circuits c on c.id = i.circuit_id
          where c.org_id = ww and c.slug = 'the-grizzly') = 9, '9: exactly nine items in The Grizzly';
end $$;

-- ── 10. A client's own quick workouts, and nothing more ───────
-- (migration 20261203000002_quick_workouts)
begin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$
declare fmt jsonb := '{"rounds":1,"sets_per_round":3,"work_s":45,"rest_s":15,"round_rest_s":60,"ready_s":15}';
begin
  -- Their own quick workout, with a move, then stamped as finished.
  insert into circuits (id, org_id, name, format, source, created_for, params) values
    ('d0000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-00000000000a', 'Quick', fmt, 'quick',
     'c0000000-0000-0000-0000-0000000000a3', '{"focus":"lower","minutes":10,"where":"home"}');
  insert into circuit_items (org_id, circuit_id, round, position, movement_id) values
    ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000c1', 1, 1, 'e0000000-0000-0000-0000-0000000000a1');
  update circuits set completed_at = now() where id = 'd0000000-0000-0000-0000-0000000000c1';
  assert (select completed_at is not null from circuits where id = 'd0000000-0000-0000-0000-0000000000c1'), '10: a client stamps their own quick workout';

  begin
    insert into circuits (org_id, name, format, source, created_for) values
      ('a0000000-0000-0000-0000-00000000000a', 'For two', fmt, 'quick', 'c0000000-0000-0000-0000-0000000000a5');
    assert false, '10: not a quick workout for another client';
  exception when insufficient_privilege then null; end;
  begin
    insert into circuits (org_id, name, format, source, created_for) values
      ('a0000000-0000-0000-0000-00000000000a', 'As coach', fmt, 'coach', 'c0000000-0000-0000-0000-0000000000a3');
    assert false, '10: not a coach circuit, even for themself';
  exception when insufficient_privilege then null; end;
  begin
    insert into circuits (org_id, name, format, source, created_for) values
      ('b0000000-0000-0000-0000-00000000000b', 'Other org', fmt, 'quick', 'c0000000-0000-0000-0000-0000000000a3');
    assert false, '10: not in another org';
  exception when insufficient_privilege then null; end;
  begin
    update circuits set slug = 'the-next-one' where id = 'd0000000-0000-0000-0000-0000000000c1';
    assert false, '10: a client cannot claim a slug';
  exception when insufficient_privilege then null; end;
  begin
    update circuits set created_by = '00000000-0000-0000-0000-0000000000a1' where id = 'd0000000-0000-0000-0000-0000000000c1';
    assert false, '10: nor put another person''s name on it';
  exception when insufficient_privilege then null; end;
  begin
    update circuits set is_published = true where id = 'd0000000-0000-0000-0000-0000000000c1';
    assert false, '10: a quick workout is never published';
  exception when insufficient_privilege or check_violation then null; end;
  begin
    update circuits set source = 'coach' where id = 'd0000000-0000-0000-0000-0000000000c1';
    assert false, '10: a quick workout cannot be turned into a coach circuit';
  exception when insufficient_privilege then null; end;
  begin
    insert into circuit_items (org_id, circuit_id, round, position, movement_id) values
      ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a2', 5, 1, 'e0000000-0000-0000-0000-0000000000a1');
    assert false, '10: no items into a published coach circuit they can read';
  exception when insufficient_privilege then null; end;
  -- A coach circuit made for them is still not theirs to change.
  update circuits set name = 'Mine now' where id = 'd0000000-0000-0000-0000-0000000000a3';
  delete from circuits where id = 'd0000000-0000-0000-0000-0000000000a3';
end $$;
reset role;
do $$ begin
  assert (select name from circuits where id = 'd0000000-0000-0000-0000-0000000000a3') = 'A for one', '10: the coach''s circuit is untouched';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$ begin
  assert (select count(*) from circuits where source = 'quick') = 0, '10: another client never sees it';
  assert (select count(*) from circuit_items where circuit_id = 'd0000000-0000-0000-0000-0000000000c1') = 0, '10: nor its items';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$ begin
  assert (select count(*) from circuits where source = 'quick') = 1, '10: the coach reads it for the feed';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  assert (select count(*) from circuits where source = 'quick') = 0, '10: another org''s owner does not';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  delete from circuits where id = 'd0000000-0000-0000-0000-0000000000c1';
  assert (select count(*) from circuits where id = 'd0000000-0000-0000-0000-0000000000c1') = 0, '10: and the client can delete their own';
end $$;
rollback;
do $$
declare ww uuid := (select id from organizations where slug = 'wild-wanderers-fitness');
begin
  assert (select impact from exercise_library where org_id = ww and slug = 'squat-jump') = 'high', '10: squat jump is marked high impact';
  assert (select count(*) from exercise_library where org_id = ww and impact = 'high') = 1, '10: and only movements that exist were marked';
  assert (select count(*) from exercise_library where org_id = ww and slug is not null and (impact is null or posture is null)) = 0,
         '10: every seeded library movement has impact and posture';
  assert (select posture from exercise_library where org_id = ww and slug = 'glute-bridge-march') = 'floor', '10: posture comes from the list';
end $$;
