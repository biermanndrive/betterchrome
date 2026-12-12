# Arbeitsweise in diesem Repository

- Sprache: Deutsch (UI-Texte, Kommentare, Commits, Antworten an Linus).
- Dieses Repository ist die maßgebliche Quelle. **Jede Änderung wird committet und gepusht** – nicht nur als ZIP ausgeliefert.
- Bei jeder Änderung an der Erweiterung: `version` in `manifest.json` erhöhen und einen Eintrag in `CHANGELOG.md` ergänzen. Neue oder geänderte Funktionen auch in `FEATURES.md` (Liste aller Funktionen) nachtragen.
- Datenbank-Änderungen nur als neue Datei in `supabase/migrations/` (Zeitstempel-Präfix) und genauso in Supabase anwenden; Edge Functions unter `supabase/functions/<name>/` pflegen und nach dem Deploy hier aktualisieren.
- Keine geheimen Schlüssel ins Repository (nur der öffentliche Supabase-Schlüssel in `config.js`). Keine persönlichen Daten oder Test-Exporte.
- Klassische Skripte teilen sich einen globalen Namensraum: neue globale Namen vor dem Einfügen auf Kollisionen prüfen.
- Nach Änderungen testen (Playwright mit Mocks), committen und pushen, dann zusätzlich ein ZIP für Linus bauen. Der ganze Repository-Ordner ist als entpackte Erweiterung ladbar.
