"use strict";
// ===== Supabase: Verbindung, Login, Einstellungen ========================

// Sitzung im Chrome-Speicher ablegen, damit Seitenleiste und Hintergrund sie teilen.
const chromeStorageAdapter = {
  getItem: async (k) => (await chrome.storage.local.get(k))[k] ?? null,
  setItem: async (k, v) => chrome.storage.local.set({ [k]: v }),
  removeItem: async (k) => chrome.storage.local.remove(k),
};

const sb = supabase.createClient(BC_CONFIG.url, BC_CONFIG.key, {
  auth: {
    storage: chromeStorageAdapter,
    storageKey: "bc-auth",
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

let currentUser = null;

// Zeigt bei Bedarf das Login und wartet, bis du angemeldet bist.
async function ensureLogin() {
  const { data } = await sb.auth.getSession();
  if (data.session) {
    currentUser = data.session.user;
    return currentUser;
  }
  $("#login").hidden = false;
  document.body.classList.add("logged-out");
  $("#login-email").focus();
  return new Promise((resolve) => {
    $("#login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const st = $("#login-status");
      st.textContent = "Melde an …";
      $("#login-submit").disabled = true;
      const { data: res, error } = await sb.auth.signInWithPassword({
        email: $("#login-email").value.trim(),
        password: $("#login-password").value,
      });
      $("#login-submit").disabled = false;
      if (error) {
        st.textContent = error.message === "Invalid login credentials"
          ? "E-Mail oder Passwort stimmt nicht." : `Anmeldung fehlgeschlagen: ${error.message}`;
        return;
      }
      $("#login-password").value = "";
      $("#login").hidden = true;
      document.body.classList.remove("logged-out");
      currentUser = res.user;
      resolve(currentUser);
    });
  });
}

// Fehler aus Supabase einheitlich melden
function dbCheck(result, what) {
  if (result.error) {
    console.error(what, result.error);
    const reason = navigator.onLine ? (result.error.message ? `: ${result.error.message}` : "") : " – keine Internetverbindung";
    toast(`${what} fehlgeschlagen${reason}`, { error: true });
    throw result.error;
  }
  return result.data;
}

// ===== Einstellungen (liegen in der Cloud, Kopie lokal für schnellen Start) =====
const DEFAULT_SETTINGS = {
  windows: [
    { id: "capture", visible: true },   // Inbox + Quick Notes (zwei Tabs)
    { id: "library", visible: true },   // Leselisten + Notes bzw. YouTube
  ],
  heights: { capture: 190, notesSec: 150, ytLib: 220, stage: 282 },
  captureTab: "inbox",
  dock: [
    { id: "calendar", visible: true, side: "left" },
    { id: "translator", visible: true, side: "left" },
    { id: "shortcuts", visible: true, side: "left" },
    { id: "todo", visible: true, side: "left" },
    { id: "timer", visible: true, side: "left" },
    { id: "calc", visible: true, side: "left" },
    { id: "reminders", visible: true, side: "left" },
    { id: "youtube", visible: true, side: "right" },
    { id: "notes", visible: true, side: "right" },
    { id: "inbox", visible: true, side: "right" },
  ],
  notify: "windows",
  libView: "list",
  libCollapsed: { reading: false, watch: true, knowledge: true, projects: true },
  // Timer (Minuten) – gleiche Standardwerte wie in bg-tools.js
  timer: { work: 25, short: 5, long: 15, longEvery: 4, autoNext: true },
  // Ergonomie/Health-Erinnerungen
  health: {
    enabled: true, from: "07:00", to: "19:00", days: [1, 2, 3, 4, 5],
    bottleMl: 750, goalMl: 2500, drinkEvery: 45,
    moveEvery: 60, airEvery: 120, desk: false, standEvery: 45,
    blueOn: true, blueTime: "20:00",
  },
  remindTab: "health",
  // YouTube im Browser (Inhaltsskript yt-shorts.js)
  youtube: { hideShorts: true },
  // Instagram im Browser (Inhaltsskript ig-seek.js)
  instagram: { seekBar: true },
  // Eigene Startseite (neuer Tab); Dashboard-Widgets liegen in der Tabelle home_widgets
  home: {
    name: "",
    mode: "default",                // aktive Szene (id aus scenes)
    // Szenen (wie Fokus am iPhone): eigener Hintergrund (bg) und eigenes Dashboard (dash) möglich.
    // bg: null = wie Default, sonst { background, gallery, bgRotate, customBg }
    // dash: "default" = Dashboard von Default, "own" = eigene Widgets (home_widgets.mode = id)
    scenes: [
      { id: "default", name: "Default" },
      { id: "focus", name: "Focus", bg: null, dash: "default" },
      { id: "study", name: "Study", bg: null, dash: "default" },
      { id: "entertainment", name: "Entertainment", bg: null, dash: "default" },
    ],
    iconStyle: "glass",             // glass | tint | color (Symbole der Links)
    background: "gallery",          // gallery (mitgelieferte Bilder) | daily (Foto des Tages) | custom (eigenes Bild in Supabase) | gradient
    gallery: "bergtal",             // gewähltes Bild aus wallpapers/ (siehe WALLPAPERS in newtab.js)
    bgRotate: "off",                // off | day (täglich wechseln) | tab (bei jedem neuen Tab)
    dashV: 1,                       // Version der Dashboard-Anordnung (2 = Begrüßung als Widget)
    customBg: null,                 // Pfad im Storage-Bucket "wallpapers"
    city: null,                     // { name, lat, lon } für das Wetter (Bright Sky)
    shortcuts: [
      { name: "YouTube", url: "https://www.youtube.com/" },
      { name: "Gmail", url: "https://mail.google.com/" },
      { name: "Google Kalender", url: "https://calendar.google.com/" },
      { name: "Google Drive", url: "https://drive.google.com/" },
      { name: "Claude", url: "https://claude.ai/" },
    ],
  },
};

let settings = structuredClone(DEFAULT_SETTINGS);

// Gespeicherte Einstellungen mit den Standardwerten zusammenführen
// (neue Fenster/Symbole aus Updates tauchen automatisch auf).
function mergeSettings(saved) {
  const s = structuredClone(DEFAULT_SETTINGS);
  if (!saved || typeof saved !== "object") return s;
  const mergeList = (base, list) => {
    if (!Array.isArray(list)) return base;
    const known = new Map(base.map((x) => [x.id, x]));
    const out = list.filter((x) => known.has(x.id)).map((x) => ({ ...known.get(x.id), ...x }));
    // Neue Einträge aus Updates an ihrer vorgesehenen Stelle einfügen
    base.forEach((b, i) => { if (!out.some((x) => x.id === b.id)) out.splice(Math.min(i, out.length), 0, b); });
    return out;
  };
  // Früher getrennte Fenster „inbox“ und „notes“ → ein gemeinsames Fenster mit Tabs
  if (Array.isArray(saved.windows) && saved.windows.some((w) => w.id === "inbox" || w.id === "notes")) {
    const old = saved.windows;
    const capVisible = old.some((w) => (w.id === "inbox" || w.id === "notes") && w.visible !== false);
    const firstIdx = old.findIndex((w) => w.id === "inbox" || w.id === "notes");
    const rest = old.filter((w) => w.id !== "inbox" && w.id !== "notes");
    rest.splice(Math.min(firstIdx, rest.length), 0, { id: "capture", visible: capVisible });
    saved = { ...saved, windows: rest };
  }
  s.windows = mergeList(s.windows, saved.windows);
  s.dock = mergeList(s.dock, saved.dock);
  s.heights = { ...s.heights, ...(saved.heights || {}) };
  s.libCollapsed = { ...s.libCollapsed, ...(saved.libCollapsed || {}) };
  if (saved.notify === "chrome" || saved.notify === "windows") s.notify = saved.notify;
  if (saved.libView === "cards" || saved.libView === "list") s.libView = saved.libView;
  if (saved.captureTab === "notes" || saved.captureTab === "inbox") s.captureTab = saved.captureTab;
  if (saved.remindTab === "health" || saved.remindTab === "events") s.remindTab = saved.remindTab;
  s.timer = { ...s.timer, ...(saved.timer || {}) };
  s.health = { ...s.health, ...(saved.health || {}) };
  s.youtube = { ...s.youtube, ...(saved.youtube || {}) };
  s.instagram = { ...s.instagram, ...(saved.instagram || {}) };
  // Vor 2.6.0 gab es noch keine Bilder-Galerie: „Foto des Tages“ war nur der Standard,
  // deshalb einmalig auf die mitgelieferten Bilder umstellen.
  if (saved.home && !("gallery" in saved.home) && (saved.home.background || "daily") === "daily") {
    saved = { ...saved, home: { ...saved.home, background: "gallery" } };
  }
  s.home = { ...s.home, ...(saved.home || {}) };
  return s;
}

async function loadLocalSettings() {
  const { settingsCache } = await chrome.storage.local.get("settingsCache");
  settings = mergeSettings(settingsCache);
}

async function loadSettings() {
  const res = await sb.from("settings").select("data").maybeSingle();
  if (!res.error && res.data) {
    settings = mergeSettings(res.data.data);
    chrome.storage.local.set({ settingsCache: settings });
  }
}

const pushSettings = debounce(async () => {
  if (!currentUser) return;
  const res = await sb.from("settings").upsert({ user_id: currentUser.id, data: settings });
  if (res.error) console.error("Einstellungen speichern", res.error);
}, 800);

// Eigene Schreibvorgänge merken, damit Seiten ihr eigenes onChanged-Echo erkennen
// (sonst würde das Einstellungsobjekt mitten in der Bearbeitung ersetzt)
const ownSettingsWrites = new Set();
function saveSettings() {
  const json = JSON.stringify(settings);
  ownSettingsWrites.add(json);
  setTimeout(() => ownSettingsWrites.delete(json), 10000);
  chrome.storage.local.set({ settingsCache: settings });
  pushSettings();
}
