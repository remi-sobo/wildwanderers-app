-- ============================================================
-- Kids pop-ups, phase 3: email a kids group, and tie an email to its day
-- (specs/kids-popups.md)
--
--   * audience gains kids_3to5 and kids_k2, resolved at send time from
--     list_memberships like the Sunday list. Unsubscribes still apply.
--   * popup_day_id says which pop-up day a message is about. "Send this
--     week's park" sets it; every other message leaves it empty. The
--     composite key keeps a message and its day in the same org.
--
-- RLS is unchanged: the owner reads, and no app role writes.
-- ORDER: apply before the code ships. The live code ignores both changes.
-- ============================================================

alter table outbound_messages drop constraint outbound_messages_audience_check;
alter table outbound_messages add constraint outbound_messages_audience_check
  check (audience in ('popup_list', 'kids_3to5', 'kids_k2', 'clients', 'custom'));

alter table popup_days add constraint popup_days_id_org_key unique (id, org_id);

alter table outbound_messages
  add column popup_day_id uuid,
  add constraint outbound_messages_popup_day_fkey
    foreign key (popup_day_id, org_id) references popup_days (id, org_id)
    on delete set null (popup_day_id);

create index outbound_messages_popup_day_idx on outbound_messages (popup_day_id) where popup_day_id is not null;
