create table if not exists public.water_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ml         integer not null check (ml > 0 and ml <= 5000),
  created_at timestamptz not null default now()
);
create index if not exists water_log_user_day_idx on public.water_log (user_id, created_at desc);
alter table public.water_log enable row level security;
create policy "own rows: select" on public.water_log for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.water_log for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.water_log for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, delete on public.water_log to authenticated;
