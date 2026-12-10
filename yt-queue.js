// ===== Better Chrome · liest die Wiedergabeliste auf youtube.com ==========
// Läuft auf youtube.com. Findet die Wiedergabeliste („Zur Wiedergabeliste
// hinzufügen“, auch im Miniplayer) bzw. die gerade abgespielte Playlist und
// meldet sie an die Seitenleiste. Ändert nichts an der Seite.
(() => {
  if (window.__bcQueue) return;   // nicht doppelt laufen (z. B. nach Neu-Einfügen)
  window.__bcQueue = true;

  const text = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();
  const shown = (el) => !!el && el.getClientRects().length > 0;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

  function videoIdOf(href) {
    try { return new URL(href, location.href).searchParams.get("v"); } catch { return null; }
  }

  function findPanel() {
    const panels = [...document.querySelectorAll("ytd-playlist-panel-renderer")]
      .filter((p) => p.querySelector("ytd-playlist-panel-video-renderer"));
    // Sichtbare Liste bevorzugen (Wiedergabeseite oder geöffneter Miniplayer)
    return panels.find(shown) || panels[0] || null;
  }

  function readQueue() {
    const panel = findPanel();
    if (!panel) return null;
    const items = [];
    const seen = new Set();
    for (const row of panel.querySelectorAll("ytd-playlist-panel-video-renderer")) {
      const a = row.querySelector("a#wc-endpoint, a[href*='watch?v=']");
      const videoId = a && videoIdOf(a.getAttribute("href"));
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);
      items.push({
        videoId,
        title: text(row.querySelector("#video-title")) || a.getAttribute("title") || "",
        channel: text(row.querySelector("#byline")),
        current: row.hasAttribute("selected"),
      });
    }
    if (!items.length) return null;
    let listId = null;
    try { listId = new URL(location.href).searchParams.get("list"); } catch { /* egal */ }
    const title = text(panel.querySelector("#header-contents .title, .header .title, h3 .title, #title")) || "";
    const isQueue = !listId || /^TL/.test(listId) || /wiedergabeliste|warteschlange|queue/i.test(title);
    return { title: title || (isQueue ? "Wiedergabeliste" : "Playlist"), listId, isQueue, items };
  }

  let last = "";
  let timer = null;
  function report(force = false) {
    if (!alive()) return observer.disconnect();
    const q = readQueue();
    const key = JSON.stringify(q);
    if (!force && key === last) return;
    last = key;
    chrome.runtime.sendMessage({ type: "bc-yt-queue", queue: q, url: location.href }).catch(() => {});
  }
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(report, 600);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["selected", "href"] });
  document.addEventListener("yt-navigate-finish", () => setTimeout(() => report(true), 800));

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type === "bc-yt-queue-get") {
      reply({ queue: readQueue(), url: location.href });
      return;
    }
    // In der Liste springen, ohne die Wiedergabeliste zu verlieren
    if (msg?.type === "bc-yt-queue-play") {
      const panel = findPanel();
      const row = panel && [...panel.querySelectorAll("ytd-playlist-panel-video-renderer")]
        .find((r) => videoIdOf(r.querySelector("a#wc-endpoint, a[href*='watch?v=']")?.getAttribute("href")) === msg.videoId);
      const a = row?.querySelector("a#wc-endpoint, a[href*='watch?v=']");
      if (a) a.click();
      reply({ ok: !!a });
    }
  });

  setTimeout(() => report(true), 1500);
})();
