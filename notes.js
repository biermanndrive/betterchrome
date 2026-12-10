"use strict";
// ===== Quick Notes und To-Dos (Supabase) =================================

// ---------- Quick Notes ----------
const notesEl = $("#notes");
const notesStatus = $("#notes-status");
let notesSaved = "";

async function loadQuickNote({ force = false, announce = false } = {}) {
  const res = await sb.from("quick_notes").select("content").maybeSingle();
  if (res.error) {
    console.error(res.error);
    if (announce) toast("Quick Notes konnten nicht geladen werden", { error: true });
    return;
  }
  const content = res.data?.content ?? "";
  if (force || document.activeElement !== notesEl || notesEl.value === notesSaved) {
    notesEl.value = content;
    notesSaved = content;
    notesStatus.textContent = "";
  }
  if (announce) toast("Quick Notes neu geladen");
  if (typeof updateCaptureSave === "function") updateCaptureSave();
}

async function setQuickNote(content) {
  notesEl.value = content;
  const res = await sb.from("quick_notes").upsert({ user_id: currentUser.id, content });
  if (!res.error) notesSaved = content;
  updateCaptureSave();
  return !res.error;
}

// Speicherdiskette im Quick-Notes-Tab: Inhalt dauerhaft unter Notes ablegen, Quick Note leeren
async function saveQuickNoteToNotes() {
  const content = notesEl.value.trim();
  if (!content) return toast("Die Quick Note ist leer");
  const before = notesEl.value;
  const note = await createNote({ content, source: "quicknote" }, { quiet: true });
  if (!note) return;
  await setQuickNote("");
  toast("Unter Notes gespeichert – Quick Note geleert", {
    undo: async () => {
      await deleteNote(note, { quiet: true });
      await setQuickNote(before);
    },
  });
}

const pushNote = debounce(async () => {
  const content = notesEl.value;
  if (content === notesSaved) return;
  const res = await sb.from("quick_notes").upsert({ user_id: currentUser.id, content });
  if (res.error) {
    notesStatus.textContent = "nicht gespeichert – offline?";
    return;
  }
  notesSaved = content;
  notesStatus.textContent = "gespeichert";
}, 700);

notesEl.addEventListener("input", () => { notesStatus.textContent = "…"; pushNote(); updateCaptureSave(); });
notesEl.addEventListener("blur", () => pushNote());

// ---------- To-Dos ----------
let todos = [];

async function loadTodos() {
  const res = await sb.from("todos").select("*").order("position");
  if (res.error) return console.error(res.error);
  todos = res.data;
  renderTodos();
}

function renderTodos() {
  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);
  $("#todo-count").textContent = open.length ? `(${open.length})` : "";
  $("#todo-clear").hidden = done.length === 0;
  const items = [...open, ...done].map((t) => {
    const li = el("li", "todo" + (t.done ? " done" : ""));
    const check = el("button", "check");
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-checked", String(t.done));
    check.title = t.done ? "Als offen markieren" : "Als erledigt markieren";
    check.append(icon("check"));
    check.addEventListener("click", async () => {
      t.done = !t.done;
      t.done_at = t.done ? new Date().toISOString() : null;
      renderTodos();
      const res = await sb.from("todos").update({ done: t.done, done_at: t.done_at }).eq("id", t.id);
      if (res.error) toast("Speichern fehlgeschlagen", { error: true });
    });
    const del = iconBtn("trash", "Entfernen", async () => {
      todos = todos.filter((x) => x.id !== t.id);
      renderTodos();
      const res = await sb.from("todos").delete().eq("id", t.id);
      if (res.error) return toast("Entfernen fehlgeschlagen", { error: true });
      toast("Aufgabe entfernt", {
        undo: async () => {
          const r = dbCheck(await sb.from("todos").insert(t).select().single(), "Wiederherstellen");
          todos.push(r);
          todos.sort((a, b) => a.position - b.position);
          renderTodos();
        },
      });
    }, "act todo-del");
    li.append(check, el("span", "todo-text", t.text), del);
    return li;
  });
  if (!items.length) items.push(el("li", "muted todo-empty", "Keine Aufgaben."));
  $("#todo-list").replaceChildren(...items);
}

$("#todo-input").addEventListener("keydown", async (e) => {
  if (e.key !== "Enter") return;
  const text = e.target.value.trim();
  if (!text) return;
  e.target.value = "";
  const position = (todos[0]?.position ?? 1) - 1;
  try {
    const row = dbCheck(await sb.from("todos").insert({ text, position }).select().single(), "Aufgabe speichern");
    todos.unshift(row);
    renderTodos();
  } catch { e.target.value = text; }
});

$("#todo-clear").addEventListener("click", async () => {
  const removed = todos.filter((t) => t.done);
  todos = todos.filter((t) => !t.done);
  renderTodos();
  const res = await sb.from("todos").delete().in("id", removed.map((t) => t.id));
  if (res.error) return toast("Entfernen fehlgeschlagen", { error: true });
  toast(`${removed.length} erledigte entfernt`, {
    undo: async () => {
      dbCheck(await sb.from("todos").insert(removed), "Wiederherstellen");
      await loadTodos();
    },
  });
});
