"use strict";
// ===== Better Chrome · YouTube Shorts ausblenden ============================
// Inhaltsskript auf youtube.com, ab Seitenstart. Gesteuert über die Einstellung
// youtube.hideShorts (Seitenleiste → Einstellungen → YouTube, oder Startseite → Zahnrad).
// - blendet Shorts-Regale, Shorts-Kacheln, den Shorts-Eintrag im Menü und den Kanal-Reiter aus
// - öffnet Shorts-Links (z. B. geteilte Links) im normalen Player: /shorts/ID → /watch?v=ID
(() => {
  const STYLE_ID = "bc-hide-shorts";
  const CSS = [
    // Regale und Abschnitte
    "ytd-reel-shelf-renderer",
    "ytd-rich-shelf-renderer[is-shorts]",
    "ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])",
    "ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model)",
    "ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model-v2)",
    "grid-shelf-view-model:has(ytm-shorts-lockup-view-model)",
    "grid-shelf-view-model:has(ytm-shorts-lockup-view-model-v2)",
    "ytd-item-section-renderer:has(> #contents > ytd-reel-shelf-renderer)",
    // Einzelne Kacheln
    "ytd-reel-item-renderer",
    "ytm-shorts-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2",
    'ytd-rich-item-renderer:has(a[href^="/shorts/"])',
    'ytd-video-renderer:has(a[href^="/shorts/"])',
    'ytd-grid-video-renderer:has(a[href^="/shorts/"])',
    'ytd-compact-video-renderer:has(a[href^="/shorts/"])',
    'yt-lockup-view-model:has(a[href^="/shorts/"])',
    'ytd-notification-renderer:has(a[href^="/shorts/"])',
    // Menü links (groß und schmal) und Reiter auf Kanalseiten
    'ytd-guide-entry-renderer:has(a[title="Shorts"])',
    'ytd-guide-entry-renderer:has(a[href^="/shorts"])',
    'ytd-mini-guide-entry-renderer[aria-label="Shorts"]',
    'ytd-mini-guide-entry-renderer:has(a[href^="/shorts"])',
    'yt-tab-shape[tab-title="Shorts"]',
    'tp-yt-paper-tab:has(a[href$="/shorts"])',
  ].map((sel) => `${sel} { display: none !important; }`).join("\n");   // je Regel einzeln: ein unbekannter Selektor bricht nicht alles

  // Sofort ausblenden (Standard), bis die Einstellung gelesen ist – verhindert kurzes Aufblitzen
  let on = true;
  let ready = false;

  function applyStyle() {
    const el = document.getElementById(STYLE_ID);
    if (on && !el) {
      const st = document.createElement("style");
      st.id = STYLE_ID;
      st.textContent = CSS;
      (document.head || document.documentElement).append(st);
    } else if (!on && el) el.remove();
    hideChips();
  }

  // Filter-Chips mit der Aufschrift „Shorts“ (Suche, Startseite) – nur über den Text erkennbar
  function hideChips() {
    for (const chip of document.querySelectorAll("yt-chip-cloud-chip-renderer, chip-shape, yt-chip-shape")) {
      const isShorts = (chip.textContent || "").trim() === "Shorts";
      if (!isShorts) continue;
      if (on) { chip.dataset.bcShorts = "1"; chip.style.setProperty("display", "none", "important"); }
      else if (chip.dataset.bcShorts) { chip.style.removeProperty("display"); delete chip.dataset.bcShorts; }
    }
  }

  // /shorts/ID im normalen Player öffnen
  function redirectIfShorts() {
    if (!on || !ready) return;
    const m = location.pathname.match(/^\/shorts\/([\w-]{6,})/);
    if (m) location.replace(`/watch?v=${m[1]}${location.search ? "&" + location.search.slice(1) : ""}`);
  }
  document.addEventListener("click", (e) => {
    if (!on) return;
    const a = e.target.closest && e.target.closest('a[href^="/shorts/"], a[href*="youtube.com/shorts/"]');
    if (!a) return;
    const m = a.getAttribute("href").match(/\/shorts\/([\w-]{6,})/);
    if (!m) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    location.href = `/watch?v=${m[1]}`;
  }, true);
  // YouTube wechselt Seiten ohne Neuladen
  document.addEventListener("yt-navigate-start", redirectIfShorts);
  document.addEventListener("yt-navigate-finish", () => { redirectIfShorts(); hideChips(); });
  window.addEventListener("popstate", redirectIfShorts);

  let chipTimer = null;
  new MutationObserver(() => {
    if (!on || chipTimer) return;
    chipTimer = setTimeout(() => { chipTimer = null; hideChips(); }, 300);
  }).observe(document.documentElement, { childList: true, subtree: true });

  applyStyle();
  function setFrom(settingsCache) {
    ready = true;
    on = settingsCache?.youtube?.hideShorts !== false;   // Standard: ausblenden
    applyStyle();
    redirectIfShorts();
  }
  chrome.storage.local.get("settingsCache").then(({ settingsCache }) => setFrom(settingsCache)).catch(() => setFrom(null));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settingsCache) setFrom(changes.settingsCache.newValue);
  });
})();
