-- Events and special dates added in the app, and links that share one item.
-- Everything here adds; nothing is changed or dropped. Only the server reads
-- or writes these tables, so the browser roles get nothing.

create table if not exists hub.calendar_events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  kind         text not null default 'event' check (kind in ('event', 'date')),   -- date: a birthday or anniversary
  title        text not null check (char_length(title) between 1 and 200),
  starts_on    date not null,
  ends_on      date check (ends_on is null or ends_on >= starts_on),              -- last day, when it covers several
  start_time   time,                                                              -- null: all day
  end_time     time,                                                              -- earlier than start_time: ends the next morning
  tz           text not null default 'America/New_York',                          -- the clock the times are on
  repeat       text not null default 'once' check (repeat in ('once', 'daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')),
  location     text not null default '',
  notes        text not null default '',
  is_household boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists calendar_events_user_idx on hub.calendar_events(user_id, starts_on);
alter table hub.calendar_events enable row level security;
revoke all on hub.calendar_events from public, anon, authenticated;
grant select, insert, update, delete on hub.calendar_events to service_role;

-- Whoever holds the token can read what it names until the row is deleted: one
-- item, or a calendar to subscribe to (item_id is then the owner's own id).
--   mine:   what the owner added, for their own Google or Apple calendar
--   family: only what the owner shows to the family, to give to other people
create table if not exists hub.calendar_shares (
  token      text primary key check (char_length(token) >= 20),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('event', 'todo', 'reminder', 'mine', 'family')),
  item_id    uuid not null,
  created_at timestamptz not null default now(),
  unique (kind, item_id)
);
create index if not exists calendar_shares_user_idx on hub.calendar_shares(user_id);
alter table hub.calendar_shares enable row level security;
revoke all on hub.calendar_shares from public, anon, authenticated;
grant select, insert, update, delete on hub.calendar_shares to service_role;

notify pgrst, 'reload schema';
