// ===== Better Chrome · Hintergrund: Timer, Health-Erinnerungen, Taschenrechner =====
// Läuft im Service Worker, damit Erinnerungen auch bei geschlossener Seitenleiste kommen.
// Die Seitenleiste schickt nur Befehle (chrome.runtime.sendMessage) und zeigt den Zustand an.

const TIMER_DEFAULTS = { work: 25, short: 5, long: 15, longEvery: 4, autoNext: true };
const HEALTH_DEFAULTS = {
  enabled: true, from: "07:00", to: "19:00", days: [1, 2, 3, 4, 5],
  bottleMl: 750, goalMl: 2500, drinkEvery: 45,
  moveEvery: 60, airEvery: 120, desk: false, standEvery: 45,
  blueOn: true, blueTime: "20:00",
};

const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const atTime = (hm, d = new Date()) => {
  const [h, m] = String(hm || "0:0").split(":").map(Number);
  const x = new Date(d); x.setHours(h || 0, m || 0, 0, 0); return x.getTime();
};
const MIN = 60000;

async function loadToolSettings() {
  const { settingsCache } = await chrome.storage.local.get("settingsCache");
  return {
    notify: settingsCache?.notify || "windows",
    timer: { ...TIMER_DEFAULTS, ...(settingsCache?.timer || {}) },
    health: { ...HEALTH_DEFAULTS, ...(settingsCache?.health || {}) },
  };
}

// Mitteilung, optional mit Knöpfen (nur bei Windows-Mitteilungen möglich)
async function toolNotify(id, title, message, buttons) {
  const { notify } = await loadToolSettings();
  if (notify === "chrome" || !buttons) return showReminder(title, message, notify);
  chrome.notifications.create(`${id}-${Date.now()}`, {
    type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 1,
    buttons: buttons.map((t) => ({ title: t })),
  });
}

// ================= Timer =================
async function getTimer() {
  const { timer } = await chrome.storage.local.get("timer");
  const t = timer || { mode: "pomodoro", status: "idle", stats: {} };
  if (t.day !== dayKey()) { t.day = dayKey(); t.stats = { pomodoros: 0, focusMs: 0 }; }
  t.stats = { pomodoros: 0, focusMs: 0, ...(t.stats || {}) };
  return t;
}
const setTimer = (t) => chrome.storage.local.set({ timer: t });

function armTimer(t) {
  chrome.alarms.clear("bc-timer");
  if (t.status === "running") chrome.alarms.create("bc-timer", { when: Math.max(Date.now() + 1000, t.endsAt) });
}

function phaseMinutes(cfg, phase) {
  return phase === "work" ? cfg.work : phase === "long" ? cfg.long : cfg.short;
}

async function timerCommand(msg) {
  const { timer: cfg } = await loadToolSettings();
  const t = await getTimer();
  const now = Date.now();
  switch (msg.action) {
    case "start": {
      t.mode = msg.mode;
      t.label = (msg.label || "").trim();
      t.round = 0;
      t.phase = msg.mode === "pomodoro" ? "work" : null;
      const minutes = msg.mode === "pomodoro" ? cfg.work : Number(msg.minutes) || 0;
      t.totalMs = Math.max(1000, Math.round(minutes * MIN));
      t.endsAt = now + t.totalMs;
      t.startedAt = now;
      t.status = "running";
      t.done = null;
      break;
    }
    case "pause":
      if (t.status !== "running") return t;
      t.remainingMs = Math.max(0, t.endsAt - now);
      t.status = "paused";
      break;
    case "resume":
      if (t.status !== "paused") return t;
      t.endsAt = now + t.remainingMs;
      t.status = "running";
      break;
    case "stop":
      if (t.mode === "focus" && t.status !== "idle") {
        const left = t.status === "paused" ? t.remainingMs : Math.max(0, t.endsAt - now);
        t.stats.focusMs += Math.max(0, t.totalMs - left);
      }
      t.status = "idle";
      t.phase = null;
      t.done = null;
      break;
    case "skip":
      if (t.mode !== "pomodoro" || t.status === "idle") return t;
      await finishTimer(t, { silent: true });
      return getTimer();
    case "finish":   // die Seitenleiste meldet: Zeit ist um (kurze Timer < 30 s)
      if (t.status === "running" && t.endsAt <= now + 800) await finishTimer(t);
      return getTimer();
    case "clear-done":
      t.done = null;
      break;
  }
  await setTimer(t);
  armTimer(t);
  return t;
}

async function finishTimer(t, { silent = false } = {}) {
  const { timer: cfg } = await loadToolSettings();
  const now = Date.now();
  if (t.mode === "timer") {
    t.status = "idle";
    t.done = { at: now, text: t.label || "Zeit ist um" };
    if (!silent) toolNotify("bc-timer", "⏱ Timer abgelaufen", t.label || "Deine Zeit ist um.");
  } else if (t.mode === "focus") {
    t.stats.focusMs += t.totalMs;
    t.status = "idle";
    t.done = { at: now, text: t.label ? `Fokus beendet: ${t.label}` : "Fokus-Session beendet" };
    if (!silent) toolNotify("bc-timer", "🎯 Fokus-Session vorbei",
      t.label ? `Ziel: ${t.label} – geschafft? Gönn dir eine kurze Pause.` : "Gut gemacht – gönn dir eine kurze Pause.");
  } else {
    // Pomodoro: Arbeit → (kurze/lange) Pause → Arbeit …
    let next;
    if (t.phase === "work") {
      t.round = (t.round || 0) + 1;
      t.stats.pomodoros += silent ? 0 : 1;
      next = t.round % cfg.longEvery === 0 ? "long" : "short";
    } else {
      next = "work";
    }
    const mins = phaseMinutes(cfg, next);
    if (!silent) {
      if (next === "work") toolNotify("bc-timer", "🍅 Pause vorbei", `Weiter geht's: ${mins} Minuten Fokus.`);
      else toolNotify("bc-timer", next === "long" ? "🍅 Lange Pause" : "🍅 Pause",
        `${t.round}. Runde geschafft. Jetzt ${mins} Minuten Pause – steh kurz auf.`);
    }
    t.phase = next;
    t.totalMs = mins * MIN;
    if (cfg.autoNext) { t.status = "running"; t.endsAt = now + t.totalMs; }
    else { t.status = "paused"; t.remainingMs = t.totalMs; }
  }
  await setTimer(t);
  armTimer(t);
}

// ================= Health-Erinnerungen =================
async function getHealthState() {
  const { healthState } = await chrome.storage.local.get("healthState");
  const s = healthState || {};
  if (s.day !== dayKey()) {
    // neuer Tag: Wasser-Zähler und Tagesmerker zurücksetzen
    Object.assign(s, { day: dayKey(), lastRefill: null, refillWarned: false, startAsked: false, blueDone: false });
  }
  return s;
}
const setHealthState = (s) => chrome.storage.local.set({ healthState: s });

function inWindow(h, now = new Date()) {
  const dow = now.getDay();
  if (!h.days.includes(dow)) return false;
  const t = now.getTime();
  return t >= atTime(h.from, now) && t < atTime(h.to, now);
}

// Wie lange reicht eine Flasche? Tagesziel gleichmäßig über das Zeitfenster verteilt.
function bottleMinutes(h) {
  const hours = Math.max(1, (atTime(h.to) - atTime(h.from)) / 3600000);
  const perHour = Math.max(100, h.goalMl / hours);
  return Math.round((h.bottleMl / perHour) * 60);
}

async function healthTick() {
  const { health: h } = await loadToolSettings();
  const s = await getHealthState();
  const now = Date.now();
  const nowD = new Date(now);
  const idle = await chrome.idle.queryState(300).catch(() => "active");
  const changed = () => setHealthState(s);

  // Blaulicht: einmal am Tag ab Uhrzeit X, unabhängig vom Arbeits-Zeitfenster
  if (h.blueOn && !s.blueDone && now >= atTime(h.blueTime) && idle === "active") {
    s.blueDone = true;
    await changed();
    toolNotify("bc-blue", "🕶 Blaulichtfilter", "Zeit für die Blaulichtfilter-Brille – und den Nachtmodus von Windows.");
  }

  if (!h.enabled || !inWindow(h, nowD)) { s.out = true; return changed(); }
  if (idle !== "active") { s.away = true; return changed(); }

  // Gerade erst ins Zeitfenster gekommen oder vom Pausieren zurück: Zähler neu starten
  if (s.out || s.away || !s.lastMove) {
    s.lastMove = s.lastAir = s.lastStand = now;
    if (s.lastRefill) s.lastDrink = now;
    s.out = s.away = false;
    if (!s.lastRefill && !s.startAsked) {
      s.startAsked = true;
      await changed();
      return toolNotify("bc-refill", "💧 Wasser bereitstellen",
        `Flasche (${h.bottleMl} ml) auffüllen und „Nachgefüllt“ antippen – dann erinnere ich dich ans Trinken.`, ["Nachgefüllt"]);
    }
    return changed();
  }

  // Wasser
  if (s.lastRefill) {
    if (!s.refillWarned && now - s.lastRefill >= bottleMinutes(h) * MIN) {
      s.refillWarned = true;
      s.lastDrink = now;
      await changed();
      return toolNotify("bc-refill", "💧 Flasche leer?", "Zeit zum Nachfüllen.", ["Nachgefüllt", "Später"]);
    }
    if (now - (s.lastDrink || s.lastRefill) >= h.drinkEvery * MIN) {
      s.lastDrink = now;
      await changed();
      return toolNotify("bc-drink", "💧 Trinken", "Ein paar Schlucke Wasser.", ["Nachgefüllt", "In 15 Min."]);
    }
  }

  // Bewegung, frische Luft, Stehen – fällig gewordene in einer Mitteilung bündeln
  const due = [];
  if (now - s.lastMove >= h.moveEvery * MIN) { due.push("kurz aufstehen und bewegen"); s.lastMove = now; }
  if (now - s.lastAir >= h.airEvery * MIN) { due.push("frische Luft schnappen (Fenster auf oder kurz raus)"); s.lastAir = now; }
  if (h.desk && now - s.lastStand >= h.standEvery * MIN) { due.push("jetzt im Stehen arbeiten – Tisch hochfahren"); s.lastStand = now; }
  if (due.length) {
    await changed();
    const text = due.join(", ");
    return toolNotify("bc-move", "🚶 Bewegungspause", text.charAt(0).toUpperCase() + text.slice(1) + ".");
  }
}

async function healthCommand(msg) {
  const s = await getHealthState();
  const now = Date.now();
  if (msg.action === "refilled") {
    s.lastRefill = now; s.lastDrink = now; s.refillWarned = false;
  } else if (msg.action === "unrefill") {
    s.lastRefill = msg.prev ?? null; s.refillWarned = !!msg.prevWarned;
  } else if (msg.action === "moved") {
    s.lastMove = s.lastAir = s.lastStand = now;
  }
  await setHealthState(s);
  return s;
}

// Wasser direkt aus der Mitteilung eintragen (ohne offene Seitenleiste)
async function logWaterFromBackground() {
  const { health: h } = await loadToolSettings();
  try {
    const token = await getAccessToken();
    if (token) {
      await fetch(`${BC_CONFIG.url}/rest/v1/water_log`, {
        method: "POST",
        headers: { apikey: BC_CONFIG.key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ml: h.bottleMl }),
      });
    }
  } catch (e) { console.warn("Wasser speichern fehlgeschlagen", e); }
  await healthCommand({ action: "refilled" });
  chrome.storage.local.set({ waterPing: Date.now() });   // Seitenleiste lädt den Stand neu
}

chrome.notifications.onButtonClicked.addListener(async (id, idx) => {
  chrome.notifications.clear(id);
  if (id.startsWith("bc-drink") || id.startsWith("bc-refill")) {
    if (idx === 0) return logWaterFromBackground();
    // „Später“: in 15 Minuten nochmal erinnern
    const { health: h } = await loadToolSettings();
    const s = await getHealthState();
    if (id.startsWith("bc-drink")) {
      s.lastDrink = Date.now() - (h.drinkEvery - 15) * MIN;
    } else if (s.lastRefill) {
      s.refillWarned = false;
      s.lastRefill = Date.now() - (bottleMinutes(h) - 15) * MIN;
    }
    await setHealthState(s);
  }
});

// ================= Taschenrechner =================
async function openCalculator() {
  const { calcWin } = await chrome.storage.session.get("calcWin");
  if (calcWin) {
    try { await chrome.windows.update(calcWin, { focused: true, drawAttention: true }); return; } catch { /* geschlossen */ }
  }
  const last = await chrome.windows.getLastFocused().catch(() => null);
  const width = 300, height = 480;
  const opts = { url: "calc.html", type: "popup", width, height, focused: true };
  if (last && last.width) {
    opts.left = Math.max(0, Math.round(last.left + (last.width - width) / 2));
    opts.top = Math.max(0, Math.round(last.top + (last.height - height) / 2));
  }
  const w = await chrome.windows.create(opts);
  chrome.storage.session.set({ calcWin: w.id });
}
chrome.windows.onRemoved.addListener(async (id) => {
  const { calcWin } = await chrome.storage.session.get("calcWin");
  if (calcWin === id) chrome.storage.session.remove("calcWin");
});
chrome.commands.onCommand.addListener((cmd) => { if (cmd === "open-calculator") openCalculator(); });

// ================= Verdrahtung =================
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === "bc-timer") {
    const t = await getTimer();
    if (t.status === "running" && t.endsAt <= Date.now() + 1500) await finishTimer(t);
    else armTimer(t);
  }
  if (a.name === "bc-health") healthTick().catch((e) => console.warn("Health", e));
});

function ensureHealthAlarm() {
  chrome.alarms.get("bc-health").then((a) => {
    if (!a) chrome.alarms.create("bc-health", { periodInMinutes: 1, delayInMinutes: 1 });
  });
}
ensureHealthAlarm();
chrome.runtime.onInstalled.addListener(ensureHealthAlarm);
chrome.runtime.onStartup.addListener(ensureHealthAlarm);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "bc-timer") { timerCommand(msg).then(reply); return true; }
  if (msg?.type === "bc-health") { healthCommand(msg).then(reply); return true; }
  if (msg?.type === "bc-calc") { openCalculator().then(() => reply(true)); return true; }
});
