# Better Chrome

Persönliche Chrome-Erweiterung (Manifest V3) als zentrale Arbeitsumgebung in der Seitenleiste – gebaut nur für einen Nutzer. Daten liegen in Supabase.

## Funktionen
- **Inbox & Quick Notes** (ein Fenster, zwei Tabs): Einträge vom iPhone-Kurzbefehl, auswählbare Karten, Archiv statt Löschen; Diskette speichert dauerhaft unter Notes.
- **Leselisten & Notes**: eigene Listen (umbenennen, anlegen, löschen), Unterordner, Stichworte, Listen- und Kartenansicht, Suche über Listen und Notes.
- **YouTube-Modus**: echte YouTube-Playlists (Data API), aktuelles Video, Wiedergabeliste des Tabs, Liste „YouTube-Kanäle“, Ziehen zwischen Leselisten und Playlists.
- **Werkzeuge unten**: Kalender (Google über iCal), Übersetzer (Chrome/DeepL), Shortcuts, To-Do, Timer (Pomodoro, Fokus, Timer), Taschenrechner (Strg+Umschalt+1), Erinnerungen mit Health (Wasser, Bewegung, Blaulicht).
- **Startseite** (neuer Tab): ruhige Ansicht (Uhr, Begrüßung, Datum, Suche, 5 Topfavoriten mit Glas-Symbolen, Szenen-Tabs mit eigenem Hintergrund und Dashboard) und darunter ein frei anpassbares Glas-Dashboard im Raster (Begrüßung, Uhrzeit, Wetter, Kalender, To-Dos, Weltuhr, Quicklinks, Suche, Notiz, Bildschirmzeit, Claude-Limits – jede Art beliebig oft); Pop-up für Sitzung und Bildschirmzeit.
- **Mitteilungen** als Windows-Mitteilung oder Chrome-Hinweis, auch bei geschlossener Seitenleiste.

## Aufbau
| Pfad | Inhalt |
|---|---|
| `manifest.json`, `background.js`, `bg-tools.js` | Erweiterung, Hintergrund (Badge, Timer, Health-Erinnerungen, Rechner-Fenster) |
| `sidepanel.html/.css`, `main.js` | Seitenleiste und Start |
| `core.js`, `db.js`, `layout.js` | Hilfen, Supabase-Client/Einstellungen, Fenster/Leiste/Einstellungen |
| `library.js`, `notes.js`, `notes-store.js`, `inbox.js` | Leselisten, Quick Notes/To-Dos, Notes, Inbox |
| `tools.js`, `timer.js`, `health.js`, `youtube.js` | Kalender/Übersetzer/Shortcuts, Timer, Health, YouTube-Modus |
| `yt-queue.js` | Inhaltsskript auf youtube.com (liest die Wiedergabeliste) |
| `yt-shorts.js` | Inhaltsskript auf youtube.com: Shorts ausblenden, Shorts-Links im normalen Player |
| `ig-seek.js` | Inhaltsskript auf instagram.com: Spulleiste für Reels und Videos (−10 s, +10 s, Letzte 10 s) |
| `newtab.html/.css/.js` | Startseite (neuer Tab): Ansichten, Hintergrund, Einstellungen |
| `home-links.js` | Link-Vorlagen, Topfavoriten und Liquid-Glass-Symbole (aus Favicons) |
| `home-widgets.js`, `home-cal.js`, `home-session.js` | Dashboard-Widgets mit Datenschicht `HomeData`, Termine, Sitzungs-/Bildschirmzeit-Pop-up |
| `bg-screentime.js` | Bildschirmzeit-Messung im Hintergrund |
| `calc.html/.js`, `notify.html/.js` | Taschenrechner- und Hinweis-Fenster |
| `wallpapers/` | Mitgelieferte Hintergrundbilder (WebP) und Vorschaubilder in `thumbs/`; Liste in `WALLPAPERS` (newtab.js) |
| `lib/` | supabase-js, ical.js und gridstack.js (mit Lizenzen) |
| `supabase/migrations/` | Datenbank-Schema (so in Supabase angewendet) |
| `supabase/functions/inbox/` | Edge Function für den iPhone-Kurzbefehl |

## Installieren
1. `chrome://extensions` → Entwicklermodus → „Entpackte Erweiterung laden“ → diesen Ordner wählen.
2. Seitenleiste öffnen, mit dem Supabase-Login anmelden.
3. `chrome://extensions/shortcuts` prüfen: Taschenrechner = Strg+Umschalt+1 (Global).

`config.js` enthält nur die Projekt-Adresse und den öffentlichen (publishable) Schlüssel von Supabase. Geheime Schlüssel gehören nie ins Repository.

Änderungen: siehe [CHANGELOG.md](CHANGELOG.md).
