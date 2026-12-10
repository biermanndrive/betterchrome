// Chrome-Tastenkombinationen (Windows/Linux). Jede Seite = eine Gruppe.
// Format: [Aktion, [Kombination, Alternative, …]] – Tasten mit "+" trennen.
// "Plus" und "Minus" werden als + und − angezeigt.
const SHORTCUTS = [
  {
    title: "Tabs",
    rows: [
      ["Neuer Tab", ["Strg+T"]],
      ["Tab schließen", ["Strg+W"]],
      ["Tab wiederherstellen", ["Strg+Shift+T"]],
      ["Nächster Tab", ["Strg+Tab"]],
      ["Vorheriger Tab", ["Strg+Shift+Tab"]],
      ["Zu Tab 1–8 springen", ["Strg+1…8"]],
      ["Zum letzten Tab", ["Strg+9"]],
      ["Tab nach links / rechts", ["Strg+Shift+Bild↑/↓"]],
    ],
  },
  {
    title: "Fenster",
    rows: [
      ["Neues Fenster", ["Strg+N"]],
      ["Inkognito-Fenster", ["Strg+Shift+N"]],
      ["Fenster schließen", ["Strg+Shift+W"]],
      ["Vollbild", ["F11"]],
      ["Chrome-Menü öffnen", ["Alt+F"]],
      ["Symbolleiste fokussieren", ["Alt+Shift+T"]],
      ["Task-Manager", ["Shift+Esc"]],
      ["Better Chrome öffnen", ["Alt+Shift+L"]],
    ],
  },
  {
    title: "Navigation",
    rows: [
      ["Zurück", ["Alt+←"]],
      ["Vorwärts", ["Alt+→"]],
      ["Startseite", ["Alt+Pos1"]],
      ["Neu laden", ["F5", "Strg+R"]],
      ["Neu laden ohne Cache", ["Strg+F5"]],
      ["Laden stoppen", ["Esc"]],
      ["Link in neuem Tab", ["Strg+Klick"]],
      ["Link in neuem Fenster", ["Shift+Klick"]],
    ],
  },
  {
    title: "Adressleiste",
    rows: [
      ["Adressleiste fokussieren", ["Strg+L", "Alt+D"]],
      ["Im Web suchen", ["Strg+K"]],
      ["www. … .com ergänzen", ["Strg+Enter"]],
      ["Eingabe in neuem Tab öffnen", ["Alt+Enter"]],
      ["Vorschlag entfernen", ["Shift+Entf"]],
      ["Lesezeichen setzen", ["Strg+D"]],
      ["Alle Tabs als Lesezeichen", ["Strg+Shift+D"]],
      ["Lesezeichenleiste ein/aus", ["Strg+Shift+B"]],
    ],
  },
  {
    title: "Auf der Seite",
    rows: [
      ["Auf der Seite suchen", ["Strg+F"]],
      ["Nächster Treffer", ["Strg+G"]],
      ["Vorheriger Treffer", ["Strg+Shift+G"]],
      ["Vergrößern / Verkleinern", ["Strg+Plus", "Strg+Minus"]],
      ["Zoom zurücksetzen", ["Strg+0"]],
      ["Drucken", ["Strg+P"]],
      ["Seite speichern", ["Strg+S"]],
      ["Seitenanfang / -ende", ["Pos1", "Ende"]],
    ],
  },
  {
    title: "Chrome-Seiten",
    rows: [
      ["Verlauf", ["Strg+H"]],
      ["Downloads", ["Strg+J"]],
      ["Lesezeichen-Manager", ["Strg+Shift+O"]],
      ["Browserdaten löschen", ["Strg+Shift+Entf"]],
      ["Entwicklertools", ["F12"]],
      ["JavaScript-Konsole", ["Strg+Shift+J"]],
      ["Quelltext anzeigen", ["Strg+U"]],
      ["Hilfe", ["F1"]],
    ],
  },
];
