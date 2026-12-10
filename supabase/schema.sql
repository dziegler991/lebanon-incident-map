-- Tables used by the Lebanon Incident Map. Run once in the Supabase SQL editor.
-- Row level security is on with no policies: only the server (secret key) reads and writes.

create table if not exists public.lebmap_posts (
  id text primary key,                 -- "<source>:<post id>"
  source text not null,                -- see lib/sources.js
  url text,                            -- link to the post (Telegram post, WhatsApp channel, ...)
  original_url text,                   -- original post on X when the channel mirrors it
  posted_at timestamptz not null,
  approx_date boolean default false,   -- true when the source only gives a time of day
  text text not null,
  category text not null,
  place text,
  lat double precision not null,
  lon double precision not null,
  precision text,                      -- spot | town | city | admin | area
  created_at timestamptz default now()
);
create index if not exists lebmap_posts_posted_at_idx on public.lebmap_posts (posted_at desc);

create table if not exists public.lebmap_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  event_at timestamptz not null,
  category text not null default 'protest',
  status text not null check (status in ('tentative','confirmed')),
  title text not null,
  description text,
  place text,
  lat double precision not null,
  lon double precision not null,
  source_url text,
  ip_hash text,                        -- salted hash, used only for rate limiting
  hidden boolean not null default false -- set true to remove a report from the map
);
create index if not exists lebmap_reports_event_at_idx on public.lebmap_reports (event_at desc);

create table if not exists public.lebmap_state (key text primary key, value jsonb, updated_at timestamptz default now());

alter table public.lebmap_posts enable row level security;
alter table public.lebmap_reports enable row level security;
alter table public.lebmap_state enable row level security;
