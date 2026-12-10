"use strict";
// ===== Startseite · Dashboard-Widgets =====================================
// Frei anordnen: Bearbeiten → Widgets verschieben, an der Ecke größer/kleiner ziehen,
// hinzufügen und entfernen. Anordnung und Inhalte liegen in Supabase (home_widgets).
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
  },
};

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
const WIDGET_TYPES = {
  weather: { name: "Wetter", w: 3, h: 4, minW: 2, minH: 2, render: renderWeatherWidget },
  calendar: { name: "Kalender", w: 4, h: 5, minW: 2, minH: 3, render: renderCalendarWidget },
  todos: { name: "To-Dos", w: 3, h: 5, minW: 2, minH: 2, render: renderTodosWidget },
  worldclock: { name: "Weltuhr", w: 3, h: 4, minW: 2, minH: 2, render: renderWorldclockWidget, configure: configureWorldclock },
  quicklinks: { name: "Quicklinks", w: 3, h: 2, minW: 1, minH: 1, multi: true, render: renderQuicklinksWidget, configure: configureQuicklinks },
};
const DEFAULT_WIDGETS = [
  { type: "weather", x: 0, y: 0, w: 3, h: 4 },
  { type: "calendar", x: 3, y: 0, w: 4, h: 6 },
  { type: "todos", x: 7, y: 0, w: 3, h: 6 },
  { type: "worldclock", x: 10, y: 0, w: 2, h: 4, config: { clocks: [{ zone: "America/New_York", label: "New York" }, { zone: "Asia/Tokyo", label: "Tokio" }] } },
  { type: "quicklinks", x: 0, y: 4, w: 3, h: 2, config: { title: "Quicklinks", links: [{ url: "https://github.com/" }, { url: "https://www.instagram.com/" }, { url: "https://www.linkedin.com/" }] } },
  { type: "quicklinks", x: 10, y: 4, w: 2, h: 2, config: { title: "Uni", links: [] } },
];

// ================= Raster =================
let grid = null;
let widgets = [];           // [{ id, type, x, y, w, h, config }]
let editing = false;
const WIDGET_MODE = "default";   // vorerst ein Dashboard für alle Modi

function initGrid() {
  grid = GridStack.init({
    column: 12, cellHeight: 64, margin: 7, float: false, animate: true, staticGrid: true,
    draggable: { handle: ".w-drag" }, resizable: { handles: "se" },
    columnOpts: { breakpoints: [{ w: 760, c: 6 }] },
  }, "#grid");
  grid.on("change", (e, items) => {
    for (const it of items || []) {
      const w = widgets.find((x) => x.id === it.id);
      if (!w) continue;
      if (w.x === it.x && w.y === it.y && w.w === it.w && w.h === it.h) continue;
      Object.assign(w, { x: it.x, y: it.y, w: it.w, h: it.h });
      queueSave(w.id, { x: it.x, y: it.y, w: it.w, h: it.h });
    }
    cacheWidgets();
  });
  grid.on("resizestop", (e, el) => { const w = widgets.find((x) => x.id === el.gridstackNode?.id); if (w) renderWidget(w); });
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
const cacheWidgets = () => chrome.storage.local.set({ homeWidgetsCache: widgets }).catch(() => {});

async function loadWidgets() {
  const { homeWidgetsCache } = await chrome.storage.local.get("homeWidgetsCache");
  if (homeWidgetsCache?.length && !widgets.length) { widgets = homeWidgetsCache; buildGrid(); }
  if (!currentUser) return;
  try {
    let rows = await HomeData.widgets.list(WIDGET_MODE);
    if (!rows.length) {
      rows = await HomeData.widgets.insert(DEFAULT_WIDGETS.map((w) => ({ ...w, mode: WIDGET_MODE, config: w.config || {} })));
    }
    widgets = rows.map(({ id, type, x, y, w, h, config }) => ({ id, type, x, y, w, h, config: config || {} }));
    cacheWidgets();
    buildGrid();
  } catch (e) { console.error(e); }
}

function buildGrid() {
  grid.batchUpdate();
  grid.removeAll(true);
  for (const w of widgets) addToGrid(w);
  grid.batchUpdate(false);
}

function addToGrid(w, auto = false) {
  const t = WIDGET_TYPES[w.type];
  if (!t) return null;
  const item = el("div", "grid-stack-item");
  const content = el("div", "grid-stack-item-content widget glass");
  content.dataset.type = w.type;
  item.append(content);
  grid.el.append(item);
  grid.makeWidget(item, { id: w.id, x: auto ? undefined : w.x, y: auto ? undefined : w.y, w: w.w, h: w.h, minW: t.minW, minH: t.minH, autoPosition: auto });
  renderWidget(w);
  return item;
}

function widgetEl(id) {
  return grid.getGridItems().find((it) => it.gridstackNode?.id === id)?.querySelector(".widget");
}

function renderWidget(w) {
  const box = widgetEl(w.id);
  if (!box) return;
  const t = WIDGET_TYPES[w.type];
  const head = el("div", "w-head");
  head.append(el("span", "w-drag", widgetTitle(w)));
  const tools = el("span", "w-tools");
  if (t.configure) tools.append(iconBtn("pencil", "Anpassen", () => t.configure(w, box), "w-tool"));
  tools.append(iconBtn("trash", "Widget entfernen", () => removeWidget(w), "w-tool"));
  head.append(tools);
  const body = el("div", "w-body");
  box.replaceChildren(head, body);
  try { t.render(w, body); } catch (e) { console.error(e); body.replaceChildren(el("p", "muted", "Widget konnte nicht geladen werden.")); }
}
function widgetTitle(w) {
  if (w.type === "quicklinks") return w.config.title || "Quicklinks";
  return WIDGET_TYPES[w.type].name;
}
// Neu zeichnen – aber nicht, solange du gerade in einem Widget etwas einstellst oder eintippst
function rerenderType(type) {
  widgets.filter((w) => w.type === type).forEach((w) => {
    const box = widgetEl(w.id);
    if (box && (box.querySelector(".w-config, .ql-form") || box.contains(document.activeElement))) return;
    renderWidget(w);
  });
}

// ---------- Bearbeiten ----------
function setEditing(on) {
  editing = on;
  document.body.classList.toggle("editing", on);
  grid.setStatic(!on);
  $("#dash-edit").textContent = on ? "Fertig" : "Bearbeiten";
  $("#dash-add").hidden = !on;
  if (!on) { $("#add-menu").hidden = true; flushSaves(); widgets.forEach(renderWidget); }
}

function openAddMenu() {
  const menu = $("#add-menu");
  const present = new Set(widgets.map((w) => w.type));
  menu.replaceChildren(...Object.entries(WIDGET_TYPES).map(([type, t]) => {
    const b = el("button", "add-item", t.name);
    const taken = !t.multi && present.has(type);
    b.disabled = taken;
    if (taken) b.title = "Ist schon auf dem Dashboard";
    b.addEventListener("click", () => { menu.hidden = true; addWidget(type); });
    return b;
  }));
  const r = $("#dash-add").getBoundingClientRect();
  menu.style.top = `${r.bottom + 8}px`;
  menu.style.right = `${window.innerWidth - r.right}px`;
  menu.hidden = false;
}

async function addWidget(type) {
  const t = WIDGET_TYPES[type];
  const config = type === "quicklinks" ? { title: "Quicklinks", links: [] } : type === "worldclock" ? { clocks: [] } : {};
  try {
    const [row] = await HomeData.widgets.insert([{ type, mode: WIDGET_MODE, x: 0, y: 0, w: t.w, h: t.h, config }]);
    const w = { id: row.id, type, x: 0, y: 0, w: t.w, h: t.h, config };
    widgets.push(w);
    const item = addToGrid(w, true);
    const n = item?.gridstackNode;
    if (n) { Object.assign(w, { x: n.x, y: n.y }); queueSave(w.id, { x: n.x, y: n.y }); }
    cacheWidgets();
    item?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (t.configure) t.configure(w, widgetEl(w.id));
  } catch { /* gemeldet */ }
}

async function removeWidget(w) {
  const item = widgetEl(w.id)?.closest(".grid-stack-item");
  if (item) grid.removeWidget(item);
  widgets = widgets.filter((x) => x.id !== w.id);
  cacheWidgets();
  try { await HomeData.widgets.remove(w.id); } catch { return toast("Entfernen fehlgeschlagen", { error: true }); }
  toast(`„${widgetTitle(w)}“ entfernt`, {
    undo: async () => {
      const [row] = await HomeData.widgets.insert([{ type: w.type, mode: WIDGET_MODE, x: w.x, y: w.y, w: w.w, h: w.h, config: w.config }]);
      const back = { ...w, id: row.id };
      widgets.push(back);
      addToGrid(back);
      cacheWidgets();
    },
  });
}

async function saveConfig(w) {
  cacheWidgets();
  try { await HomeData.widgets.update(w.id, { config: w.config }); }
  catch { toast("Speichern fehlgeschlagen", { error: true }); }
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
    b.addEventListener("click", () => configureWorldclock(w, widgetEl(w.id)));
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
  links.forEach((l, i) => {
    const a = el("a", "ql");
    a.href = l.url;
    a.title = l.name || hostOf(l.url);
    const img = el("img");
    img.src = quickFavicon(l.url);
    img.alt = "";
    a.append(img);
    if (editing) {
      const x = el("button", "ql-x", "×");
      x.title = "Link entfernen";
      x.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const [removed] = w.config.links.splice(i, 1);
        saveConfig(w); renderWidget(w);
        toast("Link entfernt", { undo: () => { w.config.links.splice(i, 0, removed); saveConfig(w); renderWidget(w); } });
      });
      a.append(x);
      a.addEventListener("click", (e) => e.preventDefault());
    }
    box.append(a);
  });
  // „+“ zum Hinzufügen – immer da, damit Quicklinks schnell ergänzt sind
  const add = el("button", "ql ql-add", "+");
  add.title = "Link hinzufügen";
  add.addEventListener("click", () => {
    const form = el("form", "ql-form row");
    const input = el("input", "field");
    input.placeholder = "Adresse, z. B. youtube.com";
    form.append(input);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      let url = input.value.trim();
      if (!url) return;
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;
      if (!isWebUrl(url)) return toast("Bitte eine Webadresse eingeben", { error: true });
      (w.config.links = w.config.links || []).push({ url });
      saveConfig(w); renderWidget(w);
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") renderWidget(w); });
    body.replaceChildren(form);
    input.focus();
  });
  box.append(add);
  body.append(box);
}
function configureQuicklinks(w, box) {
  const body = box.querySelector(".w-body");
  const form = el("form", "w-config");
  const title = el("input", "field");
  title.placeholder = "Titel des Felds";
  title.value = w.config.title || "";
  const save = el("button", "pill", "OK");
  const row = el("div", "row");
  row.append(title, save);
  form.append(row);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    w.config.title = title.value.trim() || "Quicklinks";
    saveConfig(w);
    renderWidget(w);
  });
  body.replaceChildren(form);
  title.focus();
}
