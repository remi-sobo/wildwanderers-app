-- ============================================================
-- Kids pop-ups, phase 4, part 2: the kids waiver, and ages per group
-- (specs/kids-popups.md)
--
--   * popup_series_ages    the one place a group's ages live. Sunday is 10
--                          and up, Kids 3 to 5 is 3 to 5, and Kids K to 2nd
--                          is 5 to 8. The K to 2nd ages are Remi's working
--                          answer to the spec's open question 3 until Gabe
--                          confirms; a change is this one function (and its
--                          mirror in src/lib/popup/series.ts).
--   * popup_open_waiver    the waiver a group signs, only when it is ready:
--                          active, still good on the day itself, and not
--                          placeholder text.
--   * age_if_minor         widens to 2 to 17. The group's rule is checked in
--                          the signing function, not on the column.
--   * popup_waiver_for_token also returns the group, so the page can ask
--                          the right questions. Still never the park.
--   * sign_popup_waiver    picks the form, ages and email list from the
--                          day's group. A kids signature always needs a
--                          parent or guardian. Sunday behaves as before.
--   * seed                 the kids waiver as a labeled placeholder, turned
--                          off. THE TEXT IS GABE'S TO PROVIDE. Until he
--                          does, the signing page does not open.
--
-- Both public functions stay service_role only (20261126000001).
-- RLS is unchanged: popup_guests and popup_waivers are owner-only.
--
-- ORDER: apply before the code ships. The live code keeps working: the new
-- column in popup_waiver_for_token is ignored, and signing for a Sunday is
-- the same.
-- ============================================================

-- ── Ages per group ────────────────────────────────────────
create or replace function public.popup_series_ages(p_series text)
returns int4range
language sql immutable
set search_path = pg_catalog
as $$
  select case p_series
    when 'kids_3to5' then int4range(3, 5, '[]')
    when 'kids_k2' then int4range(5, 8, '[]')
    else int4range(10, null)
  end;
$$;
revoke execute on function public.popup_series_ages(text) from public, anon, authenticated;

alter table popup_guests drop constraint popup_guests_age_if_minor_check;
alter table popup_guests add constraint popup_guests_age_if_minor_check
  check (age_if_minor between 2 and 17);

-- A parent and a kid can share a name, and always share the parent's email.
-- They are two people: an adult and a minor never merge into one guest.
drop index popup_guests_org_email_name_idx;
create unique index popup_guests_org_email_name_idx
  on popup_guests (org_id, lower(email), lower(full_name), (age_if_minor is null));

-- ── The waiver a group signs, when it is ready ────────────
create or replace function public.popup_open_waiver(p_org uuid, p_series text, p_day timestamptz)
returns setof forms
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select f.* from forms f
  where f.org_id = p_org
    and f.kind = (case when p_series = 'popup_sunday' then 'popup_waiver' else 'kids_popup_waiver' end)::form_kind
    and f.is_active
    and (f.valid_through is null or f.valid_through >= (p_day at time zone 'America/Los_Angeles')::date)
    and btrim(coalesce(f.body, '')) <> ''
    and f.body not like '[PLACEHOLDER%';
$$;
revoke execute on function public.popup_open_waiver(uuid, text, timestamptz) from public, anon, authenticated;

-- ── What the signing page shows ───────────────────────────
-- A new column changes the return type, so the function is dropped and made
-- again, with the same service_role only grant.
drop function public.popup_waiver_for_token(text);
create function public.popup_waiver_for_token(p_token text)
returns table (starts_at timestamptz, title text, body text, version int, valid_through date, series text)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select d.starts_at, f.title, f.body, f.version, f.valid_through, d.series
  from popup_days d
  cross join lateral public.popup_open_waiver(d.org_id, d.series, d.starts_at) f
  where d.sign_token = p_token
    and coalesce(d.ends_at, d.starts_at + interval '3 hours') + interval '12 hours' > now();
$$;
revoke execute on function public.popup_waiver_for_token(text) from public, anon, authenticated;
grant execute on function public.popup_waiver_for_token(text) to service_role;

-- ── Signing ───────────────────────────────────────────────
-- The same function as 20261210000001, with the form, ages and list taken
-- from the day's group. create or replace keeps the service_role only grant.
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
  v_kids boolean;
  v_ages int4range;
begin
  select * into v_day from popup_days
  where sign_token = p_token
    and coalesce(ends_at, starts_at + interval '3 hours') + interval '12 hours' > now();
  if v_day.id is null then return jsonb_build_object('ok', false, 'error', 'link_expired'); end if;

  v_kids := v_day.series <> 'popup_sunday';
  v_ages := public.popup_series_ages(v_day.series);

  select * into v_form from public.popup_open_waiver(v_day.org_id, v_day.series, v_day.starts_at);
  if v_form.id is null then return jsonb_build_object('ok', false, 'error', 'no_waiver'); end if;

  if v_name = '' or length(v_name) > 120
    or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254
    or length(coalesce(p_phone, '')) > 40
    or btrim(coalesce(p_emergency_name, '')) = '' or length(p_emergency_name) > 120
    or btrim(coalesce(p_emergency_phone, '')) = '' or length(p_emergency_phone) > 40
    or p_photo_ok is null
    or btrim(coalesce(p_signed_name, '')) = '' or length(p_signed_name) > 120
  then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;

  -- A kids group takes only kids, in that group's ages.
  if v_kids and (p_age_if_minor is null or not (v_ages @> p_age_if_minor)) then
    return jsonb_build_object('ok', false, 'error', 'wrong_age');
  end if;

  if p_age_if_minor is not null then
    if not v_kids and p_age_if_minor < lower(v_ages) then return jsonb_build_object('ok', false, 'error', 'too_young'); end if;
    if p_age_if_minor > 17 then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
    if btrim(coalesce(p_guardian_name, '')) = '' or length(p_guardian_name) > 120
      or btrim(coalesce(p_guardian_relationship, '')) = '' or length(p_guardian_relationship) > 60
    then return jsonb_build_object('ok', false, 'error', 'guardian_required'); end if;
  end if;

  -- The email list, only on a yes. A minor's email is the parent's, so the
  -- list row carries the parent's name.
  if coalesce(p_email_opt_in, false) then
    insert into library_subscribers (org_id, email, source, name, phone)
    values (v_day.org_id, v_email, case when v_kids then v_day.series else 'saturday' end,
            case when p_age_if_minor is null then v_name else btrim(p_guardian_name) end,
            nullif(btrim(coalesce(p_phone, '')), ''))
    on conflict (org_id, (lower(email))) do nothing;
    -- Already on another list: add this day's list too.
    insert into list_memberships (org_id, subscriber_id, list_key)
    select v_day.org_id, s.id, v_day.series from library_subscribers s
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
  on conflict (org_id, (lower(email)), (lower(full_name)), (age_if_minor is null)) do update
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

-- ── Seed: the kids waiver, as a placeholder, turned off ───
-- Not required and not active, so no family is ever asked to sign it.
insert into forms (org_id, kind, title, body, version, is_required, is_active)
select o.id, 'kids_popup_waiver', 'Kids pop-up waiver',
  '[PLACEHOLDER: the kids pop-up waiver has not been written yet. The text comes from the owner.]',
  1, false, false
from organizations o
where o.slug = 'wild-wanderers-fitness'
on conflict (org_id, kind) do nothing;
