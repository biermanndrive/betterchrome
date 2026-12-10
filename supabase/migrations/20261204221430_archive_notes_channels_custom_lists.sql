-- 1) Inbox: nie löschen, nur archivieren
alter table public.inbox_items add column if not exists archived_at timestamptz;
create index if not exists inbox_items_active_idx on public.inbox_items (user_id, archived_at, created_at desc);
revoke delete on public.inbox_items from authenticated;

-- 2) Dauerhafte Notes
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text,
  content     text not null default '',
  url         text,
  file_path   text,
  source      text not null default 'quicknote',
  position    double precision not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists notes_user_idx on public.notes (user_id, position);
create trigger trg_notes_updated before update on public.notes for each row execute function public.set_updated_at();
alter table public.notes enable row level security;
create policy "own rows: select" on public.notes for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.notes for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.notes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.notes for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.notes to authenticated;

-- 3) Kanal-Liste (nur im YouTube-Modus sichtbar) + beliebige eigene Listen
alter table public.collections drop constraint if exists collections_system_key_check;
alter table public.collections add constraint collections_system_key_check
  check (system_key in ('reading','watch','knowledge','projects','channels'));

insert into public.collections (user_id, system_key, name, position)
select u.id, 'channels', 'YouTube-Kanäle', 100 from auth.users u
on conflict (user_id, system_key) do nothing;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.collections (user_id, system_key, name, position) values
    (new.id, 'reading',   'Reading List',   1),
    (new.id, 'watch',     'Watch List',     2),
    (new.id, 'knowledge', 'Knowledge',      3),
    (new.id, 'projects',  'Projects',       4),
    (new.id, 'channels',  'YouTube-Kanäle', 100);
  insert into public.quick_notes (user_id) values (new.id);
  insert into public.settings (user_id) values (new.id);
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
