-- ============================================================
-- Wild Wanderers — Library Phase A1: movement tags and circuits
-- Spec: specs/WW_Library_Builder_Content_Spec.md (Phase A).
--
-- The spec describes `movements`, `workouts` and `workout_items` as new
-- tables. Two of those names are already taken, so this migration maps the
-- spec onto what exists instead of making a second copy:
--
--   * spec `movements`      -> exercise_library (Ring 1.5), EXTENDED here.
--                              name = title, active = is_active,
--                              coaching_cue = cues. Nothing is renamed or
--                              dropped, and the Movements screens keep working.
--   * spec `workouts`       -> circuits (new). `workouts` is already a day of
--                              a client's training plan, a different thing.
--   * spec `workout_items`  -> circuit_items (new).
--
-- A circuit is a timed, round-based workout the in-app player runs (Phase B)
-- and the builder drafts (Phase C). It is not tied to a plan day.
--
-- Tenancy: org_id on every row, and the links between rows carry org_id too
-- (composite foreign keys), so a row can never point at another org's
-- movement or circuit even by a guessed id.
--
-- Access, in this repo's pattern (tighter than the spec's "org members"):
--   * owner and coach manage inside their org
--   * a client reads a circuit only when it is published, or it was made for
--     them and is not an unapproved AI draft
--   * circuit_items follow their circuit
--   * exercise_library keeps its existing policies, unchanged
--
-- Needs Postgres 15 or newer (ON DELETE SET NULL with a column list).
-- ============================================================

-- ── exercise_library: the tagging scheme ────────────────────
alter table exercise_library
  add column slug text,
  add column areas text[] not null default '{}',
  add column muscles text[] not null default '{}',
  add column level text,
  add column sides text,
  add column substitution_id uuid,
  add column substitution_note text,
  add column clip_path text,      -- object path in the private movement-clips bucket
  add column poster_path text,    -- same bucket
  add column clip_seconds numeric;

-- Lets other rows reference a movement together with its org.
alter table exercise_library
  add constraint exercise_library_org_id_key unique (org_id, id);

-- The no-equipment version of a movement: another row in the same org.
alter table exercise_library
  add constraint exercise_library_substitution_fk
  foreign key (org_id, substitution_id)
  references exercise_library (org_id, id)
  on delete set null (substitution_id);

alter table exercise_library
  add constraint exercise_library_slug_format
    check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add constraint exercise_library_areas_known
    check (areas <@ array['feet', 'ankles', 'knees', 'posterior_chain', 'core',
                          'upper_push', 'upper_pull', 'full_body']::text[]),
  add constraint exercise_library_level_known
    check (level is null or level in ('foundation', 'build', 'challenge')),
  add constraint exercise_library_sides_known
    check (sides is null or sides in ('both', 'alternating', 'left_right')),
  add constraint exercise_library_not_own_substitution
    check (substitution_id is null or substitution_id <> id),
  add constraint exercise_library_clip_seconds_positive
    check (clip_seconds is null or clip_seconds > 0),
  -- A movement with a slug is part of the tagged clip library, so its
  -- equipment uses the fixed list. Older rows (no slug) keep their free text.
  add constraint exercise_library_tagged_equipment
    check (slug is null
           or (equipment is not null
               and equipment in ('none', 'dumbbell', 'kettlebell', 'band', 'step')));

create unique index exercise_library_org_slug_key
  on exercise_library (org_id, slug) where slug is not null;
create index idx_exercise_library_substitution
  on exercise_library (substitution_id) where substitution_id is not null;
create index idx_exercise_library_areas on exercise_library using gin (areas);

-- ── circuits (the spec's `workouts`) ────────────────────────
create table circuits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) not null,
  slug text,
  name text not null,
  description text,
  -- {rounds, sets_per_round, work_s, rest_s, round_rest_s, ready_s}
  format jsonb not null,
  source text not null default 'coach',
  created_for uuid references clients(id) on delete cascade,
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  -- Off by default. On, every client in the org can read it.
  is_published boolean not null default false,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  constraint circuits_slug_format
    check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint circuits_source_known
    check (source in ('coach', 'ai_draft', 'ai_approved')),
  constraint circuits_format_shape check (
    jsonb_typeof(format) = 'object'
    and format ?& array['rounds', 'sets_per_round', 'work_s', 'rest_s', 'round_rest_s', 'ready_s']
    and jsonb_typeof(format -> 'rounds') = 'number'
    and jsonb_typeof(format -> 'sets_per_round') = 'number'
    and jsonb_typeof(format -> 'work_s') = 'number'
    and jsonb_typeof(format -> 'rest_s') = 'number'
    and jsonb_typeof(format -> 'round_rest_s') = 'number'
    and jsonb_typeof(format -> 'ready_s') = 'number'
  ),
  -- An AI draft is never published, and an approved one says who and when.
  constraint circuits_draft_not_published
    check (not (is_published and source = 'ai_draft')),
  constraint circuits_approved_is_stamped
    check (source <> 'ai_approved' or (approved_by is not null and approved_at is not null))
);
create unique index circuits_org_slug_key on circuits (org_id, slug) where slug is not null;
create index idx_circuits_org on circuits (org_id);
create index idx_circuits_created_for on circuits (created_for) where created_for is not null;

-- ── circuit_items (the spec's `workout_items`) ──────────────
create table circuit_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) not null,
  circuit_id uuid not null,
  round int not null check (round >= 1),
  position int not null check (position >= 1),
  movement_id uuid not null,
  created_at timestamptz not null default now(),
  unique (circuit_id, round, position),
  foreign key (org_id, circuit_id) references circuits (org_id, id) on delete cascade,
  -- A movement used in a circuit is retired (is_active), never deleted.
  foreign key (org_id, movement_id) references exercise_library (org_id, id) on delete restrict
);
create index idx_circuit_items_circuit on circuit_items (circuit_id);
create index idx_circuit_items_movement on circuit_items (movement_id);
create index idx_circuit_items_org on circuit_items (org_id);

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
alter table circuits      enable row level security;
alter table circuit_items enable row level security;

revoke all on circuits, circuit_items from anon;
grant select, insert, update, delete on circuits, circuit_items to authenticated;

create policy "staff_manage_circuits"
  on circuits for all
  using (org_id = get_user_org() and get_user_role() in ('owner', 'coach'))
  with check (org_id = get_user_org() and get_user_role() in ('owner', 'coach'));

create policy "clients_read_own_or_published_circuits"
  on circuits for select
  using (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and source <> 'ai_draft'
    and (is_published or created_for = any (current_user_client_id()))
  );

-- Items delegate to the circuit: the subquery runs under the caller's own
-- RLS, so only circuits they may read resolve.
create policy "staff_manage_circuit_items"
  on circuit_items for all
  using (org_id = get_user_org() and get_user_role() in ('owner', 'coach')
         and circuit_id in (select id from circuits))
  with check (org_id = get_user_org() and get_user_role() in ('owner', 'coach')
         and circuit_id in (select id from circuits));

create policy "clients_read_circuit_items"
  on circuit_items for select
  using (org_id = get_user_org() and get_user_role() = 'client'
         and circuit_id in (select id from circuits));

-- ============================================================
-- SEED — The Grizzly, for Wild Wanderers Fitness only
--
-- Only what the spec states is filled in. For the nine movements that is the
-- name, the area and the equipment (spec list numbers 15, 19, 26, 30, 31, 37,
-- 44, 45, 46). Muscles, level, sides and cues stay empty for Gabe to fill:
-- cues are his words only. Clip and poster paths stay null until clips upload.
-- Squat jump's swap (list number 11, Bodyweight squat) is not linked because
-- that movement is not in the library yet.
--
-- If the org already has a movement with the same name and no slug, that row
-- is adopted (it gains the slug and tags) so the library never holds two.
--
-- The circuit has NO items yet: the spec lists the nine movements but not
-- which three go in which round, and that order is not guessed here.
-- Idempotent.
-- ============================================================
insert into exercise_library (org_id, title, slug, areas, equipment)
select o.id, v.title, v.slug, v.areas, 'none'
from (select id from organizations where slug = 'wild-wanderers-fitness') o
cross join (values
  ('Back lunge',         'back-lunge',         array['knees']),
  ('Glute bridge march', 'glute-bridge-march', array['posterior_chain']),
  ('Dead bugs',          'dead-bugs',          array['core']),
  ('Ab bikes',           'ab-bikes',           array['core']),
  ('Kickouts',           'kickouts',           array['core']),
  ('Shoulder taps',      'shoulder-taps',      array['upper_push']),
  ('Inchworm',           'inchworm',           array['full_body']),
  ('T rotation',         't-rotation',         array['full_body']),
  ('Squat jump',         'squat-jump',         array['full_body'])
) as v(title, slug, areas)
where not exists (
  select 1 from exercise_library e where e.org_id = o.id and e.slug = v.slug
)
on conflict (org_id, title) do update
  set slug = excluded.slug,
      areas = excluded.areas,
      equipment = excluded.equipment,
      updated_at = now()
  where exercise_library.slug is null;

insert into circuits (org_id, slug, name, format, source)
select o.id, 'the-grizzly', 'The Grizzly',
       '{"rounds": 3, "sets_per_round": 3, "work_s": 45, "rest_s": 15, "round_rest_s": 60, "ready_s": 15}'::jsonb,
       'coach'
from organizations o
where o.slug = 'wild-wanderers-fitness'
  and not exists (
    select 1 from circuits c where c.org_id = o.id and c.slug = 'the-grizzly'
  );
