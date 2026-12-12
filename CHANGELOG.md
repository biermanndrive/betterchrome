# Changelog

## 2.10.0 – 2026-12-12
- Instagram: Spulleiste über Reels und Videos (neues Inhaltsskript `ig-seek.js`). Fortschrittsbalken zum Klicken und Ziehen mit Zeitanzeige, „−10 s“, „+10 s“ und „Letzte 10 s“; Tastatur Umschalt + ←/→. Die Leiste liegt fest über dem Video, fängt ihre Klicks selbst ab (Instagram pausiert/liked dabei nicht) und verschwindet, wenn etwas über dem Video liegt. Standard: an. Schalter in der Seitenleiste (Einstellungen → Instagram) und auf der Startseite (Zahnrad → Instagram-Spulleiste).

## 2.9.0 – 2026-12-11
- YouTube Shorts ausblenden (neues Inhaltsskript `yt-shorts.js`, ab Seitenstart): Shorts-Regale und -Kacheln, Menüeintrag, Kanal-Reiter und Filter-Chip „Shorts“ verschwinden; Shorts-Links (auch geteilte) öffnen im normalen Player. Standard: an. Schalter in der Seitenleiste (Einstellungen → YouTube) und auf der Startseite (Zahnrad → YouTube Shorts).

## 2.8.0 – 2026-12-11
- Widget „Claude-Limits“: aktuelle Sitzung (5 Std.) und Wochenlimits mit Rücksetzzeit, wie auf claude.ai unter Einstellungen → Nutzung. Abruf mit deiner claude.ai-Anmeldung über eine inoffizielle Schnittstelle; klappt der direkte Abruf nicht, über einen offenen claude.ai-Tab. Neues Host-Recht `https://claude.ai/*`.
- Link-Vorlagen (21 Seiten, u. a. Claude, ChatGPT, YouTube, Twitch, GitHub, Google-Dienste, Notion, FOM, chrome://extensions): 5 davon als Topfavoriten unter der Suche, alle anderen in Quicklink-Feldern im Dashboard – zusammen mit eigenen Links. Neues Modul `home-links.js`.
- Liquid-Glass-Symbole für alle Links: Glas-Kachel mit weißem Zeichen, zur Laufzeit aus dem Favicon der Seite gewonnen (keine nachgezeichneten Logos), dazu „Glas getönt“ und „Farbig“. Seiten ohne Favicon bekommen den Anfangsbuchstaben.
- Szenen (wie Fokus am iPhone): umbenennen, hinzufügen, entfernen, sortieren (Stift neben den Tabs oder Doppelklick). Je Szene eigener Hintergrund und eigenes Dashboard (startet als Kopie von Default) – oder wie Default.
- chrome://-Links öffnen über die Tabs-Schnittstelle.
- Fehler behoben: Die Startseite ersetzte nach jedem eigenen Speichern ihr Einstellungsobjekt; Änderungen in gerade offenen Dialogen konnten dadurch verloren gehen.

## 2.7.1 – 2026-12-11
- Fehler behoben: Beim Öffnen wurde das Dashboard zweimal aufgebaut (erst aus dem Zwischenspeicher, dann aus Supabase), und vom ersten Aufbau blieben unsichtbare Kopien der Widgets stehen. Folge: Widgets ließen sich scheinbar nicht löschen (gelöscht wurde nur die obere Kopie) und neue Widgets überlappten diese Kopien.
- Entfernen räumt jetzt alle Elemente eines Widgets weg.
- Leeres Dashboard bleibt leer (die Standard-Anordnung kommt nur beim allerersten Start); stattdessen Hinweis mit „+ Widget hinzufügen“ und „Standard-Anordnung laden“.
- Tab-Symbol: Chrome zeigte das zwischengespeicherte alte Logo, weil die Datei gleich heißt. Neue Adresse (`?v=2`) für Startseite und Rechner.

## 2.7.0 – 2026-12-11
- Dashboard-Raster überarbeitet: Im Modus „Anpassen“ ist das Raster (12 Spalten) sichtbar. Widgets bleiben genau dort liegen, wo du sie ablegst, rasten beim Ziehen ein und lassen sich am ganzen Körper verschieben und an Rändern und unteren Ecken größer oder kleiner ziehen. Unter dem letzten Widget sind immer freie Reihen zum Hinziehen.
- Fehler behoben: Nachdem ein Widget neu gezeichnet wurde (z. B. jede Minute bei Uhr und Weltuhr), ließ es sich nicht mehr ziehen.
- „+ Widget“ öffnet eine Auswahl mit allen Widget-Arten; jede Art geht beliebig oft. Neu: Begrüßung, Uhrzeit, Suche, Notiz, Bildschirmzeit (zusätzlich zu Wetter, Kalender, To-Dos, Weltuhr, Quicklinks). Entfernen über „−“ (mit Rückgängig).
- Die Begrüßung über dem Dashboard ist jetzt selbst ein Widget; bestehende Anordnungen werden einmalig um sie ergänzt und zwei Reihen nach unten geschoben.
- Quicklinks einstellen (Stift): Titel ändern, Links entfernen und hinzufügen.

## 2.6.0 – 2026-12-10
- Startseite: drei mitgelieferte Hintergrundbilder („Bergtal“, „Gipfel“, „Abendlager“) im Ordner `wallpapers/`, wählbar über Einstellungen → Hintergrund → „Bilder“ mit Vorschaubildern.
- „Bild wechseln“: nie, täglich oder bei jedem neuen Tab (dann immer ein anderes als zuletzt).
- Neuer Standard-Hintergrund sind die Bilder; wer bisher nur den alten Standard „Foto des Tages“ hatte, wird einmalig umgestellt. Tagesfoto, eigenes Bild und Farbverlauf bleiben wählbar.

## 2.5.0 – 2026-12-10
- Startseite neu: ruhige erste Ansicht mit Uhr, Begrüßung, Datum, Suche und 5 Symbol-Shortcuts; oben links Modus-Tabs (Default, Focus, Study, Entertainment – vorerst ohne Funktion), oben rechts Seitenleiste, Sitzung und Einstellungen.
- Dashboard: Runterscrollen, Klick ins untere Drittel oder Pfeil nach unten. Widgets frei verschieben und größer/kleiner ziehen (gridstack.js), hinzufügen und entfernen. Erste Widgets: Wetter (Bright Sky / DWD), Kalender, To-Dos, Weltuhr (24 Zeitzonen, eigene Stadtnamen), beliebig viele Quicklink-Felder.
- Pop-up „Sitzung“: CPU, Arbeitsspeicher, Tabs, Akku (falls vorhanden), zuletzt geschlossen/besucht. Reiter „Bildschirmzeit“: eigene Messung pro Website und Tag (Supabase `screen_time`).
- Eigenes Hintergrundbild liegt jetzt in Supabase (Bucket `wallpapers`); Dashboard-Anordnung in der Tabelle `home_widgets`.
- Entfernt: Tagesfokus, App-Leiste oben rechts, Werkzeug-Knöpfe rechts, Favoriten und Spruch unten.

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
