"use strict";
// ===== Fenster-System, untere Leiste, Einstellungen-Fenster ================

const WIN_LABELS = { capture: "Inbox & Quick Notes", library: "Leselisten & Notes / YouTube" };
const DOCK_LABELS = {
  calendar: "Kalender", translator: "Übersetzer", shortcuts: "Shortcuts", todo: "To-Do",
  timer: "Timer", calc: "Taschenrechner",
  reminders: "Erinnerungen & Health", youtube: "YouTube", notes: "Quick Notes", inbox: "Inbox",
};
const PANE_IDS = ["calendar", "translator", "shortcuts", "todo", "timer", "reminders"];
const MIN_WIN = 56;

const mainEl = $("#main");
const dock = document.querySelector(".dock");
let dockState = { pane: "calendar", collapsed: false };
let zTop = 1;

const winEl = (id) => $(`#win-${id}`);
const isWinVisible = (id) => settings.windows.find((w) => w.id === id)?.visible !== false;

// ---------- Fenster anordnen ----------
function applyLayout() {
  mainEl.querySelectorAll(":scope > .resizer").forEach((r) => r.remove());
  const visible = settings.windows.filter((w) => w.visible);
  // Die Leseliste füllt den Rest; ist sie aus, füllt das unterste Fenster.
  const fillId = visible.some((w) => w.id === "library") ? "library" : visible.at(-1)?.id;

  for (const w of settings.windows) {
    const node = winEl(w.id);
    node.hidden = !w.visible;
    mainEl.append(node);
    node.classList.toggle("fill", w.id === fillId);
    node.style.height = w.id === fillId ? "" : `${settings.heights[w.id] || 140}px`;
  }
  // Griffe zwischen sichtbaren Fenstern
  const shown = visible.map((w) => winEl(w.id));
  for (let i = 0; i < shown.length - 1; i++) {
    const r = el("div", "resizer");
    r.title = "Ziehen, um die Größe zu ändern";
    shown[i].after(r);
    attachResizer(r, shown[i], shown[i + 1]);
  }
  document.documentElement.style.setProperty("--stage-h", `${settings.heights.stage || 282}px`);
  document.documentElement.style.setProperty("--notes-h", `${settings.heights.notesSec || 150}px`);
  document.documentElement.style.setProperty("--ytlib-h", `${settings.heights.ytLib || 220}px`);
  setCaptureTab(settings.captureTab, false);
  applyDockNav();
}

// ---------- Inbox / Quick Notes: Tabs im gemeinsamen Fenster ----------
function setCaptureTab(tab, save = true) {
  settings.captureTab = tab === "notes" ? "notes" : "inbox";
  const isNotes = settings.captureTab === "notes";
  document.querySelectorAll("#win-capture .tab").forEach((b) => {
    const on = b.dataset.tab === settings.captureTab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  });
  $("#tab-inbox").hidden = isNotes;
  $("#tab-notes").hidden = !isNotes;
  $("#notes-status").hidden = !isNotes;
  $("#capture-reload").title = isNotes ? "Quick Notes neu laden" : "Neue Inbox-Einträge abrufen";
  if (typeof updateCaptureSave === "function") updateCaptureSave();
  applyDockNavState();
  if (save) {
    saveSettings();
    if (isNotes) $("#notes").focus();
    else if (typeof markInboxSeen === "function") markInboxSeen();
  }
}
document.querySelectorAll("#win-capture .tab").forEach((b) =>
  b.addEventListener("click", () => setCaptureTab(b.dataset.tab)));

$("#capture-reload").addEventListener("click", () => {
  if (settings.captureTab === "notes") loadQuickNote({ force: true, announce: true });
  else loadInbox({ quiet: false });
});
$("#capture-save").addEventListener("click", () => {
  if (settings.captureTab === "notes") saveQuickNoteToNotes();
  else saveInboxToNotes();
});

// Zieh-Griffe innerhalb eines Fensters (Notes-Bereich, Leselisten im YouTube-Modus)
function attachInnerSplit(handle, target, key, cssVar, min = 70) {
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startH = target().getBoundingClientRect().height;
    const maxH = winEl("library").clientHeight - 110;
    handle.classList.add("active");
    document.body.classList.add("resizing");
    const move = (ev) => {
      const h = Math.max(min, Math.min(maxH, startH - (ev.clientY - startY)));
      document.documentElement.style.setProperty(cssVar, `${h}px`);
      settings.heights[key] = Math.round(h);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.classList.remove("active");
      document.body.classList.remove("resizing");
      saveSettings();
      if (typeof limitListHeights === "function") limitListHeights();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
  });
}
attachInnerSplit($("#notes-split"), () => $("#notes-sec"), "notesSec", "--notes-h", 44);
attachInnerSplit($("#yt-split"), () => $("#lib-card"), "ytLib", "--ytlib-h", 90);

// Ziehen am Griff: das feste Fenster darüber (oder darunter) ändert die Höhe.
function attachResizer(handle, above, below) {
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const target = above.classList.contains("fill") ? below : above;
    const sign = target === above ? 1 : -1;
    const id = target.dataset.win;
    const startY = e.clientY;
    const startH = target.getBoundingClientRect().height;
    const maxH = mainEl.clientHeight - 90;
    handle.classList.add("active");
    document.body.classList.add("resizing");
    const move = (ev) => {
      const h = Math.max(MIN_WIN, Math.min(maxH, startH + sign * (ev.clientY - startY)));
      target.style.height = `${h}px`;
      settings.heights[id] = Math.round(h);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.classList.remove("active");
      document.body.classList.remove("resizing");
      saveSettings();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
  });
}

// Griff über dem Werkzeugbereich
(function () {
  const handle = $("#dock-resizer");
  handle.addEventListener("pointerdown", (e) => {
    if (dockState.collapsed) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startH = $("#stage").getBoundingClientRect().height;
    handle.classList.add("active");
    document.body.classList.add("resizing");
    const move = (ev) => {
      const h = Math.max(180, Math.min(window.innerHeight - 260, startH - (ev.clientY - startY)));
      document.documentElement.style.setProperty("--stage-h", `${h}px`);
      settings.heights.stage = Math.round(h);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.classList.remove("active");
      document.body.classList.remove("resizing");
      saveSettings();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
  });
})();

function setWindowVisible(id, visible) {
  const w = settings.windows.find((x) => x.id === id);
  if (w) w.visible = visible;
  applyLayout();
  saveSettings();
  if (id === "capture" && visible && typeof markInboxSeen === "function") markInboxSeen();
}

// ---------- Untere Leiste ----------
const navEl = $("#dock-nav");
const navItem = (id) => navEl.querySelector(`[data-nav="${id}"]`);

function applyDockNav() {
  const gear = $("#settings-open");
  let spacer = navEl.querySelector(".spacer");
  if (!spacer) spacer = el("span", "spacer");
  const left = settings.dock.filter((d) => d.side !== "right");
  const right = settings.dock.filter((d) => d.side === "right");
  for (const d of left) navEl.insertBefore(navItem(d.id), gear);
  navEl.insertBefore(spacer, gear);
  for (const d of right) navEl.insertBefore(navItem(d.id), gear);
  for (const d of settings.dock) navItem(d.id).hidden = !d.visible;
  applyDockNavState();
}
function applyDockNavState() {
  const cap = isWinVisible("capture");
  navItem("notes").classList.toggle("active", cap && settings.captureTab === "notes");
  navItem("inbox").classList.toggle("active", cap && settings.captureTab === "inbox");
}

function applyDock(animate = true) {
  dock.classList.toggle("collapsed", dockState.collapsed);
  $("#dock-resizer").hidden = dockState.collapsed;
  for (const id of PANE_IDS) {
    navItem(id).classList.toggle("active", !dockState.collapsed && dockState.pane === id);
  }
  document.querySelectorAll(".pane.overlay").forEach((pane) => {
    const open = pane.id === `pane-${dockState.pane}`;
    const wasOpen = pane.classList.contains("open");
    if (!animate) pane.style.transition = "none";
    if (open && !wasOpen) pane.style.zIndex = String(++zTop);
    if (!open && wasOpen) {
      pane.classList.add("closing");
      setTimeout(() => pane.classList.remove("closing"), 300);
    }
    pane.classList.toggle("open", open);
    if (!animate) { void pane.offsetWidth; pane.style.transition = ""; }
  });
  if (!dockState.collapsed) {
    const focusId = { translator: "#tr-in", todo: "#todo-input" }[dockState.pane];
    if (focusId) setTimeout(() => $(focusId).focus(), animate ? 260 : 0);
  }
}

for (const id of PANE_IDS) {
  navItem(id).addEventListener("click", () => {
    if (dockState.pane === id) dockState.collapsed = !dockState.collapsed;
    else dockState = { pane: id, collapsed: false };
    applyDock();
  });
}
// Inbox- und Notes-Symbol: Fenster mit dem passenden Tab öffnen – nochmal klicken schließt es.
function toggleCapture(tab) {
  if (isWinVisible("capture") && settings.captureTab === tab) return setWindowVisible("capture", false);
  if (!isWinVisible("capture")) setWindowVisible("capture", true);
  setCaptureTab(tab);
}
navItem("notes").addEventListener("click", () => toggleCapture("notes"));
// Taschenrechner: eigenes kleines Fenster (auch per Strg+Umschalt+1)
navItem("calc").addEventListener("click", () => chrome.runtime.sendMessage({ type: "bc-calc" }).catch(() => {}));
navItem("inbox").addEventListener("click", () => toggleCapture("inbox"));

// ---------- Erinnerungen (Mitteilungen) ----------
function bcNotify(title, message) {
  chrome.runtime.sendMessage({ type: "bc-notify", title, message, mode: settings.notify }).catch(() => {});
}

// ---------- Einstellungen-Fenster ----------
function openSettings() {
  renderSettingsLists();
  renderListSettings();
  if (typeof renderToolSettings === "function") renderToolSettings();
  const shortsRow = el("div", "row set-switch-row");
  shortsRow.append(el("span", "grow", "Shorts ausblenden"), makeSwitch(settings.youtube?.hideShorts !== false, "YouTube Shorts ausblenden", (v) => {
    settings.youtube = { ...(settings.youtube || {}), hideShorts: v };
    saveSettings();
  }));
  $("#set-yt-shorts").replaceChildren(shortsRow);
  const igRow = el("div", "row set-switch-row");
  igRow.append(el("span", "grow", "Spulleiste für Reels"), makeSwitch(settings.instagram?.seekBar !== false, "Instagram-Spulleiste", (v) => {
    settings.instagram = { ...(settings.instagram || {}), seekBar: v };
    saveSettings();
  }));
  $("#set-ig-seek").replaceChildren(igRow);
  document.querySelectorAll('input[name="notify"]').forEach((r) => { r.checked = r.value === settings.notify; });
  $("#set-fn-url").value = `${BC_CONFIG.url}/functions/v1/inbox`;
  $("#set-account").textContent = currentUser?.email || "";
  $("#set-token-box").hidden = true;
  $("#set-token-hint").hidden = true;
  refreshTokenInfo();
  $("#settings").hidden = false;
}
function closeSettings() { $("#settings").hidden = true; }
$("#settings-open").addEventListener("click", openSettings);
$("#settings-close").addEventListener("click", closeSettings);
$("#settings").addEventListener("click", (e) => { if (e.target.id === "settings") closeSettings(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#settings").hidden) closeSettings(); });

function makeSwitch(checked, label, onChange) {
  const lab = el("label", "switch");
  lab.title = label;
  const input = el("input");
  input.type = "checkbox";
  input.checked = checked;
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () => onChange(input.checked));
  lab.append(input, el("span", "switch-track"));
  return lab;
}

// Liste mit Ziehen + Pfeilen umsortieren
function renderSortable(listEl, items, { label, onChange, extra }) {
  let dragIdx = null;
  listEl.replaceChildren(...items.map((item, idx) => {
    const li = el("li", "set-item");
    li.draggable = true;
    const name = el("span", "set-name", label(item));
    const up = el("button", "chev", "‹");
    up.title = "Nach oben";
    up.setAttribute("aria-label", "Nach oben");
    up.style.transform = "rotate(90deg)";
    up.disabled = idx === 0;
    up.addEventListener("click", () => { move(idx, idx - 1); });
    const down = el("button", "chev", "›");
    down.title = "Nach unten";
    down.setAttribute("aria-label", "Nach unten");
    down.style.transform = "rotate(90deg)";
    down.disabled = idx === items.length - 1;
    down.addEventListener("click", () => { move(idx, idx + 1); });
    li.append(name);
    if (extra) li.append(extra(item));
    li.append(up, down, makeSwitch(item.visible, `${label(item)} anzeigen`, (v) => { item.visible = v; onChange(); }));
    li.addEventListener("dragstart", (e) => { dragIdx = idx; e.dataTransfer.effectAllowed = "move"; li.classList.add("dragging"); });
    li.addEventListener("dragend", () => li.classList.remove("dragging"));
    li.addEventListener("dragover", (e) => { if (dragIdx !== null) { e.preventDefault(); li.classList.add("drop-target"); } });
    li.addEventListener("dragleave", () => li.classList.remove("drop-target"));
    li.addEventListener("drop", (e) => { e.preventDefault(); li.classList.remove("drop-target"); if (dragIdx !== null) move(dragIdx, idx); dragIdx = null; });
    return li;
  }));
  function move(from, to) {
    if (to < 0 || to >= items.length || from === to) return;
    const [x] = items.splice(from, 1);
    items.splice(to, 0, x);
    onChange();
  }
}

function renderSettingsLists() {
  renderSortable($("#set-windows"), settings.windows, {
    label: (w) => WIN_LABELS[w.id],
    onChange: () => { applyLayout(); saveSettings(); renderSettingsLists(); },
  });
  renderSortable($("#set-dock"), settings.dock, {
    label: (d) => DOCK_LABELS[d.id],
    extra: (d) => {
      const seg = el("span", "side-seg");
      for (const side of ["left", "right"]) {
        const b = el("button", "side-btn" + ((d.side || "left") === side ? " on" : ""), side === "left" ? "Links" : "Rechts");
        b.addEventListener("click", () => { d.side = side; applyDockNav(); saveSettings(); renderSettingsLists(); });
        seg.append(b);
      }
      return seg;
    },
    onChange: () => { applyDockNav(); saveSettings(); renderSettingsLists(); },
  });
}

// ---------- Leselisten verwalten ----------
function renderListSettings() {
  const roots = rootLists({ withChannels: true });
  $("#set-lists").replaceChildren(...roots.map((c, idx) => {
    const li = el("li", "set-item list-item");
    const input = el("input", "set-input");
    input.value = c.name;
    input.setAttribute("aria-label", "Name der Liste");
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); if (e.key === "Escape") { input.value = c.name; input.blur(); } });
    input.addEventListener("change", () => renameList(c, input.value));
    const count = el("span", "muted set-count", String(links.filter((l) => [c.id, ...descendantIds(c.id)].includes(l.collection_id)).length));
    const up = el("button", "chev", "‹");
    up.title = "Nach oben";
    up.style.transform = "rotate(90deg)";
    up.disabled = idx === 0;
    up.addEventListener("click", () => moveList(roots, idx, idx - 1));
    const down = el("button", "chev", "›");
    down.title = "Nach unten";
    down.style.transform = "rotate(90deg)";
    down.disabled = idx === roots.length - 1;
    down.addEventListener("click", () => moveList(roots, idx, idx + 1));
    const fixed = c.system_key === "reading" || c.system_key === "channels";
    const del = iconBtn("trash", fixed ? "Diese Liste bleibt immer erhalten" : `„${c.name}“ löschen`, () => {
      if (!del.classList.contains("confirm")) {
        del.classList.add("confirm");
        del.title = "Nochmal klicken zum Löschen";
        del.replaceChildren(document.createTextNode("Löschen?"));
        setTimeout(() => { if (del.isConnected) renderListSettings(); }, 4000);
        return;
      }
      deleteList(c);
    }, "act set-del");
    del.disabled = fixed;
    li.append(input, count, up, down, del);
    return li;
  }));
}

async function renameList(c, name) {
  name = name.trim();
  if (!name || name === c.name) return renderListSettings();
  const old = c.name;
  c.name = name;
  renderLibrary();
  const res = await sb.from("collections").update({ name }).eq("id", c.id);
  if (res.error) { c.name = old; renderLibrary(); renderListSettings(); return toast("Umbenennen fehlgeschlagen", { error: true }); }
  cacheLibrary();
  toast(`Umbenannt in „${name}“`);
}

async function moveList(roots, from, to) {
  if (to < 0 || to >= roots.length) return;
  const list = roots.slice();
  const [x] = list.splice(from, 1);
  list.splice(to, 0, x);
  list.forEach((c, i) => { c.position = i + 1; });
  renderLibrary();
  renderListSettings();
  cacheLibrary();
  const results = await Promise.all(list.map((c) => sb.from("collections").update({ position: c.position }).eq("id", c.id)));
  if (results.some((r) => r.error)) toast("Reihenfolge speichern fehlgeschlagen", { error: true });
}

async function addList() {
  const input = $("#set-list-new");
  const name = input.value.trim();
  if (!name) return input.focus();
  const position = Math.max(0, ...rootLists({ withChannels: false }).map((c) => c.position)) + 1;
  try {
    const row = dbCheck(await sb.from("collections").insert({ name, position }).select().single(), "Liste anlegen");
    collections.push(row);
    input.value = "";
    cacheLibrary();
    renderLibrary();
    renderListSettings();
    toast(`Liste „${name}“ angelegt`);
  } catch { /* gemeldet */ }
}
$("#set-list-add").addEventListener("click", addList);
$("#set-list-new").addEventListener("keydown", (e) => { if (e.key === "Enter") addList(); });

async function deleteList(c) {
  const ids = [c.id, ...descendantIds(c.id)];
  const cols = collections.filter((x) => ids.includes(x.id))
    .sort((a, b) => (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0));
  const removedLinks = links.filter((l) => ids.includes(l.collection_id));
  try {
    dbCheck(await sb.from("collections").delete().eq("id", c.id), "Liste löschen");
  } catch { return renderListSettings(); }
  collections = collections.filter((x) => !ids.includes(x.id));
  links = links.filter((l) => !ids.includes(l.collection_id));
  cacheLibrary();
  renderLibrary();
  renderListSettings();
  toast(`„${c.name}“ gelöscht (${removedLinks.length} Links)`, {
    undo: async () => {
      // Elternordner zuerst, dann Unterordner (nach Tiefe), dann die Links
      const depth = (x) => { let d = 0, p = x; while (p.parent_id) { d++; p = cols.find((y) => y.id === p.parent_id) || {}; } return d; };
      for (const col of cols.slice().sort((a, b) => depth(a) - depth(b))) {
        dbCheck(await sb.from("collections").insert(col), "Wiederherstellen");
      }
      for (let i = 0; i < removedLinks.length; i += 200) {
        dbCheck(await sb.from("links").insert(removedLinks.slice(i, i + 200)), "Wiederherstellen");
      }
      collections.push(...cols);
      links.push(...removedLinks);
      cacheLibrary();
      renderLibrary();
      if (!$("#settings").hidden) renderListSettings();
    },
  });
}

document.querySelectorAll('input[name="notify"]').forEach((r) => r.addEventListener("change", () => {
  if (r.checked) { settings.notify = r.value; saveSettings(); }
}));
$("#notify-test").addEventListener("click", () =>
  bcNotify("Better Chrome", "So sehen deine Erinnerungen aus."));

// ---------- iPhone-Schlüssel ----------
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function refreshTokenInfo() {
  const res = await sb.from("api_tokens").select("created_at, last_used_at").eq("name", "iPhone").maybeSingle();
  const info = $("#set-token-info");
  if (!res.data) { info.textContent = "Noch kein Schlüssel."; return; }
  const used = res.data.last_used_at ? `zuletzt benutzt ${ageText(Date.parse(res.data.last_used_at))}` : "noch nicht benutzt";
  info.textContent = `Schlüssel aktiv, ${used}.`;
}

$("#set-fn-copy").addEventListener("click", () => copyText($("#set-fn-url").value, "Adresse"));
$("#set-token-copy").addEventListener("click", () => copyText($("#set-token").value, "Schlüssel"));
$("#set-token-new").addEventListener("click", async () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 32);
  try {
    dbCheck(await sb.from("api_tokens").delete().eq("name", "iPhone"), "Alten Schlüssel löschen");
    dbCheck(await sb.from("api_tokens").insert({ name: "iPhone", token_hash: await sha256Hex(token) }), "Schlüssel speichern");
    $("#set-token").value = token;
    $("#set-token-box").hidden = false;
    $("#set-token-hint").hidden = false;
    refreshTokenInfo();
  } catch { /* Meldung kam schon */ }
});

$("#set-signout").addEventListener("click", async () => {
  await sb.auth.signOut();
  location.reload();
});
