-- Lists a person can be on more than one of (Kids pop-ups, phase 1).
-- Spec: specs/kids-popups.md.
--
-- Until now the list a subscriber was on was library_subscribers.source, one
-- value per email, first one wins. A parent already on the Sunday pop-up list
-- who joined a kids list was silently dropped from the kids list. Now:
--
--   * list_memberships     one row per subscriber per list. list_key is
--                          popup_sunday, kids_3to5, kids_k2 or library.
--                          source stays as "how they first found us".
--   * a trigger on library_subscribers adds the membership for a new row's
--     source, so every existing insert path (the marketing forms' direct
--     insert, a walk-up, the waiver opt-in) keeps working unchanged.
--   * join_list(...)       the public signup door. Adds the person if new and
--                          the lists they picked either way. It never changes
--                          or reveals an existing row.
--   * sign_popup_waiver    an opt-in from someone already on another list now
--                          also adds them to the Sunday list.
--   * backfill from today's source (kids_both becomes two rows).
--
-- RLS: owner-only, org-scoped, like library_subscribers. anon has no grant on
-- the table; it reaches it only through join_list and the trigger.
-- anon's direct insert on library_subscribers stays for now, so the live
-- marketing forms keep working until they move to join_list.

-- ── list_memberships ──────────────────────────────────────
create table list_memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  subscriber_id uuid not null references library_subscribers(id) on delete cascade,
  list_key text not null check (list_key in ('popup_sunday', 'kids_3to5', 'kids_k2', 'library')),
  created_at timestamptz not null default now(),
  unique (subscriber_id, list_key)
);
create index list_memberships_org_list_idx on list_memberships (org_id, list_key);

alter table list_memberships enable row level security;

create policy "owner_manages_list_memberships"
  on list_memberships for all
  to authenticated
  using (org_id = get_user_org() and get_user_role() = 'owner')
  with check (org_id = get_user_org() and get_user_role() = 'owner');

grant select, insert, update, delete on list_memberships to authenticated;
revoke all on list_memberships from anon;

-- A membership's subscriber must be in the same org as the row.
create or replace function public.list_membership_same_org_guard()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (
    select 1 from library_subscribers s where s.id = new.subscriber_id and s.org_id = new.org_id
  ) then raise exception 'cross-org reference' using errcode = '42501'; end if;
  return new;
end;
$$;
revoke execute on function public.list_membership_same_org_guard() from public, anon, authenticated;
create trigger list_memberships_guard before insert or update on list_memberships
  for each row execute function public.list_membership_same_org_guard();

-- ── source to lists ───────────────────────────────────────
create or replace function public.list_keys_for_source(p_source text)
returns text[]
language sql immutable
set search_path = pg_catalog
as $$
  select case coalesce(p_source, 'trailhead')
    when 'saturday'  then array['popup_sunday']
    when 'kids_3to5' then array['kids_3to5']
    when 'kids_k2'   then array['kids_k2']
    when 'kids_both' then array['kids_3to5', 'kids_k2']
    else array['library']
  end;
$$;

-- A new subscriber lands on the list of the door they came through.
create or replace function public.library_subscriber_add_membership()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into list_memberships (org_id, subscriber_id, list_key)
  select new.org_id, new.id, k from unnest(public.list_keys_for_source(new.source)) k
  on conflict (subscriber_id, list_key) do nothing;
  return new;
end;
$$;
revoke execute on function public.library_subscriber_add_membership() from public, anon, authenticated;
create trigger library_subscribers_add_membership after insert on library_subscribers
  for each row execute function public.library_subscriber_add_membership();

-- ── backfill ──────────────────────────────────────────────
insert into list_memberships (org_id, subscriber_id, list_key, created_at)
select s.org_id, s.id, k, s.created_at
from library_subscribers s, unnest(public.list_keys_for_source(s.source)) k
on conflict (subscriber_id, list_key) do nothing;

-- ── join_list: the public signup door ─────────────────────
-- anon calls it, so it checks everything itself: the org must have a
-- published public post (the same test as anon's insert policy), the email
-- must look like one, and the lists must be known. A new person is added with
-- the name and phone given; an existing person is never changed, only added
-- to the lists. The answer is the same either way, so it says nothing about
-- who is already on a list.
create or replace function public.join_list(
  p_org uuid,
  p_email text,
  p_name text,
  p_phone text,
  p_lists text[]
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_lists text[];
  v_source text;
  v_sub_id uuid;
begin
  select array_agg(distinct k) into v_lists from unnest(coalesce(p_lists, '{}'::text[])) k;
  if v_lists is null or cardinality(v_lists) = 0
    or not (v_lists <@ array['popup_sunday', 'kids_3to5', 'kids_k2', 'library'])
    or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254
    or length(coalesce(v_name, '')) > 120 or length(coalesce(v_phone, '')) > 40
  then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;

  if p_org is null or not exists (
    select 1 from posts p where p.org_id = p_org and p.status = 'published' and p.audience = 'public'
  ) then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;

  -- The source a new row records: the door, in the old vocabulary.
  v_source := case
    when v_lists @> array['kids_3to5', 'kids_k2'] then 'kids_both'
    when 'kids_3to5' = any (v_lists) then 'kids_3to5'
    when 'kids_k2' = any (v_lists) then 'kids_k2'
    when 'popup_sunday' = any (v_lists) then 'saturday'
    else 'trailhead'
  end;

  insert into library_subscribers (org_id, email, source, name, phone)
  values (p_org, v_email, v_source, v_name, v_phone)
  on conflict (org_id, (lower(email))) do nothing;

  select id into v_sub_id from library_subscribers
  where org_id = p_org and lower(email) = v_email;

  insert into list_memberships (org_id, subscriber_id, list_key)
  select p_org, v_sub_id, k from unnest(v_lists) k
  on conflict (subscriber_id, list_key) do nothing;

  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.join_list(uuid, text, text, text, text[]) from public;
grant execute on function public.join_list(uuid, text, text, text, text[]) to anon, authenticated;

-- ── sign_popup_waiver: an opt-in also adds the Sunday list ──
-- Same function as 20261019000002, one change: after the opt-in insert, the
-- person is added to the Sunday list even if they were already on another.
create or replace function public.sign_popup_waiver(
  p_token text,
  p_full_name text,
  p_email text,
  p_phone text,
  p_age_if_minor int,
  p_emergency_name text,
  p_emergency_phone text,
  p_photo_ok boolean,
  p_signed_name text,
  p_guardian_name text,
  p_guardian_relationship text,
  p_email_opt_in boolean,
  p_ip text,
  p_user_agent text
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_day popup_days;
  v_form forms;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_sub_id uuid;
  v_guest_id uuid;
  v_here boolean := false;
begin
  select * into v_day from popup_days
  where sign_token = p_token
    and coalesce(ends_at, starts_at + interval '3 hours') + interval '12 hours' > now();
  if v_day.id is null then return jsonb_build_object('ok', false, 'error', 'link_expired'); end if;

  select * into v_form from forms
  where org_id = v_day.org_id and kind = 'popup_waiver' and is_active
    and (valid_through is null or valid_through >= current_date);
  if v_form.id is null then return jsonb_build_object('ok', false, 'error', 'no_waiver'); end if;

  if v_name = '' or length(v_name) > 120
    or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254
    or length(coalesce(p_phone, '')) > 40
    or btrim(coalesce(p_emergency_name, '')) = '' or length(p_emergency_name) > 120
    or btrim(coalesce(p_emergency_phone, '')) = '' or length(p_emergency_phone) > 40
    or p_photo_ok is null
    or btrim(coalesce(p_signed_name, '')) = '' or length(p_signed_name) > 120
  then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;

  if p_age_if_minor is not null then
    if p_age_if_minor < 10 then return jsonb_build_object('ok', false, 'error', 'too_young'); end if;
    if p_age_if_minor > 17 then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
    if btrim(coalesce(p_guardian_name, '')) = '' or length(p_guardian_name) > 120
      or btrim(coalesce(p_guardian_relationship, '')) = '' or length(p_guardian_relationship) > 60
    then return jsonb_build_object('ok', false, 'error', 'guardian_required'); end if;
  end if;

  -- The email list, only on a yes. A minor's email is the parent's, so the
  -- list row carries the parent's name.
  if coalesce(p_email_opt_in, false) then
    insert into library_subscribers (org_id, email, source, name, phone)
    values (v_day.org_id, v_email, 'saturday',
            case when p_age_if_minor is null then v_name else btrim(p_guardian_name) end,
            nullif(btrim(coalesce(p_phone, '')), ''))
    on conflict (org_id, (lower(email))) do nothing;
    -- Already on another list (kids, library): add the Sunday list too.
    insert into list_memberships (org_id, subscriber_id, list_key)
    select v_day.org_id, s.id, 'popup_sunday' from library_subscribers s
    where s.org_id = v_day.org_id and lower(s.email) = v_email
    on conflict (subscriber_id, list_key) do nothing;
  end if;
  -- An adult links to their own list row (if any) so the roster shows one
  -- line for them. A minor never links: the row is the parent's.
  if p_age_if_minor is null then
    select id into v_sub_id from library_subscribers
    where org_id = v_day.org_id and lower(email) = v_email
      and not exists (select 1 from popup_guests g where g.subscriber_id = library_subscribers.id
                      and not (lower(g.email) = v_email and lower(g.full_name) = lower(v_name)));
  end if;

  insert into popup_guests (org_id, full_name, email, phone, age_if_minor, subscriber_id)
  values (v_day.org_id, v_name, v_email, nullif(btrim(coalesce(p_phone, '')), ''), p_age_if_minor, v_sub_id)
  on conflict (org_id, (lower(email)), (lower(full_name))) do update
    set phone = coalesce(excluded.phone, popup_guests.phone),
        age_if_minor = excluded.age_if_minor,
        subscriber_id = coalesce(popup_guests.subscriber_id, excluded.subscriber_id)
  returning id into v_guest_id;

  insert into popup_waivers (
    org_id, guest_id, form_id, form_version, valid_through, signed_via, signed_name,
    guardian_name, guardian_relationship, emergency_name, emergency_phone, photo_ok,
    signed_ip, user_agent
  ) values (
    v_day.org_id, v_guest_id, v_form.id, v_form.version, v_form.valid_through, 'self',
    btrim(p_signed_name),
    case when p_age_if_minor is null then null else btrim(p_guardian_name) end,
    case when p_age_if_minor is null then null else btrim(p_guardian_relationship) end,
    btrim(p_emergency_name), btrim(p_emergency_phone), p_photo_ok,
    left(p_ip, 64), left(p_user_agent, 300)
  )
  on conflict (guest_id, form_id, form_version) do nothing;

  if public.popup_day_is_open(v_day) then
    insert into popup_attendance (org_id, popup_day_id, guest_id)
    values (v_day.org_id, v_day.id, v_guest_id)
    on conflict (popup_day_id, guest_id) do nothing;
    v_here := true;
  end if;

  return jsonb_build_object('ok', true, 'here', v_here);
end;
$$;
