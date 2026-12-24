-- Bills, trip plans, the year plan, medicine doses and calendar links.
-- Everything here adds; nothing is changed or dropped. Only the server reads
-- or writes these tables, so the browser roles get nothing.

-- Bills and paychecks entered by hand, and found ones the person said to skip.
create table if not exists finance.bills (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null default '',
  amount     numeric(12,2) not null default 0 check (amount >= 0),
  every      text not null default 'month' check (every in ('week', '2weeks', 'month', 'quarter', 'year', 'once')),
  next_due   date not null default current_date,
  kind       text not null default 'bill' check (kind in ('bill', 'subscription', 'paycheck', 'skip')),
  autopay    boolean not null default false,
  on_card    boolean not null default false,   -- charged to a card, so it isn't taken from checking
  match_key  text,                              -- the merchant in the bank feed this stands for
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bills_user_idx on finance.bills(user_id, next_due);
create unique index if not exists bills_user_match_idx on finance.bills(user_id, match_key) where match_key is not null;
alter table finance.bills enable row level security;
revoke all on finance.bills from public, anon, authenticated;
grant select, insert, update, delete on finance.bills to service_role;

-- Packing list, day-by-day plan and spending for a trip.
alter table travel.trips add column if not exists plan jsonb not null default '{}'::jsonb;

-- One look back and one plan per year.
create table if not exists career.year_plans (
  user_id    uuid not null references auth.users(id) on delete cascade,
  year       smallint not null check (year between 2000 and 2200),
  proud      text not null default '',
  stop       text not null default '',
  focus      uuid[] not null default '{}',      -- goals chosen for the year
  done       boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, year)
);
alter table career.year_plans enable row level security;
revoke all on career.year_plans from public, anon, authenticated;
grant select, insert, update, delete on career.year_plans to service_role;

-- Doses ticked off by day.
create table if not exists public.medication_doses (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  medication_id uuid not null references public.medications(id) on delete cascade,
  day           date not null,
  slot          smallint not null default 0,    -- 0 first dose of the day, 1 second
  taken_at      timestamptz not null default now(),
  unique (medication_id, day, slot)
);
create index if not exists medication_doses_user_day_idx on public.medication_doses(user_id, day);
alter table public.medication_doses enable row level security;
revoke all on public.medication_doses from public, anon, authenticated;
grant select, insert, update, delete on public.medication_doses to service_role;

-- A calendar's private address, encrypted. It opens the whole calendar to
-- whoever holds it, so it is never sent back to a browser.
create table if not exists hub.calendar_feeds (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null default 'Google Calendar',
  url_enc    text not null,
  checked_at timestamptz,
  problem    text,
  created_at timestamptz not null default now()
);
create index if not exists calendar_feeds_user_idx on hub.calendar_feeds(user_id);
alter table hub.calendar_feeds enable row level security;
revoke all on hub.calendar_feeds from public, anon, authenticated;
grant select, insert, update, delete on hub.calendar_feeds to service_role;

notify pgrst, 'reload schema';
