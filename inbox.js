"use strict";
// ===== Inbox (Supabase) ==================================================
// Einträge kommen vom iPhone-Kurzbefehl über die Funktion „inbox“.
// Abgerufen wird beim Start und über das Neu-laden-Symbol – kein Dauerabruf.
// Einträge werden nie gelöscht, sondern nur archiviert (archived_at).

let inbox = [];
const inboxImages = new Map();   // file_path -> signierte URL
const expanded = new Set();
let selectedInbox = null;        // id der ausgewählten Karte

async function loadInbox({ quiet = true } = {}) {
  const res = await sb.from("inbox_items").select("*")
    .is("archived_at", null)
    .order("created_at", { ascending: false }).limit(300);
  if (res.error) {
    console.error(res.error);
    if (!quiet) toast("Inbox konnte nicht geladen werden", { error: true });
    return;
  }
  inbox = res.data;
  if (selectedInbox && !inbox.some((i) => i.id === selectedInbox)) selectedInbox = null;
  renderInbox();
  if (!quiet) toast(inbox.length ? `${inbox.length} Einträge in der Inbox` : "Inbox ist leer");
  markInboxSeen();
}

function inboxLink(entry) {
  if (isWebUrl(entry.url)) return entry.url;
  if (isWebUrl(entry.text)) return entry.text.trim();
  return "";
}
function inboxText(entry) {
  const link = inboxLink(entry);
  return entry.text && entry.text.trim() !== link ? entry.text.trim() : "";
}

function renderInbox() {
  $("#inbox-count").textContent = inbox.length ? String(inbox.length) : "";
  const items = inbox.map((entry) => {
    const link = inboxLink(entry);
    const text = inboxText(entry);
    const isOpen = expanded.has(entry.id);
    const li = el("li", "inbox-card"
      + (isOpen ? " open" : "")
      + (entry.seen_at ? "" : " unseen")
      + (selectedInbox === entry.id ? " selected" : ""));
    li.tabIndex = 0;
    li.dataset.id = entry.id;
    li.setAttribute("aria-selected", String(selectedInbox === entry.id));

    // Vorschau nur bei echten Bildern – Klick öffnet das Bild in einem neuen Tab
    if (entry.file_path) {
      const img = el("img", "inbox-thumb");
      img.alt = "Bild öffnen";
      img.title = "Bild in neuem Tab öffnen";
      loadInboxImage(entry.file_path, img);
      img.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const url = await signedImage(entry.file_path);
        if (url) chrome.tabs.create({ url });
      });
      li.append(img);
    }

    const body = el("div", "inbox-body");
    const content = el("div", "inbox-content");
    if (entry.note) content.append(el("span", "inbox-note", entry.note));
    if (entry.note && text) content.append(document.createTextNode("\n"));
    if (text) content.append(document.createTextNode(text));
    if (!entry.note && !text) {
      content.append(el("span", "inbox-note", link ? hostOf(link) : (entry.file_path ? "Bild" : "Eintrag")));
    }
    body.append(content);

    if (link) {
      const a = el("button", "link-btn inbox-url", link);
      a.title = "Öffnen (Strg+Klick: neuer Tab)";
      a.addEventListener("click", (ev) => { ev.stopPropagation(); openUrl(link, ev.ctrlKey || ev.metaKey); });
      body.append(a);
    }

    const foot = el("div", "inbox-foot");
    foot.append(el("span", "inbox-sub", [entry.source, ageText(Date.parse(entry.created_at))].filter(Boolean).join(" · ")));
    const more = el("button", "more-btn", isOpen ? "weniger" : "mehr");
    more.hidden = !isOpen;   // wird nach dem Zeichnen eingeblendet, wenn der Text länger als 3 Zeilen ist
    more.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (expanded.has(entry.id)) expanded.delete(entry.id); else expanded.add(entry.id);
      renderInbox();
    });
    foot.append(more);
    body.append(foot);

    const actions = el("div", "entry-actions inbox-actions");
    if (link) {
      actions.append(iconBtn("bookmark", "In die Reading List übernehmen", async () => {
        const target = rootOf("reading") || rootLists()[0];
        const row = await addLink(target, { url: link, title: entry.note || firstLine(text) || link });
        if (row) archiveInbox(entry, false);
      }));
    }
    if (text || entry.note || link) {
      actions.append(iconBtn("copy", "Kopieren", () =>
        copyText([entry.note, text, link].filter(Boolean).join("\n\n"), "Text")));
    }
    actions.append(iconBtn("trash", "Entfernen (wird archiviert)", () => archiveInbox(entry, true)));

    li.append(body, actions);
    const select = () => {
      selectedInbox = selectedInbox === entry.id ? null : entry.id;
      document.querySelectorAll("#inbox-list .inbox-card").forEach((c) => {
        const on = c.dataset.id === selectedInbox;
        c.classList.toggle("selected", on);
        c.setAttribute("aria-selected", String(on));
      });
      updateCaptureSave();
    };
    li.addEventListener("click", select);
    li.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(); }
    });
    return li;
  });
  if (!items.length) items.push(el("li", "muted inbox-empty", "Die Inbox ist leer."));
  $("#inbox-list").replaceChildren(...items);
  updateCaptureSave();
  updateInboxBadge();
  // „mehr“ nur zeigen, wo der Text wirklich abgeschnitten ist
  requestAnimationFrame(() => {
    document.querySelectorAll("#inbox-list .inbox-card:not(.open)").forEach((card) => {
      const c = card.querySelector(".inbox-content");
      card.querySelector(".more-btn").hidden = !(c && c.scrollHeight > c.clientHeight + 1);
    });
  });
}

const firstLine = (s) => (s || "").split("\n").find((x) => x.trim())?.trim() || "";

async function openUrl(url, newTab) {
  if (newTab) return chrome.tabs.create({ url, active: false });
  const tab = await activeTab();
  chrome.tabs.update(tab.id, { url });
}

async function signedImage(path) {
  if (inboxImages.has(path)) return inboxImages.get(path);
  const res = await sb.storage.from("inbox").createSignedUrl(path, 3600);
  if (res.error) return null;
  inboxImages.set(path, res.data.signedUrl);
  return res.data.signedUrl;
}
async function loadInboxImage(path, img) {
  const url = await signedImage(path);
  if (url) img.src = url; else img.hidden = true;
  img.addEventListener("error", () => { img.hidden = true; }, { once: true });
}

// Nie löschen – nur archivieren (mit Rückgängig)
async function archiveInbox(entry, withUndo) {
  const now = new Date().toISOString();
  inbox = inbox.filter((x) => x.id !== entry.id);
  if (selectedInbox === entry.id) selectedInbox = null;
  renderInbox();
  const res = await sb.from("inbox_items").update({ archived_at: now }).eq("id", entry.id);
  if (res.error) {
    restoreInboxEntry(entry);
    return toast("Entfernen fehlgeschlagen", { error: true });
  }
  if (withUndo) {
    toast("Aus der Inbox entfernt (archiviert)", { undo: () => unarchiveInbox(entry) });
  }
}
async function unarchiveInbox(entry) {
  dbCheck(await sb.from("inbox_items").update({ archived_at: null }).eq("id", entry.id), "Wiederherstellen");
  restoreInboxEntry(entry);
}
function restoreInboxEntry(entry) {
  entry.archived_at = null;
  if (!inbox.some((x) => x.id === entry.id)) inbox.push(entry);
  inbox.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  renderInbox();
}

// ---------- Speicherdiskette: ausgewählte Karte → Notes ----------
function updateCaptureSave() {
  const btn = $("#capture-save");
  if (settings.captureTab === "notes") {
    btn.disabled = !$("#notes").value.trim();
    btn.title = "Quick Note dauerhaft unter Notes speichern";
  } else {
    btn.disabled = !selectedInbox;
    btn.title = selectedInbox ? "Ausgewählte Karte dauerhaft unter Notes speichern" : "Erst eine Karte auswählen";
  }
  btn.setAttribute("aria-label", btn.title);
}

async function saveInboxToNotes() {
  const entry = inbox.find((i) => i.id === selectedInbox);
  if (!entry) return toast("Erst eine Inbox-Karte auswählen");
  const text = inboxText(entry);
  const note = await createNote({
    title: entry.note || null,
    content: text,
    url: inboxLink(entry) || null,
    file_path: entry.file_path || null,
    source: "inbox",
  }, { quiet: true });
  if (!note) return;
  await archiveInbox(entry, false);
  toast("Unter Notes gespeichert", {
    undo: async () => {
      await deleteNote(note, { quiet: true });
      await unarchiveInbox(entry);
    },
  });
}

// ---------- „Neu“-Zähler ----------
async function markInboxSeen() {
  if (!isWinVisible("capture") || settings.captureTab !== "inbox" || document.hidden) return updateInboxBadge();
  const unseen = inbox.filter((i) => !i.seen_at);
  if (!unseen.length) return updateInboxBadge();
  const now = new Date().toISOString();
  unseen.forEach((i) => { i.seen_at = now; });
  await sb.from("inbox_items").update({ seen_at: now }).in("id", unseen.map((i) => i.id));
  // Markierung erst beim nächsten Neuzeichnen entfernen, damit du siehst, was neu ist
  updateInboxBadge();
}

function updateInboxBadge() {
  const unseen = inbox.filter((i) => !i.seen_at).length;
  const badge = $("#inbox-badge");
  badge.hidden = unseen === 0;
  badge.textContent = unseen > 9 ? "9+" : String(unseen);
  chrome.action.setBadgeBackgroundColor({ color: "#f28b82" }).catch(() => {});
  chrome.action.setBadgeText({ text: unseen ? (unseen > 9 ? "9+" : String(unseen)) : "" }).catch(() => {});
}
