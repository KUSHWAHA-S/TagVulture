-- =========================================
-- 1. TABLES
-- =========================================

-- Seed list of popular sites (for leaderboards)
create table public.sites (
  domain      text primary key,
  name        text not null,
  category    text not null,
  is_seeded   boolean not null default false,
  created_at  timestamptz not null default now()
);

-- Latest audit result per domain (the cache)
create table public.audits (
  domain          text primary key,
  url             text not null,
  seo_data        jsonb,
  vitals_data     jsonb,
  score           smallint check (score between 0 and 100),
  framework       text,
  has_field_data  boolean not null default false,
  updated_at      timestamptz not null default now()
);

-- One row per audit run (for trend charts)
create table public.audit_history (
  id          bigint generated always as identity primary key,
  domain      text not null references public.audits(domain) on delete cascade,
  score       smallint check (score between 0 and 100),
  lcp_ms      int,
  inp_ms      int,
  cls         numeric(5,3),
  ttfb_ms     int,
  source      text not null check (source in ('field', 'lab')),
  created_at  timestamptz not null default now()
);

create index audit_history_domain_created_idx
  on public.audit_history (domain, created_at desc);

-- Background jobs (progress shown to the user)
create table public.audit_jobs (
  id           uuid primary key default gen_random_uuid(),
  domain       text not null,
  url          text not null,
  status       text not null default 'pending'
               check (status in ('pending', 'seo_done', 'done', 'failed')),
  seo_data     jsonb,
  vitals_data  jsonb,
  error        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Only ONE running job per domain (dedupe at database level)
create unique index audit_jobs_one_active_per_domain
  on public.audit_jobs (domain)
  where status in ('pending', 'seo_done');

-- Rate limiting (fixed window)
create table public.rate_limits (
  ip_hash       text not null,
  window_start  timestamptz not null,
  count         int not null default 1,
  primary key (ip_hash, window_start)
);

-- Real-user monitoring of our own app
create table public.rum_events (
  id          bigint generated always as identity primary key,
  metric      text not null check (metric in ('LCP', 'INP', 'CLS', 'TTFB', 'FCP')),
  value       numeric not null,
  page        text not null,
  device      text,
  created_at  timestamptz not null default now()
);

-- Product funnel events (no personal data)
create table public.events (
  id          bigint generated always as identity primary key,
  name        text not null,
  domain      text,
  session_id  text,
  props       jsonb,
  created_at  timestamptz not null default now()
);

-- =========================================
-- 2. RATE LIMIT FUNCTION (safe under many parallel requests)
-- =========================================

create or replace function public.hit_rate_limit(
  p_ip_hash text,
  p_limit   int,
  p_window  interval
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := date_bin(p_window, now(), timestamptz '2000-01-01');
  v_count  int;
begin
  insert into public.rate_limits (ip_hash, window_start, count)
  values (p_ip_hash, v_window, 1)
  on conflict (ip_hash, window_start)
  do update set count = public.rate_limits.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

-- Only the server (service role) may call it
revoke execute on function public.hit_rate_limit(text, int, interval)
  from public, anon, authenticated;

-- =========================================
-- 3. ROW LEVEL SECURITY
-- =========================================

alter table public.sites          enable row level security;
alter table public.audits         enable row level security;
alter table public.audit_history  enable row level security;
alter table public.audit_jobs     enable row level security;
alter table public.rate_limits    enable row level security;
alter table public.rum_events     enable row level security;
alter table public.events         enable row level security;

-- Public READ for what the website shows
create policy "Anyone can read sites"
  on public.sites for select to anon, authenticated using (true);

create policy "Anyone can read audits"
  on public.audits for select to anon, authenticated using (true);

create policy "Anyone can read audit history"
  on public.audit_history for select to anon, authenticated using (true);

create policy "Anyone can read audit jobs"
  on public.audit_jobs for select to anon, authenticated using (true);

-- rate_limits, rum_events, events: NO policies = nobody but the server

-- =========================================
-- 4. REALTIME
-- =========================================

alter publication supabase_realtime add table public.audit_jobs;