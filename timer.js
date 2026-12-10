"use strict";
// ===== Timer: Pomodoro, Fokus/Session, allgemeiner Timer ==================
// Die Zeit läuft im Hintergrund der Erweiterung (bg-tools.js). Hier wird nur
// angezeigt und gesteuert – so kommt die Mitteilung auch bei geschlossener Leiste.

let tmState = { mode: "pomodoro", status: "idle", stats: {} };
let tmView = "pomodoro";        // gewählter Modus, solange nichts läuft
let tmFocusMin = 50;
const TM_CIRC = 2 * Math.PI * 52;

const tmSend = (action, extra = {}) =>
  chrome.runtime.sendMessage({ type: "bc-timer", action, ...extra }).catch((e) => { console.error(e); return null; });

function fmtClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0"), ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
function fmtDuration(ms) {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} Min.`;
  return `${Math.floor(min / 60)} Std. ${String(min % 60).padStart(2, "0")} Min.`;
}
const remainingOf = (t) => (t.status === "running" ? t.endsAt - Date.now() : t.status === "paused" ? t.remainingMs : 0);

async function loadTimer() {
  const { timer } = await chrome.storage.local.get("timer");
  if (timer) tmState = timer;
  if (tmState.status !== "idle") tmView = tmState.mode;
  renderTimer();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.timer) {
    tmState = changes.timer.newValue || tmState;
    if (tmState.status !== "idle") tmView = tmState.mode;
    renderTimer();
  }
});

function setupMinutes() {
  if (tmView === "pomodoro") return settings.timer.work;
  if (tmView === "focus") return Math.max(1, Number($("#tm-focus-min").value) || tmFocusMin);
  const mm = Math.max(0, Number($("#tm-mm").value) || 0), ss = Math.max(0, Math.min(59, Number($("#tm-ss").value) || 0));
  return mm + ss / 60;
}

function renderTimer() {
  const t = tmState;
  const active = t.status !== "idle";
  const today = t.day === dayKeyLocal();
  const stats = today ? (t.stats || {}) : {};

  // Modus-Tabs (gesperrt, solange etwas läuft)
  document.querySelectorAll("#tm-modes .tab").forEach((b) => {
    b.classList.toggle("on", b.dataset.mode === tmView);
    b.disabled = active && b.dataset.mode !== t.mode;
    b.title = b.disabled ? "Erst den laufenden Timer stoppen" : "";
  });

  // Anzeige
  const left = active ? remainingOf(t) : setupMinutes() * 60000;
  const total = active ? t.totalMs : left;
  $("#tm-time").textContent = fmtClock(left);
  const frac = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
  const arc = $("#tm-arc");
  arc.style.strokeDasharray = `${TM_CIRC}`;
  arc.style.strokeDashoffset = `${TM_CIRC * (1 - (active ? frac : 1))}`;
  $(".tm-ring").classList.toggle("break", active && t.mode === "pomodoro" && t.phase !== "work");
  $(".tm-ring").classList.toggle("paused", t.status === "paused");

  let phase = "";
  if (active && t.mode === "pomodoro") {
    const every = settings.timer.longEvery;
    phase = t.phase === "work" ? `Fokus · Runde ${((t.round || 0) % every) + 1}/${every}` : t.phase === "long" ? "Lange Pause" : "Pause";
  } else if (active) phase = t.mode === "focus" ? "Fokus" : "Timer";
  if (t.status === "paused") phase = phase ? `${phase} · pausiert` : "pausiert";
  if (!active && t.done && Date.now() - t.done.at < 30 * 60000) phase = "✓ fertig";
  $("#tm-phase").textContent = phase;

  // Einstellbereich je Modus / Laufanzeige
  for (const m of ["pomodoro", "focus", "timer"]) $(`#tm-setup-${m}`).hidden = active || tmView !== m;
  $("#tm-running").hidden = !active;
  if (active) {
    const label = t.mode === "pomodoro"
      ? (t.phase === "work" ? "Konzentriert arbeiten" : "Aufstehen, trinken, durchatmen")
      : (t.label || (t.mode === "focus" ? "Fokus-Session" : "Timer"));
    $("#tm-run-label").textContent = label;
    $("#tm-run-end").textContent = t.status === "running"
      ? `endet um ${new Date(t.endsAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`
      : "angehalten";
  }
  if (!active && t.done && Date.now() - t.done.at < 30 * 60000) {
    $("#tm-pomo-info").textContent = t.done.text;
  } else {
    const c = settings.timer;
    $("#tm-pomo-info").textContent = `${c.work} Min. Fokus · ${c.short} Min. Pause · nach ${c.longEvery} Runden ${c.long} Min. Pause`;
  }
  const dots = $("#tm-pomo-dots");
  const done = stats.pomodoros || 0;
  dots.replaceChildren(...Array.from({ length: Math.max(settings.timer.longEvery, done) }, (_, i) => el("span", i < done ? "on" : "")));
  dots.title = `${done} Pomodoros heute`;

  // Knöpfe
  $("#tm-go").textContent = t.status === "running" ? "Pause" : t.status === "paused" ? "Weiter" : "Start";
  $("#tm-stop").hidden = !active;
  $("#tm-skip").hidden = !(active && t.mode === "pomodoro");
  $("#tm-skip").textContent = t.phase === "work" ? "Zur Pause" : "Pause beenden";

  // Tagesbilanz
  const parts = [];
  if (stats.pomodoros) parts.push(`${stats.pomodoros} 🍅`);
  if (stats.focusMs >= 60000) parts.push(`${fmtDuration(stats.focusMs)} Fokus`);
  $("#tm-stats").textContent = parts.length ? `Heute: ${parts.join(" · ")}` : "";

  // Fortschrittsring am Symbol unten
  const nav = navItem("timer");
  nav.classList.toggle("running", active);
  nav.classList.toggle("paused", t.status === "paused");
  nav.style.setProperty("--p", active ? String(1 - frac) : "0");
  nav.title = active ? `Timer – noch ${fmtClock(left)}` : "Timer";
}

function dayKeyLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Sekündlich auffrischen, solange etwas läuft; abgelaufene kurze Timer melden
setInterval(() => {
  if (tmState.status !== "running") return;
  if (tmState.endsAt <= Date.now()) tmSend("finish");
  renderTimer();
}, 500);

// ---------- Bedienung ----------
document.querySelectorAll("#tm-modes .tab").forEach((b) => b.addEventListener("click", () => {
  if (b.disabled) return;
  tmView = b.dataset.mode;
  renderTimer();
  if (tmView === "focus") $("#tm-goal").focus();
}));

$("#tm-go").addEventListener("click", async () => {
  const t = tmState;
  if (t.status === "running") return tmSend("pause");
  if (t.status === "paused") return tmSend("resume");
  const minutes = setupMinutes();
  if (!(minutes > 0)) return toast("Bitte eine Dauer eingeben", { error: true });
  const label = tmView === "focus" ? $("#tm-goal").value : tmView === "timer" ? $("#tm-label").value : "";
  await tmSend("start", { mode: tmView, minutes, label });
});
$("#tm-stop").addEventListener("click", () => tmSend("stop"));
$("#tm-skip").addEventListener("click", () => tmSend("skip"));

document.querySelectorAll(".tm-chips .chip-btn").forEach((b) => b.addEventListener("click", () => {
  const min = Number(b.dataset.min);
  if (b.closest(".tm-chips").dataset.for === "focus") { $("#tm-focus-min").value = min; tmFocusMin = min; }
  else { $("#tm-mm").value = min; $("#tm-ss").value = 0; }
  renderTimer();
}));
["#tm-focus-min", "#tm-mm", "#tm-ss"].forEach((id) => $(id).addEventListener("input", () => renderTimer()));
["#tm-goal", "#tm-label"].forEach((id) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") $("#tm-go").click(); }));
