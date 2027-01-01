create table if not exists desk_cache (
  cache_key text primary key,
  payload jsonb not null,
  saved_at timestamptz not null default now()
);

create table if not exists premarket_archive (
  session_date text primary key,
  payload jsonb not null,
  saved_at timestamptz not null default now()
);
