-- A child's own practice path in math and reading, beside the school's week.
-- Everything here adds; nothing is changed or dropped. Only the server reads
-- or writes these tables, so the browser roles get nothing.

-- Where the child is on each skill, and when it is due for another look.
create table if not exists hub.child_path_skills (
  child_id    uuid not null references hub.family_members(id) on delete cascade,
  subject     text not null check (subject in ('math', 'reading')),
  skill       text not null check (length(skill) between 1 and 12),
  status      text not null default 'learning' check (status in ('learning', 'solid')),
  strong_days smallint not null default 0 check (strong_days >= 0),
  strong_on   date,
  slips       smallint not null default 0 check (slips >= 0),
  box         smallint not null default 0 check (box between 0 and 5),
  due_on      date,
  last_on     date,
  solid_on    date,
  via         text not null default 'practice' check (via in ('practice', 'check', 'parent')),
  updated_at  timestamptz not null default now(),
  primary key (child_id, subject, skill)
);

-- One row per finished set. The id comes from the child's screen, so a set
-- sent twice counts once.
create table if not exists hub.child_path_sets (
  id         uuid primary key,
  child_id   uuid not null references hub.family_members(id) on delete cascade,
  subject    text not null check (subject in ('math', 'reading')),
  kind       text not null default 'daily' check (kind in ('daily', 'check')),
  skill      text,
  done_on    date not null,
  first_try  smallint not null default 0 check (first_try >= 0),
  total      smallint not null default 0 check (total >= 0),
  seconds    integer check (seconds >= 0),
  results    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists child_path_sets_child_idx on hub.child_path_sets (child_id, subject, created_at desc);

alter table hub.child_path_skills enable row level security;
alter table hub.child_path_sets   enable row level security;
revoke all on hub.child_path_skills, hub.child_path_sets from public, anon, authenticated;
grant select, insert, update, delete on hub.child_path_skills, hub.child_path_sets to service_role;
