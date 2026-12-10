-- Better Chrome · Grundschema
-- Jede Tabelle gehört einem Nutzer (user_id). Row Level Security sorgt dafür,
-- dass jeder nur seine eigenen Zeilen sieht – wichtig für später (Freunde).

create extension if not exists pgcrypto;

-- updated_at automatisch pflegen
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- 1) Sammlungen: Reading List, Watch List, Knowledge, Projects (+ Unterordner)
create table public.collections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id   uuid references public.collections(id) on delete cascade,
  system_key  text check (system_key in ('reading','watch','knowledge','projects')),
  name        text not null,
  position    double precision not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, system_key)
);

-- 2) Links in den Sammlungen
create table public.links (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  collection_id  uuid not null references public.collections(id) on delete cascade,
  url            text not null,
  title          text,
  description    text,
  image_url      text,
  keywords       text,              -- deine Stichwort-Notiz
  is_read        boolean not null default false,
  position       double precision not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 3) Inbox (vom iPhone, aus Chrome, aus der Web-App)
create table public.inbox_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  url         text,
  text        text,
  note        text,
  source      text not null default 'iPhone',
  file_path   text,                 -- Bild im Storage-Bucket "inbox"
  seen_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 4) Quick Notes (eine Notiz pro Nutzer)
create table public.quick_notes (
  user_id     uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  content     text not null default '',
  updated_at  timestamptz not null default now()
);

-- 5) To-Dos
create table public.todos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text        text not null,
  done        boolean not null default false,
  position    double precision not null default 0,
  done_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 6) Einstellungen (Layout, Fenster-Reihenfolge, Mitteilungsart, …) als JSON
create table public.settings (
  user_id     uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- 7) Persönliche Zugangsschlüssel (z. B. für den iPhone-Kurzbefehl).
--    Gespeichert wird nur ein Hash, nie der Schlüssel selbst.
create table public.api_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null,
  token_hash    text not null unique,
  last_used_at  timestamptz,
  created_at    timestamptz not null default now()
);

-- Indizes
create index on public.collections (user_id, parent_id, position);
create index on public.links (user_id, collection_id, position);
create index on public.links (user_id, url);
create index on public.inbox_items (user_id, created_at desc);
create index on public.todos (user_id, done, position);
create index on public.api_tokens (user_id);

-- updated_at-Trigger
create trigger trg_collections_updated before update on public.collections for each row execute function public.set_updated_at();
create trigger trg_links_updated       before update on public.links       for each row execute function public.set_updated_at();
create trigger trg_inbox_updated       before update on public.inbox_items for each row execute function public.set_updated_at();
create trigger trg_quick_notes_updated before update on public.quick_notes for each row execute function public.set_updated_at();
create trigger trg_todos_updated       before update on public.todos       for each row execute function public.set_updated_at();
create trigger trg_settings_updated    before update on public.settings    for each row execute function public.set_updated_at();

-- Row Level Security: jeder Nutzer nur seine eigenen Daten
do $$
declare t text;
begin
  foreach t in array array['collections','links','inbox_items','quick_notes','todos','settings','api_tokens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Neue Nutzer bekommen automatisch die vier Standard-Sammlungen,
-- eine leere Quick Note und leere Einstellungen.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.collections (user_id, system_key, name, position) values
    (new.id, 'reading',   'Reading List', 1),
    (new.id, 'watch',     'Watch List',   2),
    (new.id, 'knowledge', 'Knowledge',    3),
    (new.id, 'projects',  'Projects',     4);
  insert into public.quick_notes (user_id) values (new.id);
  insert into public.settings (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Privater Speicher für Inbox-Bilder: Ordner pro Nutzer (<user_id>/datei.jpg)
insert into storage.buckets (id, name, public) values ('inbox', 'inbox', false)
on conflict (id) do nothing;

create policy "inbox files: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'inbox' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "inbox files: own folder write" on storage.objects for insert to authenticated
  with check (bucket_id = 'inbox' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "inbox files: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'inbox' and (storage.foldername(name))[1] = (select auth.uid())::text);
