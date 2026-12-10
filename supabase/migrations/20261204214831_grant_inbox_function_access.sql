-- Die Inbox-Funktion (läuft als service_role) braucht genau diese Rechte:
-- Schlüssel prüfen + "zuletzt benutzt" setzen, Inbox-Eintrag anlegen.
grant select, update on public.api_tokens to service_role;
grant select, insert on public.inbox_items to service_role;
