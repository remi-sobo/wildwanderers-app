-- ============================================================
-- Wild Wanderers — Outbound messages, part 2: the Dec 6 pop-up draft
--
-- One draft, waiting in Fitness → Email, so Gabe fills one blank and sends.
-- Wild Wanderers Fitness only. The words are the ones agreed on Nov 30 2026;
-- the location details come from Gabe's own email for the Oct 24 pop-up.
--
-- It is a draft: nothing sends from this file. The start time is left as a
-- bracketed blank on purpose. The send path refuses any message with a
-- bracketed blank in it, so this cannot go out until the time is filled in.
--
-- Safe to run twice: it only inserts when the org has no message with this
-- subject yet.
-- ============================================================

insert into outbound_messages (org_id, channel, audience, subject, body, status)
select o.id, 'email', 'popup_list',
  'Sunday pop-up: here''s where we''re meeting',
  $body$Hey friends,

This Sunday, December 6, we're back outside. [START TIME, Gabe fills in] at the Palo Alto Baylands Athletic Center.

Park in the main lot, there's plenty of parking, and walk over to the baseball field. Bathrooms are right there.

Bring water, a towel, and a layer. It might be cold. Bring a mat if you want one for the floor work.

It's $25 by Venmo, Zelle, or cash, and if you bring two friends, yours is free. Ages 10 and up are welcome with a parent or guardian, and everyone signs a quick waiver at check-in.

Venmo: venmo.com/u/gabebrewha07

Can't wait to move with you.

Gabe$body$,
  'draft'
from organizations o
where o.slug = 'wild-wanderers-fitness'
  and not exists (
    select 1 from outbound_messages m
    where m.org_id = o.id and m.subject = 'Sunday pop-up: here''s where we''re meeting'
  );
