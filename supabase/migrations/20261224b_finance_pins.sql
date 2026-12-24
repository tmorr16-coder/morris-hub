-- The finance PIN, checked on the server.
--
-- hub.preferences.finance_pin held the PIN as plain text, readable and writable
-- by the signed-in browser. This table holds only a keyed hash, and only the
-- server can reach it: row-level security is on with no policies, and the
-- browser roles have no grants.
create table if not exists hub.finance_pins (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  hash         text,                              -- null: the person removed their PIN
  salt         text,
  source       text not null default 'set' check (source in ('set', 'legacy')),
  failed       integer not null default 0,        -- wrong tries since the last right one
  locked_until timestamptz,
  version      uuid not null default gen_random_uuid(),  -- a new PIN ends every open unlock
  updated_at   timestamptz not null default now()
);
alter table hub.finance_pins enable row level security;
revoke all on hub.finance_pins from public, anon, authenticated;
grant select, insert, update, delete on hub.finance_pins to service_role;

-- The PIN guards the app's own pages, but a signed-in browser could also ask
-- the database for finance rows directly. Nothing in the app does: every finance
-- read and write goes through the server. So the browser roles lose the schema.
revoke usage on schema finance from anon, authenticated;
revoke all on all tables in schema finance from anon, authenticated;

notify pgrst, 'reload schema';
