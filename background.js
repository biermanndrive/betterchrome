// ===== Better Chrome · Hintergrund =====================================
importScripts("config.js", "bg-tools.js", "bg-screentime.js");

// Klick auf das Erweiterungs-Symbol (oder Alt+Shift+L) öffnet die Seitenleiste.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

// ---------- Erinnerungen ----------
// mode "windows": Windows-Mitteilung · mode "chrome": kleines Hinweis-Fenster in Chrome
async function showReminder(title, message, mode) {
  if (!mode) {
    const { settingsCache } = await chrome.storage.local.get("settingsCache");
    mode = settingsCache?.notify || "windows";
  }
  if (mode === "chrome") {
    const win = await chrome.windows.getLastFocused().catch(() => null);
    const width = 380, height = 170;
    const left = win ? Math.max(0, win.left + win.width - width - 24) : undefined;
    const top = win ? Math.max(0, win.top + win.height - height - 24) : undefined;
    const url = chrome.runtime.getURL(`notify.html?t=${encodeURIComponent(title)}&m=${encodeURIComponent(message)}`);
    await chrome.windows.create({ url, type: "popup", width, height, left, top, focused: true });
    return;
  }
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    priority: 1,
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "bc-notify") showReminder(msg.title, msg.message, msg.mode);
});

// ---------- Inbox beim Start von Chrome prüfen ----------
// Liest die gespeicherte Anmeldung, frischt sie bei Bedarf auf und zählt neue Einträge.
async function getAccessToken() {
  const { "bc-auth": raw } = await chrome.storage.local.get("bc-auth");
  if (!raw) return null;
  let session;
  try { session = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (session.expires_at && session.expires_at * 1000 > Date.now() + 60000) return session.access_token;
  if (!session.refresh_token) return null;
  const res = await fetch(`${BC_CONFIG.url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: BC_CONFIG.key, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!res.ok) return null;
  const fresh = await res.json();
  const merged = { ...session, ...fresh };
  if (!merged.expires_at && fresh.expires_in) merged.expires_at = Math.floor(Date.now() / 1000) + fresh.expires_in;
  await chrome.storage.local.set({ "bc-auth": JSON.stringify(merged) });
  return merged.access_token;
}

async function checkInboxOnStartup() {
  try {
    const token = await getAccessToken();
    if (!token) return;
    const res = await fetch(`${BC_CONFIG.url}/rest/v1/inbox_items?select=id&seen_at=is.null&archived_at=is.null`, {
      headers: { apikey: BC_CONFIG.key, Authorization: `Bearer ${token}`, Prefer: "count=exact", Range: "0-0" },
    });
    if (!res.ok) return;
    const total = Number((res.headers.get("content-range") || "").split("/")[1] || 0);
    await chrome.action.setBadgeBackgroundColor({ color: "#f28b82" });
    await chrome.action.setBadgeText({ text: total ? (total > 9 ? "9+" : String(total)) : "" });
  } catch (e) {
    console.warn("Inbox-Abruf beim Start fehlgeschlagen", e);
  }
}
chrome.runtime.onStartup.addListener(checkInboxOnStartup);
