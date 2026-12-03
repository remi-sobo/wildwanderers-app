-- ============================================================
-- Wild Wanderers — Library Phase B: The Grizzly's moves
--
-- The Grizzly circuit was seeded without items because the round order was
-- not in the spec. The order here is the published one, from the video's own
-- upload notes (The_Grizzly_YouTube.md):
--
--   Round 1: Inchworm, Glute Bridge March, Shoulder Taps
--   Round 2: Back Lunge, Dead Bugs, Kickouts
--   Round 3: T Rotation, Squat Jump, Ab Bikes
--
-- Movements are matched by slug, which stays put when a movement is renamed
-- (back-lunge is now shown as Reverse lunge). Wild Wanderers Fitness only.
-- Idempotent: it does nothing once the circuit has any items, and it adds
-- nothing unless all nine movements are found.
-- ============================================================
with ww as (
  select id from organizations where slug = 'wild-wanderers-fitness'
),
grizzly as (
  select c.id, c.org_id
  from circuits c join ww on ww.id = c.org_id
  where c.slug = 'the-grizzly'
    and not exists (select 1 from circuit_items i where i.circuit_id = c.id)
),
plan(round, position, slug) as (
  values
    (1, 1, 'inchworm'), (1, 2, 'glute-bridge-march'), (1, 3, 'shoulder-taps'),
    (2, 1, 'back-lunge'), (2, 2, 'dead-bugs'), (2, 3, 'kickouts'),
    (3, 1, 't-rotation'), (3, 2, 'squat-jump'), (3, 3, 'ab-bikes')
),
found as (
  select g.id as circuit_id, g.org_id, p.round, p.position, e.id as movement_id
  from grizzly g
  cross join plan p
  join exercise_library e on e.org_id = g.org_id and e.slug = p.slug
)
insert into circuit_items (org_id, circuit_id, round, position, movement_id)
select org_id, circuit_id, round, position, movement_id
from found
where (select count(*) from found) = 9;
