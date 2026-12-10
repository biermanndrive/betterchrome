# Changelog

## 2.4.0 – 2026-12-10
- Neue Startseite (neuer Tab): Uhr, Begrüßung, Websuche, Tagesfokus mit Fokus-Timer, Foto des Tages (Bing) oder eigenes Bild, Wetter (Open-Meteo), Apps oben rechts, Favoriten unten, Spruch des Tages.
- Glas-Fenster rechts für To-Dos, Inbox, Notizen (Quick Notes + Notes), Termine (heute/morgen) und Timer – mit denselben Daten wie die Seitenleiste.
- Einstellungen der Startseite direkt auf der Seite (Zahnrad unten rechts); gespeichert unter `settings.home`.

## Inbox-Empfänger (Supabase) – 2026-12-10
- Fotos aus der Galerie kamen ohne Bild an: Der Dateiname (z. B. „IMG_0593“) wurde als geteilter Text gewertet und das Bild deshalb verworfen. Dateinamen gelten jetzt nicht mehr als Text.
- Protokoll vermerkt Format und Größe angekommener Bilder (ohne Inhalt).

## 2.3.1 – 2026-12-10
- Neues Logo (Symbole 16/32/48/128 px + `logo512.png`), Hintergrund transparent.
- Projekt liegt jetzt auf GitHub, inklusive Supabase-Migrationen und Edge Function.

## 2.3.0 – 2026-12-10
- YouTube-Modus zeigt die Wiedergabeliste des Tabs (z. B. auf der Startseite zusammengestellt): anklicken springt zum Video, einzeln oder als Ganzes in Playlists bzw. Leselisten ziehen.

## 2.2.0 – 2026-12-05
- Timer (Pomodoro, Fokus mit Ziel, allgemeiner Timer), läuft im Hintergrund weiter.
- Taschenrechner-Fenster mit Knopf und Strg+Umschalt+1.
- Erinnerungen-Bereich mit Tab „Health“: Wasser (Supabase `water_log`), Bewegung/frische Luft/Stehen, Blaulicht; Zeitfenster und Leerlauf-Pause.
- Behoben: „Liste hinzufügen“ konnte Listen doppelt anlegen.

## 2.1.0 – 2026-12-04
- Inbox und Quick Notes in einem Fenster mit Tabs; Notes-Bereich im Leselisten-Fenster.
- Inbox wird nur noch archiviert, nie gelöscht; alte Google-Inbox übernommen.
- Leselisten verwalten, max. 5 Einträge sichtbar, YouTube-Modus mit Leselisten und Kanal-Liste, Symbole statt Text.
- Edge Function: Schlüssel wird nie gespeichert, Bilder nur bei echten Bildern.

## 2.0.x – 2026-12-04
- Umstieg auf Supabase (Login, Datenbank, Speicher, Edge Function für den iPhone-Kurzbefehl).
