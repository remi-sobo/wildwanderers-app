-- ============================================================
-- Wild Wanderers — Outbound messages, part 1: the schema
-- (WW Messaging Build, Nov 30 2026; email first, SMS later)
--
-- The owner writes one message, picks who gets it, and sends it now or on a
-- schedule. Three tables:
--
--   * outbound_messages            one row per message: the audience, the
--                                  words, and where it is (draft, scheduled,
--                                  sending, sent, failed).
--   * outbound_message_recipients  one row per person per message, with what
--                                  happened to their copy. Unique on
--                                  (message_id, email), so a message can never
--                                  reach the same address twice.
--   * email_unsubscribes           one row per address that asked to stop.
--                                  The send path checks it for every
--                                  recipient, whichever list they came from.
--                                  Nothing stored an unsubscribe before this.
--
-- Guardrails:
--   * Owner only, read only. Recipient emails live here, so no coach, client,
--     parent, advisor, other org, or anon reads a row. This matches the
--     popup_* tables.
--   * Every write goes app-side through the service-role admin client after
--     an owner check (the library_email_sends pattern). No app role can
--     insert, update, or delete, so the send path's rules (skip the
--     unsubscribed, quiet hours, send once) cannot be stepped around from a
--     browser.
--   * Every row carries org_id, and a recipient row must sit in its
--     message's org (a composite foreign key, not a trigger).
--   * Emails are stored lowercased, so uniqueness is exact.
--   * 'sms' is allowed as a channel now so the SMS phase adds no migration
--     to this table. Nothing sends SMS yet.
-- ============================================================

-- ── outbound_messages ──────────────────────────────────────
create table outbound_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  channel text not null default 'email' check (channel in ('email', 'sms')),
  audience text not null check (audience in ('popup_list', 'clients', 'custom')),
  -- For audience 'custom' (Pick people): who was picked, as
  -- [{"type": "subscriber" | "client", "id": "<uuid>"}]. Resolved to real
  -- addresses at send time, like every other audience.
  custom_contacts jsonb not null default '[]'::jsonb check (jsonb_typeof(custom_contacts) = 'array'),
  subject text not null default '',
  -- Plain text with line breaks. Rendered to simple HTML at send.
  body text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'sending', 'sent', 'failed')),
  scheduled_for timestamptz,
  sent_at timestamptz,
  recipient_count int not null default 0 check (recipient_count >= 0),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A scheduled message always says when.
  check (status <> 'scheduled' or scheduled_for is not null),
  -- Lets a recipient row prove it is in its message's org.
  unique (id, org_id)
);
create index outbound_messages_org_idx on outbound_messages (org_id, created_at desc);
-- What the cron route asks every five minutes: which scheduled messages are due.
create index outbound_messages_due_idx on outbound_messages (scheduled_for) where status = 'scheduled';

-- ── outbound_message_recipients ────────────────────────────
create table outbound_message_recipients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  message_id uuid not null,
  contact_type text not null check (contact_type in ('subscriber', 'client')),
  -- library_subscribers.id or clients.id. No foreign key: the record of a
  -- send outlives the contact.
  contact_id uuid not null,
  email text not null check (email = lower(email) and email <> ''),
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'delivered', 'opened', 'bounced', 'failed', 'skipped_unsubscribed')),
  -- The email provider's id for this copy, so a webhook can find the row.
  provider_id text,
  opened_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (message_id, org_id) references outbound_messages (id, org_id) on delete cascade,
  -- One copy per address per message. This is what makes a double send
  -- impossible, whatever the code above it does.
  unique (message_id, email)
);
create index outbound_message_recipients_provider_idx
  on outbound_message_recipients (provider_id) where provider_id is not null;

-- ── email_unsubscribes ─────────────────────────────────────
create table email_unsubscribes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  email text not null check (email = lower(email) and email <> ''),
  -- 'link' is the person's own click on the footer link. 'owner' is the owner
  -- taking someone off by hand.
  source text not null default 'link' check (source in ('link', 'owner')),
  -- The message whose footer link they used, when known.
  message_id uuid references outbound_messages(id) on delete set null,
  unsubscribed_at timestamptz not null default now(),
  unique (org_id, email)
);

-- ============================================================
-- ROW LEVEL SECURITY — owner reads, nobody writes
-- ============================================================
alter table outbound_messages           enable row level security;
alter table outbound_message_recipients enable row level security;
alter table email_unsubscribes          enable row level security;

create policy "owner_reads_outbound_messages" on outbound_messages for select to authenticated
  using (org_id = get_user_org() and get_user_role() = 'owner');
create policy "owner_reads_outbound_message_recipients" on outbound_message_recipients for select to authenticated
  using (org_id = get_user_org() and get_user_role() = 'owner');
create policy "owner_reads_email_unsubscribes" on email_unsubscribes for select to authenticated
  using (org_id = get_user_org() and get_user_role() = 'owner');

-- Grants match the policies: authenticated may only select, anon nothing.
-- Writes are the service role's, app-side, after an owner check.
revoke all on outbound_messages, outbound_message_recipients, email_unsubscribes from anon, authenticated;
grant select on outbound_messages, outbound_message_recipients, email_unsubscribes to authenticated;
