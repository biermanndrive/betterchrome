"use strict";
// ===== Startseite · Dashboard-Widgets =====================================
// Frei anordnen: „Anpassen“ → Raster wird sichtbar, Widgets am ganzen Körper verschieben,
// an Rändern und Ecken größer/kleiner ziehen, über „+ Widget“ jede Art beliebig oft
// hinzufügen und mit „−“ entfernen. Anordnung und Inhalte liegen in Supabase (home_widgets).
//
// Datenschicht: Widgets lesen ihre Daten nur über HomeData. Heute antwortet
// Better Chrome selbst (Supabase); später kann hier dein Produktivitätssystem
// angebunden werden, ohne die Widgets umzubauen.

// ================= Datenschicht =================
const HomeData = {
  todos: {
    async list() {
      const r = await sb.from("todos").select("*").order("position");
      if (r.error) throw r.error;
      return r.data;
    },
    async add(text, position) {
      return dbCheck(await sb.from("todos").insert({ text, position }).select().single(), "Aufgabe speichern");
    },
    async setDone(id, done) {
      const r = await sb.from("todos").update({ done, done_at: done ? new Date().toISOString() : null }).eq("id", id);
      if (r.error) throw r.error;
    },
  },
  calendar: {
    days(onUpdate) { return hcLoadDays(onUpdate); },
  },
  weather: {
    // Bright Sky (Daten des Deutschen Wetterdienstes), 20 Minuten zwischengespeichert
    async get(city) {
      const { homeWx } = await chrome.storage.local.get("homeWx");
      if (homeWx && homeWx.lat === city.lat && homeWx.lon === city.lon && Date.now() - homeWx.at < 20 * 60000) return homeWx;
      const base = "https://api.brightsky.dev";
      const q = `lat=${city.lat}&lon=${city.lon}&tz=Europe/Berlin`;
      const today = new Date();
      const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
      const [cur, fc] = await Promise.all([
        fetch(`${base}/current_weather?${q}`).then((r) => r.json()),
        fetch(`${base}/weather?${q}&date=${iso(today)}&last_date=${iso(new Date(tomorrow.getTime() + 86400000))}`).then((r) => r.json()),
      ]);
      const now = Date.now();
      const hours = (fc.weather || [])
        .filter((w) => Date.parse(w.timestamp) > now - 30 * 60000)
        .slice(0, 12)
        .map((w) => ({ t: w.timestamp, temp: w.temperature, icon: w.icon, pp: w.precipitation_probability }));
      const todayTemps = (fc.weather || []).filter((w) => w.timestamp.startsWith(iso(today)) && w.temperature != null).map((w) => w.temperature);
      const data = {
        at: Date.now(), lat: city.lat, lon: city.lon,
        temp: cur.weather?.temperature, icon: cur.weather?.icon, condition: cur.weather?.condition,
        wind: cur.weather?.wind_speed_10, humidity: cur.weather?.relative_humidity,
        min: todayTemps.length ? Math.min(...todayTemps) : null,
        max: todayTemps.length ? Math.max(...todayTemps) : null,
        hours,
      };
      chrome.storage.local.set({ homeWx: data });
      return data;
    },
  },
  // Claude-Limits: dieselben Zahlen wie auf claude.ai unter Einstellungen → Nutzung.
  // Inoffizielle Schnittstelle von claude.ai, abgerufen mit deiner Anmeldung im Browser.
  claude: {
    async usage(force = false) {
      const { claudeUsage } = await chrome.storage.local.get("claudeUsage");
      if (!force && claudeUsage?.data && Date.now() - claudeUsage.at < 3 * 60000) return claudeUsage;
      let orgId = claudeUsage?.orgId || null;
      let data;
      try {
        if (!orgId) orgId = pickClaudeOrg(await claudeJson("https://claude.ai/api/organizations"));
        data = await claudeJson(`https://claude.ai/api/organizations/${orgId}/usage`);
      } catch (e) {
        // Direkter Abruf abgelehnt → über einen offenen claude.ai-Tab versuchen
        const viaTab = await claudeUsageViaTab(orgId).catch(() => null);
        if (!viaTab) throw e;
        ({ orgId, data } = viaTab);
      }
      const out = { at: Date.now(), orgId, data };
      chrome.storage.local.set({ claudeUsage: out }).catch(() => {});
      return out;
    },
  },
  widgets: {
    async list(mode) {
      const r = await sb.from("home_widgets").select("*").eq("mode", mode).order("y").order("x");
      if (r.error) throw r.error;
      return r.data;
    },
    async insert(rows) {
      return dbCheck(await sb.from("home_widgets").insert(rows).select(), "Widget speichern");
    },
    async update(id, fields) {
      const r = await sb.from("home_widgets").update(fields).eq("id", id);
      if (r.error) throw r.error;
    },
    async remove(id) {
      const r = await sb.from("home_widgets").delete().eq("id", id);
      if (r.error) throw r.error;
    },
    async removeMode(mode) {
      const r = await sb.from("home_widgets").delete().eq("mode", mode);
      if (r.error) throw r.error;
    },
  },
};

async function claudeJson(url) {
  const r = await fetch(url, { credentials: "include", headers: { accept: "application/json" } });
  if (!r.ok) { const e = new Error(`claude.ai ${r.status}`); e.status = r.status; throw e; }
  return r.json();
}
// Organisation mit Chat-Abo bevorzugen (Pro/Max), sonst die erste mit Chat
function pickClaudeOrg(orgs) {
  const list = Array.isArray(orgs) ? orgs : [];
  const caps = (o) => (o.capabilities || []).map(String);
  const org = list.find((o) => caps(o).some((c) => /claude_(max|pro)/.test(c))) || list.find((o) => caps(o).includes("chat")) || list[0];
  if (!org?.uuid) { const e = new Error("keine Organisation"); e.status = 401; throw e; }
  return org.uuid;
}
// Abruf innerhalb eines offenen claude.ai-Tabs (gleiche Herkunft, deine Anmeldung)
async function claudeUsageViaTab(orgId) {
  const tabs = await chrome.tabs.query({ url: "https://claude.ai/*" });
  if (!tabs.length) return null;
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tabs[0].id },
    args: [orgId],
    func: async (known) => {
      const j = async (u) => { const r = await fetch(u, { credentials: "include" }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
      let id = known;
      if (!id) {
        const orgs = await j("/api/organizations");
        const caps = (o) => (o.capabilities || []).map(String);
        const org = orgs.find((o) => caps(o).some((c) => /claude_(max|pro)/.test(c))) || orgs.find((o) => caps(o).includes("chat")) || orgs[0];
        id = org && org.uuid;
      }
      if (!id) return null;
      return { orgId: id, data: await j(`/api/organizations/${id}/usage`) };
    },
  });
  return res?.result || null;
}
// Antwort in Zeilen umwandeln: { label, pct, resets, weekly }
function parseClaudeUsage(d) {
  const rows = [];
  if (!d || typeof d !== "object") return rows;
  const labels = { five_hour: "Aktuelle Sitzung", seven_day: "Woche · alle Modelle", seven_day_opus: "Woche · Opus", seven_day_sonnet: "Woche · Sonnet", seven_day_cowork: "Woche · Cowork", seven_day_oauth_apps: "Woche · Apps" };
  const add = (key, o) => {
    if (!o || typeof o !== "object" || o.utilization == null) return;
    const label = labels[key] || `Woche · ${key.replace(/^seven_day_/, "").replace(/_/g, " ")}`;
    rows.push({ key, label, pct: Number(o.utilization), resets: o.resets_at || null, weekly: key !== "five_hour" });
  };
  add("five_hour", d.five_hour);
  add("seven_day", d.seven_day);
  for (const k of Object.keys(d)) if (/^seven_day_/.test(k)) add(k, d[k]);
  // Neueres Format: Liste "limits"
  if (!rows.length && Array.isArray(d.limits)) {
    for (const it of d.limits) {
      const pct = it.utilization ?? it.percent_used ?? it.percentage ?? it.percent;
      if (pct == null) continue;
      const label = it.label || it.title || it.display_name || it.name || it.type || "Limit";
      rows.push({ key: String(it.id || label), label, pct: Number(pct), resets: it.resets_at || it.reset_at || it.resetsAt || null, weekly: !/5|five|session|sitzung/i.test(`${it.window || ""} ${it.type || ""} ${label}`) });
    }
  }
  return rows.filter((r) => Number.isFinite(r.pct));
}

// ================= Wetter-Symbole =================
const WX_PATHS = {
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
  partly: '<path d="M8.5 4.5v1.6M3.5 9.5h1.6M5 6l1.1 1.1M12 6l-1.1 1.1"/><path d="M6.2 11.6a3.2 3.2 0 0 1 5.5-2.6"/><path d="M8 19.5h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19.5z"/>',
  partlyNight: '<path d="M10.5 8.2A4 4 0 0 1 6 4a4 4 0 1 0 4.5 4.2z"/><path d="M8 19.5h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19.5z"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.4A3.3 3.3 0 0 0 7 18.5z"/>',
  fog: '<path d="M7 13.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 13.5zM4.5 17h15M6.5 20h11"/>',
  wind: '<path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/>',
  rain: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 14.5zM8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/>',
  snow: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 14.5z"/><path d="M8.5 18.5h.01M12 20h.01M15.5 18.5h.01" stroke-width="2.6"/>',
  storm: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 14.5zM12.5 15.5l-2 3.5h3l-2 3"/>',
};
const WX_INFO = {
  "clear-day": ["sun", "Klar"], "clear-night": ["moon", "Klar"],
  "partly-cloudy-day": ["partly", "Teils bewölkt"], "partly-cloudy-night": ["partlyNight", "Teils bewölkt"],
  cloudy: ["cloud", "Bewölkt"], fog: ["fog", "Nebel"], wind: ["wind", "Windig"], rain: ["rain", "Regen"],
  sleet: ["snow", "Schneeregen"], snow: ["snow", "Schnee"], hail: ["storm", "Hagel"], thunderstorm: ["storm", "Gewitter"],
};
function wxIcon(icon, size = 24) {
  const [kind] = WX_INFO[icon] || ["cloud"];
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${WX_PATHS[kind]}</g>`;
  return s;
}
const wxText = (icon) => (WX_INFO[icon] || [null, ""])[1];
const round = (n) => (n == null ? "–" : Math.round(n));

// ================= Weltuhr: 24 Zeitzonen (je mit Sommerzeit-Regel einer Region) =================
const WORLD_ZONES = [
  ["Pacific/Pago_Pago", "UTC−11 · Samoa"], ["Pacific/Honolulu", "UTC−10 · Hawaii"], ["America/Anchorage", "UTC−9 · Alaska"],
  ["America/Los_Angeles", "UTC−8 · US-Westküste"], ["America/Denver", "UTC−7 · Rocky Mountains"], ["America/Chicago", "UTC−6 · US-Mitte"],
  ["America/New_York", "UTC−5 · US-Ostküste"], ["America/Halifax", "UTC−4 · Atlantik (Kanada)"], ["America/Sao_Paulo", "UTC−3 · Brasilien"],
  ["Atlantic/South_Georgia", "UTC−2 · Südgeorgien"], ["Atlantic/Azores", "UTC−1 · Azoren"], ["Europe/London", "UTC±0 · London"],
  ["Europe/Berlin", "UTC+1 · Mitteleuropa"], ["Europe/Athens", "UTC+2 · Osteuropa"], ["Europe/Moscow", "UTC+3 · Moskau"],
  ["Asia/Dubai", "UTC+4 · Dubai"], ["Asia/Karachi", "UTC+5 · Pakistan"], ["Asia/Dhaka", "UTC+6 · Bangladesch"],
  ["Asia/Bangkok", "UTC+7 · Thailand"], ["Asia/Shanghai", "UTC+8 · China"], ["Asia/Tokyo", "UTC+9 · Japan"],
  ["Australia/Sydney", "UTC+10 · Ostaustralien"], ["Pacific/Noumea", "UTC+11 · Neukaledonien"], ["Pacific/Auckland", "UTC+12 · Neuseeland"],
];
function zoneOffsetMinutes(zone, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(at).reduce((o, p) => (o[p.type] = p.value, o), {});
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

// ================= Widget-Arten =================
// Jede Art lässt sich beliebig oft hinzufügen und wieder entfernen.
// plain: ohne Glas-Kachel, nur Text auf dem Hintergrund
const WIDGET_TYPES = {
  greeting: { name: "Begrüßung", desc: "Begrüßung mit Uhrzeit, Datum und Wetter", w: 8, h: 2, minW: 3, minH: 1, plain: true, render: renderGreetingWidget },
  clock: { name: "Uhrzeit", desc: "Große Uhr mit Datum", w: 3, h: 2, minW: 2, minH: 1, render: renderClockWidget },
  weather: { name: "Wetter", desc: "Jetzt und die nächsten Stunden", w: 3, h: 4, minW: 2, minH: 2, render: renderWeatherWidget },
  calendar: { name: "Kalender", desc: "Termine heute und morgen", w: 4, h: 5, minW: 2, minH: 2, render: renderCalendarWidget },
  todos: { name: "To-Dos", desc: "Aufgaben abhaken und ergänzen", w: 3, h: 5, minW: 2, minH: 2, render: renderTodosWidget },
  worldclock: { name: "Weltuhr", desc: "Bis zu 3 Zeitzonen mit eigenem Stadtnamen", w: 3, h: 3, minW: 2, minH: 2, render: renderWorldclockWidget, configure: configureWorldclock },
  quicklinks: { name: "Quicklinks", desc: "Links mit kleinen Symbolen", w: 3, h: 2, minW: 1, minH: 1, render: renderQuicklinksWidget, configure: configureQuicklinks },
  search: { name: "Suche", desc: "Websuche im Dashboard", w: 6, h: 1, minW: 3, minH: 1, maxH: 1, plain: true, render: renderSearchWidget },
  note: { name: "Notiz", desc: "Freies Textfeld, speichert von selbst", w: 3, h: 3, minW: 2, minH: 2, render: renderNoteWidget, configure: configureTitle },
  screentime: { name: "Bildschirmzeit", desc: "Meistbesuchte Websites heute", w: 3, h: 4, minW: 2, minH: 2, render: renderScreentimeWidget },
  claude: { name: "Claude-Limits", desc: "Aktuelle Sitzung und Wochenlimits deines Claude-Abos", w: 4, h: 4, minW: 2, minH: 2, render: renderClaudeWidget },
};
const WIDGET_ICONS = {
  greeting: '<path d="M4 7h16M4 12h11M4 17h7"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  weather: '<path d="M8.5 4.5v1.6M3.5 9.5h1.6M5 6l1.1 1.1M12 6l-1.1 1.1"/><path d="M6.2 11.6a3.2 3.2 0 0 1 5.5-2.6"/><path d="M8 19.5h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19.5z"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  todos: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.2l2.4 2.4 4.8-5"/>',
  worldclock: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5M12 3.5C9.4 5.9 8.4 8.7 8.4 12s1 6.1 3.6 8.5"/>',
  quicklinks: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5"/>',
  note: '<path d="M6 4h9l4 4v12H6z"/><path d="M15 4v4h4M9 12h6M9 16h4"/>',
  screentime: '<rect x="3.5" y="5" width="17" height="11.5" rx="2.5"/><path d="M9 20h6M12 16.5V20"/>',
  claude: '<path d="M4.5 16.5a7.5 7.5 0 1 1 15 0"/><path d="M12 16.5l3.5-4.5"/><path d="M4.5 19.5h15"/>',
};
function widgetIcon(type, size = 22) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${WIDGET_ICONS[type] || ""}</g>`;
  return s;
}
function defaultWidgets() {
  const top = new Set((H().shortcuts || []).map((l) => linkKey(l.url)));
  const rest = LINK_PRESETS.filter((p) => !top.has(linkKey(p.url))).map((p) => ({ url: p.url }));
  return [
    { type: "greeting", x: 0, y: 0, w: 8, h: 2 },
    { type: "claude", x: 8, y: 0, w: 4, h: 4 },
    { type: "weather", x: 0, y: 2, w: 3, h: 4 },
    { type: "calendar", x: 3, y: 2, w: 3, h: 5 },
    { type: "todos", x: 6, y: 2, w: 2, h: 5 },
    { type: "worldclock", x: 8, y: 4, w: 4, h: 3, config: { clocks: [{ zone: "America/New_York", label: "New York" }, { zone: "Asia/Tokyo", label: "Tokio" }] } },
    { type: "quicklinks", x: 0, y: 7, w: 12, h: 2, config: { title: "Favoriten", links: rest } },
  ];
}
const DASH_LAYOUT = 2;      // Version der Dashboard-Anordnung (settings.home.dashV)

// ================= Raster =================
// 12 Spalten à 64 px hohen Reihen. Widgets bleiben genau dort liegen, wo du sie ablegst
// (float), und rasten beim Ziehen und Größerziehen im Raster ein.
let grid = null;
let widgets = [];           // [{ id, type, x, y, w, h, config }]
let editing = false;
let dashMode = "default";        // home_widgets.mode des angezeigten Dashboards (je Szene, siehe sceneDashMode)
let widgetsByMode = null;       // Zwischenspeicher aller Dashboards { mode: [widgets] }
let loadSeq = 0;
const GRID_COLS = 12, GRID_MARGIN = 7;

function initGrid() {
  grid = GridStack.init({
    column: GRID_COLS, cellHeight: 64, margin: GRID_MARGIN, float: true, animate: true, staticGrid: true,
    // Gezogen wird am ganzen Widget (im Anpassen-Modus). Knöpfe und Eingabefelder sind ausgenommen.
    draggable: { handle: ".grid-stack-item-content", cancel: "input,textarea,select,option,button,a,.w-config" },
    resizable: { handles: "n,e,s,w,se,sw" },
    columnOpts: { breakpoints: [{ w: 760, c: 6 }] },
  }, "#grid");
  grid.on("change", (e, items) => {
    // In der schmalen 6-Spalten-Ansicht nichts speichern, sonst ginge die 12-Spalten-Anordnung verloren
    if (grid.getColumn() !== GRID_COLS) return;
    for (const it of items || []) {
      const w = widgets.find((x) => x.id === it.id);
      if (!w) continue;
      if (w.x === it.x && w.y === it.y && w.w === it.w && w.h === it.h) continue;
      Object.assign(w, { x: it.x, y: it.y, w: it.w, h: it.h });
      queueSave(w.id, { x: it.x, y: it.y, w: it.w, h: it.h });
    }
    cacheWidgets();
    updateGridCells();
  });
  grid.on("resizestop", (e, el) => { const w = widgets.find((x) => x.id === el.gridstackNode?.id); if (w) renderWidget(w); });
  window.addEventListener("resize", debounce(updateGridCells, 150));
}

// Sichtbares Raster im Anpassen-Modus: eine Zeile mit 12 Zellen als Hintergrundbild, nach unten wiederholt
function updateGridCells() {
  const g = $("#grid");
  if (!grid || !editing) {
    g.style.removeProperty("--cells");
    if (grid && grid.opts.minRow) grid.updateOptions({ minRow: 0 });
    return;
  }
  const cols = grid.getColumn();
  const ch = grid.getCellHeight();
  const W = g.clientWidth;
  const cw = W / cols;
  const m = GRID_MARGIN;
  let rects = "";
  for (let i = 0; i < cols; i++) rects += `<rect x="${(i * cw + m).toFixed(2)}" y="${m}" width="${(cw - 2 * m).toFixed(2)}" height="${ch - 2 * m}" rx="16"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${ch}"><g fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)" stroke-width="1" stroke-dasharray="5 5">${rects}</g></svg>`;
  g.style.setProperty("--cells", `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  g.style.setProperty("--cell-h", `${ch}px`);
  // Unter dem letzten Widget immer ein paar freie Reihen zum Hinziehen
  const bottom = Math.max(0, ...grid.engine.nodes.map((n) => n.y + n.h));
  const fill = Math.ceil((window.innerHeight - g.getBoundingClientRect().top - 30) / ch);
  const minRow = Math.max(bottom + 3, fill);
  if (grid.opts.minRow !== minRow) grid.updateOptions({ minRow });
}

const pendingSaves = new Map();
const flushSaves = debounce(async () => {
  const jobs = [...pendingSaves.entries()];
  pendingSaves.clear();
  for (const [id, fields] of jobs) {
    try { await HomeData.widgets.update(id, fields); }
    catch (e) { console.error(e); toast("Anordnung konnte nicht gespeichert werden", { error: true }); }
  }
}, 600);
function queueSave(id, fields) {
  pendingSaves.set(id, { ...(pendingSaves.get(id) || {}), ...fields });
  flushSaves();
}
function cacheWidgets() {
  if (!widgetsByMode) return;
  widgetsByMode[dashMode] = widgets;
  chrome.storage.local.set({ homeWidgetsByMode: widgetsByMode }).catch(() => {});
}

async function loadWidgets() {
  const seq = ++loadSeq;
  dashMode = sceneDashMode();
  if (!widgetsByMode) {
    const { homeWidgetsByMode, homeWidgetsCache } = await chrome.storage.local.get(["homeWidgetsByMode", "homeWidgetsCache"]);
    widgetsByMode = homeWidgetsByMode || (homeWidgetsCache?.length ? { default: homeWidgetsCache } : {});
  }
  widgets = (widgetsByMode[dashMode] || []).map((w) => ({ ...w }));
  buildGrid();
  updateDashScene();
  await homeBoot;   // Anmeldung und Einstellungen sind dann geladen
  if (!currentUser || seq !== loadSeq) return;
  const mode = dashMode;
  try {
    let rows = await HomeData.widgets.list(mode);
    if (mode === "default" && !rows.length && (H().dashV || 1) < DASH_LAYOUT) {
      // Allererster Start: Standard-Anordnung anlegen. Später bleibt ein leeres Dashboard leer.
      rows = await HomeData.widgets.insert(defaultWidgets().map((w) => ({ ...w, mode, config: w.config || {} })));
      setDashLayout();
    } else if (mode === "default" && rows.length && (H().dashV || 1) < DASH_LAYOUT) {
      rows = await upgradeLayout(rows);
    }
    if (seq !== loadSeq) return;   // inzwischen Szene gewechselt
    widgets = rows.map(({ id, type, x, y, w, h, config }) => ({ id, type, x, y, w, h, config: config || {} }));
    cacheWidgets();
    buildGrid();
  } catch (e) { console.error(e); }
}
function setDashLayout() { H().dashV = DASH_LAYOUT; saveSettings(); }

// Bis 2.6.0 stand die Begrüßung fest über dem Raster. Jetzt ist sie ein eigenes Widget:
// einmalig oben einfügen und alles andere zwei Reihen nach unten schieben.
async function upgradeLayout(rows) {
  if (!rows.some((r) => r.type === "greeting")) {
    const t = WIDGET_TYPES.greeting;
    await Promise.all(rows.map((r) => HomeData.widgets.update(r.id, { y: r.y + t.h })));
    rows.forEach((r) => { r.y += t.h; });
    const [g] = await HomeData.widgets.insert([{ type: "greeting", mode: "default", x: 0, y: 0, w: t.w, h: t.h, config: {} }]);
    rows.unshift(g);
  }
  setDashLayout();
  return rows;
}

function buildGrid() {
  // Wichtig: removeAll nicht innerhalb von batchUpdate aufrufen – dort lässt gridstack die alten
  // Elemente im DOM stehen (unsichtbare Kopien, die sich nicht löschen lassen und überlappen).
  grid.removeAll(true);
  grid.el.querySelectorAll(":scope > .grid-stack-item").forEach((e) => e.remove());
  grid.batchUpdate();
  for (const w of widgets) addToGrid(w);
  grid.batchUpdate(false);
  updateGridCells();
  updateDashEmpty();
}

// Leeres Dashboard: Hinweis mit „+ Widget“, „Vom Default übernehmen“ (Szenen) und „Standard-Anordnung“
function updateDashEmpty() {
  $("#dash-empty").hidden = !(currentUser && widgets.length === 0);
  $("#dash-empty-copy").hidden = dashMode === "default";
}
async function restoreDefaultWidgets() {
  try {
    const mode = dashMode;
    const rows = await HomeData.widgets.insert(defaultWidgets().map((w) => ({ ...w, mode, config: w.config || {} })));
    if (mode !== dashMode) return;
    widgets = rows.map(({ id, type, x, y, w, h, config }) => ({ id, type, x, y, w, h, config: config || {} }));
    cacheWidgets();
    buildGrid();
  } catch { /* gemeldet */ }
}
// Widgets einer Szene als Kopie in eine andere übernehmen
async function copyDashboard(fromMode, toMode) {
  const rows = await HomeData.widgets.list(fromMode);
  if (!rows.length) return [];
  return HomeData.widgets.insert(rows.map(({ type, x, y, w, h, config }) => ({ type, x, y, w, h, config: config || {}, mode: toMode })));
}
async function copyDefaultIntoCurrent() {
  try {
    const rows = await copyDashboard("default", dashMode);
    if (!rows.length) return toast("Das Default-Dashboard ist leer");
    widgets = rows.map(({ id, type, x, y, w, h, config }) => ({ id, type, x, y, w, h, config: config || {} }));
    cacheWidgets();
    buildGrid();
  } catch { toast("Übernehmen fehlgeschlagen", { error: true }); }
}

// Aufbau eines Widgets: Inhalt (.w-main, wird neu gezeichnet) und Bearbeiten-Ebene (.w-edit, bleibt bestehen)
function addToGrid(w) {
  const t = WIDGET_TYPES[w.type];
  if (!t) return null;
  const item = el("div", "grid-stack-item");
  item.dataset.wid = w.id;
  const content = el("div", "grid-stack-item-content widget" + (t.plain ? " plain" : " glass"));
  content.dataset.type = w.type;
  const main = el("div", "w-main");
  const layer = el("div", "w-edit");
  const label = el("span", "w-edit-label");
  const rm = el("button", "w-remove", "−");
  rm.type = "button";
  rm.title = "Widget entfernen";
  rm.setAttribute("aria-label", "Widget entfernen");
  rm.addEventListener("click", () => removeWidget(w));
  layer.append(label, rm);
  if (t.configure) {
    const cfg = iconBtn("pencil", "Einstellen", () => openConfig(w), "w-cfg");
    layer.append(cfg);
  }
  content.append(main, layer);
  item.append(content);
  grid.el.append(item);
  grid.makeWidget(item, { id: w.id, x: w.x, y: w.y, w: w.w, h: w.h, minW: t.minW, minH: t.minH, maxH: t.maxH });
  renderWidget(w);
  return item;
}

function widgetEl(id) {
  return [...grid.el.querySelectorAll(":scope > .grid-stack-item")].find((it) => it.dataset.wid === String(id))?.querySelector(".widget");
}

function renderWidget(w) {
  const box = widgetEl(w.id);
  if (!box) return;
  const t = WIDGET_TYPES[w.type];
  box.classList.remove("configuring");
  const label = box.querySelector(".w-edit-label");
  label.replaceChildren(widgetIcon(w.type, 16), el("span", null, widgetTitle(w)));
  const main = box.querySelector(".w-main");
  const body = el("div", "w-body");
  if (t.plain) main.replaceChildren(body);
  else {
    const head = el("div", "w-head");
    head.append(el("span", "w-title", widgetTitle(w)));
    main.replaceChildren(head, body);
  }
  try { t.render(w, body); } catch (e) { console.error(e); body.replaceChildren(el("p", "muted", "Widget konnte nicht geladen werden.")); }
}
function widgetTitle(w) {
  return (w.config && w.config.title) || WIDGET_TYPES[w.type].name;
}
// Neu zeichnen – aber nicht, solange du gerade in einem Widget etwas einstellst oder eintippst
function rerenderType(type) {
  if (!grid) return;
  widgets.filter((w) => w.type === type).forEach((w) => {
    const box = widgetEl(w.id);
    if (box && (box.classList.contains("configuring") || box.querySelector(".w-config, .ql-form") || box.contains(document.activeElement))) return;
    renderWidget(w);
  });
}

// Einstellungen eines Widgets: Bearbeiten-Ebene dafür ausblenden, Formular im Widget zeigen
function openConfig(w) {
  const box = widgetEl(w.id);
  const t = WIDGET_TYPES[w.type];
  if (!box || !t.configure) return;
  box.classList.add("configuring");
  t.configure(w, box);
}

// ---------- Anpassen ----------
function setEditing(on) {
  editing = on;
  document.body.classList.toggle("editing", on);
  grid.setStatic(!on);
  $("#dash-edit").textContent = on ? "Fertig" : "Anpassen";
  updateGridCells();
  if (!on) { flushSaves(); widgets.forEach(renderWidget); }
}

function openWidgetGallery() {
  const list = $("#wg-list");
  list.replaceChildren(...Object.entries(WIDGET_TYPES).map(([type, t]) => {
    const b = el("button", "wg-item");
    b.type = "button";
    const ic = el("span", "wg-icon");
    ic.append(widgetIcon(type, 24));
    const txt = el("span", "wg-txt");
    txt.append(el("span", "wg-name", t.name), el("span", "wg-desc", t.desc));
    const n = widgets.filter((x) => x.type === type).length;
    if (n) txt.append(el("span", "wg-count", `${n}× auf dem Dashboard`));
    b.append(ic, txt);
    b.addEventListener("click", () => { closeWidgetGallery(); addWidget(type); });
    return b;
  }));
  $("#wg").hidden = false;
}
function closeWidgetGallery() { $("#wg").hidden = true; }

// Erster freier Platz von oben links, an dem das Widget in voller Größe passt
function freeSpot(w, h) {
  const cols = grid.getColumn();
  w = Math.min(w, cols);
  for (let y = 0; y < 400; y++) for (let x = 0; x + w <= cols; x++) if (grid.isAreaEmpty(x, y, w, h)) return { x, y };
  return { x: 0, y: grid.engine.getRow() };
}

function defaultConfig(type) {
  if (type === "quicklinks") return { title: "Quicklinks", links: [] };
  if (type === "worldclock") return { clocks: [] };
  if (type === "note") return { text: "" };
  return {};
}

async function addWidget(type) {
  if (!currentUser) return toast("Bitte zuerst in der Seitenleiste anmelden", { error: true });
  const t = WIDGET_TYPES[type];
  if (!editing) setEditing(true);
  const config = defaultConfig(type);
  const w0 = Math.min(t.w, grid.getColumn());
  const spot = freeSpot(w0, t.h);
  try {
    const [row] = await HomeData.widgets.insert([{ type, mode: dashMode, x: spot.x, y: spot.y, w: w0, h: t.h, config }]);
    const w = { id: row.id, type, x: spot.x, y: spot.y, w: w0, h: t.h, config };
    widgets.push(w);
    const item = addToGrid(w);
    updateDashEmpty();
    const n = item?.gridstackNode;
    if (n && (n.x !== w.x || n.y !== w.y)) { Object.assign(w, { x: n.x, y: n.y }); queueSave(w.id, { x: n.x, y: n.y }); }
    cacheWidgets();
    updateGridCells();
    if (item) {
      item.classList.add("just-added");
      setTimeout(() => item.classList.remove("just-added"), 1800);
      item.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    if (type === "quicklinks" || type === "worldclock") openConfig(w);
  } catch { /* gemeldet */ }
}

async function removeWidget(w) {
  // Alle Elemente dieses Widgets entfernen (auch eventuell verwaiste Kopien)
  grid.el.querySelectorAll(":scope > .grid-stack-item").forEach((it) => {
    if (it.dataset.wid !== String(w.id)) return;
    if (it.gridstackNode) grid.removeWidget(it); else it.remove();
  });
  widgets = widgets.filter((x) => x.id !== w.id);
  cacheWidgets();
  updateGridCells();
  updateDashEmpty();
  try { await HomeData.widgets.remove(w.id); } catch { return toast("Entfernen fehlgeschlagen", { error: true }); }
  toast(`„${widgetTitle(w)}“ entfernt`, {
    undo: async () => {
      const spot = grid.isAreaEmpty(w.x, w.y, w.w, w.h) ? { x: w.x, y: w.y } : freeSpot(w.w, w.h);
      const [row] = await HomeData.widgets.insert([{ type: w.type, mode: dashMode, x: spot.x, y: spot.y, w: w.w, h: w.h, config: w.config }]);
      const back = { ...w, ...spot, id: row.id };
      widgets.push(back);
      addToGrid(back);
      cacheWidgets();
      updateGridCells();
      updateDashEmpty();
    },
  });
}

async function saveConfig(w) {
  cacheWidgets();
  try { await HomeData.widgets.update(w.id, { config: w.config }); }
  catch { toast("Speichern fehlgeschlagen", { error: true }); }
}

// Gemeinsames Formular: Titel eines Widgets ändern (z. B. Notiz)
function configureTitle(w, box) {
  const body = box.querySelector(".w-body");
  const form = el("form", "w-config");
  const title = el("input", "field");
  title.placeholder = WIDGET_TYPES[w.type].name;
  title.value = w.config.title || "";
  const save = el("button", "pill", "OK");
  const row = el("div", "row");
  row.append(title, save);
  form.append(el("label", "w-config-label", "Titel"), row);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    w.config.title = title.value.trim();
    saveConfig(w);
    renderWidget(w);
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); renderWidget(w); } });
  body.replaceChildren(form);
  title.focus();
}

// ================= Wetter =================
let lastWeather = null;
async function renderWeatherWidget(w, body) {
  const city = H().city;
  if (!city) {
    const b = el("button", "pill", "Ort festlegen");
    b.addEventListener("click", openHomeSettings);
    body.append(el("p", "muted", "Für das Wetter brauche ich deinen Ort."), b);
    return;
  }
  body.append(el("p", "muted", "Lade Wetter …"));
  try {
    const d = await HomeData.weather.get(city);
    lastWeather = { ...d, city: city.name };
    updateDashHeader();
    const top = el("div", "wx-now");
    top.append(wxIcon(d.icon, 44));
    const tt = el("div");
    tt.append(el("div", "wx-temp", `${round(d.temp)}°`), el("div", "wx-cond", `${wxText(d.icon)} · ${city.name}`));
    top.append(tt);
    const meta = el("div", "wx-meta muted", [d.min != null ? `${round(d.min)}° / ${round(d.max)}°` : "", d.wind != null ? `Wind ${round(d.wind)} km/h` : "", d.humidity != null ? `${round(d.humidity)} % Feuchte` : ""].filter(Boolean).join(" · "));
    const hours = el("div", "wx-hours");
    for (const h of d.hours.slice(1, 9)) {
      const c = el("div", "wx-h");
      c.append(el("span", "muted", new Date(h.t).toLocaleTimeString("de-DE", { hour: "2-digit" })), wxIcon(h.icon, 20), el("span", null, `${round(h.temp)}°`));
      if (h.pp != null && h.pp >= 20) c.append(el("span", "wx-pp", `${h.pp} %`));
      hours.append(c);
    }
    const src = el("a", "src muted", "Daten: Deutscher Wetterdienst · Bright Sky");
    src.href = "https://brightsky.dev/";
    src.target = "_blank";
    body.replaceChildren(top, meta, hours, src);
  } catch (e) {
    console.warn("Wetter", e);
    body.replaceChildren(el("p", "muted", "Wetter konnte nicht geladen werden."));
  }
}

// ================= Kalender =================
function renderCalendarWidget(w, body) {
  body.append(el("p", "muted", "Lade Termine …"));
  HomeData.calendar.days(({ connected, days, error }) => {
    if (!connected) return body.replaceChildren(el("p", "muted", "Noch kein Kalender verbunden – in der Seitenleiste beim Kalender einrichten."));
    if (error && !days.length) return body.replaceChildren(el("p", "muted", "Kalender konnte nicht geladen werden."));
    const now = new Date();
    const list = el("ul", "plist");
    for (const d of days) {
      list.append(el("li", "day-head", d.label));
      if (!d.items.length) list.append(el("li", "muted empty", "Keine Termine."));
      for (const ev of d.items) {
        const li = el("li", "event" + (!ev.allDay && ev.end < now ? " past" : "") + (!ev.allDay && ev.start <= now && ev.end > now ? " now" : ""));
        const hmT = (x) => x.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
        li.append(el("span", "time", ev.allDay ? "ganztägig" : `${hmT(ev.start)}–${hmT(ev.end)}`));
        const b = el("div", "body");
        b.append(el("div", "title", ev.title));
        if (ev.location) b.append(el("div", "meta", ev.location));
        li.append(b);
        list.append(li);
      }
    }
    body.replaceChildren(list);
  });
}

// ================= To-Dos =================
let homeTodos = [];
async function renderTodosWidget(w, body) {
  const form = el("form", "row");
  const input = el("input", "field");
  input.placeholder = "Neue Aufgabe …";
  form.append(input);
  const list = el("ul", "plist");
  body.append(form, list);
  const draw = () => {
    const open = homeTodos.filter((t) => !t.done);
    const done = homeTodos.filter((t) => t.done).slice(0, 4);
    list.replaceChildren(...[...open, ...done].map((t) => {
      const li = el("li", "todo" + (t.done ? " done" : ""));
      const check = el("button", "check");
      check.setAttribute("aria-label", t.done ? "Als offen markieren" : "Erledigt");
      if (t.done) check.append(icon("check"));
      check.addEventListener("click", async () => {
        t.done = !t.done;
        draw();
        try { await HomeData.todos.setDone(t.id, t.done); } catch { toast("Speichern fehlgeschlagen", { error: true }); }
      });
      li.append(check, el("span", "txt", t.text));
      return li;
    }));
    if (!list.children.length) list.append(el("li", "muted empty", "Keine Aufgaben."));
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try { homeTodos.unshift(await HomeData.todos.add(text, (homeTodos[0]?.position ?? 1) - 1)); draw(); }
    catch { input.value = text; }
  });
  if (!currentUser) return list.append(el("li", "muted empty", "Bitte in der Seitenleiste anmelden."));
  try { homeTodos = await HomeData.todos.list(); } catch { /* egal */ }
  draw();
}

// ================= Weltuhr =================
function renderWorldclockWidget(w, body) {
  const clocks = (w.config.clocks || []).slice(0, 3);
  if (!clocks.length) {
    const b = el("button", "pill", "Uhren wählen");
    b.addEventListener("click", () => openConfig(w));
    body.append(el("p", "muted", "Bis zu 3 Zeitzonen."), b);
    return;
  }
  const list = el("div", "wc-list");
  const here = -new Date().getTimezoneOffset();
  for (const c of clocks) {
    const row = el("div", "wc");
    const now = new Date();
    const time = now.toLocaleTimeString("de-DE", { timeZone: c.zone, hour: "2-digit", minute: "2-digit" });
    const diff = (zoneOffsetMinutes(c.zone, now) - here) / 60;
    const day = new Intl.DateTimeFormat("de-DE", { timeZone: c.zone, weekday: "short" }).format(now);
    const left = el("div");
    left.append(el("div", "wc-label", c.label || c.zone.split("/").pop().replace(/_/g, " ")),
      el("div", "muted wc-diff", `${day} · ${diff === 0 ? "gleiche Zeit" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} Std.`}`));
    row.append(left, el("div", "wc-time", time));
    list.append(row);
  }
  body.append(list);
}
function configureWorldclock(w, box) {
  const body = box.querySelector(".w-body");
  const form = el("form", "w-config");
  const clocks = [...(w.config.clocks || [])];
  while (clocks.length < 3) clocks.push({ zone: "", label: "" });
  const rows = clocks.slice(0, 3).map((c, i) => {
    const row = el("div", "row");
    const sel = el("select", "field");
    sel.append(new Option("– keine –", ""));
    for (const [zone, label] of WORLD_ZONES) sel.append(new Option(label, zone, false, zone === c.zone));
    const name = el("input", "field");
    name.placeholder = `Stadt ${i + 1}`;
    name.value = c.label || "";
    row.append(sel, name);
    return { row, sel, name };
  });
  const save = el("button", "pill", "Übernehmen");
  form.append(...rows.map((r) => r.row), save);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    w.config.clocks = rows.filter((r) => r.sel.value).map((r) => ({ zone: r.sel.value, label: r.name.value.trim() }));
    saveConfig(w);
    renderWidget(w);
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); renderWidget(w); } });
  body.replaceChildren(form);
}

// ================= Quicklinks =================
function quickFavicon(url) {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", url);
  u.searchParams.set("size", "64");
  return u.toString();
}
function renderQuicklinksWidget(w, body) {
  const links = w.config.links || [];
  const box = el("div", "ql-grid");
  for (const l of links) box.append(linkTile(l, { cls: "ql" }));
  // „+“ zum schnellen Hinzufügen: öffnet die Auswahl mit Vorlagen und eigenem Link
  const add = el("button", "ql ql-add", "+");
  add.title = "Links auswählen oder hinzufügen";
  add.addEventListener("click", () => openConfig(w));
  box.append(add);
  body.append(box);
}
function normalizeLink(raw) {
  let url = (raw || "").trim();
  if (!url) return null;
  if (/^chrome:\/\//i.test(url)) return url;
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  if (!isWebUrl(url)) { toast("Bitte eine Webadresse eingeben", { error: true }); return null; }
  return url;
}
// Einstellungen: Titel, Vorlagen an/aus, eigene Links entfernen und hinzufügen
function configureQuicklinks(w, box) {
  const body = box.querySelector(".w-body");
  const form = el("form", "w-config");
  const title = el("input", "field");
  title.placeholder = "Titel des Felds";
  title.value = w.config.title || "";
  let links = [...(w.config.links || [])];
  const top = new Set((H().shortcuts || []).map((l) => linkKey(l.url)));
  const pickerBox = el("div");
  const own = el("ul", "ql-edit");
  const draw = () => {
    const selected = new Set(links.map((l) => linkKey(l.url)));
    pickerBox.replaceChildren(presetPicker(selected, (p, on) => {
      if (on) links.push({ url: p.url });
      else links = links.filter((l) => linkKey(l.url) !== linkKey(p.url));
      draw();
    }, { marks: (p) => (top.has(linkKey(p.url)) ? "★" : "") }));
    const custom = links.filter((l) => !presetFor(l.url));
    own.replaceChildren(...custom.map((l) => {
      const li = el("li");
      const img = el("img"); img.src = quickFavicon(l.url); img.alt = "";
      const x = el("button", "ql-del", "×");
      x.type = "button";
      x.title = "Link entfernen";
      x.addEventListener("click", () => { links = links.filter((o) => o !== l); draw(); });
      li.append(img, el("span", "ql-host", linkName(l)), x);
      return li;
    }));
    if (!custom.length) own.append(el("li", "muted empty", "Noch keine eigenen Links."));
  };
  draw();
  const addRow = el("div", "row");
  const input = el("input", "field");
  input.placeholder = "Eigener Link, z. B. kicker.de";
  const addBtn = el("button", "pill", "+");
  addBtn.type = "button";
  const addLink = () => { const url = normalizeLink(input.value); if (!url) return; links.push({ url }); input.value = ""; draw(); input.focus(); };
  addBtn.addEventListener("click", addLink);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (input.value.trim()) addLink(); else form.requestSubmit(); } });
  addRow.append(input, addBtn);
  const restBtn = el("button", "pill small-pill", "Alle Vorlagen außer Topfavoriten");
  restBtn.type = "button";
  restBtn.addEventListener("click", () => {
    const have = new Set(links.map((l) => linkKey(l.url)));
    for (const p of LINK_PRESETS) if (!top.has(linkKey(p.url)) && !have.has(linkKey(p.url))) links.push({ url: p.url });
    draw();
  });
  const save = el("button", "pill", "Fertig");
  form.append(
    el("label", "w-config-label", "Titel"), title,
    el("label", "w-config-label", "Vorlagen antippen zum Hinzufügen oder Entfernen (★ = Topfavorit auf der Startseite)"), pickerBox, restBtn,
    el("label", "w-config-label", "Eigene Links"), own, addRow, save,
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (input.value.trim()) { const url = normalizeLink(input.value); if (url) links.push({ url }); }
    w.config.title = title.value.trim() || "Quicklinks";
    w.config.links = links;
    saveConfig(w);
    renderWidget(w);
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); renderWidget(w); } });
  body.replaceChildren(form);
  title.focus();
}

// ================= Claude-Limits =================
function fmtResetIn(iso, weekly) {
  if (!iso) return "";
  const t = new Date(iso);
  const ms = t - Date.now();
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "wird gerade zurückgesetzt";
  if (weekly && ms > 24 * 3600000) {
    return `zurückgesetzt ${t.toLocaleDateString("de-DE", { weekday: "short" })}, ${t.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
  }
  const m = Math.round(ms / 60000);
  return `zurückgesetzt in ${m >= 60 ? `${Math.floor(m / 60)} Std. ${String(m % 60).padStart(2, "0")} Min.` : `${m} Min.`}`;
}
async function renderClaudeWidget(w, body, force = false) {
  body.classList.add("cl-w");
  if (!body.children.length) body.append(el("p", "muted", "Lade Limits …"));
  try {
    const u = await HomeData.claude.usage(force);
    const rows = parseClaudeUsage(u.data);
    const list = el("div", "cl-list");
    for (const r of rows) {
      const pct = Math.max(0, Math.min(100, Math.round(r.pct)));
      const row = el("div", "cl-row");
      const top = el("div", "cl-top");
      top.append(el("span", "cl-label", r.label), el("span", "cl-pct", `${pct} %`));
      const bar = el("div", "cl-bar");
      const fill = el("i", pct >= 90 ? "hot" : pct >= 70 ? "warm" : "");
      fill.style.width = `${pct}%`;
      bar.append(fill);
      row.append(top, bar, el("div", "cl-reset muted", fmtResetIn(r.resets, r.weekly)));
      list.append(row);
    }
    if (!rows.length) list.append(el("p", "muted", "Claude liefert für dieses Konto keine Limits (gibt es nur bei Pro- und Max-Abos)."));
    const foot = el("div", "cl-foot muted");
    const when = el("span", null, `Stand ${new Date(u.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`);
    const again = el("button", "cl-btn", "Aktualisieren");
    again.type = "button";
    again.addEventListener("click", () => renderClaudeWidget(w, body, true));
    const open = el("a", "cl-btn", "Auf claude.ai");
    open.href = "https://claude.ai/settings/usage";
    open.target = "_blank";
    foot.append(when, again, open);
    body.replaceChildren(list, foot);
  } catch (e) {
    console.warn("Claude-Limits", e);
    const open = el("a", "pill", "claude.ai öffnen");
    open.href = "https://claude.ai/";
    open.target = "_blank";
    const again = el("button", "pill", "Nochmal");
    again.type = "button";
    again.addEventListener("click", () => renderClaudeWidget(w, body, true));
    const row = el("div", "row");
    row.append(open, again);
    body.replaceChildren(
      el("p", "muted", e?.status === 401 || e?.status === 403
        ? "Nicht abrufbar: Melde dich bei claude.ai an. Klappt es danach noch nicht, lass einen claude.ai-Tab offen – dann liest das Widget die Limits darüber."
        : "Limits konnten nicht geladen werden."),
      row,
    );
  }
}

// ================= Begrüßung =================
let greetWxLoading = false;
function renderGreetingWidget(w, body) {
  const now = new Date();
  const parts = [`${now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`, dateText(now)];
  if (lastWeather) parts.push(`${Math.round(lastWeather.temp)}° ${wxText(lastWeather.icon)} in ${lastWeather.city}`);
  body.classList.add("greet-w");
  body.append(el("div", "d-greeting", `${greetingText(now)}.`), el("div", "d-sub", parts.join(" · ")));
  // Wetter auch ohne Wetter-Widget nachladen (zwischengespeichert)
  const city = H().city;
  if (!lastWeather && city && !greetWxLoading) {
    greetWxLoading = true;
    HomeData.weather.get(city)
      .then((d) => { lastWeather = { ...d, city: city.name }; rerenderType("greeting"); })
      .catch(() => {})
      .finally(() => { greetWxLoading = false; });
  }
}

// ================= Uhrzeit =================
function renderClockWidget(w, body) {
  const now = new Date();
  body.classList.add("clock-w");
  body.append(
    el("div", "clock-w-time", now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })),
    el("div", "clock-w-date", now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })),
  );
}

// ================= Suche =================
function renderSearchWidget(w, body) {
  const form = el("form", "search glass search-w");
  form.setAttribute("role", "search");
  form.append(widgetIcon("search", 20));
  const input = el("input");
  input.type = "search";
  input.placeholder = "Im Web suchen";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Suchen");
  form.append(input);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (isWebUrl(text)) { location.href = text; return; }
    if (chrome.search?.query) chrome.search.query({ text, disposition: "CURRENT_TAB" });
    else location.href = `https://www.google.com/search?q=${encodeURIComponent(text)}`;
  });
  body.append(form);
}

// ================= Notiz =================
function renderNoteWidget(w, body) {
  const ta = el("textarea", "note-w");
  ta.placeholder = "Notiz …";
  ta.value = w.config.text || "";
  const save = debounce(() => { w.config.text = ta.value; saveConfig(w); }, 700);
  ta.addEventListener("input", save);
  ta.addEventListener("blur", () => { if (ta.value !== (w.config.text || "")) { w.config.text = ta.value; saveConfig(w); } });
  body.append(ta);
}

// ================= Bildschirmzeit =================
async function renderScreentimeWidget(w, body) {
  const { screenTime } = await chrome.storage.local.get("screenTime");
  const domains = screenTime?.day === dayKeyHome() ? screenTime.domains : {};
  const entries = Object.entries(domains).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((n, [, sec]) => n + sec, 0);
  const max = entries[0]?.[1] || 1;
  const head = el("div", "st-w-total");
  head.append(el("span", "st-w-sum", fmtDur(total)), el("span", "muted", " heute in Chrome"));
  const list = el("ul", "st-list");
  list.append(...entries.slice(0, 10).map(([d, sec]) => {
    const li = el("li", "st-row");
    const img = el("img", "fav"); img.src = quickFavicon(`https://${d}/`); img.alt = "";
    const bar = el("span", "st-bar"); const fill = el("i"); fill.style.width = `${Math.round((sec / max) * 100)}%`; bar.append(fill);
    li.append(img, el("span", "st-dom", d), bar, el("span", "st-time", fmtDur(sec)));
    return li;
  }));
  if (!entries.length) list.append(el("li", "muted empty", "Heute noch nichts gemessen."));
  body.replaceChildren(head, list);
}
