-- Startseite: Dashboard-Widgets, eigene Hintergrundbilder, Bildschirmzeit

-- 1) Widgets des Dashboards (Position im Raster + Einstellungen je Widget).
--    Eigene Tabelle statt JSON in den Einstellungen, damit das Produktivitätssystem
--    später Quicklinks und Co. direkt lesen und spiegeln kann.
create table if not exists public.home_widgets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mode        text not null default 'default',      -- default | focus | study | entertainment
  type        text not null,                         -- weather | calendar | todos | worldclock | quicklinks | …
  x           integer not null default 0,
  y           integer not null default 0,
  w           integer not null default 3,
  h           integer not null default 3,
  config      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists home_widgets_user_mode_idx on public.home_widgets (user_id, mode);
create trigger trg_home_widgets_updated before update on public.home_widgets for each row execute function public.set_updated_at();
alter table public.home_widgets enable row level security;
create policy "own rows: select" on public.home_widgets for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.home_widgets for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.home_widgets for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.home_widgets for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.home_widgets to authenticated;

-- 2) Bildschirmzeit in Chrome: Sekunden pro Website und Tag
create table if not exists public.screen_time (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  domain      text not null,
  seconds     integer not null default 0 check (seconds >= 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day, domain)
);
create trigger trg_screen_time_updated before update on public.screen_time for each row execute function public.set_updated_at();
alter table public.screen_time enable row level security;
create policy "own rows: select" on public.screen_time for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.screen_time for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.screen_time for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.screen_time for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.screen_time to authenticated;

-- 3) Eigene Hintergrundbilder: privater Ordner pro Nutzer (<user_id>/datei.jpg)
insert into storage.buckets (id, name, public) values ('wallpapers', 'wallpapers', false)
on conflict (id) do nothing;
create policy "wallpapers: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "wallpapers: own folder write" on storage.objects for insert to authenticated
  with check (bucket_id = 'wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "wallpapers: own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "wallpapers: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);
