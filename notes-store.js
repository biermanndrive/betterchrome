"use strict";
// ===== Notes: dauerhaft abgelegte Notizen (unten im Leselisten-Fenster) =====
// Kommen aus der Inbox (ausgewählte Karte + Diskette) oder aus den Quick Notes.
// Die Suchleiste oben durchsucht Leselisten und Notes zugleich.

let notesData = [];
const notesOpen = new Set();
let noteEditing = null;   // id der Notiz, die gerade bearbeitet wird

async function loadNotes() {
  const res = await sb.from("notes").select("*").order("position").order("created_at", { ascending: false });
  if (res.error) { console.error(res.error); return; }
  notesData = res.data;
  renderNotes();
}

const noteTitle = (n) => (n.title || "").trim() || firstLine(n.content) || (n.url ? hostOf(n.url) : "") || "Ohne Titel";
function noteBody(n) {
  const content = (n.content || "").trim();
  if ((n.title || "").trim()) return content;
  return content.split("\n").slice(1).join("\n").trim();   // erste Zeile ist schon der Titel
}
function noteMatches(n, term) {
  if (!term) return true;
  return [n.title, n.content, n.url].some((v) => (v || "").toLowerCase().includes(term));
}

function renderNotes() {
  if (noteEditing) return;
  const term = (typeof searchTerm === "string" ? searchTerm : "").toLowerCase();
  const shown = notesData.filter((n) => noteMatches(n, term));
  $("#notes-count").textContent = notesData.length ? String(term ? `${shown.length}/${notesData.length}` : notesData.length) : "";
  const items = shown.map(noteEl);
  if (!items.length) {
    items.push(el("li", "muted notes-empty", term ? "Keine Notes gefunden."
      : "Noch keine Notes. Wähle eine Inbox-Karte oder nutze die Quick Notes und drücke die Diskette."));
  }
  $("#notes-list").replaceChildren(...items);
}

function noteEl(n) {
  const isOpen = notesOpen.has(n.id);
  const li = el("li", "note-card" + (isOpen ? " open" : ""));
  li.tabIndex = 0;
  li.dataset.id = n.id;

  if (n.file_path) {
    const img = el("img", "inbox-thumb");
    img.alt = "Bild öffnen";
    img.title = "Bild in neuem Tab öffnen";
    loadInboxImage(n.file_path, img);
    img.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const url = await signedImage(n.file_path);
      if (url) chrome.tabs.create({ url });
    });
    li.append(img);
  }

  const body = el("div", "inbox-body");
  body.append(el("div", "note-title", noteTitle(n)));
  const rest = noteBody(n);
  if (rest) body.append(el("div", "note-text", rest));
  if (n.url) {
    const a = el("button", "link-btn inbox-url", n.url);
    a.title = "Öffnen (Strg+Klick: neuer Tab)";
    a.addEventListener("click", (ev) => { ev.stopPropagation(); openUrl(n.url, ev.ctrlKey || ev.metaKey); });
    body.append(a);
  }
  const src = { inbox: "aus der Inbox", quicknote: "aus Quick Notes" }[n.source] || "";
  body.append(el("div", "inbox-sub", [src, ageText(Date.parse(n.created_at))].filter(Boolean).join(" · ")));

  const actions = el("div", "entry-actions inbox-actions");
  actions.append(
    iconBtn("pencil", "Bearbeiten", () => editNote(li, n)),
    iconBtn("copy", "Kopieren", () => copyText([n.title, n.content, n.url].filter(Boolean).join("\n\n"), "Notiz")),
    iconBtn("trash", "Löschen", () => deleteNote(n)),
  );
  li.append(body, actions);

  const toggle = () => {
    if (notesOpen.has(n.id)) notesOpen.delete(n.id); else notesOpen.add(n.id);
    li.classList.toggle("open", notesOpen.has(n.id));
  };
  li.addEventListener("click", toggle);
  li.addEventListener("dblclick", () => editNote(li, n));
  li.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === li) toggle(); });
  return li;
}

// ---------- Anlegen / Löschen ----------
async function createNote(fields, { quiet = false } = {}) {
  const position = (notesData[0]?.position ?? 1) - 1;
  try {
    const row = dbCheck(await sb.from("notes").insert({ ...fields, position }).select().single(), "Notiz speichern");
    notesData.unshift(row);
    renderNotes();
    if (!quiet) toast("Notiz angelegt");
    return row;
  } catch { return null; }
}

async function deleteNote(n, { quiet = false } = {}) {
  notesData = notesData.filter((x) => x.id !== n.id);
  renderNotes();
  const res = await sb.from("notes").delete().eq("id", n.id);
  if (res.error) {
    notesData.push(n);
    notesData.sort((a, b) => a.position - b.position);
    renderNotes();
    return toast("Löschen fehlgeschlagen", { error: true });
  }
  if (!quiet) {
    toast("Notiz gelöscht", {
      undo: async () => {
        const row = dbCheck(await sb.from("notes").insert(n).select().single(), "Wiederherstellen");
        notesData.push(row);
        notesData.sort((a, b) => a.position - b.position);
        renderNotes();
      },
    });
  }
}

// ---------- Bearbeiten (direkt in der Karte) ----------
function editNote(li, n) {
  if (noteEditing) return;
  noteEditing = n.id;
  li.classList.add("editing", "open");
  li.draggable = false;
  const form = el("div", "note-edit");
  const title = el("input", "field note-edit-title");
  title.placeholder = "Titel (optional)";
  title.value = n.title || "";
  const text = el("textarea", "field note-edit-text");
  text.placeholder = "Notiz …";
  text.value = n.content || "";
  const hint = el("div", "muted small-text", "Strg+Enter speichert · Esc bricht ab");
  form.append(title, text, hint);
  li.querySelector(".inbox-body").replaceChildren(form);
  li.querySelector(".inbox-actions")?.remove();
  const fit = () => { text.style.height = "auto"; text.style.height = `${Math.min(260, text.scrollHeight + 2)}px`; };
  fit();
  text.addEventListener("input", fit);
  (n.title || n.content ? text : title).focus();

  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    noteEditing = null;
    const next = { title: title.value.trim() || null, content: text.value.trim() };
    if (save && !next.title && !next.content && !n.url && !n.file_path) {
      return deleteNote(n, { quiet: !n.content && !n.title });   // leer = weg
    }
    if (save && (next.title !== (n.title || null) || next.content !== (n.content || ""))) {
      const old = { title: n.title, content: n.content };
      Object.assign(n, next);
      const res = await sb.from("notes").update(next).eq("id", n.id);
      if (res.error) { Object.assign(n, old); toast("Speichern fehlgeschlagen", { error: true }); }
    }
    renderNotes();
  };
  form.addEventListener("click", (e) => e.stopPropagation());
  form.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") finish(false);
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) finish(true);
  });
  form.addEventListener("focusout", (e) => { if (!form.contains(e.relatedTarget)) finish(true); });
}

$("#note-new").addEventListener("click", async () => {
  const row = await createNote({ content: "", source: "manual" }, { quiet: true });
  if (!row) return;
  const li = document.querySelector(`#notes-list .note-card[data-id="${row.id}"]`);
  if (li) { li.scrollIntoView({ block: "nearest" }); editNote(li, row); }
});
