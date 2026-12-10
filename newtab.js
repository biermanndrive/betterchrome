"use strict";
// ===== Better Chrome · Startseite (neuer Tab) =============================
// Uhr, Begrüßung, Suche, Tagesfokus, Apps, Favoriten, Wetter, Foto des Tages
// und Glas-Fenster für To-Dos, Inbox, Notizen, Termine und Timer.
// Teilt Anmeldung, Daten und Einstellungen mit der Seitenleiste.

const H = () => settings.home;
const dayKeyHome = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ================= Uhr, Datum, Begrüßung =================
function isoWeekOf(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / 86400000 + 1) / 7);
}
function greetingFor(h) {
  if (h >= 5 && h < 11) return "Guten Morgen";
  if (h >= 11 && h < 17) return "Hallo";
  if (h >= 17 && h < 22) return "Guten Abend";
  return "Gute Nacht";
}
function tick() {
  const now = new Date();
  $("#clock").textContent = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const name = (H().name || "").trim();
  $("#greeting").textContent = `${greetingFor(now.getHours())}${name ? `, ${name}` : ""}.`;
  $("#date").textContent = `${now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })} · KW ${isoWeekOf(now)}`;
}
function startClock() {
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, 60000 - (Date.now() % 60000) + 50);
}

// ================= Hintergrund =================
function setBackground(url, meta) {
  const bg = $("#bg");
  if (!url) {
    bg.style.backgroundImage = "";
    bg.classList.add("gradient", "ready");
    $("#credit").hidden = true;
    return;
  }
  const img = new Image();
  img.onload = () => {
    bg.classList.remove("gradient");
    bg.style.backgroundImage = `url("${url}")`;
    bg.classList.add("ready");
  };
  img.onerror = () => setBackground(null);
  img.src = url;
  const credit = $("#credit");
  credit.hidden = !meta?.copyright;
  if (meta?.copyright) {
    credit.textContent = meta.copyright;
    credit.href = meta.link || "https://www.bing.com/";
  }
}

async function applyBackground() {
  const mode = H().background;
  if (mode === "gradient") return setBackground(null);
  if (mode === "custom") {
    const { homeBgCustom } = await chrome.storage.local.get("homeBgCustom");
    return setBackground(homeBgCustom || null);
  }
  // Foto des Tages (Bing), einmal pro Tag geladen und zwischengespeichert
  const { homeBgDaily } = await chrome.storage.local.get("homeBgDaily");
  if (homeBgDaily) setBackground(homeBgDaily.url, homeBgDaily);
  if (homeBgDaily?.day === dayKeyHome()) return;
  try {
    const res = await fetch("https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=de-DE");
    const img = (await res.json()).images?.[0];
    if (!img) throw new Error("kein Bild");
    const wide = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) > 1920;
    const url = "https://www.bing.com" + (wide ? img.url.replace(/_\d+x\d+\./, "_UHD.") : img.url);
    const meta = { day: dayKeyHome(), url, copyright: img.copyright || "", link: img.copyrightlink || "" };
    chrome.storage.local.set({ homeBgDaily: meta });
    setBackground(url, meta);
  } catch (e) {
    console.warn("Foto des Tages", e);
    if (!homeBgDaily) setBackground(null);
  }
}

// Eigenes Bild: verkleinern (max. 2560 px) und lokal speichern
async function useCustomImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  await chrome.storage.local.set({ homeBgCustom: dataUrl });
  H().background = "custom";
  saveSettings();
  renderHomeSettings();
  applyBackground();
}

// ================= Wetter (Open-Meteo, ohne Schlüssel) =================
const WX_ICONS = {
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  partly: '<path d="M8.5 4.5v1.6M3.5 9.5h1.6M5 6l1.1 1.1M12 6l-1.1 1.1"/><path d="M6.2 11.6a3.2 3.2 0 0 1 5.5-2.6"/><path d="M8 19.5h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19.5z"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.4A3.3 3.3 0 0 0 7 18.5z"/>',
  fog: '<path d="M7 13.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 13.5zM4.5 17h15M6.5 20h11"/>',
  rain: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 14.5zM8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/>',
  snow: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 14.5z"/><path d="M8.5 18.5h.01M12 20h.01M15.5 18.5h.01" stroke-width="2.6"/>',
  storm: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 7 14.5zM12.5 15.5l-2 3.5h3l-2 3"/>',
};
function wxKind(code) {
  if (code === 0) return ["sun", "klar"];
  if (code <= 2) return ["partly", "heiter"];
  if (code === 3) return ["cloud", "bewölkt"];
  if (code === 45 || code === 48) return ["fog", "Nebel"];
  if (code >= 95) return ["storm", "Gewitter"];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ["snow", "Schnee"];
  return ["rain", "Regen"];
}
async function loadWeather() {
  const city = H().city;
  const box = $("#weather");
  if (!city) { box.hidden = true; return; }
  const { homeWeather } = await chrome.storage.local.get("homeWeather");
  const fresh = homeWeather && homeWeather.lat === city.lat && Date.now() - homeWeather.at < 30 * 60000;
  if (homeWeather && homeWeather.lat === city.lat) renderWeather(homeWeather, city);
  if (fresh) return;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`;
    const d = await (await fetch(u)).json();
    const w = {
      at: Date.now(), lat: city.lat,
      temp: Math.round(d.current.temperature_2m), code: d.current.weather_code,
      max: Math.round(d.daily.temperature_2m_max[0]), min: Math.round(d.daily.temperature_2m_min[0]),
    };
    chrome.storage.local.set({ homeWeather: w });
    renderWeather(w, city);
  } catch (e) { console.warn("Wetter", e); }
}
function renderWeather(w, city) {
  const box = $("#weather");
  const [kind, text] = wxKind(w.code);
  box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${WX_ICONS[kind]}</g></svg>`;
  box.append(el("span", "wx-temp", `${w.temp}°`), el("span", "wx-meta", `${city.name} · ${text} · ${w.min}° / ${w.max}°`));
  box.hidden = false;
}
async function geocode(name) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=de`);
  const hit = (await r.json()).results?.[0];
  return hit ? { name: hit.name, lat: hit.latitude, lon: hit.longitude } : null;
}

// ================= Apps & Favoriten =================
function favicon64(url) {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", url);
  u.searchParams.set("size", "64");
  return u.toString();
}
function linkTile(item, cls, withLabel) {
  const a = el("a", cls);
  a.href = item.url;
  a.title = item.name;
  const img = el("img");
  img.src = favicon64(item.url);
  img.alt = "";
  a.append(img);
  if (withLabel) a.append(el("span", null, item.name));
  else a.setAttribute("aria-label", item.name);
  return a;
}
function renderApps() {
  const apps = H().apps || [];
  $("#apps").replaceChildren(...apps.map((a) => linkTile(a, "app", false)));
  $("#apps").hidden = !apps.length;
}
function renderFavs() {
  const favs = H().favorites || [];
  const box = $("#favs");
  if (!favs.length) {
    const add = el("button", "fav add", "+ Favoriten festlegen");
    add.addEventListener("click", openHomeSettings);
    box.replaceChildren(add);
    box.classList.add("empty");
    return;
  }
  box.classList.remove("empty");
  box.replaceChildren(...favs.map((f) => linkTile(f, "fav", true)));
}

// ================= Suche =================
$("#search").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#q").value.trim();
  if (!text) return;
  if (isWebUrl(text)) { location.href = text; return; }
  if (chrome.search?.query) chrome.search.query({ text, disposition: "CURRENT_TAB" });
  else location.href = `https://www.google.com/search?q=${encodeURIComponent(text)}`;
});

// ================= Tagesfokus =================
async function loadFocus() {
  const { homeFocus } = await chrome.storage.local.get("homeFocus");
  const f = homeFocus?.day === dayKeyHome() ? homeFocus : null;
  $("#focus-input").hidden = !!f;
  $(".focus-q").hidden = !!f;
  $("#focus-show").hidden = !f;
  if (f) {
    $("#focus-text").textContent = f.text;
    $("#focus").classList.toggle("done", !!f.done);
    $("#focus-check").replaceChildren(f.done ? icon("check") : document.createTextNode(""));
  }
}
$("#focus-input").addEventListener("keydown", async (e) => {
  if (e.key !== "Enter") return;
  const text = e.target.value.trim();
  if (!text) return;
  await chrome.storage.local.set({ homeFocus: { day: dayKeyHome(), text, done: false } });
  e.target.value = "";
  loadFocus();
});
$("#focus-check").addEventListener("click", async () => {
  const { homeFocus } = await chrome.storage.local.get("homeFocus");
  if (!homeFocus) return;
  homeFocus.done = !homeFocus.done;
  await chrome.storage.local.set({ homeFocus });
  loadFocus();
  if (homeFocus.done) toast("Stark – Tagesfokus erledigt!");
});
$("#focus-clear").addEventListener("click", async () => {
  await chrome.storage.local.remove("homeFocus");
  await loadFocus();
  $("#focus-input").focus();
});
$("#focus-timer").addEventListener("click", async () => {
  const label = $("#focus-text").textContent;
  await chrome.runtime.sendMessage({ type: "bc-timer", action: "start", mode: "focus", minutes: 50, label }).catch(() => {});
  openPanel("timer", { toggle: false });
});

// ================= Spruch des Tages (eigene, kurze Sätze) =================
const LINES = [
  "Ein Schritt nach dem anderen.", "Fang klein an – aber fang an.", "Fokus schlägt Fleiß.",
  "Heute zählt.", "Erst das Wichtige, dann das Dringende.", "Weniger, aber besser.",
  "Pausen sind Teil der Arbeit.", "Fertig ist besser als perfekt.", "Dranbleiben lohnt sich.",
  "Du musst nicht alles heute schaffen.", "Mach es einfach.", "Kleine Gewohnheiten, große Wirkung.",
  "Eins nach dem anderen – und das richtig.", "Trink ein Glas Wasser.", "Was würde es leicht machen?",
  "Klarheit kommt durchs Tun.", "Plane den Tag, sonst plant er dich.", "Gut ist gut genug für den ersten Entwurf.",
  "Steh kurz auf und atme durch.", "Ein Tag ohne Ablenkung ist ein guter Tag.", "Mut ist, trotzdem anzufangen.",
];
function renderQuote() {
  const q = $("#quote");
  q.hidden = !H().showQuote;
  const n = Math.floor(Date.now() / 86400000);
  q.textContent = `„${LINES[n % LINES.length]}“`;
}

// ================= Werkzeug-Fenster rechts =================
let panelOpen = null;
const PANEL_TITLES = { todos: "To-Dos", inbox: "Inbox", notes: "Notizen", cal: "Termine", timer: "Timer" };
const NEEDS_LOGIN = new Set(["todos", "inbox", "notes"]);

function openPanel(name, { toggle = true } = {}) {
  if (panelOpen === name && toggle) return closePanel();
  panelOpen = name;
  $("#panel").hidden = false;
  $("#panel-title").textContent = PANEL_TITLES[name];
  document.querySelectorAll(".panel-body").forEach((b) => { b.hidden = b.dataset.body !== name; });
  document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("on", b.dataset.panel === name));
  const blocked = NEEDS_LOGIN.has(name) && !currentUser;
  $("#panel-login").hidden = !blocked;
  if (blocked) document.querySelector(`.panel-body[data-body="${name}"]`).hidden = true;
  else ({ todos: loadTodosHome, inbox: loadInboxHome, notes: loadNotesHome, cal: loadCalHome, timer: renderTimerHome })[name]();
  if (name === "todos" && !blocked) setTimeout(() => $("#todo-new").focus(), 50);
}
function closePanel() {
  panelOpen = null;
  $("#panel").hidden = true;
  document.querySelectorAll(".rail-btn").forEach((b) => b.classList.remove("on"));
}
document.querySelectorAll(".rail-btn").forEach((b) => b.addEventListener("click", () => openPanel(b.dataset.panel)));
$("#panel-close").addEventListener("click", closePanel);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("#hs").hidden) return closeHomeSettings();
  closePanel();
});

function emptyItem(text) { return el("li", "muted empty", text); }

// ---------- To-Dos ----------
let homeTodos = [];
async function loadTodosHome() {
  const res = await sb.from("todos").select("*").order("position");
  if (res.error) return;
  homeTodos = res.data;
  renderTodosHome();
}
function renderTodosHome() {
  const open = homeTodos.filter((t) => !t.done);
  const done = homeTodos.filter((t) => t.done).slice(0, 5);
  const badge = $("#badge-todos");
  badge.hidden = !open.length;
  badge.textContent = String(open.length);
  const items = [...open, ...done].map((t) => {
    const li = el("li", "todo" + (t.done ? " done" : ""));
    const check = el("button", "check");
    check.setAttribute("aria-label", t.done ? "Als offen markieren" : "Erledigt");
    if (t.done) check.append(icon("check"));
    check.addEventListener("click", async () => {
      t.done = !t.done;
      t.done_at = t.done ? new Date().toISOString() : null;
      renderTodosHome();
      const r = await sb.from("todos").update({ done: t.done, done_at: t.done_at }).eq("id", t.id);
      if (r.error) toast("Speichern fehlgeschlagen", { error: true });
    });
    li.append(check, el("span", "txt", t.text));
    return li;
  });
  $("#todo-list").replaceChildren(...(items.length ? items : [emptyItem("Keine Aufgaben – genieß es.")]));
}
$("#todo-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#todo-new");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  const position = (homeTodos[0]?.position ?? 1) - 1;
  try {
    const row = dbCheck(await sb.from("todos").insert({ text, position }).select().single(), "Aufgabe speichern");
    homeTodos.unshift(row);
    renderTodosHome();
  } catch { input.value = text; }
});

// ---------- Inbox ----------
let homeInbox = [];
async function loadInboxHome() {
  const res = await sb.from("inbox_items").select("*").is("archived_at", null)
    .order("created_at", { ascending: false }).limit(50);
  if (res.error) return;
  homeInbox = res.data;
  renderInboxHome();
}
async function signedInboxImage(path) {
  const r = await sb.storage.from("inbox").createSignedUrl(path, 3600);
  return r.error ? null : r.data.signedUrl;
}
function renderInboxHome() {
  const badge = $("#badge-inbox");
  const unseen = homeInbox.filter((i) => !i.seen_at).length;
  badge.hidden = !homeInbox.length;
  badge.textContent = String(homeInbox.length);
  badge.classList.toggle("new", unseen > 0);
  if (panelOpen !== "inbox") return;
  const items = homeInbox.map((it) => {
    const li = el("li", "inbox" + (it.seen_at ? "" : " unseen"));
    const link = isWebUrl(it.url) ? it.url : "";
    if (it.file_path) {
      const img = el("img", "thumb");
      img.alt = "Bild öffnen";
      signedInboxImage(it.file_path).then((u) => { if (u) img.src = u; else img.remove(); });
      img.addEventListener("click", async () => { const u = await signedInboxImage(it.file_path); if (u) chrome.tabs.create({ url: u }); });
      li.append(img);
    }
    const body = el("div", "body");
    if (it.note) body.append(el("div", "title", it.note));
    if (it.text) body.append(el("div", "text", it.text));
    if (link) {
      const a = el("a", "url", hostOf(link));
      a.href = link;
      body.append(a);
    }
    body.append(el("div", "meta", [it.source, ageText(Date.parse(it.created_at))].filter(Boolean).join(" · ")));
    const arch = iconBtn("trash", "Entfernen (wird archiviert)", async () => {
      homeInbox = homeInbox.filter((x) => x.id !== it.id);
      renderInboxHome();
      const r = await sb.from("inbox_items").update({ archived_at: new Date().toISOString() }).eq("id", it.id);
      if (r.error) return toast("Entfernen fehlgeschlagen", { error: true });
      toast("Archiviert", {
        undo: async () => {
          dbCheck(await sb.from("inbox_items").update({ archived_at: null }).eq("id", it.id), "Wiederherstellen");
          loadInboxHome();
        },
      });
    });
    li.append(body, arch);
    return li;
  });
  $("#inbox-list").replaceChildren(...(items.length ? items : [emptyItem("Die Inbox ist leer.")]));
}

// ---------- Notizen ----------
let qnSaved = "";
const pushQuickNote = debounce(async () => {
  const content = $("#qn").value;
  if (content === qnSaved) return;
  const r = await sb.from("quick_notes").upsert({ user_id: currentUser.id, content });
  if (!r.error) { qnSaved = content; $("#qn-status").textContent = "gespeichert"; }
  else $("#qn-status").textContent = "nicht gespeichert";
}, 700);
async function loadNotesHome() {
  const [qn, notes] = await Promise.all([
    sb.from("quick_notes").select("content").maybeSingle(),
    sb.from("notes").select("*").order("position").order("created_at", { ascending: false }).limit(12),
  ]);
  if (!qn.error && document.activeElement !== $("#qn")) {
    qnSaved = qn.data?.content ?? "";
    $("#qn").value = qnSaved;
  }
  if (notes.error) return;
  const items = notes.data.map((n) => {
    const li = el("li", "note");
    const first = (n.title || "").trim() || (n.content || "").split("\n").find((x) => x.trim()) || n.url || "Ohne Titel";
    li.append(el("div", "title", first));
    const rest = (n.title ? n.content : (n.content || "").split("\n").slice(1).join(" ")).trim();
    if (rest) li.append(el("div", "text", rest));
    if (n.url) { const a = el("a", "url", hostOf(n.url)); a.href = n.url; li.append(a); }
    return li;
  });
  $("#notes-list").replaceChildren(...(items.length ? items : [emptyItem("Noch keine Notes.")]));
}
$("#qn").addEventListener("input", () => { $("#qn-status").textContent = "…"; pushQuickNote(); });

// ---------- Termine ----------
function loadCalHome() {
  hcLoadDays(({ connected, days, error }) => {
    if (!connected) {
      $("#cal-list").replaceChildren(emptyItem("Noch kein Kalender verbunden – in der Seitenleiste beim Kalender einrichten."));
      return;
    }
    if (error && !days.length) {
      $("#cal-list").replaceChildren(emptyItem("Kalender konnte nicht geladen werden."));
      return;
    }
    const out = [];
    const now = new Date();
    for (const d of days) {
      out.push(el("li", "day-head", d.label));
      if (!d.items.length) out.push(emptyItem("Keine Termine."));
      for (const ev of d.items) {
        const li = el("li", "event" + (!ev.allDay && ev.end < now ? " past" : "") + (!ev.allDay && ev.start <= now && ev.end > now ? " now" : ""));
        const time = ev.allDay ? "ganztägig"
          : `${ev.start.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}–${ev.end.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
        li.append(el("span", "time", time));
        const body = el("div", "body");
        body.append(el("div", "title", ev.title));
        if (ev.location) body.append(el("div", "meta", ev.location));
        li.append(body);
        out.push(li);
      }
    }
    $("#cal-list").replaceChildren(...out);
  });
}

// ---------- Timer (läuft im Hintergrund der Erweiterung) ----------
let homeTimer = null;
const fmtT = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
async function loadTimerHome() {
  const { timer } = await chrome.storage.local.get("timer");
  homeTimer = timer || { status: "idle" };
  renderTimerHome();
}
function renderTimerHome() {
  const t = homeTimer || { status: "idle" };
  const active = t.status === "running" || t.status === "paused";
  const left = t.status === "running" ? t.endsAt - Date.now() : t.status === "paused" ? t.remainingMs : 0;
  const label = active
    ? (t.mode === "pomodoro" ? (t.phase === "work" ? "Pomodoro · Fokus" : "Pomodoro · Pause") : (t.label || (t.mode === "focus" ? "Fokus" : "Timer")))
    : "Bereit";
  $("#rail-timer-label").textContent = active ? fmtT(left) : "Timer";
  document.querySelector('.rail-btn[data-panel="timer"]').classList.toggle("running", active);
  if (panelOpen !== "timer") return;
  $("#t-time").textContent = active ? fmtT(left) : "--:--";
  $("#t-phase").textContent = t.status === "paused" ? `${label} · pausiert` : label;
  $("#t-start").hidden = active;
  $("#t-run").hidden = !active;
  $("#t-go").textContent = t.status === "running" ? "Pause" : "Weiter";
}
document.querySelectorAll("#t-start [data-start]").forEach((b) => b.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "bc-timer", action: "start", mode: b.dataset.start, minutes: Number(b.dataset.min) || 25, label: "" }).catch(() => {});
}));
$("#t-go").addEventListener("click", () => chrome.runtime.sendMessage({ type: "bc-timer", action: homeTimer?.status === "running" ? "pause" : "resume" }).catch(() => {}));
$("#t-stop").addEventListener("click", () => chrome.runtime.sendMessage({ type: "bc-timer", action: "stop" }).catch(() => {}));
setInterval(() => {
  if (homeTimer?.status !== "running") return;
  if (homeTimer.endsAt <= Date.now()) chrome.runtime.sendMessage({ type: "bc-timer", action: "finish" }).catch(() => {});
  renderTimerHome();
}, 500);

// Änderungen aus Seitenleiste/Hintergrund live übernehmen
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.timer) { homeTimer = changes.timer.newValue; renderTimerHome(); }
  if (changes.settingsCache && changes.settingsCache.newValue) {
    settings = mergeSettings(changes.settingsCache.newValue);
    renderAll();
  }
});

// ================= Einstellungen der Startseite =================
function openHomeSettings() {
  renderHomeSettings();
  $("#hs").hidden = false;
  $("#hs-name").focus();
}
function closeHomeSettings() { $("#hs").hidden = true; }
$("#home-settings-open").addEventListener("click", openHomeSettings);
$("#hs-close").addEventListener("click", closeHomeSettings);
$("#hs").addEventListener("click", (e) => { if (e.target.id === "hs") closeHomeSettings(); });

function renderHomeSettings() {
  const h = H();
  if (document.activeElement !== $("#hs-name")) $("#hs-name").value = h.name || "";
  document.querySelectorAll("#hs-bg button").forEach((b) => b.classList.toggle("on", b.dataset.bg === h.background));
  $("#hs-upload-row").hidden = h.background !== "custom";
  if (document.activeElement !== $("#hs-city")) $("#hs-city").value = h.city?.name || "";
  $("#hs-quote").checked = !!h.showQuote;
  renderListEditor("#hs-apps", "apps");
  renderListEditor("#hs-favs", "favorites");
}
function renderListEditor(sel, key) {
  const list = H()[key] || [];
  $(sel).replaceChildren(...list.map((item, i) => {
    const li = el("li", "hs-item");
    const img = el("img");
    img.src = favicon64(item.url);
    img.alt = "";
    li.append(img, el("span", "name", item.name), el("span", "muted host", hostOf(item.url)));
    const move = (d) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      saveSettings(); renderAll(); renderHomeSettings();
    };
    const up = el("button", "mini", "↑"); up.title = "Nach vorne"; up.disabled = i === 0; up.addEventListener("click", () => move(-1));
    const down = el("button", "mini", "↓"); down.title = "Nach hinten"; down.disabled = i === list.length - 1; down.addEventListener("click", () => move(1));
    const del = iconBtn("trash", "Entfernen", () => {
      const [removed] = list.splice(i, 1);
      saveSettings(); renderAll(); renderHomeSettings();
      toast(`„${removed.name}“ entfernt`, { undo: () => { list.splice(i, 0, removed); saveSettings(); renderAll(); renderHomeSettings(); } });
    }, "mini");
    li.append(up, down, del);
    return li;
  }));
}
document.querySelectorAll(".hs-add").forEach((form) => form.addEventListener("submit", (e) => {
  e.preventDefault();
  const key = form.dataset.list;
  let url = form.url.value.trim();
  if (!url) return form.url.focus();
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  if (!isWebUrl(url)) return toast("Bitte eine Webadresse eingeben", { error: true });
  const name = form.name.value.trim() || hostOf(url);
  (H()[key] = H()[key] || []).push({ name, url });
  form.reset();
  saveSettings(); renderAll(); renderHomeSettings();
}));
$("#hs-name").addEventListener("input", (e) => { H().name = e.target.value.trim(); saveSettings(); tick(); });
document.querySelectorAll("#hs-bg button").forEach((b) => b.addEventListener("click", async () => {
  H().background = b.dataset.bg;
  saveSettings();
  renderHomeSettings();
  if (b.dataset.bg === "custom") {
    const { homeBgCustom } = await chrome.storage.local.get("homeBgCustom");
    if (!homeBgCustom) return $("#hs-file").click();
  }
  applyBackground();
}));
$("#hs-file").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) useCustomImage(f).catch(() => toast("Bild konnte nicht geladen werden", { error: true })); });
async function saveCity() {
  const name = $("#hs-city").value.trim();
  if (!name) { H().city = null; saveSettings(); loadWeather(); return; }
  try {
    const city = await geocode(name);
    if (!city) return toast("Ort nicht gefunden", { error: true });
    H().city = city;
    $("#hs-city").value = city.name;
    saveSettings();
    await chrome.storage.local.remove("homeWeather");
    loadWeather();
    toast(`Wetter für ${city.name}`);
  } catch { toast("Ort konnte nicht gesucht werden", { error: true }); }
}
$("#hs-city-save").addEventListener("click", (e) => { e.preventDefault(); saveCity(); });
$("#hs-city").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveCity(); } });
$("#hs-quote").addEventListener("change", (e) => { H().showQuote = e.target.checked; saveSettings(); renderQuote(); });
$("#weather").addEventListener("click", openHomeSettings);

// ================= Start =================
function renderAll() {
  tick();
  renderApps();
  renderFavs();
  renderQuote();
}

(async () => {
  await loadLocalSettings();
  renderAll();
  startClock();
  applyBackground();
  loadFocus();
  loadWeather();
  loadTimerHome();
  const { data } = await sb.auth.getSession();
  currentUser = data.session?.user || null;
  if (currentUser) {
    await loadSettings();
    renderAll();
    applyBackground();
    loadWeather();
    loadInboxHome();
    loadTodosHome();
  }
})();

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  tick();
  loadFocus();
  if (currentUser) { loadInboxHome(); loadTodosHome(); }
});
