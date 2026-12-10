"use strict";
// ===== YouTube-Modus =====================================================
// Ist der aktive Tab auf youtube.com, zeigt die Seitenleiste oben deine echten
// YouTube-Playlists (über die YouTube Data API) und darunter die Leselisten
// samt der Liste „YouTube-Kanäle“. Lesezeichen lassen sich so direkt in
// Playlists schieben. Der Werkzeugbereich klappt ein.

const YT_API = "https://www.googleapis.com/youtube/v3/";
const YT_SCOPE = "https://www.googleapis.com/auth/youtube";

let ytMode = false;
let ytDockBefore = null;
let ytClientId = "";
let ytToken = null;
let ytTokenExp = 0;
let ytSignedIn = false;
let ytPlaylists = [];           // [{ id, title, count, thumb, readOnly }]
const ytItems = new Map();      // playlistId -> [{ itemId, videoId, title, channel, position, thumb, unavailable }]
let ytOpen = new Set();
let ytSearch = "";
let ytCurrent = null;           // { videoId, title, listId }
let ytDrag = null;              // { item, playlist } | { current: true } | { video } | { videos }
let ytQueue = null;             // Wiedergabeliste des aktiven Tabs { title, listId, isQueue, items }
let ytTabId = null;
let ytQueueOpen = true;
let ytLoaded = false;

// ---------- Hilfsfunktionen ----------
function videoIdFrom(url) {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) return u.pathname.slice(1, 12) || null;
    if (!/(^|\.)youtube\.com$/.test(u.hostname)) return null;
    if (u.pathname === "/watch") return u.searchParams.get("v");
    const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/);
    return m ? m[2] : null;
  } catch { return null; }
}
const isYoutubeUrl = (url) => /^https:\/\/(www\.|m\.|music\.)?youtube\.com\//i.test(url || "");
const ytThumb = (videoId) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
function setYtStatus(text) { $("#yt-status").textContent = text || ""; }

// ---------- Moduswechsel ----------
// Automatisch an auf youtube.com; der YouTube-Button unten schaltet manuell um.
// Die manuelle Wahl gilt, bis du zwischen YouTube und einer anderen Seite wechselst.
let ytOverride = null;
let ytLastAuto = null;

async function checkYoutubeMode() {
  const tab = await activeTab().catch(() => null);
  const auto = !!tab && isYoutubeUrl(tab.url);
  if (auto !== ytLastAuto) { ytLastAuto = auto; ytOverride = null; }
  const on = ytOverride ?? auto;
  if (on !== ytMode) setYtMode(on);
  $('[data-nav="youtube"]').classList.toggle("active", on);
  if (on && tab) { updateCurrentVideo(tab); requestQueue(tab); }
  else renderQueue();
}

$('[data-nav="youtube"]').addEventListener("click", () => {
  ytOverride = !ytMode;
  checkYoutubeMode();
});

function setYtMode(on) {
  ytMode = on;
  document.body.classList.toggle("yt-mode", on);
  $("#yt-card").hidden = !on;
  $("#yt-split").hidden = !on;
  renderLibrary();
  if (on) {
    ytDockBefore = { ...dockState };
    dockState = { ...dockState, collapsed: true };
    applyDock();
    ytStart();
  } else if (ytDockBefore) {
    dockState = ytDockBefore;
    ytDockBefore = null;
    applyDock();
  }
}

function updateCurrentVideo(tab) {
  if (tab.id !== ytTabId) { ytTabId = tab.id; ytQueue = null; renderQueue(); }
  const videoId = videoIdFrom(tab.url);
  let listId = null;
  try { listId = new URL(tab.url).searchParams.get("list"); } catch { /* egal */ }
  ytCurrent = videoId
    ? { videoId, title: (tab.title || "").replace(/\s*-\s*YouTube$/, ""), listId }
    : null;
  const box = $("#yt-current");
  box.hidden = !ytCurrent || !ytSignedIn;
  if (ytCurrent) {
    $("#yt-current-thumb").src = ytThumb(videoId);
    $("#yt-current-title").textContent = ytCurrent.title || "Video";
  }
  if (ytSignedIn) renderYoutube();
}

chrome.tabs.onActivated.addListener(() => checkYoutubeMode());
chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (tab.active && (info.url || info.title || info.status === "complete")) checkYoutubeMode();
});
chrome.windows.onFocusChanged.addListener(() => checkYoutubeMode());

// ---------- Anmeldung (OAuth über chrome.identity) ----------
async function ytAuth(interactive) {
  if (!ytClientId) throw new Error("no-client");
  const params = {
    client_id: ytClientId,
    redirect_uri: chrome.identity.getRedirectURL(),
    response_type: "token",
    scope: YT_SCOPE,
    include_granted_scopes: "true",
    prompt: interactive ? "select_account" : "none",
  };
  const hint = typeof googleAccountFromUrls === "function" ? googleAccountFromUrls() : "";
  if (hint) params.login_hint = hint;
  const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams(params);
  let result;
  try {
    result = await chrome.identity.launchWebAuthFlow({ url, interactive });
  } catch (e) {
    throw new Error(interactive ? "Anmeldung abgebrochen oder blockiert." : "needs-login");
  }
  const answer = new URLSearchParams(new URL(result).hash.slice(1));
  if (answer.get("error")) throw new Error(interactive ? `Google meldet: ${answer.get("error")}` : "needs-login");
  ytToken = answer.get("access_token");
  ytTokenExp = Date.now() + (Number(answer.get("expires_in") || 3600) - 60) * 1000;
  chrome.storage.session.set({ ytToken, ytTokenExp }).catch(() => {});
}

function ytErrorText(status, reason, message) {
  if (reason === "quotaExceeded") return "Tageskontingent der YouTube-Schnittstelle aufgebraucht – morgen geht es weiter.";
  if (reason === "playlistOperationUnsupported") return "Diese Playlist lässt sich über die Schnittstelle nicht ändern.";
  if (reason === "videoAlreadyInPlaylist") return "Das Video ist schon in der Playlist.";
  if (status === 403 && /has not been used|disabled/i.test(message || "")) return "Die YouTube Data API ist im Google-Cloud-Projekt noch nicht aktiviert.";
  if (status === 404) return "Nicht gefunden – evtl. gelöscht.";
  return message || `YouTube-Fehler ${status}`;
}

async function ytFetch(path, { method = "GET", params = {}, body } = {}, retry = true) {
  if (!ytToken || Date.now() > ytTokenExp) await ytAuth(false);
  const url = new URL(YT_API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${ytToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && retry) {
    ytToken = null;
    return ytFetch(path, { method, params, body }, false);
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(ytErrorText(res.status, j.error?.errors?.[0]?.reason, j.error?.message));
  }
  return res.status === 204 ? null : res.json().catch(() => null);
}

// ---------- Daten laden ----------
async function ytLoadPlaylists() {
  const lists = [];
  let pageToken = "";
  do {
    const data = await ytFetch("playlists", {
      params: { part: "snippet,contentDetails", mine: "true", maxResults: "50", ...(pageToken && { pageToken }) },
    });
    for (const p of data.items || []) {
      lists.push({
        id: p.id,
        title: p.snippet.title,
        count: p.contentDetails.itemCount,
        thumb: p.snippet.thumbnails?.default?.url || "",
      });
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);

  // „Mag ich“-Videos als eigene (nur lesbare) Liste vorne
  try {
    const ch = await ytFetch("channels", { params: { part: "contentDetails", mine: "true" } });
    const likes = ch.items?.[0]?.contentDetails?.relatedPlaylists?.likes;
    if (likes) lists.unshift({ id: likes, title: "Videos mit „Mag ich“", count: null, thumb: "", readOnly: true });
  } catch { /* kein Kanal – egal */ }

  ytPlaylists = lists;
  chrome.storage.local.set({ ytPlaylistsCache: lists }).catch(() => {});
}

async function ytLoadItems(playlistId) {
  const items = [];
  let pageToken = "";
  let pages = 0;
  do {
    const data = await ytFetch("playlistItems", {
      params: { part: "snippet,contentDetails,status", playlistId, maxResults: "50", ...(pageToken && { pageToken }) },
    });
    for (const it of data.items || []) {
      const unavailable = !it.snippet.videoOwnerChannelTitle && /^(Private|Deleted) video$/i.test(it.snippet.title);
      items.push({
        itemId: it.id,
        videoId: it.contentDetails.videoId,
        title: unavailable ? (/^Private/i.test(it.snippet.title) ? "Privates Video" : "Gelöschtes Video") : it.snippet.title,
        channel: it.snippet.videoOwnerChannelTitle || "",
        position: it.snippet.position,
        thumb: it.snippet.thumbnails?.default?.url || "",
        unavailable,
      });
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken && ++pages < 20);
  ytItems.set(playlistId, items);
  const pl = ytPlaylists.find((p) => p.id === playlistId);
  if (pl && pl.count == null) pl.count = items.length;
  return items;
}

// ---------- Start / Anzeige ----------
async function ytStart() {
  $("#yt-redirect").value = chrome.identity.getRedirectURL();
  if (ytLoaded) { renderYoutube(); return; }
  const saved = await chrome.storage.local.get(["ytClientId", "ytOpen", "ytPlaylistsCache"]);
  const sess = await chrome.storage.session.get(["ytToken", "ytTokenExp"]).catch(() => ({}));
  ytClientId = saved.ytClientId || "";
  ytOpen = new Set(saved.ytOpen || []);
  if (sess.ytToken && sess.ytTokenExp > Date.now()) { ytToken = sess.ytToken; ytTokenExp = sess.ytTokenExp; }
  if (saved.ytPlaylistsCache) ytPlaylists = saved.ytPlaylistsCache;

  if (!ytClientId) { showYtView("setup"); return; }
  ytLoaded = true;
  await ytRefresh(false);
}

async function ytRefresh(interactive) {
  try {
    setYtStatus("Lade Playlists …");
    if (interactive) await ytAuth(true);
    await ytLoadPlaylists();
    ytSignedIn = true;
    showYtView("lists");
    setYtStatus("");
    await Promise.all([...ytOpen].filter((id) => ytPlaylists.some((p) => p.id === id)).map(ytLoadItems));
    renderYoutube();
  } catch (e) {
    console.error(e);
    if (e.message === "needs-login" || e.message === "no-client") {
      setYtStatus("");
      showYtView(ytClientId ? "login" : "setup");
    } else {
      setYtStatus(e.message);
      if (!ytSignedIn) showYtView("login");
    }
  }
}

function showYtView(view) {
  ytSignedIn = view === "lists";
  $("#yt-setup").hidden = view !== "setup";
  $("#yt-login").hidden = view !== "login";
  $("#yt-lists").hidden = view !== "lists";
  $("#yt-search").hidden = view !== "lists";
  $("#yt-new").hidden = view !== "lists";
  $("#yt-foot").hidden = view !== "lists";
  $("#yt-current").hidden = view !== "lists" || !ytCurrent;
  if (view === "setup") $("#yt-client").value = ytClientId;
  if (view === "lists") renderYoutube();
  else $("#yt-lists").replaceChildren();
}

function ytMatches(text) {
  return !ytSearch || (text || "").toLowerCase().includes(ytSearch);
}

function renderYoutube() {
  if (!ytSignedIn) return;
  const sections = ytPlaylists.map((pl) => {
    const items = ytItems.get(pl.id);
    const itemHits = items ? items.filter((i) => ytMatches(i.title) || ytMatches(i.channel)) : [];
    const titleHit = ytMatches(pl.title);
    if (ytSearch && !titleHit && !itemHits.length) return null;
    const open = ytSearch ? (itemHits.length > 0 || ytOpen.has(pl.id)) : ytOpen.has(pl.id);
    const shown = ytSearch && !titleHit ? itemHits : (items || []);

    const sec = el("section", "cat" + (open ? " open" : ""));
    const head = el("div", "cat-head");

    const toggle = el("button", "cat-toggle");
    if (pl.thumb) {
      const t = el("img", "pl-thumb");
      t.src = pl.thumb;
      t.alt = "";
      toggle.append(t);
    }
    toggle.append(el("span", "cat-name", pl.title), el("span", "cat-count", pl.count != null ? String(pl.count) : ""));

    const add = el("button", "icon-btn");
    add.title = ytCurrent ? `Aktuelles Video zu „${pl.title}“ hinzufügen` : "Kein Video geöffnet";
    add.setAttribute("aria-label", add.title);
    add.disabled = !ytCurrent || pl.readOnly;
    if (pl.readOnly) add.title = "Diese Liste füllst du mit „Mag ich“ auf YouTube";
    add.append(icon("plus"));
    add.addEventListener("click", () => ytAddVideo(pl, ytCurrent));

    const chev = el("button", "icon-btn chev-btn");
    chev.append(icon("chevron"));
    chev.title = open ? "Zuklappen" : "Aufklappen";
    chev.setAttribute("aria-label", chev.title);

    const toggleOpen = async () => {
      if (ytOpen.has(pl.id)) ytOpen.delete(pl.id); else ytOpen.add(pl.id);
      chrome.storage.local.set({ ytOpen: [...ytOpen] });
      if (ytOpen.has(pl.id) && !ytItems.has(pl.id)) {
        renderYoutube();
        try { await ytLoadItems(pl.id); } catch (e) { toast(e.message, { error: true }); }
      }
      renderYoutube();
    };
    toggle.addEventListener("click", toggleOpen);
    chev.addEventListener("click", toggleOpen);
    head.append(toggle, add, chev);
    ytDropZone(head, () => ({ playlist: pl, position: undefined }));

    const body = el("div", "cat-body");
    body.hidden = !open;
    if (open) {
      if (!items) {
        body.append(el("p", "muted empty", "Lade …"));
      } else if (!shown.length) {
        body.append(el("p", "muted empty", ytSearch ? "Keine Treffer." : "Leer."));
      } else {
        const ul = el("ul", "entries");
        ul.append(...shown.map((it) => ytItemEl(it, pl)));
        body.append(ul);
      }
    }
    sec.append(head, body);
    return sec;
  }).filter(Boolean);

  if (!sections.length) {
    sections.push(el("p", "muted empty", ytSearch ? "Keine Treffer." : "Keine Playlists gefunden."));
  }
  $("#yt-lists").replaceChildren(...sections);
}

function ytItemEl(it, pl) {
  const li = el("li", "entry yt-item" + (it.unavailable ? " unavailable" : ""));
  if (ytCurrent && ytCurrent.videoId === it.videoId) li.classList.add("playing");
  li.tabIndex = 0;
  li.title = it.title;

  const img = el("img", "yt-thumb");
  img.src = it.thumb || ytThumb(it.videoId);
  img.alt = "";
  img.addEventListener("error", () => { img.style.visibility = "hidden"; });
  const meta = el("div", "meta");
  meta.append(el("div", "title", it.title), el("div", "sub", it.channel));

  const actions = el("div", "entry-actions");
  actions.append(iconBtn("copy", "Link kopieren", () => copyText(`https://www.youtube.com/watch?v=${it.videoId}`, "Link")));
  if (!pl.readOnly) actions.append(iconBtn("trash", "Aus der Playlist entfernen", () => ytRemove(pl, it)));
  li.append(img, meta, actions);

  li.addEventListener("click", (ev) => ytPlay(pl, it, ev.ctrlKey || ev.metaKey));
  li.addEventListener("auxclick", (ev) => { if (ev.button === 1) ytPlay(pl, it, true); });
  li.addEventListener("keydown", (ev) => { if (ev.key === "Enter") ytPlay(pl, it, ev.ctrlKey || ev.metaKey); });

  // Drag & Drop: sortieren bzw. in andere Playlist verschieben
  li.draggable = true;
  li.addEventListener("dragstart", (e) => {
    ytDrag = { item: it, playlist: pl };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/uri-list", `https://www.youtube.com/watch?v=${it.videoId}`);
    li.classList.add("dragging");
  });
  li.addEventListener("dragend", () => {
    li.classList.remove("dragging");
    clearDropMarks();
    setTimeout(() => { ytDrag = null; }, 0);
  });
  if (!pl.readOnly) {
    const after = (e) => e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
    ytDropZone(li,
      (e) => ({ playlist: pl, position: it.position + (after(e) ? 1 : 0) }),
      (e) => (after(e) ? "drop-after" : "drop-before"));
  }
  return li;
}

// ---------- Aktionen ----------
async function ytPlay(pl, it, newTab) {
  const url = `https://www.youtube.com/watch?v=${it.videoId}&list=${pl.id}&index=${it.position + 1}`;
  if (newTab) await chrome.tabs.create({ url, active: false });
  else {
    const tab = await activeTab();
    await chrome.tabs.update(tab.id, { url });
  }
}

async function ytInsert(playlistId, videoId, position) {
  const snippet = { playlistId, resourceId: { kind: "youtube#video", videoId } };
  if (position != null) snippet.position = position;
  return ytFetch("playlistItems", { method: "POST", params: { part: "snippet" }, body: { snippet } });
}

async function ytAfterChange(playlistIds) {
  for (const id of playlistIds) {
    if (ytItems.has(id) || ytOpen.has(id)) await ytLoadItems(id).catch(() => {});
  }
  await ytLoadPlaylists().catch(() => {});
  renderYoutube();
}

async function ytAddVideo(pl, video, position) {
  if (!video || pl.readOnly) return;
  const known = ytItems.get(pl.id);
  if (known && known.some((i) => i.videoId === video.videoId)) return toast(`Schon in „${pl.title}“`);
  try {
    const created = await ytInsert(pl.id, video.videoId, position);
    toast(`Zu „${pl.title}“ hinzugefügt`, {
      undo: async () => {
        await ytFetch("playlistItems", { method: "DELETE", params: { id: created.id } });
        await ytAfterChange([pl.id]);
      },
    });
    await ytAfterChange([pl.id]);
  } catch (e) {
    toast(e.message, { error: true });
  }
}

// Lesezeichen wird zum Playlist-Video: hinzufügen und aus der Leseliste nehmen
async function ytAddFromLibrary(pl, item, position) {
  const videoId = videoIdFrom(item.url);
  if (!videoId) return toast("Nur YouTube-Videos passen in Playlists", { error: true });
  if (pl.readOnly) return;
  const known = ytItems.get(pl.id);
  if (known && known.some((i) => i.videoId === videoId)) return toast(`Schon in „${pl.title}“`);
  try {
    const created = await ytInsert(pl.id, videoId, position);
    await removeLink(item, { silent: true });
    toast(`In „${pl.title}“ verschoben`, {
      undo: async () => {
        await ytFetch("playlistItems", { method: "DELETE", params: { id: created.id } });
        const row = dbCheck(await sb.from("links").insert(item).select().single(), "Wiederherstellen");
        links.push(row);
        cacheLibrary();
        renderLibrary();
        await ytAfterChange([pl.id]);
      },
    });
    await ytAfterChange([pl.id]);
  } catch (e) {
    toast(e.message, { error: true });
  }
}

// Kanal zum gerade geöffneten Video (für die Liste „YouTube-Kanäle“)
async function ytChannelOfVideo(videoId) {
  const data = await ytFetch("videos", { params: { part: "snippet", id: videoId } });
  const sn = data?.items?.[0]?.snippet;
  return sn ? { url: `https://www.youtube.com/channel/${sn.channelId}`, title: sn.channelTitle } : null;
}

async function ytRemove(pl, it) {
  try {
    await ytFetch("playlistItems", { method: "DELETE", params: { id: it.itemId } });
    toast("Aus der Playlist entfernt", {
      undo: async () => {
        await ytInsert(pl.id, it.videoId, it.position);
        await ytAfterChange([pl.id]);
      },
    });
    await ytAfterChange([pl.id]);
  } catch (e) {
    toast(e.message, { error: true });
  }
}

async function ytMove(source, it, target, position) {
  try {
    if (source.id === target.id) {
      // Innerhalb der Playlist sortieren
      let finalPos = position ?? ((ytItems.get(target.id) || []).length);
      if (it.position < finalPos) finalPos -= 1;
      if (finalPos === it.position) return;
      const oldPos = it.position;
      await ytFetch("playlistItems", {
        method: "PUT",
        params: { part: "snippet" },
        body: { id: it.itemId, snippet: { playlistId: target.id, resourceId: { kind: "youtube#video", videoId: it.videoId }, position: finalPos } },
      });
      await ytAfterChange([target.id]);
      toast("Reihenfolge geändert", {
        undo: async () => {
          await ytFetch("playlistItems", {
            method: "PUT",
            params: { part: "snippet" },
            body: { id: it.itemId, snippet: { playlistId: target.id, resourceId: { kind: "youtube#video", videoId: it.videoId }, position: oldPos } },
          });
          await ytAfterChange([target.id]);
        },
      });
      return;
    }
    // In andere Playlist verschieben (hinzufügen + aus der alten entfernen)
    const known = ytItems.get(target.id);
    if (known && known.some((i) => i.videoId === it.videoId)) return toast(`Schon in „${target.title}“`);
    const created = await ytInsert(target.id, it.videoId, position);
    if (!source.readOnly) await ytFetch("playlistItems", { method: "DELETE", params: { id: it.itemId } });
    await ytAfterChange([source.id, target.id]);
    toast(source.readOnly ? `Zu „${target.title}“ hinzugefügt` : `Nach „${target.title}“ verschoben`, {
      undo: async () => {
        await ytFetch("playlistItems", { method: "DELETE", params: { id: created.id } });
        if (!source.readOnly) await ytInsert(source.id, it.videoId, it.position);
        await ytAfterChange([source.id, target.id]);
      },
    });
  } catch (e) {
    toast(e.message, { error: true });
  }
}

function ytDropZone(node, getTarget, markClass = "drop-target") {
  node.addEventListener("dragover", (e) => {
    const t = getTarget(e);
    if (!ytDrag && ![...e.dataTransfer.types].includes("text/uri-list")) return;
    if (t.playlist.readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const cls = typeof markClass === "function" ? markClass(e) : markClass;
    if (!node.classList.contains(cls)) { clearDropMarks(); node.classList.add(cls); }
  });
  node.addEventListener("dragleave", (e) => {
    if (!node.contains(e.relatedTarget)) node.classList.remove("drop-before", "drop-after", "drop-target");
  });
  node.addEventListener("drop", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    clearDropMarks();
    const t = getTarget(e);
    const drag = ytDrag;
    ytDrag = null;
    if (drag?.current) return ytAddVideo(t.playlist, ytCurrent, t.position);
    if (drag?.video) return ytAddVideo(t.playlist, drag.video, t.position);
    if (drag?.videos) return ytAddMany(t.playlist, drag.videos, t.position);
    if (drag?.item) return ytMove(drag.playlist, drag.item, t.playlist, t.position);
    // Lesezeichen aus den Leselisten → in die Playlist verschieben
    const libItem = typeof dragLink !== "undefined" ? dragLink : null;
    if (libItem) {
      dragLink = null;
      return ytAddFromLibrary(t.playlist, libItem, t.position);
    }
    const raw = (e.dataTransfer.getData("text/uri-list") || "").split("\n").find((x) => x && !x.startsWith("#"));
    const videoId = raw && videoIdFrom(raw.trim());
    if (videoId) ytAddVideo(t.playlist, { videoId, title: "" }, t.position);
    else toast("Nur YouTube-Videos passen in Playlists", { error: true });
  });
}

// Aktuelles Video auf eine Playlist ziehen
$("#yt-current").addEventListener("dragstart", (e) => {
  if (!ytCurrent) return;
  ytDrag = { current: true };
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData("text/uri-list", `https://www.youtube.com/watch?v=${ytCurrent.videoId}`);
});
$("#yt-current").addEventListener("dragend", () => { clearDropMarks(); setTimeout(() => { ytDrag = null; }, 0); });

// ---------- Wiedergabeliste aus dem YouTube-Tab ----------
// yt-queue.js liest auf youtube.com die Liste aus (z. B. auf der Startseite per
// „Zur Wiedergabeliste hinzufügen“ zusammengestellt) und meldet Änderungen.
async function requestQueue(tab) {
  if (!isYoutubeUrl(tab.url)) { ytQueue = null; return renderQueue(); }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "bc-yt-queue-get" });
    if (tab.id === ytTabId) { ytQueue = res?.queue || null; renderQueue(); }
  } catch {
    // Tab war schon offen, bevor die Erweiterung (neu) geladen wurde → Leser nachträglich einsetzen
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["yt-queue.js"] });
      setTimeout(() => chrome.tabs.sendMessage(tab.id, { type: "bc-yt-queue-get" })
        .then((res) => { if (tab.id === ytTabId) { ytQueue = res?.queue || null; renderQueue(); } })
        .catch(() => {}), 1500);
    } catch { /* kein Zugriff */ }
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "bc-yt-queue" || !sender.tab) return;
  if (sender.tab.id !== ytTabId) return;
  ytQueue = msg.queue || null;
  renderQueue();
});

function renderQueue() {
  const box = $("#yt-queue");
  const q = ytQueue;
  box.hidden = !ytMode || !q || !q.items.length;
  if (box.hidden) return;
  $("#yt-queue-title").textContent = q.title;
  $("#yt-queue-count").textContent = String(q.items.length);
  $("#yt-queue-toggle").replaceChildren(icon("chevron"));
  box.classList.toggle("open", ytQueueOpen);
  $("#yt-queue-list").replaceChildren(...q.items.map((it) => {
    const li = el("li", "yt-q-item" + (it.current ? " current" : ""));
    li.draggable = true;
    li.title = "Klicken: abspielen · Ziehen: in eine Playlist oder Leseliste";
    const img = el("img", "yt-thumb");
    img.src = ytThumb(it.videoId);
    img.alt = "";
    img.loading = "lazy";
    const meta = el("div", "meta");
    meta.append(el("div", "title", it.title || "Video"));
    if (it.channel) meta.append(el("div", "sub", it.channel));
    li.append(img, meta);
    if (it.current) li.append(el("span", "yt-q-now", "läuft"));
    li.addEventListener("click", () => {
      chrome.tabs.sendMessage(ytTabId, { type: "bc-yt-queue-play", videoId: it.videoId }).catch(() => {});
    });
    li.addEventListener("dragstart", (e) => {
      ytDrag = { video: { videoId: it.videoId, title: it.title } };
      e.dataTransfer.effectAllowed = "copy";
      e.dataTransfer.setData("text/uri-list", `https://www.youtube.com/watch?v=${it.videoId}`);
      li.classList.add("dragging");
    });
    li.addEventListener("dragend", () => { li.classList.remove("dragging"); clearDropMarks(); setTimeout(() => { ytDrag = null; }, 0); });
    return li;
  }));
  // Laufendes Video in Sicht halten – nur innerhalb der Liste scrollen
  const list = $("#yt-queue-list");
  const cur = list.querySelector(".current");
  if (cur && ytQueueOpen) {
    const top = cur.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + cur.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - list.clientHeight / 2 + cur.offsetHeight / 2);
    }
  }
}

$("#yt-queue-toggle").addEventListener("click", (e) => {
  e.stopPropagation();
  ytQueueOpen = !ytQueueOpen;
  renderQueue();
});
$("#yt-queue-head").addEventListener("click", () => { ytQueueOpen = !ytQueueOpen; renderQueue(); });
// Ganze Liste auf eine Playlist ziehen
$("#yt-queue-head").addEventListener("dragstart", (e) => {
  if (!ytQueue) return;
  ytDrag = { videos: ytQueue.items.map((i) => ({ videoId: i.videoId, title: i.title })) };
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData("text/plain", `${ytQueue.items.length} Videos`);
});
$("#yt-queue-head").addEventListener("dragend", () => { clearDropMarks(); setTimeout(() => { ytDrag = null; }, 0); });

// Mehrere Videos nacheinander in eine Playlist (bereits enthaltene werden übersprungen)
async function ytAddMany(pl, videos, position) {
  if (pl.readOnly || !videos?.length) return;
  if (!ytItems.has(pl.id)) await ytLoadItems(pl.id).catch(() => {});
  const inList = new Set((ytItems.get(pl.id) || []).map((i) => i.videoId));
  const todo = videos.filter((v) => !inList.has(v.videoId));
  if (!todo.length) return toast(`Alle schon in „${pl.title}“`);
  const created = [];
  setYtStatus(`Füge ${todo.length} Videos zu „${pl.title}“ hinzu …`);
  try {
    for (const [i, v] of todo.entries()) {
      const pos = position != null ? position + i : undefined;
      created.push((await ytInsert(pl.id, v.videoId, pos)).id);
    }
  } catch (e) {
    toast(e.message, { error: true });
  }
  setYtStatus("");
  await ytAfterChange([pl.id]);
  if (!created.length) return;
  const skipped = videos.length - todo.length;
  toast(`${created.length} Videos zu „${pl.title}“ hinzugefügt${skipped ? ` (${skipped} waren schon drin)` : ""}`, {
    undo: async () => {
      for (const id of created) await ytFetch("playlistItems", { method: "DELETE", params: { id } }).catch(() => {});
      await ytAfterChange([pl.id]);
    },
  });
}

// ---------- Neue Playlist ----------
$("#yt-new").addEventListener("click", () => {
  const row = $("#yt-new-row");
  row.hidden = !row.hidden;
  if (!row.hidden) $("#yt-new-name").focus();
});
async function ytCreatePlaylist() {
  const title = $("#yt-new-name").value.trim();
  if (!title) return;
  try {
    await ytFetch("playlists", {
      method: "POST",
      params: { part: "snippet,status" },
      body: { snippet: { title }, status: { privacyStatus: "private" } },
    });
    $("#yt-new-name").value = "";
    $("#yt-new-row").hidden = true;
    await ytLoadPlaylists();
    renderYoutube();
    toast(`Playlist „${title}“ angelegt (privat)`);
  } catch (e) {
    toast(e.message, { error: true });
  }
}
$("#yt-new-save").addEventListener("click", ytCreatePlaylist);
$("#yt-new-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") ytCreatePlaylist();
  if (e.key === "Escape") $("#yt-new-row").hidden = true;
});

// ---------- Suche ----------
$("#yt-search").addEventListener("input", (e) => {
  ytSearch = e.target.value.trim().toLowerCase();
  renderYoutube();
});

// ---------- Einrichtung, Anmelden, Abmelden ----------
document.querySelectorAll("#yt-setup [data-open]").forEach((b) =>
  b.addEventListener("click", () => chrome.tabs.create({ url: b.dataset.open })));

$("#yt-redirect-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("#yt-redirect").value); toast("Adresse kopiert"); }
  catch { $("#yt-redirect").select(); }
});

$("#yt-client-save").addEventListener("click", async () => {
  const id = $("#yt-client").value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(id)) {
    setYtStatus("Das sieht nicht nach einer Client-ID aus (endet auf .apps.googleusercontent.com).");
    return;
  }
  ytClientId = id;
  await chrome.storage.local.set({ ytClientId });
  ytLoaded = true;
  await ytRefresh(true);
});

$("#yt-signin").addEventListener("click", () => { ytLoaded = true; ytRefresh(true); });
$("#yt-setup-again").addEventListener("click", () => showYtView("setup"));
$("#yt-refresh").addEventListener("click", async () => {
  ytItems.clear();
  await ytRefresh(false);
});
$("#yt-signout").addEventListener("click", async () => {
  if (ytToken) {
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(ytToken)}`, { method: "POST" }).catch(() => {});
  }
  ytToken = null;
  ytItems.clear();
  ytPlaylists = [];
  await chrome.storage.session.remove(["ytToken", "ytTokenExp"]).catch(() => {});
  await chrome.storage.local.remove("ytPlaylistsCache");
  showYtView("login");
  toast("Von YouTube abgemeldet");
});
$("#yt-watchlater").addEventListener("click", async () => {
  const tab = await activeTab();
  chrome.tabs.update(tab.id, { url: "https://www.youtube.com/playlist?list=WL" });
});

// Start: wer zuletzt fertig ist (Einstellungen geladen oder diese Datei), prüft den Modus.
if (window.bcReady) checkYoutubeMode();
