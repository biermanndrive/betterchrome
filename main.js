"use strict";
// ===== Start =============================================================
(async () => {
  // 1) Sofort das gewohnte Layout zeigen (lokale Kopie der Einstellungen)
  await loadLocalSettings();
  applyLayout();
  updateViewToggle();
  renderShortcuts();

  // Werkzeuge, die lokal laufen (Kalender, Übersetzer)
  const saved = await chrome.storage.local.get(["trLangs", "deeplKey", "calUrls", "icsCache"]);
  if (saved.calUrls) calUrls = saved.calUrls;
  if (calUrls.length && saved.icsCache) parseCalendars(saved.icsCache).then(renderCalendar).catch(console.error);
  renderCalendar();
  fetchCalendars({ force: true });
  if (saved.trLangs) { trSrc.value = saved.trLangs.src; trTgt.value = saved.trLangs.tgt; }
  if (saved.deeplKey) deeplKey = saved.deeplKey;
  updateEngineLabel();
  dockState = { pane: "calendar", collapsed: false };   // Beim Öffnen ist immer der Kalender aktiv
  applyDock(false);
  loadTimer();
  hasSiteAccess = await chrome.permissions.contains({ origins: SITE_ORIGINS }).catch(() => false);

  // 2) Anmelden (nur beim ersten Mal nötig)
  await ensureLogin();

  // 3) Einstellungen und Daten aus der Cloud
  await loadSettings();
  applyLayout();
  updateViewToggle();
  window.bcReady = true;
  renderTimer();
  loadHealth();
  if (typeof checkYoutubeMode === "function") checkYoutubeMode();
  await Promise.all([loadLibrary(), loadQuickNote(), loadTodos(), loadInbox(), loadNotes()]);
  importFromChromeOnce();
})();

// Wenn du die Seitenleiste wieder in den Vordergrund holst: Leseliste, Notizen
// To-Dos und Notes kurz auffrischen (z. B. nach Änderungen am Handy). Die Inbox nur per Knopf.
let lastRefresh = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !currentUser) return;
  markInboxSeen();
  if (Date.now() - lastRefresh < 30000) return;
  lastRefresh = Date.now();
  loadLibrary();
  loadQuickNote();
  loadTodos();
  loadNotes();
  loadWater();
});
