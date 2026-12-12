"use strict";
// ===== Better Chrome · Startseite (neuer Tab) =============================
// Ebene 1: ruhige Startseite (Uhr, Begrüßung, Datum, Suche, 5 Shortcuts).
// Ebene 2: Dashboard – Runterscrollen, Klick ins untere Drittel oder Pfeil nach unten.
// Teilt Anmeldung, Daten und Einstellungen mit der Seitenleiste.

const H = () => settings.home;

// ================= Szenen (wie Fokus am iPhone) =================
const scenes = () => (Array.isArray(H().scenes) && H().scenes.length ? H().scenes : (H().scenes = structuredClone(DEFAULT_SETTINGS.home.scenes)));
const curScene = () => scenes().find((sc) => sc.id === H().mode) || scenes()[0];
// Hintergrund der aktiven Szene: eigener (scene.bg) oder der von Default (Felder direkt in settings.home)
const BG = () => { const sc = curScene(); return sc.id !== "default" && sc.bg ? sc.bg : H(); };
// Welches Dashboard die aktive Szene zeigt (home_widgets.mode)
const sceneDashMode = () => { const sc = curScene(); return sc.id !== "default" && sc.dash === "own" ? sc.id : "default"; };
const dayKeyHome = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ================= Uhr, Begrüßung, Datum =================
function isoWeekOf(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / 86400000 + 1) / 7);
}
function greetingText(now = new Date()) {
  const h = now.getHours();
  const g = h >= 5 && h < 11 ? "Guten Morgen" : h < 17 && h >= 11 ? "Hallo" : h >= 17 && h < 22 ? "Guten Abend" : "Gute Nacht";
  const name = (H().name || "").trim();
  return `${g}${name ? `, ${name}` : ""}`;
}
const dateText = (now = new Date()) =>
  `${now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })} · KW ${isoWeekOf(now)}`;

function tick() {
  const now = new Date();
  $("#clock").textContent = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  $("#greeting").textContent = greetingText(now);
  $("#date").textContent = dateText(now);
  updateDashHeader();
  if (typeof rerenderType === "function" && grid) {
    rerenderType("worldclock");
    // Claude-Limits nur nachladen, während das Dashboard zu sehen ist (Abruf höchstens alle 3 Min.)
    if (view === "dash" && !document.hidden) rerenderType("claude");
  }
}
function startClock() {
  tick();
  setTimeout(() => { tick(); setInterval(tick, 60000); }, 60000 - (Date.now() % 60000) + 50);
}

// Begrüßung und Uhr sind Widgets im Dashboard – jede Minute neu zeichnen
function updateDashHeader() {
  if (typeof rerenderType === "function" && grid) { rerenderType("greeting"); rerenderType("clock"); }
}

// ================= Hintergrund =================
// Mitgelieferte Bilder (Ordner wallpapers/, Vorschaubilder in wallpapers/thumbs/).
// Neue Bilder: Datei als .webp ablegen und hier eintragen.
const WALLPAPERS = [
  { id: "bergtal", name: "Bergtal" },
  { id: "gipfel", name: "Gipfel" },
  { id: "abendlager", name: "Abendlager" },
];
let shownWallpaper = null; // gerade angezeigtes Galerie-Bild (für die Markierung in den Einstellungen)

async function pickWallpaper() {
  const h = BG();
  const ids = WALLPAPERS.map((w) => w.id);
  if (h.bgRotate === "day") {
    const d = new Date();
    const dayNo = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    return ids[dayNo % ids.length];
  }
  if (h.bgRotate === "tab") {
    // Bei jedem neuen Tab ein anderes Bild als beim letzten Mal
    const { homeBgLast } = await chrome.storage.local.get("homeBgLast");
    const pool = ids.length > 1 ? ids.filter((id) => id !== homeBgLast) : ids;
    const id = pool[Math.floor(Math.random() * pool.length)];
    chrome.storage.local.set({ homeBgLast: id }).catch(() => {});
    return id;
  }
  return ids.includes(h.gallery) ? h.gallery : ids[0];
}

function setBackground(url, meta) {
  const bg = $("#bg");
  if (!url) {
    bg.style.backgroundImage = "";
    bg.classList.add("gradient", "ready");
    $("#credit").hidden = true;
    return;
  }
  const img = new Image();
  img.onload = () => {
    bg.classList.remove("gradient");
    bg.style.backgroundImage = `url("${url}")`;
    bg.classList.add("ready");
  };
  img.onerror = () => setBackground(null);
  img.src = url;
  const credit = $("#credit");
  credit.hidden = !meta?.copyright;
  if (meta?.copyright) { credit.textContent = meta.copyright; credit.href = meta.link || "https://www.bing.com/"; }
}

async function applyBackground() {
  const bgc = BG();
  const mode = bgc.background;
  if (mode === "gradient") return setBackground(null);
  if (mode === "gallery") {
    shownWallpaper = await pickWallpaper();
    if (!$("#hs").hidden) renderHomeSettings();
    return setBackground(`wallpapers/${shownWallpaper}.webp`);
  }
  if (mode === "custom") {
    // Eigene Bilder je Szene lokal merken (höchstens 4), sonst aus Supabase laden
    const path = bgc.customBg;
    const { homeBgCustoms = {}, homeBgCustom } = await chrome.storage.local.get(["homeBgCustoms", "homeBgCustom"]);
    if (homeBgCustom?.path && !homeBgCustoms[homeBgCustom.path]) homeBgCustoms[homeBgCustom.path] = { dataUrl: homeBgCustom.dataUrl, at: Date.now() };
    if (path && homeBgCustoms[path]) return setBackground(homeBgCustoms[path].dataUrl);
    if (path && currentUser) {
      const r = await sb.storage.from("wallpapers").download(path);
      if (!r.error) {
        const dataUrl = await blobToDataUrl(r.data);
        rememberCustomBg(homeBgCustoms, path, dataUrl);
        return setBackground(dataUrl);
      }
    }
    return setBackground(null);
  }
  // Foto des Tages (Bing), einmal pro Tag
  const { homeBgDaily } = await chrome.storage.local.get("homeBgDaily");
  if (homeBgDaily) setBackground(homeBgDaily.url, homeBgDaily);
  if (homeBgDaily?.day === dayKeyHome()) return;
  try {
    const res = await fetch("https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=de-DE");
    const img = (await res.json()).images?.[0];
    if (!img) throw new Error("kein Bild");
    const wide = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) > 1920;
    const url = "https://www.bing.com" + (wide ? img.url.replace(/_\d+x\d+\./, "_UHD.") : img.url);
    const meta = { day: dayKeyHome(), url, copyright: img.copyright || "", link: img.copyrightlink || "" };
    chrome.storage.local.set({ homeBgDaily: meta });
    setBackground(url, meta);
  } catch (e) {
    console.warn("Foto des Tages", e);
    if (!homeBgDaily) setBackground(null);
  }
}

function rememberCustomBg(store, path, dataUrl) {
  store[path] = { dataUrl, at: Date.now() };
  const keep = Object.entries(store).sort((a, b) => b[1].at - a[1].at).slice(0, 4);
  chrome.storage.local.set({ homeBgCustoms: Object.fromEntries(keep) }).catch(() => {});
  chrome.storage.local.remove("homeBgCustom").catch(() => {});
}
const blobToDataUrl = (blob) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(fr.result);
  fr.onerror = rej;
  fr.readAsDataURL(blob);
});

// Eigenes Bild: auf max. 3840 px verkleinern, in Supabase ablegen, lokal merken
async function useCustomImage(file) {
  if (!currentUser) return toast("Bitte zuerst in der Seitenleiste anmelden", { error: true });
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 3840 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  const path = `${currentUser.id}/custom-${Date.now()}.jpg`;
  toast("Lade Bild hoch …");
  const up = await sb.storage.from("wallpapers").upload(path, blob, { contentType: "image/jpeg" });
  if (up.error) return toast("Hochladen fehlgeschlagen", { error: true });
  // Altes Bild nur löschen, wenn keine andere Szene es noch nutzt
  const old = BG().customBg;
  const usedElsewhere = old && [H(), ...scenes().map((sc) => sc.bg).filter(Boolean)].filter((b) => b !== BG() && b.customBg === old).length;
  if (old && !usedElsewhere) sb.storage.from("wallpapers").remove([old]).catch(() => {});
  const dataUrl = await blobToDataUrl(blob);
  const { homeBgCustoms = {} } = await chrome.storage.local.get("homeBgCustoms");
  rememberCustomBg(homeBgCustoms, path, dataUrl);
  BG().customBg = path;
  BG().background = "custom";
  saveSettings();
  renderHomeSettings();
  setBackground(dataUrl);
  toast("Hintergrund gespeichert");
}

// ================= Oben: Szenen und Knöpfe =================
function renderModes() {
  const box = $("#modes");
  const active = curScene().id;
  box.replaceChildren(...scenes().map((sc) => {
    const b = el("button", sc.id === active ? "on" : "", sc.name || "Szene");
    b.setAttribute("role", "tab");
    b.dataset.mode = sc.id;
    b.setAttribute("aria-selected", String(sc.id === active));
    b.addEventListener("click", () => switchScene(sc.id));
    b.addEventListener("dblclick", () => openScenes());
    return b;
  }));
  const edit = el("button", "modes-edit");
  edit.title = "Szenen anpassen";
  edit.setAttribute("aria-label", "Szenen anpassen");
  edit.append(icon("pencil"));
  edit.addEventListener("click", openScenes);
  box.append(edit);
}
function switchScene(id) {
  if (H().mode === id && curScene().id === id) return;
  const prevDash = sceneDashMode();
  H().mode = id;
  saveSettings();
  renderModes();
  applyBackground();
  if (!$("#hs").hidden) renderHomeSettings();
  if (typeof dashReady !== "undefined" && dashReady) {
    if (editing) setEditing(false);
    if (sceneDashMode() !== prevDash) loadWidgets(); else updateDashScene();
  }
}
// Kopfzeile des Dashboards: welche Szene, welches Dashboard
function updateDashScene() {
  const sc = curScene();
  const label = $("#dash-scene");
  if (sc.id === "default") { label.textContent = ""; return; }
  label.textContent = sc.dash === "own" ? `Szene „${sc.name}“ · eigenes Dashboard` : `Szene „${sc.name}“ · Dashboard von ${scenes()[0].name}`;
}

// ---------- Szenen anpassen ----------
function openScenes() { renderScenes(); $("#sc").hidden = false; }
function closeScenes() { $("#sc").hidden = true; }
function sceneById(id) { return scenes().find((sc) => sc.id === id); }
function renderScenes() {
  const list = scenes();
  $("#sc-list").replaceChildren(...list.map((sc0, i) => {
    const id = sc0.id;
    const sc = new Proxy({}, { get: (_, k) => sceneById(id)?.[k], set: (_, k, v) => { const o = sceneById(id); if (o) o[k] = v; return true; } });
    const row = el("div", "sc-row" + (id === curScene().id ? " active" : ""));
    const isDefault = sc.id === "default";
    const name = el("input", "field sc-name");
    name.value = sc.name || "";
    name.placeholder = "Name";
    const saveName = debounce(() => saveSettings(), 400);
    name.addEventListener("input", () => { sc.name = name.value.trim() || (isDefault ? "Default" : "Szene"); renderModes(); updateDashScene(); saveName(); });
    const bgSel = el("select", "field sc-sel");
    const dashSel = el("select", "field sc-sel");
    if (isDefault) {
      bgSel.append(new Option("Grundlage", "base")); bgSel.disabled = true;
      dashSel.append(new Option("Grundlage", "base")); dashSel.disabled = true;
    } else {
      bgSel.append(new Option(`Wie ${list[0].name}`, "default"), new Option("Eigener", "own"));
      bgSel.value = sc.bg ? "own" : "default";
      bgSel.addEventListener("change", () => setSceneBg(sceneById(id), bgSel.value === "own"));
      dashSel.append(new Option(`Wie ${list[0].name}`, "default"), new Option("Eigenes", "own"));
      dashSel.value = sc.dash === "own" ? "own" : "default";
      dashSel.addEventListener("change", () => setSceneDash(sceneById(id), dashSel.value === "own"));
    }
    const cellBg = el("label", "sc-cell"); cellBg.append(el("span", "muted", "Hintergrund"), bgSel);
    const cellDash = el("label", "sc-cell"); cellDash.append(el("span", "muted", "Dashboard"), dashSel);
    const up = el("button", "mini", "↑"); up.title = "Nach links"; up.disabled = i <= 1 || isDefault;
    const down = el("button", "mini", "↓"); down.title = "Nach rechts"; down.disabled = isDefault || i === list.length - 1;
    const move = (d) => { const l = scenes(); const a = l.findIndex((x) => x.id === id); const b = a + d; if (b < 1 || b >= l.length) return; [l[a], l[b]] = [l[b], l[a]]; saveSettings(); renderModes(); renderScenes(); };
    up.addEventListener("click", () => move(-1));
    down.addEventListener("click", () => move(1));
    const go = el("button", "pill small-pill", sc.id === curScene().id ? "Aktiv" : "Aktivieren");
    go.disabled = sc.id === curScene().id;
    go.addEventListener("click", () => { switchScene(id); renderScenes(); });
    const del = iconBtn("trash", "Szene entfernen", () => deleteScene(sceneById(id)), "mini");
    del.disabled = isDefault;
    row.append(name, cellBg, cellDash, up, down, go, del);
    return row;
  }));
}
function setSceneBg(sc, own) {
  if (!sc) return;
  // Eigener Hintergrund startet als Kopie des Default-Hintergrunds
  sc.bg = own ? { background: H().background, gallery: H().gallery, bgRotate: H().bgRotate, customBg: H().customBg } : null;
  saveSettings();
  if (sc.id === curScene().id) applyBackground();
  renderScenes();
  if (own) toast(`Hintergrund für „${sc.name}“: Szene aktivieren und über das Zahnrad einstellen`);
}
async function setSceneDash(sc, own) {
  if (!sc) return;
  sc.dash = own ? "own" : "default";
  saveSettings();
  renderScenes();
  if (own && currentUser) {
    // Eigenes Dashboard startet als Kopie von Default – sofern die Szene noch keine Widgets hat
    try {
      const existing = await HomeData.widgets.list(sc.id);
      if (!existing.length) await copyDashboard("default", sc.id);
    } catch { toast("Dashboard konnte nicht kopiert werden", { error: true }); }
  }
  if (sc.id === curScene().id && typeof dashReady !== "undefined" && dashReady) loadWidgets();
  if (own) toast(`„${sc.name}“ hat jetzt ein eigenes Dashboard`);
}
function addScene() {
  const sc = { id: `s${Date.now().toString(36)}`, name: "Neue Szene", bg: null, dash: "default" };
  scenes().push(sc);
  saveSettings();
  renderModes();
  renderScenes();
  const inputs = $("#sc-list").querySelectorAll(".sc-name");
  inputs[inputs.length - 1]?.select();
}
function deleteScene(sc) {
  if (!sc) return;
  const list = scenes();
  const i = list.indexOf(sc);
  if (i <= 0) return;
  list.splice(i, 1);
  const wasActive = H().mode === sc.id;
  if (wasActive) switchScene("default");
  saveSettings();
  renderModes();
  renderScenes();
  let undone = false;
  toast(`Szene „${sc.name}“ entfernt`, {
    undo: () => { undone = true; list.splice(i, 0, sc); saveSettings(); renderModes(); renderScenes(); if (wasActive) switchScene(sc.id); },
  });
  // Eigene Widgets der Szene erst nach Ablauf von „Rückgängig“ löschen
  if (sc.dash === "own" && currentUser) setTimeout(() => { if (!undone) HomeData.widgets.removeMode(sc.id).catch(() => {}); }, 7000);
}
$("#sc-close").addEventListener("click", closeScenes);
$("#sc").addEventListener("click", (e) => { if (e.target.id === "sc") closeScenes(); });
$("#sc-add").addEventListener("click", addScene);

let myWindowId = null;
chrome.windows.getCurrent().then((w) => { myWindowId = w.id; }).catch(() => {});
$("#open-panel").addEventListener("click", () => {
  // muss direkt im Klick passieren, sonst blockt Chrome das Öffnen
  if (myWindowId != null) chrome.sidePanel.open({ windowId: myWindowId }).catch(() => toast("Seitenleiste konnte nicht geöffnet werden", { error: true }));
});
$("#settings-btn").addEventListener("click", openHomeSettings);

// ================= Suche und Shortcuts =================
$("#search").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#q").value.trim();
  if (!text) return;
  if (isWebUrl(text)) { location.href = text; return; }
  if (chrome.search?.query) chrome.search.query({ text, disposition: "CURRENT_TAB" });
  else location.href = `https://www.google.com/search?q=${encodeURIComponent(text)}`;
});

function favicon64(url) {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", url);
  u.searchParams.set("size", "64");
  return u.toString();
}
function renderShortcuts() {
  const list = (H().shortcuts || []).slice(0, 5);
  $("#shortcuts").replaceChildren(...list.map((s) => linkTile(s, { cls: "sc" })));
}

// ================= Ruhige Seite ⇄ Dashboard =================
let view = "calm";
let viewLock = 0;
function setView(next) {
  if (next === view || Date.now() < viewLock) return;
  view = next;
  viewLock = Date.now() + 650;
  document.body.classList.toggle("is-dash", next === "dash");
  document.body.classList.toggle("is-calm", next === "calm");
  $("#dash").setAttribute("aria-hidden", String(next !== "dash"));
  if (next === "dash") { $("#dash").scrollTop = 0; ensureDashboard(); }
  else { if (editing) setEditing(false); $("#session-pop").hidden = true; }
}
const isInteractive = (t) => !!t.closest("a, button, input, textarea, select, form, nav, .pop, .modal, .topbar");

document.addEventListener("wheel", (e) => {
  if (!$("#hs").hidden || !$("#wg").hidden || !$("#sc").hidden) return;
  if (view === "calm" && e.deltaY > 15) setView("dash");
  else if (view === "dash" && e.deltaY < -15 && $("#dash").scrollTop <= 0 && !editing && !e.target.closest(".w-body, .pop")) setView("calm");
}, { passive: true });
document.addEventListener("click", (e) => {
  if (view !== "calm" || isInteractive(e.target)) return;
  if (e.clientY > window.innerHeight * (2 / 3)) setView("dash");
});
$("#to-dash").addEventListener("click", () => setView("dash"));
$("#dash-up").addEventListener("click", () => setView("calm"));
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest("input, textarea, select");
  if (e.key === "Escape") {
    if (!$("#hs").hidden) return closeHomeSettings();
    if (!$("#wg").hidden) return closeWidgetGallery();
    if (!$("#sc").hidden) return closeScenes();
    if (!$("#session-pop").hidden) return toggleSessionPop(false);
    if (editing) return setEditing(false);
    if (view === "dash") return setView("calm");
  }
  if (typing) return;
  if ((e.key === "ArrowDown" || e.key === "PageDown") && view === "calm") setView("dash");
  if ((e.key === "ArrowUp" || e.key === "PageUp") && view === "dash" && $("#dash").scrollTop <= 0) setView("calm");
});

let dashReady = false;
function ensureDashboard() {
  $("#dash-login").hidden = !!currentUser;
  if (dashReady) return;
  dashReady = true;
  initGrid();
  loadWidgets();
}
$("#dash-edit").addEventListener("click", () => setEditing(!editing));
$("#dash-add").addEventListener("click", () => openWidgetGallery());
$("#dash-empty-add").addEventListener("click", () => openWidgetGallery());
$("#dash-empty-defaults").addEventListener("click", () => restoreDefaultWidgets());
$("#dash-empty-copy").addEventListener("click", () => copyDefaultIntoCurrent());
$("#wg-close").addEventListener("click", closeWidgetGallery);
$("#wg").addEventListener("click", (e) => { if (e.target.id === "wg") closeWidgetGallery(); });

// ================= Einstellungen der Startseite =================
function openHomeSettings() {
  renderHomeSettings();
  $("#hs").hidden = false;
  $("#hs-name").focus();
}
function closeHomeSettings() { $("#hs").hidden = true; }
$("#hs-close").addEventListener("click", closeHomeSettings);
$("#hs").addEventListener("click", (e) => { if (e.target.id === "hs") closeHomeSettings(); });

function renderHomeSettings() {
  const sc = curScene();
  const ownBg = sc.id !== "default" && !!sc.bg;
  $("#hs-scene-row").hidden = sc.id === "default";
  $("#hs-scene-name").textContent = sc.name;
  document.querySelectorAll("#hs-scene-bg button").forEach((b) => b.classList.toggle("on", (b.dataset.sbg === "own") === ownBg));
  $("#hs-bg-block").hidden = sc.id !== "default" && !ownBg;
  document.querySelectorAll("#hs-icons button").forEach((b) => b.classList.toggle("on", b.dataset.icons === (H().iconStyle || "glass")));
  const hideShorts = settings.youtube?.hideShorts !== false;
  document.querySelectorAll("#hs-shorts button").forEach((b) => b.classList.toggle("on", (b.dataset.shorts === "hide") === hideShorts));
  const igSeek = settings.instagram?.seekBar !== false;
  document.querySelectorAll("#hs-igseek button").forEach((b) => b.classList.toggle("on", (b.dataset.igseek === "on") === igSeek));
  const h = BG();
  if (document.activeElement !== $("#hs-name")) $("#hs-name").value = H().name || "";
  document.querySelectorAll("#hs-bg button").forEach((b) => b.classList.toggle("on", b.dataset.bg === h.background));
  $("#hs-upload-row").hidden = h.background !== "custom";
  $("#hs-gallery-rows").hidden = h.background !== "gallery";
  document.querySelectorAll("#hs-rotate button").forEach((b) => b.classList.toggle("on", b.dataset.rotate === (h.bgRotate || "off")));
  const current = shownWallpaper || h.gallery;
  $("#hs-gallery").replaceChildren(...WALLPAPERS.map((w) => {
    const b = el("button", "wp-thumb" + (w.id === current ? " on" : ""));
    b.type = "button";
    b.title = w.name;
    b.setAttribute("aria-pressed", String(w.id === current));
    b.style.backgroundImage = `url("wallpapers/thumbs/${w.id}.webp")`;
    b.append(el("span", "wp-name", w.name));
    b.addEventListener("click", () => {
      // Ein Bild fest auswählen; ein automatischer Wechsel wird dabei ausgeschaltet
      BG().gallery = w.id;
      BG().background = "gallery";
      BG().bgRotate = "off";
      saveSettings();
      applyBackground();
    });
    return b;
  }));
  if (document.activeElement !== $("#hs-city")) $("#hs-city").value = H().city?.name || "";
  const list = H().shortcuts || (H().shortcuts = []);
  $("#hs-shortcuts").replaceChildren(...list.map((item, i) => {
    const li = el("li", "hs-item");
    li.append(linkTile(item, { cls: "hs-gl", tag: "span", title: false }), el("span", "host grow", linkName(item)));
    const move = (d) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      saveSettings(); renderShortcuts(); renderHomeSettings();
    };
    const up = el("button", "mini", "↑"); up.title = "Nach links"; up.disabled = i === 0; up.addEventListener("click", () => move(-1));
    const down = el("button", "mini", "↓"); down.title = "Nach rechts"; down.disabled = i === list.length - 1; down.addEventListener("click", () => move(1));
    const del = iconBtn("trash", "Entfernen", () => {
      const [removed] = list.splice(i, 1);
      saveSettings(); renderShortcuts(); renderHomeSettings();
      toast(`${linkName(removed)} entfernt`, { undo: () => { list.splice(i, 0, removed); saveSettings(); renderShortcuts(); renderHomeSettings(); } });
    }, "mini");
    li.append(up, down, del);
    return li;
  }));
  $("#hs-sc-add").hidden = list.length >= 5;
  // Vorlagen: antippen = als Topfavorit an/aus (höchstens 5)
  const selected = new Set(list.map((l) => linkKey(l.url)));
  $("#hs-presets").replaceChildren(presetPicker(selected, (p, on) => {
    if (on) {
      if (list.length >= 5) return toast("Höchstens 5 Topfavoriten – erst einen entfernen", { error: true });
      list.push({ url: p.url });
    } else {
      const i = list.findIndex((l) => linkKey(l.url) === linkKey(p.url));
      if (i >= 0) list.splice(i, 1);
    }
    saveSettings(); renderShortcuts(); renderHomeSettings();
  }));
}
$("#hs-sc-add").addEventListener("submit", (e) => {
  e.preventDefault();
  let url = e.target.url.value.trim();
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  if (!isWebUrl(url)) return toast("Bitte eine Webadresse eingeben", { error: true });
  (H().shortcuts = H().shortcuts || []).push({ url });
  e.target.reset();
  saveSettings(); renderShortcuts(); renderHomeSettings();
});
$("#hs-name").addEventListener("input", (e) => { H().name = e.target.value.trim(); saveSettings(); tick(); });
document.querySelectorAll("#hs-bg button").forEach((b) => b.addEventListener("click", async () => {
  BG().background = b.dataset.bg;
  saveSettings();
  renderHomeSettings();
  if (b.dataset.bg === "custom" && !BG().customBg) return $("#hs-file").click();
  applyBackground();
}));
document.querySelectorAll("#hs-scene-bg button").forEach((b) => b.addEventListener("click", () => {
  const sc = curScene();
  if (sc.id === "default") return;
  setSceneBg(sc, b.dataset.sbg === "own");
  renderHomeSettings();
}));
document.querySelectorAll("#hs-shorts button").forEach((b) => b.addEventListener("click", () => {
  settings.youtube = { ...(settings.youtube || {}), hideShorts: b.dataset.shorts === "hide" };
  saveSettings();
  renderHomeSettings();
  toast(b.dataset.shorts === "hide" ? "Shorts werden auf YouTube ausgeblendet" : "Shorts werden wieder angezeigt");
}));
document.querySelectorAll("#hs-igseek button").forEach((b) => b.addEventListener("click", () => {
  settings.instagram = { ...(settings.instagram || {}), seekBar: b.dataset.igseek === "on" };
  saveSettings();
  renderHomeSettings();
}));
document.querySelectorAll("#hs-icons button").forEach((b) => b.addEventListener("click", () => {
  H().iconStyle = b.dataset.icons;
  saveSettings();
  renderHomeSettings();
  renderShortcuts();
  if (typeof dashReady !== "undefined" && dashReady) rerenderType("quicklinks");
}));
document.querySelectorAll("#hs-rotate button").forEach((b) => b.addEventListener("click", () => {
  BG().bgRotate = b.dataset.rotate;
  saveSettings();
  renderHomeSettings();
  applyBackground();
}));
$("#hs-file").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  if (f) useCustomImage(f).catch(() => toast("Bild konnte nicht verarbeitet werden", { error: true }));
  e.target.value = "";
});
async function saveCity() {
  const name = $("#hs-city").value.trim();
  if (!name) { H().city = null; saveSettings(); if (grid) rerenderType("weather"); return; }
  try {
    // Ort → Koordinaten (Ortssuche von Open-Meteo); das Wetter selbst kommt von Bright Sky
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=de`);
    const hit = (await r.json()).results?.[0];
    if (!hit) return toast("Ort nicht gefunden", { error: true });
    H().city = { name: hit.name, lat: hit.latitude, lon: hit.longitude };
    $("#hs-city").value = hit.name;
    saveSettings();
    await chrome.storage.local.remove("homeWx");
    if (grid) rerenderType("weather");
    toast(`Wetter für ${hit.name}`);
  } catch { toast("Ort konnte nicht gesucht werden", { error: true }); }
}
$("#hs-city-save").addEventListener("click", (e) => { e.preventDefault(); saveCity(); });
$("#hs-city").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveCity(); } });

// Einstellungen aus der Seitenleiste oder einem anderen Tab live übernehmen
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.settingsCache?.newValue) return;
  if (ownSettingsWrites.has(JSON.stringify(changes.settingsCache.newValue))) return;   // eigenes Speichern
  const before = JSON.stringify(H());
  settings = mergeSettings(changes.settingsCache.newValue);
  if (JSON.stringify(H()) !== before) { renderAll(); applyBackground(); }
});

// ================= Start =================
function renderAll() {
  tick();
  renderModes();
  renderShortcuts();
}

// Start: Einstellungen, Anmeldung; das Dashboard wartet darauf (homeBoot)
const homeBoot = (async () => {
  await loadLocalSettings();
  renderAll();
  startClock();
  applyBackground();
  const { data } = await sb.auth.getSession();
  currentUser = data.session?.user || null;
  if (currentUser) {
    const before = JSON.stringify(H());
    await loadSettings();
    if (JSON.stringify(H()) !== before) { renderAll(); applyBackground(); }
  }
  // Wetter für die Kopfzeile des Dashboards schon vorladen
  const { homeWx } = await chrome.storage.local.get("homeWx");
  if (homeWx && H().city && homeWx.lat === H().city.lat) { lastWeather = { ...homeWx, city: H().city.name }; updateDashHeader(); }
})();

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  tick();
  if (dashReady && view === "dash") ["todos", "calendar", "weather", "screentime", "greeting", "clock"].forEach(rerenderType);
});
