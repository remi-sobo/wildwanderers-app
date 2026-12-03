-- ============================================================
-- Wild Wanderers — Quick Workout: the data it needs
-- Spec: specs/WW_Quick_Workout_Spec.md (where it says timed_workouts, read
-- circuits; they are the same table).
--
-- A client taps where, how long and what to work, and the app assembles a
-- workout by fixed rules from the org's clip library. No AI is involved. The
-- result is an ordinary circuit, made by the client for themself, that the
-- player runs.
--
--   * exercise_library.impact   low | high. "No jumping" leaves out high.
--   * exercise_library.posture  standing | floor. Orders a round so people
--                               get down to the floor once, not up and down.
--   * circuits.source           gains 'quick'.
--   * circuits.params           what the client chose: {where, equipment[],
--                               minutes, focus, timing, no_jumping, seed,
--                               saved}. Choices only, never anything about
--                               the body.
--   * circuits.completed_at     stamped when the client finishes it, for the
--                               coach's read-only feed.
--
-- Access added here, and only this: a client may create, update and delete a
-- circuit that is source 'quick', made for themself, in their own org, and
-- never published. They still cannot touch a coach's circuit, another
-- client's, or anything in another org. Staff policies are unchanged, so the
-- coach reads every quick workout in their org.
-- ============================================================

-- ── movement tags the rules read ────────────────────────────
alter table exercise_library
  add column impact text,
  add column posture text;

alter table exercise_library
  add constraint exercise_library_impact_known
    check (impact is null or impact in ('low', 'high')),
  add constraint exercise_library_posture_known
    check (posture is null or posture in ('standing', 'floor'));

-- The three jumping movements the spec names, where they already exist.
update exercise_library e
set impact = 'high', updated_at = now()
from organizations o
where o.id = e.org_id
  and o.slug = 'wild-wanderers-fitness'
  and e.slug in ('squat-jump', 'mountain-climbers', 'burpee')
  and e.impact is distinct from 'high';

-- ── circuits: the quick source ──────────────────────────────
alter table circuits
  add column params jsonb,
  add column completed_at timestamptz;

alter table circuits drop constraint circuits_source_known;
alter table circuits
  add constraint circuits_source_known
    check (source in ('coach', 'ai_draft', 'ai_approved', 'quick')),
  -- A quick workout always belongs to one client and is never shared.
  add constraint circuits_quick_is_personal
    check (source <> 'quick' or (created_for is not null and not is_published)),
  add constraint circuits_params_is_object
    check (params is null or jsonb_typeof(params) = 'object');

create index idx_circuits_quick_recent
  on circuits (org_id, created_at desc) where source = 'quick';

-- ── a client's own quick workouts ───────────────────────────
create policy "clients_insert_own_quick_circuits"
  on circuits for insert
  with check (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and source = 'quick'
    and created_for = any (current_user_client_id())
    and not is_published
    and approved_by is null
    and approved_at is null
  );

create policy "clients_update_own_quick_circuits"
  on circuits for update
  using (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and source = 'quick'
    and created_for = any (current_user_client_id())
  )
  with check (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and source = 'quick'
    and created_for = any (current_user_client_id())
    and not is_published
    and approved_by is null
    and approved_at is null
  );

create policy "clients_delete_own_quick_circuits"
  on circuits for delete
  using (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and source = 'quick'
    and created_for = any (current_user_client_id())
  );

-- Items of those circuits. The subquery runs under the client's own RLS and
-- names the two conditions again, so a published coach circuit the client can
-- read never qualifies for a write.
create policy "clients_write_own_quick_circuit_items"
  on circuit_items for insert
  with check (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and circuit_id in (
      select id from circuits
      where source = 'quick' and created_for = any (current_user_client_id())
    )
  );

create policy "clients_delete_own_quick_circuit_items"
  on circuit_items for delete
  using (
    org_id = get_user_org()
    and get_user_role() = 'client'
    and circuit_id in (
      select id from circuits
      where source = 'quick' and created_for = any (current_user_client_id())
    )
  );
