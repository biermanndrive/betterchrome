"use strict";
// ===== Startseite · Pop-up „Sitzung“ und „Bildschirmzeit“ ==================
// Sitzung: Auslastung von CPU und Arbeitsspeicher (des ganzen PCs – Chrome gibt den
// Verbrauch einzelner Tabs nicht heraus), Tabs, Akku, zuletzt geschlossen/besucht.
// Bildschirmzeit: misst bg-screentime.js im Hintergrund; hier nur die Anzeige.

let sessionTimer = null;
let cpuLast = null;

function toggleSessionPop(force) {
  const pop = $("#session-pop");
  const open = force ?? pop.hidden;
  pop.hidden = !open;
  $("#session-btn").setAttribute("aria-expanded", String(open));
  clearInterval(sessionTimer);
  if (open) {
    showSessionTab("session");
    sessionTimer = setInterval(updateMeters, 2000);
  }
}
$("#session-btn").addEventListener("click", (e) => { e.stopPropagation(); toggleSessionPop(); });
document.addEventListener("click", (e) => {
  const pop = $("#session-pop");
  if (!pop.hidden && !pop.contains(e.target) && e.target !== $("#session-btn")) toggleSessionPop(false);
});

document.querySelectorAll("#session-pop [data-stab]").forEach((b) => b.addEventListener("click", () => showSessionTab(b.dataset.stab)));
function showSessionTab(tab) {
  document.querySelectorAll("#session-pop [data-stab]").forEach((b) => b.classList.toggle("on", b.dataset.stab === tab));
  $("#stab-session").hidden = tab !== "session";
  $("#stab-screen").hidden = tab !== "screen";
  if (tab === "session") { updateMeters(); loadSessionLists(); }
  else loadScreenTime();
}

const gb = (bytes) => (bytes / 1024 ** 3).toLocaleString("de-DE", { maximumFractionDigits: 1 });

async function updateMeters() {
  try {
    const cpu = await chrome.system.cpu.getInfo();
    const sum = cpu.processors.reduce((a, p) => ({ busy: a.busy + p.usage.total - p.usage.idle, total: a.total + p.usage.total }), { busy: 0, total: 0 });
    if (cpuLast) {
      const pct = Math.max(0, Math.min(100, Math.round(((sum.busy - cpuLast.busy) / Math.max(1, sum.total - cpuLast.total)) * 100)));
      $("#m-cpu").textContent = `${pct} %`;
      $("#m-cpu-bar").style.width = `${pct}%`;
    }
    cpuLast = sum;
  } catch { $("#m-cpu").textContent = "nicht verfügbar"; }
  try {
    const mem = await chrome.system.memory.getInfo();
    const used = mem.capacity - mem.availableCapacity;
    $("#m-ram").textContent = `${gb(used)} / ${gb(mem.capacity)} GB`;
    $("#m-ram-bar").style.width = `${Math.round((used / mem.capacity) * 100)}%`;
  } catch { $("#m-ram").textContent = "nicht verfügbar"; }

  const tabs = await chrome.tabs.query({});
  const wins = await chrome.windows.getAll();
  const sleeping = tabs.filter((t) => t.discarded).length;
  const facts = [`${tabs.length} Tabs`, `${sleeping} schlafend`, `${wins.length} ${wins.length === 1 ? "Fenster" : "Fenster"}`];
  // Akku nur anzeigen, wenn wirklich einer da ist (Desktop-PCs melden „voll und lädt“)
  try {
    const bat = await navigator.getBattery?.();
    if (bat && !(bat.charging && bat.level === 1 && bat.chargingTime === 0)) {
      facts.push(`Akku ${Math.round(bat.level * 100)} %${bat.charging ? " (lädt)" : ""}`);
    }
  } catch { /* kein Akku */ }
  $("#m-facts").replaceChildren(...facts.map((f) => el("span", "fact", f)));
}

async function loadSessionLists() {
  try {
    const closed = await chrome.sessions.getRecentlyClosed({ maxResults: 6 });
    $("#s-closed").replaceChildren(...closed.map((s) => {
      const tab = s.tab || s.window?.tabs?.[0];
      const li = el("li", "row-item");
      const title = s.tab ? (tab?.title || tab?.url || "Tab") : `Fenster mit ${s.window?.tabs?.length || 0} Tabs`;
      if (tab?.url) { const img = el("img", "fav"); img.src = quickFavicon(tab.url); img.alt = ""; li.append(img); }
      li.append(el("span", "grow", title));
      const b = el("button", "pill small-pill", "Öffnen");
      b.addEventListener("click", () => chrome.sessions.restore(s.tab?.sessionId || s.window?.sessionId));
      li.append(b);
      return li;
    }));
    if (!closed.length) $("#s-closed").replaceChildren(el("li", "muted empty", "Nichts geschlossen."));
  } catch { $("#s-closed").replaceChildren(el("li", "muted empty", "Nicht verfügbar.")); }
  try {
    const hist = await chrome.history.search({ text: "", maxResults: 6, startTime: Date.now() - 24 * 3600 * 1000 });
    $("#s-history").replaceChildren(...hist.map((h) => {
      const li = el("li", "row-item");
      const img = el("img", "fav"); img.src = quickFavicon(h.url); img.alt = "";
      const a = el("a", "grow", h.title || hostOf(h.url)); a.href = h.url;
      li.append(img, a, el("span", "muted", new Date(h.lastVisitTime).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })));
      return li;
    }));
  } catch { $("#s-history").replaceChildren(el("li", "muted empty", "Nicht verfügbar.")); }
}

function fmtDur(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} Min.`;
  return `${Math.floor(m / 60)} Std. ${String(m % 60).padStart(2, "0")} Min.`;
}

async function loadScreenTime() {
  const { screenTime } = await chrome.storage.local.get("screenTime");
  const today = dayKeyHome();
  const domains = screenTime?.day === today ? screenTime.domains : {};
  const entries = Object.entries(domains).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((n, [, s]) => n + s, 0);
  $("#st-total").textContent = fmtDur(total);
  const max = entries[0]?.[1] || 1;
  $("#st-list").replaceChildren(...entries.slice(0, 8).map(([d, s]) => {
    const li = el("li", "st-row");
    const img = el("img", "fav"); img.src = quickFavicon(`https://${d}/`); img.alt = "";
    const bar = el("span", "st-bar"); const fill = el("i"); fill.style.width = `${Math.round((s / max) * 100)}%`; bar.append(fill);
    li.append(img, el("span", "st-dom", d), bar, el("span", "st-time", fmtDur(s)));
    return li;
  }));
  if (!entries.length) $("#st-list").replaceChildren(el("li", "muted empty", "Heute noch nichts gemessen."));

  // Letzte 7 Tage aus Supabase (heute lokal, weil aktueller)
  const week = $("#st-week");
  week.replaceChildren();
  if (!currentUser) return;
  const from = new Date(); from.setDate(from.getDate() - 6);
  const r = await sb.from("screen_time").select("day,seconds").gte("day", dayKeyHome(from));
  const perDay = {};
  for (const row of r.data || []) perDay[row.day] = (perDay[row.day] || 0) + row.seconds;
  perDay[today] = Math.max(perDay[today] || 0, total);
  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  const top = Math.max(1, ...days.map((d) => perDay[dayKeyHome(d)] || 0));
  week.replaceChildren(...days.map((d) => {
    const s = perDay[dayKeyHome(d)] || 0;
    const col = el("div", "st-col");
    const bar = el("span", "st-colbar"); bar.style.height = `${Math.max(3, Math.round((s / top) * 100))}%`;
    col.title = `${d.toLocaleDateString("de-DE", { weekday: "long" })}: ${fmtDur(s)}`;
    col.append(bar, el("span", "muted", d.toLocaleDateString("de-DE", { weekday: "short" }).slice(0, 2)));
    return col;
  }));
}
