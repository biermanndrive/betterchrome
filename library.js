"use strict";
// ===== Leseliste: Sammlungen + Links aus Supabase ========================

const SITE_ORIGINS = ["https://*/*", "http://*/*"];

let collections = [];
let links = [];
let searchTerm = "";
let editingNote = false;
let hasSiteAccess = false;
let dragLink = null;

const rootOf = (key) => collections.find((c) => c.system_key === key);
// Oberste Listen in deiner Reihenfolge. Die Kanal-Liste gibt es nur im YouTube-Modus.
function rootLists({ withChannels = false } = {}) {
  return collections
    .filter((c) => !c.parent_id && (withChannels || c.system_key !== "channels"))
    .sort((a, b) => a.position - b.position);
}
const colKey = (root) => root.system_key || root.id;   // Schlüssel fürs Auf-/Zuklappen
function rootColOf(collectionId) {
  let c = collectionById(collectionId);
  while (c && c.parent_id) c = collectionById(c.parent_id);
  return c;
}
const childrenOf = (id) => collections.filter((c) => c.parent_id === id).sort((a, b) => a.position - b.position);
const linksIn = (id) => links.filter((l) => l.collection_id === id);
const collectionById = (id) => collections.find((c) => c.id === id);
function rootKeyOf(collectionId) {
  let c = collectionById(collectionId);
  while (c && c.parent_id) c = collectionById(c.parent_id);
  return c?.system_key;
}
function descendantIds(id) {
  return childrenOf(id).flatMap((c) => [c.id, ...descendantIds(c.id)]);
}
function sortLinks(list, key) {
  return key === "reading"
    ? list.slice().sort((a, b) => (a.is_read - b.is_read) || (Date.parse(b.created_at) - Date.parse(a.created_at)))
    : list.slice().sort((a, b) => a.position - b.position);
}

// ---------- Laden ----------
async function loadLibrary() {
  const { libCache } = await chrome.storage.local.get("libCache");
  if (libCache && !collections.length) {
    collections = libCache.collections || [];
    links = libCache.links || [];
    renderLibrary();
  }
  const [c, l] = await Promise.all([
    sb.from("collections").select("*").order("position"),
    sb.from("links").select("*").order("position"),
  ]);
  if (c.error || l.error) {
    console.error(c.error || l.error);
    toast("Leseliste konnte nicht geladen werden", { error: true });
    return;
  }
  collections = c.data;
  links = l.data;
  cacheLibrary();
  renderLibrary();
}
const cacheLibrary = debounce(() => chrome.storage.local.set({ libCache: { collections, links } }), 500);

// ---------- Anzeige ----------
function matches(link, term) {
  if (!term) return true;
  return [link.title, link.url, link.keywords, link.description]
    .some((v) => (v || "").toLowerCase().includes(term));
}

let libRenderTimer = null;
function scheduleRender() {
  clearTimeout(libRenderTimer);
  libRenderTimer = setTimeout(() => { renderLibrary(); if (typeof renderNotes === "function") renderNotes(); }, 60);
}

function renderLibrary() {
  if (editingNote) return;
  const term = searchTerm.toLowerCase();
  const inYt = typeof ytMode !== "undefined" && ytMode;
  const roots = rootLists({ withChannels: inYt });
  if (inYt) {   // Kanäle im YouTube-Modus ganz oben
    const ch = roots.findIndex((r) => r.system_key === "channels");
    if (ch > 0) roots.unshift(...roots.splice(ch, 1));
  }
  const sections = roots.map((root) => {
    const key = root.system_key;
    const ck = colKey(root);
    const groups = [{ col: root, sub: false, items: sortLinks(linksIn(root.id), key) }];
    for (const child of childrenOf(root.id)) {
      const ids = [child.id, ...descendantIds(child.id)];
      groups.push({ col: child, sub: true, items: sortLinks(links.filter((l) => ids.includes(l.collection_id)), key) });
    }
    const filtered = groups.map((g) => ({ ...g, items: g.items.filter((i) => matches(i, term)) }));
    const total = filtered.reduce((n, g) => n + g.items.length, 0);
    const open = term ? total > 0 : !(settings.libCollapsed[ck] ?? (key !== "reading"));

    const sec = el("section", "cat" + (open ? " open" : "") + (key === "channels" ? " channels" : ""));
    const head = el("div", "cat-head");
    const toggle = el("button", "cat-toggle");
    toggle.append(el("span", "cat-name", root.name), el("span", "cat-count", total ? String(total) : ""));
    const add = el("button", "icon-btn");
    add.title = `Aktuellen Tab zu „${root.name}“ hinzufügen`;
    add.setAttribute("aria-label", add.title);
    add.append(icon("plus"));
    add.addEventListener("click", () => addCurrentTab(root));
    const chev = el("button", "icon-btn chev-btn");
    chev.append(icon("chevron"));
    const body = el("div", "cat-body");
    body.hidden = !open;
    const setOpen = (isOpen) => {
      sec.classList.toggle("open", isOpen);
      body.hidden = !isOpen;
      chev.title = isOpen ? "Zuklappen" : "Aufklappen";
      if (!searchTerm) { settings.libCollapsed[ck] = !isOpen; saveSettings(); }
      if (isOpen) limitListHeights();
    };
    chev.title = open ? "Zuklappen" : "Aufklappen";
    toggle.addEventListener("click", () => setOpen(body.hidden));
    chev.addEventListener("click", () => setOpen(body.hidden));
    head.append(toggle, add, chev);
    makeDropZone(head, () => ({ col: root, index: 0 }));
    makeDropZone(body, () => ({ col: root, index: Infinity }));
    // Höchstens 5 Einträge sichtbar, danach wird innerhalb der Liste gescrollt
    const scroller = el("div", "cat-scroll");

    for (const g of filtered) {
      if (g.sub) {
        if (term && !g.items.length) continue;
        const sh = el("div", "sub-head");
        sh.append(el("span", "sub-name", g.col.name), el("span", "cat-count", g.items.length ? String(g.items.length) : ""));
        const sadd = el("button", "icon-btn small");
        sadd.title = `Aktuellen Tab zu „${g.col.name}“ hinzufügen`;
        sadd.setAttribute("aria-label", sadd.title);
        sadd.append(icon("plus"));
        sadd.addEventListener("click", () => addCurrentTab(g.col));
        sh.append(sadd);
        makeDropZone(sh, () => ({ col: g.col, index: 0 }));
        scroller.append(sh);
      }
      if (g.items.length) {
        const ul = el("ul", "entries" + (g.sub ? " nested" : "") + (settings.libView === "cards" ? " as-cards" : ""));
        ul.append(...g.items.map((it) => entryEl(it, key)));
        scroller.append(ul);
      }
    }
    body.append(scroller);
    if (!term && key !== "reading" && key !== "channels") body.append(newFolderButton(root));
    if (!scroller.querySelector(".entries") && !scroller.querySelector(".sub-head")) {
      const hint = key === "channels" ? "Leer – YouTube-Kanäle hierher ziehen oder auf der Kanalseite + klicken."
        : "Leer – mit + den aktuellen Tab hinzufügen.";
      scroller.prepend(el("p", "muted empty", term ? "Keine Treffer." : hint));
    }
    sec.append(head, body);
    return sec;
  });
  $("#library").replaceChildren(...sections);
  limitListHeights();
}

// Jede aufgeklappte Liste zeigt höchstens 5 Lesezeichen; der Rest scrollt in der Liste.
function limitListHeights() {
  requestAnimationFrame(() => {
    document.querySelectorAll("#library .cat-scroll").forEach((box) => {
      const entries = box.querySelectorAll(".entry");
      if (entries.length <= 5 || !box.offsetParent) { box.style.maxHeight = ""; box.classList.remove("capped"); return; }
      const fifth = entries[4];
      const top = box.getBoundingClientRect().top - box.scrollTop;
      const bottom = fifth.getBoundingClientRect().bottom;
      box.style.maxHeight = `${Math.ceil(bottom - top) + 2}px`;
      box.classList.add("capped");
    });
  });
}

function newFolderButton(root) {
  const wrap = el("div", "new-folder");
  const b = el("button", "text-btn small-text", "+ Unterordner");
  b.addEventListener("click", () => {
    const input = el("input", "field note-input");
    input.placeholder = "Name des Unterordners (Enter)";
    wrap.replaceChildren(input);
    input.focus();
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") renderLibrary();
      if (e.key !== "Enter" || !input.value.trim()) return;
      try {
        const row = dbCheck(await sb.from("collections")
          .insert({ parent_id: root.id, name: input.value.trim(), position: childrenOf(root.id).length + 1 })
          .select().single(), "Unterordner anlegen");
        collections.push(row);
        cacheLibrary();
        renderLibrary();
      } catch { /* gemeldet */ }
    });
    input.addEventListener("blur", () => setTimeout(renderLibrary, 150));
  });
  wrap.append(b);
  return wrap;
}

function entryEl(item, rootKey) {
  const li = el("li", "entry" + (item.is_read && rootKey === "reading" ? " is-read" : ""));
  li.tabIndex = 0;
  li.title = item.url;
  li.draggable = true;
  li.addEventListener("dragstart", (e) => {
    dragLink = item;
    e.dataTransfer.effectAllowed = "copyMove";
    e.dataTransfer.setData("text/uri-list", item.url);
    e.dataTransfer.setData("text/plain", item.url);
    li.classList.add("dragging");
  });
  li.addEventListener("dragend", () => {
    li.classList.remove("dragging");
    clearDropMarks();
    setTimeout(() => { dragLink = null; }, 0);
  });
  const after = (e) => e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
  makeDropZone(li,
    (e) => ({ col: collectionById(item.collection_id), before: item, after: after(e) }),
    (e) => (rootKey === "reading" ? "drop-target" : (after(e) ? "drop-after" : "drop-before")));

  let meta;
  const actions = el("div", "entry-actions");
  actions.append(
    iconBtn("pencil", "Stichworte notieren", () => editKeywords(li, meta, item)),
    iconBtn("copy", "Link kopieren", () => copyText(item.url, "Link")),
    iconBtn("trash", "Entfernen", () => removeLink(item)),
  );

  if (settings.libView === "cards") {
    li.classList.add("card-entry");
    li.dataset.id = item.id;
    const imgBox = el("div", "card-img");
    fillCardImage(imgBox, item);
    imgBox.append(actions);
    meta = el("div", "card-body");
    const desc = el("div", "card-desc", item.description || "");
    desc.hidden = !item.description;
    const chips = el("div", "chips");
    const host = el("span", "chip");
    const favImg = el("img");
    favImg.src = faviconUrl(item.url);
    favImg.alt = "";
    host.append(favImg, document.createTextNode(hostOf(item.url)));
    chips.append(host, el("span", "chip accent", ageText(Date.parse(item.created_at))));
    if (rootKey === "reading") chips.append(el("span", "chip" + (item.is_read ? "" : " ok"), item.is_read ? "Gelesen" : "Ungelesen"));
    for (const word of keywordsOf(item)) chips.append(keywordButton(word, "chip kw-chip"));
    meta.append(el("div", "title", item.title || item.url), desc, chips);
    li.append(imgBox, meta);
    requestMeta(item);
  } else {
    const fav = el("div", "fav");
    const img = el("img");
    img.src = faviconUrl(item.url);
    img.alt = "";
    fav.append(img);
    meta = el("div", "meta");
    meta.append(
      el("div", "title", item.title || item.url),
      el("div", "sub", [hostOf(item.url), ageText(Date.parse(item.created_at))].filter(Boolean).join(" · ")),
    );
    const words = keywordsOf(item);
    if (words.length) {
      const line = el("div", "note");
      line.append(...words.map((w) => keywordButton(w, "kw-tag")));
      meta.append(line);
    }
    li.append(fav, meta, actions);
  }

  li.addEventListener("click", (ev) => openLink(item, ev.ctrlKey || ev.metaKey));
  li.addEventListener("auxclick", (ev) => { if (ev.button === 1) openLink(item, true); });
  li.addEventListener("keydown", (ev) => { if (ev.key === "Enter") openLink(item, ev.ctrlKey || ev.metaKey); });
  return li;
}

const keywordsOf = (item) => (item.keywords || "").split(/[\s,;]+/).filter(Boolean);
function keywordButton(word, cls) {
  const b = el("button", cls, word);
  b.title = `Nach „${word}“ filtern`;
  b.addEventListener("click", (ev) => { ev.stopPropagation(); setSearch(word); });
  return b;
}
function setSearch(text) {
  $("#search").value = text;
  searchTerm = text.trim();
  scheduleRender();
}
$("#search").addEventListener("input", (e) => { searchTerm = e.target.value.trim(); scheduleRender(); });

// ---------- Aktionen ----------
async function openLink(item, newTab) {
  if (newTab) await chrome.tabs.create({ url: item.url, active: false });
  else {
    const tab = await activeTab();
    await chrome.tabs.update(tab.id, { url: item.url });
  }
  if (rootKeyOf(item.collection_id) === "reading" && !item.is_read) {
    item.is_read = true;
    sb.from("links").update({ is_read: true }).eq("id", item.id).then(() => {});
    cacheLibrary();
    scheduleRender();
  }
}

async function addLink(col, page, index = 0) {
  if (!page || !isWebUrl(page.url)) {
    toast("Nur Webseiten (http/https) können gespeichert werden", { error: true });
    return null;
  }
  if (linksIn(col.id).some((l) => l.url === page.url)) {
    toast(`Schon in „${col.name}“`);
    return null;
  }
  const list = sortLinks(linksIn(col.id), "x");
  const position = index === Infinity
    ? (list.at(-1)?.position ?? 0) + 1
    : (list[0]?.position ?? 1) - 1;
  try {
    const row = dbCheck(await sb.from("links").insert({
      collection_id: col.id, url: page.url, title: page.title || page.url, position,
      keywords: page.keywords || null,
    }).select().single(), "Speichern");
    links.push(row);
    expandRoot(col.id);
    cacheLibrary();
    renderLibrary();
    toast(`Zu „${col.name}“ hinzugefügt`, { undo: () => removeLink(row, { silent: true }) });
    return row;
  } catch { return null; }
}

async function addCurrentTab(col) {
  const tab = await activeTab();
  // In „YouTube-Kanäle“ landet bei einem Video automatisch dessen Kanal
  if (col.system_key === "channels" && typeof videoIdFrom === "function" && videoIdFrom(tab.url)) {
    try {
      const ch = await ytChannelOfVideo(videoIdFrom(tab.url));
      if (ch) return addLink(col, ch);
    } catch { /* ohne YouTube-Anmeldung: Tab-Adresse nehmen */ }
  }
  await addLink(col, tab);
}

function expandRoot(collectionId) {
  const root = rootColOf(collectionId);
  if (!root) return;
  const ck = colKey(root);
  if (settings.libCollapsed[ck] !== false) {
    settings.libCollapsed[ck] = false;
    saveSettings();
  }
}

async function removeLink(item, { silent = false } = {}) {
  try {
    dbCheck(await sb.from("links").delete().eq("id", item.id), "Entfernen");
    links = links.filter((l) => l.id !== item.id);
    cacheLibrary();
    renderLibrary();
    if (!silent) {
      toast("Entfernt", {
        undo: async () => {
          const row = dbCheck(await sb.from("links").insert(item).select().single(), "Wiederherstellen");
          links.push(row);
          cacheLibrary();
          renderLibrary();
        },
      });
    }
  } catch { /* gemeldet */ }
}

function editKeywords(li, meta, item) {
  editingNote = true;
  li.draggable = false;
  li.classList.add("editing");
  meta.querySelector(".note")?.remove();
  const input = el("input", "note-input");
  input.value = item.keywords || "";
  input.placeholder = "Stichworte, z. B. bvb tickets wichtig";
  meta.append(input);
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    editingNote = false;
    if (save && input.value.trim() !== (item.keywords || "")) {
      item.keywords = input.value.trim() || null;
      const res = await sb.from("links").update({ keywords: item.keywords }).eq("id", item.id);
      if (res.error) toast("Stichworte speichern fehlgeschlagen", { error: true });
      cacheLibrary();
    }
    renderLibrary();
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("blur", () => finish(true));
}

// ---------- Drag & Drop ----------
const draggingExternalLink = (e) => [...e.dataTransfer.types].includes("text/uri-list");

function makeDropZone(node, getTarget, markClass = "drop-target") {
  node.addEventListener("dragover", (e) => {
    if (!dragLink && !draggingExternalLink(e)) return;
    if (typeof ytDrag !== "undefined" && ytDrag && !ytDrag.video) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = dragLink ? "move" : "copy";
    const cls = typeof markClass === "function" ? markClass(e) : markClass;
    if (!node.classList.contains(cls)) { clearDropMarks(); node.classList.add(cls); }
  });
  node.addEventListener("dragleave", (e) => {
    if (!node.contains(e.relatedTarget)) node.classList.remove("drop-before", "drop-after", "drop-target");
  });
  node.addEventListener("drop", async (e) => {
    if (!dragLink && !draggingExternalLink(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const item = dragLink;
    const t = getTarget(e);
    clearDropMarks();
    dragLink = null;
    if (!t.col) return;
    if (item) return moveLink(item, t);
    // Video aus der YouTube-Wiedergabeliste → als Lesezeichen
    const ytv = typeof ytDrag !== "undefined" && ytDrag?.video;
    if (ytv) {
      ytDrag = null;
      return addLink(t.col, { url: `https://www.youtube.com/watch?v=${ytv.videoId}`, title: ytv.title || "YouTube-Video" }, t.index ?? 0);
    }
    const raw = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain") || "")
      .split("\n").map((x) => x.trim()).find((x) => x && !x.startsWith("#"));
    if (isWebUrl(raw)) addLink(t.col, { url: raw, title: raw }, t.index ?? 0);
  });
}

// Neue Position zwischen zwei Nachbarn berechnen
function positionFor(col, t, moving) {
  const list = sortLinks(linksIn(col.id), "x").filter((l) => l.id !== moving.id);
  if (t.before) {
    const i = list.findIndex((l) => l.id === t.before.id);
    const idx = t.after ? i + 1 : i;
    const prev = list[idx - 1], next = list[idx];
    if (prev && next) return (prev.position + next.position) / 2;
    if (next) return next.position - 1;
    if (prev) return prev.position + 1;
    return 0;
  }
  if (t.index === Infinity) return (list.at(-1)?.position ?? 0) + 1;
  return (list[0]?.position ?? 1) - 1;
}

async function moveLink(item, t) {
  if (t.before && t.before.id === item.id) return;
  const old = { collection_id: item.collection_id, position: item.position };
  const next = { collection_id: t.col.id, position: positionFor(t.col, t, item) };
  if (next.collection_id === old.collection_id && rootKeyOf(old.collection_id) === "reading") return;
  if (next.collection_id !== old.collection_id && linksIn(t.col.id).some((l) => l.url === item.url)) {
    return toast(`Schon in „${t.col.name}“`);
  }
  Object.assign(item, next);
  renderLibrary();
  const res = await sb.from("links").update(next).eq("id", item.id);
  if (res.error) {
    Object.assign(item, old);
    renderLibrary();
    return toast("Verschieben fehlgeschlagen", { error: true });
  }
  cacheLibrary();
  expandRoot(t.col.id);
  if (next.collection_id !== old.collection_id) {
    toast(`Verschoben nach „${t.col.name}“`, {
      undo: async () => {
        Object.assign(item, old);
        await sb.from("links").update(old).eq("id", item.id);
        cacheLibrary();
        renderLibrary();
      },
    });
  }
}

// ---------- Kartenansicht ----------
function updateViewToggle() {
  document.body.classList.toggle("view-cards", settings.libView === "cards");
  const label = settings.libView === "cards" ? "Zur Listenansicht wechseln" : "Zur Kartenansicht wechseln";
  $("#view-toggle").title = label;
  $("#view-toggle").setAttribute("aria-label", label);
}
$("#view-toggle").addEventListener("click", async () => {
  settings.libView = settings.libView === "cards" ? "list" : "cards";
  if (settings.libView === "cards" && !hasSiteAccess) {
    hasSiteAccess = await chrome.permissions.request({ origins: SITE_ORIGINS }).catch(() => false);
    if (!hasSiteAccess) toast("Ohne Zugriff auf Webseiten gibt es keine Vorschaubilder");
  }
  updateViewToggle();
  saveSettings();
  renderLibrary();
});

function youtubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) return u.pathname.slice(1, 12);
    if (/(^|\.)youtube\.com$/.test(u.hostname)) {
      if (u.pathname === "/watch") return u.searchParams.get("v");
      const m = u.pathname.match(/^\/(shorts|live)\/([\w-]{11})/);
      if (m) return m[2];
    }
  } catch { /* egal */ }
  return null;
}

function fillCardImage(box, item) {
  box.querySelectorAll("img.preview, img.big-fav").forEach((n) => n.remove());
  const yt = youtubeId(item.url);
  const src = item.image_url || (yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : "");
  const big = faviconUrl(item.url).replace("size=32", "size=64");
  const img = el("img", src ? "preview" : "big-fav");
  img.alt = "";
  img.loading = "lazy";
  img.src = src || big;
  if (src) img.addEventListener("error", () => { img.className = "big-fav"; img.src = big; }, { once: true });
  box.prepend(img);
}

// Vorschaubild/Beschreibung einmalig holen und in der Cloud speichern
const metaTried = new Set();
const metaQueue = [];
let metaActive = 0;
function requestMeta(item) {
  if (item.image_url || item.description || metaTried.has(item.id)) return;
  if (!hasSiteAccess || !isWebUrl(item.url) || youtubeId(item.url)) return;
  metaTried.add(item.id);
  metaQueue.push(item);
  pumpMeta();
}
function pumpMeta() {
  while (metaActive < 4 && metaQueue.length) {
    const item = metaQueue.shift();
    metaActive++;
    fetchMeta(item).finally(() => { metaActive--; pumpMeta(); });
  }
}
async function fetchMeta(item) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(item.url, { signal: ctrl.signal, credentials: "omit" });
    clearTimeout(timer);
    if (!res.ok || !(res.headers.get("content-type") || "").includes("html")) return;
    const doc = new DOMParser().parseFromString((await res.text()).slice(0, 500000), "text/html");
    const pick = (...sels) => {
      for (const sel of sels) {
        const v = doc.querySelector(sel)?.getAttribute("content");
        if (v && v.trim()) return v.trim();
      }
      return "";
    };
    let image = pick('meta[property="og:image"]', 'meta[property="og:image:url"]', 'meta[name="twitter:image"]');
    try { image = image ? new URL(image, item.url).href : ""; } catch { image = ""; }
    const description = pick('meta[property="og:description"]', 'meta[name="description"]',
      'meta[name="twitter:description"]').slice(0, 240);
    if (!image && !description) return;
    item.image_url = image || null;
    item.description = description || null;
    await sb.from("links").update({ image_url: item.image_url, description: item.description }).eq("id", item.id);
    cacheLibrary();
    const card = document.querySelector(`.card-entry[data-id="${item.id}"]`);
    if (card) {
      fillCardImage(card.querySelector(".card-img"), item);
      const d = card.querySelector(".card-desc");
      d.textContent = item.description || "";
      d.hidden = !item.description;
    }
  } catch { /* Seite nicht erreichbar – Karte zeigt das Website-Logo */ }
}

// ---------- Einmaliger Import aus Chrome ----------
// Läuft genau einmal automatisch, solange die Cloud-Leseliste noch leer ist.
async function importFromChromeOnce() {
  const { importedFromChrome } = await chrome.storage.local.get("importedFromChrome");
  if (importedFromChrome || links.length) return;
  toast("Übernehme deine Chrome-Daten in die Cloud …");
  await importFromChrome();
}

async function importFromChrome() {
  const st = { set textContent(v) { /* Fortschritt nur intern */ } };
  try {
    const [syncAll, localAll] = await Promise.all([chrome.storage.sync.get(null), chrome.storage.local.get(null)]);
    const keywords = {};
    for (const src of [syncAll, localAll]) {
      for (const [k, v] of Object.entries(src)) if (k.startsWith("n:") && v && v.u) keywords[v.u] = v.t;
    }
    const oldMeta = localAll.linkMeta || {};
    const rows = [];
    const seen = new Set(links.map((l) => `${l.collection_id}|${l.url}`));
    const push = (col, url, title, extra = {}) => {
      if (!isWebUrl(url) || seen.has(`${col.id}|${url}`)) return;
      seen.add(`${col.id}|${url}`);
      rows.push({
        collection_id: col.id, url, title: title || url,
        keywords: keywords[url] || null,
        description: oldMeta[url]?.desc || null,
        image_url: oldMeta[url]?.img || null,
        position: rows.length,
        is_read: false,
        created_at: new Date().toISOString(),
        ...extra,
      });
    };

    // Chrome-Leseliste
    const rl = await chrome.readingList.query({});
    for (const e of rl) {
      push(rootOf("reading"), e.url, e.title, { is_read: e.hasBeenRead, created_at: new Date(e.creationTime).toISOString() });
    }
    // Lesezeichen-Ordner
    const barId = await getBarId();
    const collect = (n) => (n.children || []).flatMap((c) => (c.url ? [c] : collect(c)));
    for (const [key, name] of [["watch", "Watch List"], ["knowledge", "Knowledge"], ["projects", "Projects"]]) {
      const fid = await findFolder(name, barId);
      if (!fid) continue;
      const root = rootOf(key);
      const [tree] = await chrome.bookmarks.getSubTree(fid);
      for (const n of tree.children || []) {
        if (n.url) { push(root, n.url, n.title, { created_at: new Date(n.dateAdded).toISOString() }); continue; }
        let sub = childrenOf(root.id).find((c) => c.name === n.title);
        if (!sub) {
          sub = dbCheck(await sb.from("collections")
            .insert({ parent_id: root.id, name: n.title, position: childrenOf(root.id).length + 1 }).select().single(), "Unterordner anlegen");
          collections.push(sub);
        }
        for (const b of collect(n)) push(sub, b.url, b.title, { created_at: new Date(b.dateAdded).toISOString() });
      }
    }
    st.textContent = `Übertrage ${rows.length} Links …`;
    for (let i = 0; i < rows.length; i += 200) {
      dbCheck(await sb.from("links").insert(rows.slice(i, i + 200)), "Links übertragen");
    }

    // Quick Notes (nur wenn die Cloud-Notiz noch leer ist)
    const pick = [syncAll.notes, localAll.notes].filter(Boolean).sort((a, b) => b.ts - a.ts)[0];
    let notesDone = false;
    if (pick?.text && !$("#notes").value.trim()) {
      dbCheck(await sb.from("quick_notes").upsert({ user_id: currentUser.id, content: pick.text }), "Quick Notes übertragen");
      notesDone = true;
    }
    // To-Dos (nur wenn in der Cloud noch keine sind)
    let todoCount = 0;
    const oldTodos = syncAll.todos || localAll.todos || [];
    if (oldTodos.length && !todos.length) {
      dbCheck(await sb.from("todos").insert(oldTodos.map((t, i) => ({
        text: t.text, done: !!t.done, position: i, done_at: t.done ? new Date().toISOString() : null,
      }))), "To-Dos übertragen");
      todoCount = oldTodos.length;
    }

    await Promise.all([loadLibrary(), loadQuickNote(), loadTodos()]);
    toast(`Übernommen: ${rows.length} Links${todoCount ? `, ${todoCount} To-Dos` : ""}${notesDone ? ", Quick Notes" : ""}.`);
    chrome.storage.local.set({ importedFromChrome: Date.now() });
  } catch (e) {
    console.error(e);
    toast("Übernahme der Chrome-Daten fehlgeschlagen – wird beim nächsten Öffnen erneut versucht", { error: true });
  }
}
