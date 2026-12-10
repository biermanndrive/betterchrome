// ===== Better Chrome · Bildschirmzeit in Chrome ===========================
// Misst, wie lange welche Website im Vordergrund ist – nur wenn Chrome das aktive
// Fenster ist und du am PC bist. Zählt lokal (storage.local "screenTime") und
// gleicht alle 5 Minuten mit Supabase ab (Tabelle screen_time, Sekunden pro Tag).

const ST_IDLE_SECONDS = 120;
const stDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function stDomainOf(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.hostname.replace(/^www\./, "");
  } catch { return null; }
}

// Was gerade gemessen wird, steht in storage.session (überlebt das Schlafen des Service Workers)
async function stGetCurrent() {
  const { stCurrent } = await chrome.storage.session.get("stCurrent");
  return stCurrent || null;
}

// Bisher gemessene Zeit gutschreiben und mit neuem Ziel weitermessen
async function stSwitch(nextDomain) {
  const now = Date.now();
  const cur = await stGetCurrent();
  if (cur?.domain && cur.since) {
    const secs = Math.max(0, Math.min(Math.round((now - cur.since) / 1000), 15 * 60));   // Ausreißer begrenzen
    if (secs > 0) await stAdd(cur.domain, secs, cur.since);
  }
  await chrome.storage.session.set({ stCurrent: nextDomain ? { domain: nextDomain, since: now } : null });
}

async function stAdd(domain, secs, since) {
  const day = stDay(new Date(since));
  const { screenTime } = await chrome.storage.local.get("screenTime");
  const st = screenTime && screenTime.day === day ? screenTime : { day, domains: {}, dirty: true };
  st.domains[domain] = (st.domains[domain] || 0) + secs;
  st.dirty = true;
  await chrome.storage.local.set({ screenTime: st });
}

// Welche Seite ist jetzt im Vordergrund? null, wenn Chrome nicht vorne ist oder du weg bist.
async function stDetect() {
  const idle = await chrome.idle.queryState(ST_IDLE_SECONDS).catch(() => "active");
  if (idle !== "active") return null;
  const win = await chrome.windows.getLastFocused({ populate: false }).catch(() => null);
  if (!win || !win.focused) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id }).catch(() => []);
  return tab ? stDomainOf(tab.url) : null;
}

async function stRefresh() {
  const next = await stDetect();
  const cur = await stGetCurrent();
  if ((cur?.domain || null) === next && cur) {
    // gleiche Seite: regelmäßig zwischenbuchen, damit nichts verloren geht
    if (Date.now() - cur.since > 55000) await stSwitch(next);
    return;
  }
  await stSwitch(next);
}

// Abgleich mit Supabase: absolute Tageswerte, mehrfaches Senden schadet also nicht
async function stSync() {
  const { screenTime } = await chrome.storage.local.get("screenTime");
  if (!screenTime || !screenTime.dirty) return;
  // Nur mit noch gültigem Zugang senden – kein eigenes Erneuern der Anmeldung im Hintergrund,
  // damit sich Hintergrund und Seitenleiste/Startseite nicht gegenseitig abmelden.
  const { "bc-auth": raw } = await chrome.storage.local.get("bc-auth");
  let session = null;
  try { session = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { /* egal */ }
  if (!session?.access_token || !session.user?.id) return;
  if (!session.expires_at || session.expires_at * 1000 < Date.now() + 60000) return;
  const token = session.access_token;
  const userId = session.user.id;
  const rows = Object.entries(screenTime.domains).map(([domain, seconds]) => ({ user_id: userId, day: screenTime.day, domain, seconds }));
  if (!rows.length) return;
  const res = await fetch(`${BC_CONFIG.url}/rest/v1/screen_time?on_conflict=user_id,day,domain`, {
    method: "POST",
    headers: {
      apikey: BC_CONFIG.key, Authorization: `Bearer ${token}`, "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  }).catch(() => null);
  if (res && res.ok) {
    screenTime.dirty = false;
    await chrome.storage.local.set({ screenTime });
  }
}

chrome.idle.setDetectionInterval(ST_IDLE_SECONDS);
chrome.idle.onStateChanged.addListener(() => stRefresh());
chrome.tabs.onActivated.addListener(() => stRefresh());
chrome.tabs.onUpdated.addListener((id, info, tab) => { if (tab.active && info.url) stRefresh(); });
chrome.windows.onFocusChanged.addListener(() => stRefresh());

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "bc-screen") stRefresh();
  if (a.name === "bc-screen-sync") stSync();
});
function stEnsureAlarms() {
  chrome.alarms.get("bc-screen").then((a) => { if (!a) chrome.alarms.create("bc-screen", { periodInMinutes: 1 }); });
  chrome.alarms.get("bc-screen-sync").then((a) => { if (!a) chrome.alarms.create("bc-screen-sync", { periodInMinutes: 5 }); });
}
stEnsureAlarms();
chrome.runtime.onStartup.addListener(stEnsureAlarms);
chrome.runtime.onInstalled.addListener(stEnsureAlarms);
