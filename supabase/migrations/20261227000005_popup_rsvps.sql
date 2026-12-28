-- ============================================================
-- Kids pop-ups, phase 5: who said they are coming
-- (specs/kids-popups.md)
--
--   * popup_rsvps        one answer per family per day: going with how many
--                        kids, or not going. No kid's name or age is here.
--   * record_popup_rsvp  the only way the public page writes one. The page's
--                        server action checks the signed link first, then
--                        calls this. It checks the day is a kids day that has
--                        not ended and that the family is in the same org.
--
-- RLS: the owner reads their own org. Nobody writes through a role: answers
-- come only from the function, which only service_role may run. Deleting a
-- family's list row, or a day, deletes its answers.
--
-- ORDER: apply before the code ships.
-- ============================================================

alter table library_subscribers add constraint library_subscribers_id_org_key unique (id, org_id);

create table popup_rsvps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  popup_day_id uuid not null,
  subscriber_id uuid not null,
  status text not null check (status in ('going', 'not_going')),
  kids_count int not null default 0,
  responded_at timestamptz not null default now(),
  unique (popup_day_id, subscriber_id),
  check ((status = 'going' and kids_count between 1 and 10) or (status = 'not_going' and kids_count = 0)),
  -- A day and a family from another org can never be tied together here.
  foreign key (popup_day_id, org_id) references popup_days (id, org_id) on delete cascade,
  foreign key (subscriber_id, org_id) references library_subscribers (id, org_id) on delete cascade
);
create index popup_rsvps_subscriber_idx on popup_rsvps (subscriber_id);

alter table popup_rsvps enable row level security;
create policy "owner_reads_popup_rsvps" on popup_rsvps for select to authenticated
  using (org_id = get_user_org() and get_user_role() = 'owner');
revoke all on popup_rsvps from anon, authenticated;
grant select on popup_rsvps to authenticated;

create or replace function public.record_popup_rsvp(p_day uuid, p_subscriber uuid, p_going boolean, p_kids int)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_org uuid;
begin
  select d.org_id into v_org
  from popup_days d
  join library_subscribers s on s.id = p_subscriber and s.org_id = d.org_id
  where d.id = p_day
    and d.series <> 'popup_sunday'
    and coalesce(d.ends_at, d.starts_at + interval '1 hour') > now();
  if v_org is null then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if p_going is null or (p_going and (p_kids is null or p_kids not between 1 and 10)) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  insert into popup_rsvps (org_id, popup_day_id, subscriber_id, status, kids_count)
  values (v_org, p_day, p_subscriber, case when p_going then 'going' else 'not_going' end, case when p_going then p_kids else 0 end)
  on conflict (popup_day_id, subscriber_id) do update
    set status = excluded.status, kids_count = excluded.kids_count, responded_at = now();
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.record_popup_rsvp(uuid, uuid, boolean, int) from public, anon, authenticated;
grant execute on function public.record_popup_rsvp(uuid, uuid, boolean, int) to service_role;
