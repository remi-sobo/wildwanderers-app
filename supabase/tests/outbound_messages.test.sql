-- Outbound messages (migration 20261130000001_outbound_messages): the owner
-- reads their own org's messages, recipients and unsubscribes; nobody else
-- reads a row; no app role writes; a message cannot reach an address twice.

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
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@test', '{}'),
  ('00000000-0000-0000-0000-0000000000e1', 'advisor@test', '{}');
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000a1';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'coach'  where id = '00000000-0000-0000-0000-0000000000a2';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'client' where id = '00000000-0000-0000-0000-0000000000a3';
update profiles set org_id = 'a0000000-0000-0000-0000-00000000000a', role = 'parent' where id = '00000000-0000-0000-0000-0000000000a4';
update profiles set org_id = 'b0000000-0000-0000-0000-00000000000b', role = 'owner'  where id = '00000000-0000-0000-0000-0000000000b1';
update profiles set role = 'advisor' where id = '00000000-0000-0000-0000-0000000000e1';
insert into advisor_relationships (advisor_id, org_id) values ('00000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-00000000000a');

-- Fixtures go in the way the app writes them: as the table owner, standing in
-- for the service role.
insert into outbound_messages (id, org_id, audience, subject, body, created_by) values
  ('30000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'popup_list', 'A', 'Hello', '00000000-0000-0000-0000-0000000000a1'),
  ('30000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'popup_list', 'B', 'Hello', '00000000-0000-0000-0000-0000000000b1');
insert into outbound_message_recipients (org_id, message_id, contact_type, contact_id, email) values
  ('a0000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1', 'subscriber', gen_random_uuid(), 'one@test'),
  ('b0000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-0000000000b1', 'subscriber', gen_random_uuid(), 'one@test');
insert into email_unsubscribes (org_id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'gone@test'),
  ('b0000000-0000-0000-0000-00000000000b', 'gone@test');

create function pg_temp.as_user(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── 1. The owner reads their own org, and only their own ──────
begin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select count(*) from outbound_messages) = 1, '1: owner A sees one message';
  assert (select subject from outbound_messages) = 'A', '1: and it is org A''s';
  assert (select count(*) from outbound_message_recipients) = 1, '1: owner A sees one recipient';
  assert (select count(*) from email_unsubscribes) = 1, '1: owner A sees one unsubscribe';
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  assert (select subject from outbound_messages) = 'B', '1: owner B sees only org B''s message';
  assert (select count(*) from outbound_message_recipients) = 1, '1: owner B sees one recipient';
  assert (select count(*) from email_unsubscribes) = 1, '1: owner B sees one unsubscribe';
end $$;
rollback;

-- ── 2. Nobody else reads a row ────────────────────────────────
begin;
do $$
declare u uuid;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3',
                           '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000e1']::uuid[]
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    assert (select count(*) from outbound_messages)
         + (select count(*) from outbound_message_recipients)
         + (select count(*) from email_unsubscribes) = 0, format('2: %s reads nothing', u);
    execute 'reset role';
  end loop;
end $$;
-- anon has no grant at all, so it is refused before any policy runs.
set local role anon;
do $$ begin
  begin
    perform count(*) from outbound_messages;
    assert false, '2: anon cannot read messages';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from outbound_message_recipients;
    assert false, '2: anon cannot read recipients';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from email_unsubscribes;
    assert false, '2: anon cannot read unsubscribes';
  exception when insufficient_privilege then null; end;
  begin
    insert into email_unsubscribes (org_id, email) values ('a0000000-0000-0000-0000-00000000000a', 'anon@test');
    assert false, '2: anon cannot write an unsubscribe';
  exception when insufficient_privilege then null; end;
end $$;
rollback;

-- ── 3. No app role writes, the owner included ─────────────────
begin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  begin
    insert into outbound_messages (org_id, audience) values ('a0000000-0000-0000-0000-00000000000a', 'clients');
    assert false, '3: owner cannot insert a message directly';
  exception when insufficient_privilege then null; end;
  begin
    update outbound_messages set status = 'scheduled', scheduled_for = now();
    assert false, '3: owner cannot schedule directly';
  exception when insufficient_privilege then null; end;
  begin
    insert into outbound_message_recipients (org_id, message_id, contact_type, contact_id, email)
    values ('a0000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1', 'subscriber', gen_random_uuid(), 'two@test');
    assert false, '3: owner cannot add a recipient directly';
  exception when insufficient_privilege then null; end;
  begin
    delete from email_unsubscribes;
    assert false, '3: owner cannot delete an unsubscribe directly';
  exception when insufficient_privilege then null; end;
end $$;
rollback;

-- ── 4. The schema's own rules ─────────────────────────────────
begin;
do $$ begin
  begin
    insert into outbound_message_recipients (org_id, message_id, contact_type, contact_id, email)
    values ('a0000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1', 'client', gen_random_uuid(), 'one@test');
    assert false, '4: the same address twice on one message is refused';
  exception when unique_violation then null; end;
  begin
    insert into outbound_message_recipients (org_id, message_id, contact_type, contact_id, email)
    values ('a0000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1', 'subscriber', gen_random_uuid(), 'One@Test');
    assert false, '4: an address must be stored lowercased';
  exception when check_violation then null; end;
  begin
    insert into outbound_message_recipients (org_id, message_id, contact_type, contact_id, email)
    values ('b0000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-0000000000a1', 'subscriber', gen_random_uuid(), 'cross@test');
    assert false, '4: a recipient must sit in its message''s org';
  exception when foreign_key_violation then null; end;
  begin
    update outbound_messages set status = 'scheduled' where id = '30000000-0000-0000-0000-0000000000a1';
    assert false, '4: a scheduled message needs a time';
  exception when check_violation then null; end;
  begin
    insert into outbound_messages (org_id, audience, channel) values ('a0000000-0000-0000-0000-00000000000a', 'clients', 'fax');
    assert false, '4: an unknown channel is refused';
  exception when check_violation then null; end;
  begin
    insert into email_unsubscribes (org_id, email) values ('a0000000-0000-0000-0000-00000000000a', 'gone@test');
    assert false, '4: one unsubscribe per address per org';
  exception when unique_violation then null; end;
  -- sms is allowed now so the SMS phase needs no change here.
  insert into outbound_messages (org_id, audience, channel) values ('a0000000-0000-0000-0000-00000000000a', 'clients', 'sms');
end $$;
rollback;

-- ── 5. Deleting a message takes its recipients, keeps the unsubscribe ──
begin;
insert into email_unsubscribes (org_id, email, message_id)
values ('a0000000-0000-0000-0000-00000000000a', 'left@test', '30000000-0000-0000-0000-0000000000a1');
delete from outbound_messages where id = '30000000-0000-0000-0000-0000000000a1';
do $$ begin
  assert (select count(*) from outbound_message_recipients where org_id = 'a0000000-0000-0000-0000-00000000000a') = 0,
    '5: recipients go with the message';
  assert (select count(*) from email_unsubscribes where email = 'left@test' and message_id is null) = 1,
    '5: the unsubscribe stays';
end $$;
rollback;
