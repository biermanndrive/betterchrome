"use strict";
// ===== Erinnerungen-Bereich (Glocke): Health jetzt, Termine später =========
// Die eigentlichen Erinnerungen verschickt bg-tools.js im Hintergrund – auch
// bei geschlossener Seitenleiste. Hier: Anzeige, „Nachgefüllt“, Einstellungen.

let waterToday = [];          // Einträge aus water_log von heute
let healthState = {};

// ---------- Tabs Health | Termine ----------
function setRemindTab(tab, save = true) {
  settings.remindTab = tab === "events" ? "events" : "health";
  document.querySelectorAll("#rm-tabs .tab").forEach((b) => b.classList.toggle("on", b.dataset.rtab === settings.remindTab));
  $("#rm-health").hidden = settings.remindTab !== "health";
  $("#rm-events").hidden = settings.remindTab !== "events";
  $("#hl-enabled").closest(".switch").hidden = settings.remindTab !== "health";
  if (save) saveSettings();
}
document.querySelectorAll("#rm-tabs .tab").forEach((b) => b.addEventListener("click", () => setRemindTab(b.dataset.rtab)));

// ---------- Laden ----------
function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

async function loadWater() {
  const res = await sb.from("water_log").select("*").gte("created_at", startOfToday().toISOString()).order("created_at");
  if (res.error) { console.error(res.error); return; }
  waterToday = res.data;
  renderHealth();
}

async function loadHealth() {
  const { healthState: hs } = await chrome.storage.local.get("healthState");
  healthState = hs || {};
  setRemindTab(settings.remindTab, false);
  renderHealth();
  if (currentUser) loadWater();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.healthState) { healthState = changes.healthState.newValue || {}; renderHealth(); }
  if (changes.waterPing && currentUser) loadWater();   // „Nachgefüllt“ direkt in der Mitteilung
});

// ---------- Anzeige ----------
const hmTime = (ms) => new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
function inHealthWindow(h, d = new Date()) {
  const [fh, fm] = h.from.split(":").map(Number), [th, tm] = h.to.split(":").map(Number);
  const mins = d.getHours() * 60 + d.getMinutes();
  return h.days.includes(d.getDay()) && mins >= fh * 60 + fm && mins < th * 60 + tm;
}
function inMinutes(at) {
  const m = Math.round((at - Date.now()) / 60000);
  return m <= 0 ? "gleich" : m < 60 ? `in ${m} Min.` : `um ${hmTime(at)}`;
}
const DAY_NAMES = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

function renderHealth() {
  const h = settings.health;
  const today = healthState.day === dayKeyLocal();
  const st = today ? healthState : {};
  const drunk = waterToday.reduce((n, w) => n + w.ml, 0);
  const pct = Math.min(100, Math.round((drunk / Math.max(1, h.goalMl)) * 100));
  $("#hl-water-text").textContent = `${(drunk / 1000).toLocaleString("de-DE", { maximumFractionDigits: 2 })} / ${(h.goalMl / 1000).toLocaleString("de-DE")} l`;
  $("#hl-water-bar").style.width = `${pct}%`;
  $("#hl-water-bar").classList.toggle("done", pct >= 100);
  $("#hl-refill").title = `${h.bottleMl} ml eintragen und Trink-Erinnerungen starten`;

  const on = h.enabled && inHealthWindow(h);
  const away = st.away;
  let water = "";
  if (!st.lastRefill) water = `${waterToday.length ? `${waterToday.length} Flasche(n) heute · ` : ""}„Nachgefüllt“ startet die Trink-Erinnerungen`;
  else if (on) water = `Nächster Schluck ${inMinutes((st.lastDrink || st.lastRefill) + h.drinkEvery * 60000)} · ${waterToday.length} × ${h.bottleMl} ml`;
  else water = `${waterToday.length} × ${h.bottleMl} ml heute`;
  $("#hl-water-next").textContent = water;

  let move = "";
  if (on && st.lastMove) {
    const parts = [`Aufstehen ${inMinutes(st.lastMove + h.moveEvery * 60000)}`, `Luft ${inMinutes(st.lastAir + h.airEvery * 60000)}`];
    if (h.desk) parts.push(`Stehen ${inMinutes(st.lastStand + h.standEvery * 60000)}`);
    move = parts.join(" · ");
  } else {
    move = `alle ${h.moveEvery} Min. aufstehen, alle ${h.airEvery} Min. frische Luft${h.desk ? `, alle ${h.standEvery} Min. stehen` : ""}`;
  }
  $("#hl-move-next").textContent = move;

  $("#hl-enabled").checked = h.enabled;
  $("#hl-blue-on").checked = h.blueOn;
  if (document.activeElement !== $("#hl-blue-time")) $("#hl-blue-time").value = h.blueTime;

  const days = h.days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_NAMES[d]).join(", ");
  $("#hl-status").textContent = !h.enabled ? "Health-Erinnerungen sind aus."
    : away ? "Pausiert – du warst eine Weile nicht am PC."
    : on ? `Aktiv bis ${h.to} Uhr (${days}).`
    : `Ruht – aktiv ${days}, ${h.from}–${h.to} Uhr.`;
  $("#rm-health").classList.toggle("off", !h.enabled);
}
setInterval(() => { if (!$("#pane-reminders").classList.contains("open")) return; renderHealth(); }, 30000);

// ---------- Bedienung ----------
$("#hl-refill").addEventListener("click", async () => {
  const ml = settings.health.bottleMl;
  const prev = { prev: healthState.day === dayKeyLocal() ? healthState.lastRefill ?? null : null, prevWarned: !!healthState.refillWarned };
  try {
    const row = dbCheck(await sb.from("water_log").insert({ ml }).select().single(), "Wasser eintragen");
    waterToday.push(row);
    await chrome.runtime.sendMessage({ type: "bc-health", action: "refilled" }).catch(() => {});
    renderHealth();
    toast(`${ml} ml eingetragen`, {
      undo: async () => {
        dbCheck(await sb.from("water_log").delete().eq("id", row.id), "Rückgängig");
        waterToday = waterToday.filter((w) => w.id !== row.id);
        await chrome.runtime.sendMessage({ type: "bc-health", action: "unrefill", ...prev }).catch(() => {});
        renderHealth();
      },
    });
  } catch { /* gemeldet */ }
});

$("#hl-moved").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "bc-health", action: "moved" }).catch(() => {});
  toast("Stark – Zähler für Bewegung neu gestartet");
});

$("#hl-enabled").addEventListener("change", (e) => { settings.health.enabled = e.target.checked; saveSettings(); renderHealth(); });
$("#hl-blue-on").addEventListener("change", (e) => { settings.health.blueOn = e.target.checked; saveSettings(); });
$("#hl-blue-time").addEventListener("change", (e) => {
  if (!e.target.value) return;
  settings.health.blueTime = e.target.value;
  saveSettings();
  toast(`Blaulicht-Erinnerung ab ${e.target.value} Uhr`);
});

// ---------- Einstellungen (Zahnrad): Gesundheit + Pomodoro ----------
function bindNumber(id, obj, key, after) {
  const input = $(id);
  input.value = obj[key];
  input.onchange = () => {
    const v = Number(input.value);
    const min = Number(input.min || 0), max = Number(input.max || 1e9);
    if (!Number.isFinite(v) || v < min || v > max) { input.value = obj[key]; return toast(`Bitte einen Wert zwischen ${min} und ${max}`, { error: true }); }
    obj[key] = v;
    saveSettings();
    if (after) after();
  };
}

function renderToolSettings() {
  const h = settings.health, t = settings.timer;
  const refresh = () => { renderHealth(); renderTimer(); };
  for (const [id, key] of [["#hs-from", "from"], ["#hs-to", "to"]]) {
    const input = $(id);
    input.value = h[key];
    input.onchange = () => {
      if (!input.value) { input.value = h[key]; return; }
      h[key] = input.value; saveSettings(); refresh();
    };
  }
  $("#hs-days").replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map((d) => {
    const b = el("button", "day-chip" + (h.days.includes(d) ? " on" : ""), DAY_NAMES[d]);
    b.addEventListener("click", () => {
      h.days = h.days.includes(d) ? h.days.filter((x) => x !== d) : [...h.days, d];
      b.classList.toggle("on", h.days.includes(d));
      saveSettings(); refresh();
    });
    return b;
  }));
  bindNumber("#hs-bottle", h, "bottleMl", refresh);
  bindNumber("#hs-goal", h, "goalMl", refresh);
  bindNumber("#hs-drink", h, "drinkEvery", refresh);
  bindNumber("#hs-move", h, "moveEvery", refresh);
  bindNumber("#hs-air", h, "airEvery", refresh);
  bindNumber("#hs-stand", h, "standEvery", refresh);
  const standVisible = () => { $("#hs-stand-label").hidden = !h.desk; $("#hs-stand-wrap").hidden = !h.desk; };
  $("#hs-desk-wrap").replaceChildren(makeSwitch(h.desk, "Höhenverstellbarer Schreibtisch", (v) => { h.desk = v; saveSettings(); standVisible(); refresh(); }));
  standVisible();

  bindNumber("#ts-work", t, "work", refresh);
  bindNumber("#ts-short", t, "short", refresh);
  bindNumber("#ts-long", t, "long", refresh);
  bindNumber("#ts-every", t, "longEvery", refresh);
  $("#ts-auto-wrap").replaceChildren(makeSwitch(t.autoNext, "Nächste Phase automatisch starten", (v) => { t.autoNext = v; saveSettings(); }));
}
