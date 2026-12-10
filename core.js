"use strict";
// ===== Gemeinsame Helfer (von allen Teilen genutzt) =====
// ===== Kleine Helfer =====================================================
const $ = (sel) => document.querySelector(sel);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const ICONS = {
  plus: '<path d="M12 5.5v13M5.5 12h13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  chevron: '<path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  copy: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6.2a2.2 2.2 0 0 0-2.2-2.2H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3"/></g>',
  trash: '<path d="M4.5 7h15M9.8 4h4.4M6.5 7l.8 11.3a2 2 0 0 0 2 1.7h5.4a2 2 0 0 0 2-1.7L17.5 7M10.2 11v5.2M13.8 11v5.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  pencil: '<path d="M4.5 19.5l1-4.3L15.7 5a2 2 0 0 1 2.8 0l.5.5a2 2 0 0 1 0 2.8L8.8 18.5zM13.9 6.9l3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  bookmark: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 4v4.5H15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  save: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 4h11.3L20 7.7V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M8 4v4.5h7V4M7.5 20v-6.2h9V20"/></g>',
  open: '<path d="M13.5 4.5H19.5V10.5M19.5 4.5l-8 8M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  gear: '<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.47.47 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
};
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name];
  return s;
}

function isWebUrl(url) {
  return /^https?:\/\//i.test(url || "");
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); }
  catch { return url; }
}

function ageText(ms) {
  if (!ms) return "";
  const days = Math.floor((Date.now() - ms) / 86400000);
  if (days <= 0) return "heute";
  if (days === 1) return "gestern";
  if (days < 60) return `vor ${days} Tagen`;
  const months = Math.floor(days / 30);
  if (months < 24) return `vor ${months} Monaten`;
  return `vor ${Math.floor(days / 365)} Jahren`;
}

function faviconUrl(pageUrl) {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", pageUrl);
  u.searchParams.set("size", "32");
  return u.toString();
}

// ===== Snackbar mit optionalem "Rückgängig" ==============================
let toastTimer = null;
let toastUndo = null;

function toast(message, { undo = null, error = false } = {}) {
  const t = $("#toast");
  $("#toast-msg").textContent = message;
  t.classList.toggle("error", error);
  toastUndo = undo;
  $("#toast-undo").hidden = !undo;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; toastUndo = null; }, undo ? 6000 : 2500);
}

$("#toast-undo").addEventListener("click", async () => {
  const fn = toastUndo;
  $("#toast").hidden = true;
  toastUndo = null;
  if (fn) {
    try { await fn(); toast("Rückgängig gemacht"); }
    catch (e) { console.error(e); toast("Rückgängig fehlgeschlagen", { error: true }); }
  }
});

// ===== Lesezeichen =======================================================
async function getBarId() {
  const [root] = await chrome.bookmarks.getTree();
  const bar =
    root.children.find((n) => n.folderType === "bookmarks-bar") ||
    root.children.find((n) => n.id === "1") ||
    root.children[0];
  return bar.id;
}

async function findFolder(title, parentId) {
  const children = await chrome.bookmarks.getChildren(parentId);
  const f = children.find((c) => !c.url && c.title === title);
  return f ? f.id : null;
}

async function getOrCreateFolder(title, parentId) {
  return (await findFolder(title, parentId)) ||
    (await chrome.bookmarks.create({ parentId, title })).id;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}


function miniBtn(label, title, onClick) {
  const b = el("button", null, label);
  b.title = title;
  b.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(); });
  return b;
}

// Kleiner runder Symbol-Knopf (für Hover-Aktionen auf Karten)
function iconBtn(name, title, onClick, cls = "act") {
  const b = el("button", cls);
  b.title = title;
  b.setAttribute("aria-label", title);
  b.append(icon(name));
  b.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(ev); });
  return b;
}

async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); toast(`${label} kopiert`); }
  catch { toast("Kopieren fehlgeschlagen", { error: true }); }
}

function clearDropMarks() {
  document.querySelectorAll(".drop-before, .drop-after, .drop-target")
    .forEach((n) => n.classList.remove("drop-before", "drop-after", "drop-target"));
}

// Kleiner Entpreller
function debounce(fn, ms) {
  let t = null;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// Symbole in statische Knöpfe einsetzen (<button data-icon="…">)
document.querySelectorAll("[data-icon]").forEach((b) => b.prepend(icon(b.dataset.icon)));
