"use strict";
// ===== Werkzeuge im Dock: Kalender, Google Kalender, Shortcuts, Übersetzer =====
// ===== Kalender ==========================================================
const today = new Date();
let calView = { y: today.getFullYear(), m: today.getMonth() };
let calSelected = null;

const sameDay = (a, b) =>
  a && b && a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// ISO-8601-Kalenderwoche (Woche beginnt Montag, KW 1 enthält den 4. Januar)
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
}

$("#cal-weekdays").replaceChildren(
  el("div", "kw-head", "KW"),
  ...["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => el("div", null, d)),
);

function renderCalendar() {
  const { y, m } = calView;
  $("#cal-title").textContent = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" })
    .format(new Date(y, m, 1));
  $("#cal-connect").hidden = calUrls.length > 0;
  const nowMonth = new Date();
  $("#cal-today").hidden = y === nowMonth.getFullYear() && m === nowMonth.getMonth();

  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const first = new Date(y, m, 1 - offset);
  const occ = occurrencesBetween(first, new Date(y, m, 43 - offset));
  const now = new Date();
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(y, m, 1 - offset + i);
    if (i % 7 === 0) {
      const kw = el("div", "kw" + (i === 35 ? " last" : ""), String(isoWeek(date)));
      kw.title = `Kalenderwoche ${isoWeek(date)}`;
      cells.push(kw);
    }
    const btn = el("button", "day");
    if (date.getMonth() !== m) btn.classList.add("out");
    if (sameDay(date, now)) btn.classList.add("today");
    if (sameDay(date, calSelected)) btn.classList.add("selected");
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    const count = occ.filter((o) => o.start < next && o.end > date).length;
    if (count) btn.classList.add("has-events");
    btn.setAttribute("aria-label", date.toLocaleDateString("de-DE", { dateStyle: "full" }) +
      (count ? `, ${count} Termin${count > 1 ? "e" : ""}` : ""));
    btn.append(el("span", null, String(date.getDate())));
    btn.addEventListener("click", () => openDay(date));
    cells.push(btn);
  }
  $("#cal-days").replaceChildren(...cells);
}

// ===== Google Kalender (über die private iCal-Adresse) ====================
// Liest die Termine aus der "Privatadresse im iCal-Format". Neue Termine
// werden direkt in Google Kalender angelegt (öffnet sich in einem Tab).
// Das Google-Konto steckt in der iCal-Adresse (…/calendar/ical/<konto>/private-…).
// Daraus wird abgeleitet, mit welchem Konto Google Kalender geöffnet wird.
function googleAccountFromUrls() {
  for (const u of calUrls) {
    const m = u.match(/calendar\.google\.com\/calendar\/ical\/([^/]+)\//i);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (id.includes("@") && !id.endsWith("calendar.google.com")) return id;
    }
  }
  return "";
}
function gcalParam(prefix) {
  const account = googleAccountFromUrls();
  return account ? `${prefix}authuser=${encodeURIComponent(account)}` : "";
}
let calUrls = [];
let calEvents = [];
let calLastFetch = 0;
let calError = "";
const occCache = new Map();
const icalReady = new Promise((resolve) => {
  if (window.ICAL) resolve();
  else window.addEventListener("ical-ready", resolve, { once: true });
});

async function parseCalendars(texts) {
  await icalReady;
  const events = [];
  for (const text of texts) {
    const comp = new ICAL.Component(ICAL.parse(text));
    for (const tz of comp.getAllSubcomponents("vtimezone")) {
      try { ICAL.TimezoneService.register(tz); } catch { /* schon bekannt */ }
    }
    const all = comp.getAllSubcomponents("vevent").map((v) => new ICAL.Event(v));
    const masters = new Map();
    for (const ev of all) if (!ev.isRecurrenceException()) masters.set(ev.uid, ev);
    for (const ev of all) {
      if (!ev.isRecurrenceException()) continue;
      const master = masters.get(ev.uid);
      if (master) master.relateException(ev); else events.push(ev);
    }
    events.push(...masters.values());
  }
  calEvents = events;
  occCache.clear();
}

function pushOccurrence(out, item, sd, ed, from, to) {
  if (!sd) return;
  const status = item.component.getFirstPropertyValue("status");
  if (status && String(status).toUpperCase() === "CANCELLED") return;
  const allDay = sd.isDate;
  const start = sd.toJSDate();
  let end = ed ? ed.toJSDate() : new Date(start.getTime() + (allDay ? 86400000 : 0));
  if (end <= start) end = new Date(start.getTime() + (allDay ? 86400000 : 1));
  if (end <= from || start >= to) return;
  out.push({ start, end, allDay, title: item.summary || "(Ohne Titel)", location: item.location || "" });
}

function occurrencesBetween(from, to) {
  const key = `${from.getTime()}-${to.getTime()}`;
  if (occCache.has(key)) return occCache.get(key);
  const out = [];
  for (const ev of calEvents) {
    try {
      if (ev.isRecurring()) {
        const it = ev.iterator();
        let next, guard = 0;
        while ((next = it.next()) && guard++ < 6000) {
          if (next.toJSDate() >= to) break;
          const d = ev.getOccurrenceDetails(next);
          pushOccurrence(out, d.item, d.startDate, d.endDate, from, to);
        }
      } else {
        pushOccurrence(out, ev, ev.startDate, ev.endDate, from, to);
      }
    } catch (e) { console.warn("Termin übersprungen", e); }
  }
  out.sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
  occCache.set(key, out);
  return out;
}

async function fetchCalendars({ force = false, maxAge = 10 * 60 * 1000 } = {}) {
  if (!calUrls.length) return;
  if (!force && Date.now() - calLastFetch < maxAge) return;
  calLastFetch = Date.now();
  try {
    const texts = await Promise.all(calUrls.map(async (u) => {
      const res = await fetch(u, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    }));
    await parseCalendars(texts);
    calError = "";
    chrome.storage.local.set({ icsCache: texts }).catch(() => {});
  } catch (e) {
    console.error(e);
    calError = "Kalender konnte nicht geladen werden – Adresse oder Internet prüfen.";
  }
  renderCalendar();
  if (!$("#day-view").hidden) renderDay();
}

// ---- Tagesansicht ----
let dayShown = null;

function openDay(date) {
  calSelected = date;
  dayShown = date;
  if (date.getMonth() !== calView.m || date.getFullYear() !== calView.y) {
    calView = { y: date.getFullYear(), m: date.getMonth() };
  }
  renderCalendar();
  $("#day-view").hidden = false;
  renderDay();
  fetchCalendars({ maxAge: 2 * 60 * 1000 });
}

const hm = (d) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

function renderDay() {
  const d = dayShown;
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  $("#day-title").textContent = d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long" });

  const list = $("#day-events");
  if (!calUrls.length) {
    const li = el("li", "muted day-empty", "Noch kein Kalender verbunden. ");
    const b = el("button", "text-btn", "Jetzt verbinden");
    b.addEventListener("click", openCalSettings);
    li.append(b);
    list.replaceChildren(li);
    return;
  }
  const occ = occurrencesBetween(d, next);
  const items = occ.map((o) => {
    const li = el("li", "ev");
    let time;
    if (o.allDay || (o.start <= d && o.end >= next)) time = "Ganztägig";
    else time = `${o.start < d ? "00:00" : hm(o.start)}–${o.end > next ? "24:00" : hm(o.end)}`;
    const title = el("span", "ev-title", o.title);
    if (o.location) title.append(el("span", "ev-loc", o.location));
    li.append(el("span", "ev-time", time), title);
    return li;
  });
  if (!items.length) items.push(el("li", "muted day-empty", calError || "Keine Termine."));
  else if (calError) items.push(el("li", "muted day-empty", calError));
  list.replaceChildren(...items);
}

function shiftDay(delta) {
  openDay(new Date(dayShown.getFullYear(), dayShown.getMonth(), dayShown.getDate() + delta));
}
$("#day-back").addEventListener("click", () => { $("#day-view").hidden = true; });
$("#day-prev").addEventListener("click", () => shiftDay(-1));
$("#day-next").addEventListener("click", () => shiftDay(1));
$("#day-new").addEventListener("click", () => {
  const d = dayShown;
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  chrome.tabs.create({
    url: `https://calendar.google.com/calendar/render?action=TEMPLATE&dates=${ymd(d)}/${ymd(next)}${gcalParam("&")}`,
  });
});
$("#day-open").addEventListener("click", () => {
  const d = dayShown;
  chrome.tabs.create({
    url: `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}${gcalParam("?")}`,
  });
});

// ---- Verbinden / Einstellungen ----
function openCalSettings() {
  $("#cal-urls").value = calUrls.join("\n");
  $("#cal-status").textContent = calUrls.length
    ? `Verbunden (${calUrls.length} Kalender).` : "Noch nicht verbunden.";
  $("#cal-settings").hidden = false;
}
$("#cal-connect").addEventListener("click", openCalSettings);
$("#day-settings").addEventListener("click", openCalSettings);
$("#cal-settings-close").addEventListener("click", () => { $("#cal-settings").hidden = true; });
$("#cal-open-settings").addEventListener("click", () => {
  chrome.tabs.create({ url: `https://calendar.google.com/calendar/r/settings${gcalParam("?")}` });
});

$("#cal-save").addEventListener("click", async () => {
  const st = $("#cal-status");
  const urls = $("#cal-urls").value.split(/\s+/).map((u) => u.trim()).filter(Boolean)
    .map((u) => u.replace(/^webcal:\/\//i, "https://"));
  if (!urls.length) { st.textContent = "Bitte mindestens eine Adresse einfügen."; return; }
  if (urls.some((u) => !/^https:\/\//i.test(u))) { st.textContent = "Adressen müssen mit https:// beginnen."; return; }

  // Andere Kalender als Google brauchen eine Freigabe für ihre Website.
  const origins = [...new Set(urls.map((u) => new URL(u).origin + "/*"))]
    .filter((o) => o !== "https://calendar.google.com/*");
  if (origins.length) {
    const ok = await chrome.permissions.request({ origins }).catch(() => false);
    if (!ok) { st.textContent = "Zugriff auf die Kalender-Adresse wurde nicht erlaubt."; return; }
  }

  st.textContent = "Lade Termine …";
  calUrls = urls;
  await chrome.storage.local.set({ calUrls });
  await fetchCalendars({ force: true });
  st.textContent = calError || `Verbunden: ${calEvents.length} Termine bzw. Serien geladen.`;
});

$("#cal-disconnect").addEventListener("click", async () => {
  calUrls = [];
  calEvents = [];
  occCache.clear();
  $("#cal-urls").value = "";
  await chrome.storage.local.remove(["calUrls", "icsCache"]);
  $("#cal-status").textContent = "Getrennt.";
  renderCalendar();
});

setInterval(() => fetchCalendars(), 10 * 60 * 1000);

function shiftMonth(delta) {
  const d = new Date(calView.y, calView.m + delta, 1);
  calView = { y: d.getFullYear(), m: d.getMonth() };
  renderCalendar();
}
$("#cal-prev").addEventListener("click", () => shiftMonth(-1));
$("#cal-next").addEventListener("click", () => shiftMonth(1));
$("#cal-today").addEventListener("click", () => {
  const n = new Date();
  calView = { y: n.getFullYear(), m: n.getMonth() };
  calSelected = null;
  renderCalendar();
  fetchCalendars({ maxAge: 60 * 1000 });
});

// ===== Shortcuts =========================================================
const KEY_LABELS = { Plus: "+", Minus: "−" };
let scPage = 0;

function renderShortcuts() {
  const page = SHORTCUTS[scPage];
  $("#sc-title").textContent = page.title;
  $("#sc-page").textContent = `${scPage + 1} / ${SHORTCUTS.length}`;
  $("#sc-list").replaceChildren(...page.rows.map(([action, combos]) => {
    const li = el("li", "sc-row");
    li.title = `${action}: ${combos.join(" oder ")}`;
    const keys = el("span", "sc-keys");
    combos.forEach((combo, i) => {
      if (i) keys.append(el("span", "sc-or", "/"));
      const c = el("span", "sc-combo");
      combo.split("+").forEach((k) => c.append(el("kbd", null, KEY_LABELS[k] || k)));
      keys.append(c);
    });
    li.append(el("span", "sc-action", action), keys);
    return li;
  }));
}
$("#sc-prev").addEventListener("click", () => {
  scPage = (scPage - 1 + SHORTCUTS.length) % SHORTCUTS.length;
  renderShortcuts();
});
$("#sc-next").addEventListener("click", () => {
  scPage = (scPage + 1) % SHORTCUTS.length;
  renderShortcuts();
});


// ===== Übersetzer ========================================================
// Mit DeepL-Schlüssel: DeepL. Ohne: Chromes eingebauter Übersetzer (ab 138).
const LANGS = [
  ["de", "Deutsch"], ["en", "Englisch"], ["es", "Spanisch"], ["fr", "Französisch"],
  ["it", "Italienisch"], ["nl", "Niederländisch"], ["pl", "Polnisch"], ["pt", "Portugiesisch"],
  ["tr", "Türkisch"], ["ru", "Russisch"], ["uk", "Ukrainisch"], ["cs", "Tschechisch"],
  ["sv", "Schwedisch"], ["da", "Dänisch"], ["el", "Griechisch"], ["ar", "Arabisch"],
  ["zh", "Chinesisch"], ["ja", "Japanisch"], ["ko", "Koreanisch"],
];
const langName = (code) => (LANGS.find(([c]) => c === code) || [code, (code || "").toUpperCase()])[1];

const trSrc = $("#tr-src"), trTgt = $("#tr-tgt"), trIn = $("#tr-in"), trOut = $("#tr-out");
const trStatus = $("#tr-status"), trGoogle = $("#tr-google"), trEngineBtn = $("#tr-engine");

function fillSelect(sel, withAuto) {
  const opts = withAuto ? [["auto", "Erkennen"], ...LANGS] : LANGS;
  sel.replaceChildren(...opts.map(([v, label]) => {
    const o = el("option", null, label);
    o.value = v;
    return o;
  }));
}
fillSelect(trSrc, true);
fillSelect(trTgt, false);
trSrc.value = "auto";
trTgt.value = "de";

let deeplKey = "";
const chromeVersion = Number((navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || 0);
const hasChromeTranslator = "Translator" in self;
const translators = new Map();
let detector = null;
let lastDetected = null;
let trRun = 0;

function setStatus(text) { trStatus.textContent = text; trStatus.title = text; }
// Mit DeepL-Schlüssel zeigt der Knopf das DeepL-Logo, falls du es als icons/deepl.svg
// in den Erweiterungsordner legst – sonst den Namen.
function updateEngineLabel() {
  trEngineBtn.replaceChildren();
  trEngineBtn.classList.toggle("is-deepl", !!deeplKey);
  if (!deeplKey) { trEngineBtn.textContent = "Chrome"; return; }
  const img = el("img", "engine-logo");
  img.alt = "DeepL";
  img.src = "icons/deepl.svg";
  img.addEventListener("error", () => { trEngineBtn.textContent = "DeepL"; }, { once: true });
  trEngineBtn.append(img);
}

// Wenn Quelle = Ziel (z. B. deutscher Text, Ziel Deutsch): automatisch Englisch.
const altTarget = (src, tgt) => (src === tgt ? (tgt === "de" ? "en" : "de") : tgt);

// ---- DeepL ----
function deeplHost(key) {
  return key.trim().endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
}
const DEEPL_TARGET = { en: "EN-US", pt: "PT-PT", zh: "ZH-HANS" };

async function deeplRequest(text, src, tgt) {
  const body = { text: [text], target_lang: DEEPL_TARGET[tgt] || tgt.toUpperCase() };
  if (src) body.source_lang = src.toUpperCase();
  const res = await fetch(`${deeplHost(deeplKey)}/v2/translate`, {
    method: "POST",
    headers: { "Authorization": `DeepL-Auth-Key ${deeplKey.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = { 403: "DeepL-Schlüssel ungültig", 456: "DeepL-Kontingent für diesen Monat aufgebraucht",
      429: "Zu viele Anfragen – kurz warten" }[res.status] || `DeepL-Fehler ${res.status}`;
    throw new Error(msg);
  }
  const data = await res.json();
  const t = data.translations[0];
  return { text: t.text, detected: (t.detected_source_language || "").toLowerCase().split("-")[0] };
}

async function translateDeepL(text, run) {
  const src = trSrc.value === "auto" ? null : trSrc.value;
  let tgt = altTarget(src, trTgt.value);
  setStatus("Übersetze mit DeepL …");
  let r = await deeplRequest(text, src, tgt);
  if (!src && r.detected === tgt) {
    tgt = altTarget(r.detected, tgt);
    r = await deeplRequest(text, r.detected, tgt);
  }
  if (run !== trRun) return;
  lastDetected = src || r.detected;
  trOut.textContent = r.text;
  setStatus(`DeepL · ${langName(lastDetected)} → ${langName(tgt)}`);
}

// ---- Chrome (lokal) ----
function progressMonitor(label) {
  return (m) => m.addEventListener("downloadprogress", (e) => {
    setStatus(`${label} wird geladen … ${Math.round(e.loaded * 100)} %`);
  });
}

async function detectLanguage(text, gesture) {
  if (!("LanguageDetector" in self)) return null;
  if (!detector) {
    const avail = await LanguageDetector.availability();
    if (avail === "unavailable") return null;
    if (avail !== "available" && !gesture) throw new Error("needs-gesture");
    detector = await LanguageDetector.create({ monitor: progressMonitor("Spracherkennung") });
  }
  const [best] = await detector.detect(text);
  if (!best || best.detectedLanguage === "und") return null;
  return best.detectedLanguage.split("-")[0];
}

async function translateChrome(text, gesture, run) {
  if (!hasChromeTranslator) {
    setStatus(`Chrome-Übersetzer fehlt (Chrome ${chromeVersion || "?"}, nötig: 138+) – DeepL einrichten`);
    trGoogle.hidden = false;
    return;
  }
  let src = trSrc.value;
  if (src === "auto") {
    src = await detectLanguage(text, gesture);
    if (run !== trRun) return;
    lastDetected = src;
    if (!src) { setStatus("Sprache nicht erkannt – bitte links auswählen"); return; }
  }
  const tgt = altTarget(src, trTgt.value);
  const key = `${src}>${tgt}`;
  let tr = translators.get(key);
  if (!tr) {
    const opts = { sourceLanguage: src, targetLanguage: tgt };
    const avail = await Translator.availability(opts);
    if (run !== trRun) return;
    if (avail === "unavailable") {
      setStatus(`${langName(src)} → ${langName(tgt)} nicht verfügbar – DeepL einrichten`);
      trGoogle.hidden = false;
      return;
    }
    if (avail !== "available" && !gesture) {
      setStatus("Sprachpaket fehlt – einmal auf „Übersetzen“ klicken");
      return;
    }
    tr = await Translator.create({ ...opts, monitor: progressMonitor("Sprachpaket") });
    translators.set(key, tr);
  }
  setStatus("Übersetze …");
  const result = await tr.translate(text);
  if (run !== trRun) return;
  trOut.textContent = result;
  setStatus(`Chrome · ${langName(src)} → ${langName(tgt)}`);
}

async function translate(gesture) {
  const run = ++trRun;
  const text = trIn.value.trim();
  trGoogle.hidden = true;
  if (!text) { trOut.textContent = ""; setStatus(""); return; }
  try {
    if (deeplKey) await translateDeepL(text, run);
    else await translateChrome(text, gesture, run);
  } catch (e) {
    if (run !== trRun) return;
    console.error(e);
    if (e.message === "needs-gesture") setStatus("Spracherkennung fehlt – einmal auf „Übersetzen“ klicken");
    else if (e.name === "NotAllowedError") setStatus("Download braucht einen Klick – nochmal auf „Übersetzen“");
    else if (e.name === "TypeError" && deeplKey) setStatus("DeepL nicht erreichbar – Internetverbindung prüfen");
    else setStatus(e.message || `Fehler: ${e.name}`);
    trGoogle.hidden = false;
  }
}

let trTimer = null;
trIn.addEventListener("input", () => {
  clearTimeout(trTimer);
  trTimer = setTimeout(() => translate(false), deeplKey ? 700 : 450);
});
trIn.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); translate(true); }
});
$("#tr-go").addEventListener("click", () => translate(true));

function saveLangs() {
  chrome.storage.local.set({ trLangs: { src: trSrc.value, tgt: trTgt.value } });
}
trSrc.addEventListener("change", () => { saveLangs(); translate(false); });
trTgt.addEventListener("change", () => { saveLangs(); translate(false); });

$("#tr-swap").addEventListener("click", () => {
  const src = trSrc.value === "auto" ? lastDetected : trSrc.value;
  if (!src) return;
  const oldTgt = trTgt.value;
  trTgt.value = src;
  trSrc.value = oldTgt;
  if (trOut.textContent) trIn.value = trOut.textContent;
  saveLangs();
  translate(true);
});

$("#tr-copy").addEventListener("click", async () => {
  if (!trOut.textContent) return;
  try { await navigator.clipboard.writeText(trOut.textContent); toast("Übersetzung kopiert"); }
  catch { toast("Kopieren fehlgeschlagen", { error: true }); }
});

trGoogle.addEventListener("click", () => {
  const sl = trSrc.value === "auto" ? "auto" : trSrc.value;
  const url = `https://translate.google.com/?sl=${sl}&tl=${trTgt.value}` +
    `&text=${encodeURIComponent(trIn.value)}&op=translate`;
  chrome.tabs.create({ url });
});

// ---- Einstellungen (DeepL-Schlüssel) ----
const trSettings = $("#tr-settings");
trEngineBtn.addEventListener("click", () => {
  $("#tr-key").value = deeplKey;
  $("#tr-key-status").textContent = deeplKey
    ? "Aktiv: DeepL." : "Aktiv: Chrome-Übersetzer (lokal).";
  trSettings.hidden = false;
  $("#tr-key").focus();
});
$("#tr-settings-close").addEventListener("click", () => { trSettings.hidden = true; });

$("#tr-key-save").addEventListener("click", async () => {
  const key = $("#tr-key").value.trim();
  const st = $("#tr-key-status");
  if (!key) { st.textContent = "Bitte zuerst einen Schlüssel einfügen."; return; }
  st.textContent = "Teste Schlüssel …";
  try {
    const res = await fetch(`${deeplHost(key)}/v2/usage`, {
      headers: { "Authorization": `DeepL-Auth-Key ${key}` },
    });
    if (res.status === 403) { st.textContent = "Schlüssel ungültig."; return; }
    if (!res.ok) { st.textContent = `DeepL antwortet mit Fehler ${res.status}.`; return; }
    const u = await res.json();
    deeplKey = key;
    await chrome.storage.local.set({ deeplKey });
    updateEngineLabel();
    const fmt = (n) => Number(n).toLocaleString("de-DE");
    st.textContent = `Gespeichert. Diesen Monat genutzt: ${fmt(u.character_count)} von ${fmt(u.character_limit)} Zeichen.`;
  } catch {
    st.textContent = "DeepL nicht erreichbar – Internetverbindung prüfen.";
  }
});

$("#tr-key-del").addEventListener("click", async () => {
  deeplKey = "";
  $("#tr-key").value = "";
  await chrome.storage.local.remove("deeplKey");
  updateEngineLabel();
  $("#tr-key-status").textContent = "Entfernt. Aktiv: Chrome-Übersetzer (lokal).";
});

$("#tr-key-link").addEventListener("click", () => {
  chrome.tabs.create({ url: "https://www.deepl.com/pro-api" });
});

