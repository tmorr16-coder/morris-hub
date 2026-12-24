-- Redesign: sermon notes, saved news, typed career steps
-- and a trip checklist. Everything here adds; nothing is changed or dropped, so
-- the previous version of the app keeps working against this schema.

-- ── Bible: notes from sermons, each with as many passages as it needs ───────
create table if not exists bible.sermons (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  title        text not null default '',
  speaker      text not null default '',
  church       text not null default '',
  preached_on  date not null default current_date,
  passages     text[] not null default '{}',   -- 'ROM.8.28', 'LUK.15.11-24', 'PSA.23'
  notes        text not null default '',
  action       text not null default '',
  link         text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists sermons_user_date_idx on bible.sermons(user_id, preached_on desc);
alter table bible.sermons enable row level security;
drop policy if exists "own sermons" on bible.sermons;
create policy "own sermons" on bible.sermons for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on bible.sermons to authenticated, service_role;

-- ── News: stories kept for later ────────────────────────────────────────────
create table if not exists hub.saved_news (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  url         text not null,
  headline    text not null,
  source      text not null default '',
  summary     text not null default '',
  created_at  timestamptz not null default now(),
  unique (user_id, url)
);
alter table hub.saved_news enable row level security;
drop policy if exists "own saved news" on hub.saved_news;
create policy "own saved news" on hub.saved_news for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on hub.saved_news to authenticated, service_role;

-- ── Career: which part of 70/20/10 a step belongs to ────────────────────────
alter table career.career_milestones add column if not exists kind smallint check (kind in (70, 20, 10));

-- ── Travel: tasks ticked by hand (the rest are read from the itinerary) ─────
alter table travel.trips add column if not exists checklist jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
