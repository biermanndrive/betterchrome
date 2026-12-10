-- Angemeldete Nutzer dürfen über die App lesen/schreiben – welche Zeilen,
-- regeln weiterhin die Row-Level-Security-Richtlinien (nur eigene Daten).
-- Nicht angemeldete (anon) bekommen bewusst keinen Zugriff.
grant select, insert, update, delete on
  public.collections, public.links, public.inbox_items, public.quick_notes,
  public.todos, public.settings, public.api_tokens
to authenticated;
