"use strict";
// ===== Better Chrome · Taschenrechner =====================================
// Eigener kleiner Rechen-Parser (kein eval): + − × ÷ ^ Klammern und %.
// „200 + 10 %“ rechnet wie ein Taschenrechner: 220. „50 × 10 %“ ergibt 5.

const exprEl = document.getElementById("expr");
const resultEl = document.getElementById("result");
const histEl = document.getElementById("hist");
let history = [];
let lastResult = null;

// ---------- Rechnen ----------
function tokenize(src) {
  const s = src.replace(/\s+/g, "").replace(/[×*]/g, "*").replace(/[÷/:]/g, "/").replace(/[−–]/g, "-").replace(/,/g, ".");
  const out = [];
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      if ((raw.match(/\./g) || []).length > 1 || raw === ".") throw new Error("Zahl unklar");
      out.push({ t: "num", v: parseFloat(raw) });
      i = j;
    } else if ("+-*/^()%".includes(c)) { out.push({ t: c }); i++; }
    else throw new Error(`Zeichen „${c}“ unbekannt`);
  }
  return out;
}

function evaluate(src) {
  const tk = tokenize(src);
  let p = 0;
  const peek = () => tk[p]?.t;
  const eat = (t) => { if (peek() !== t) throw new Error("Rechnung unvollständig"); p++; };

  // Ergebnis-Objekt: { v: Zahl, pct: true wenn direkt „x %“ }
  function expr() {
    let a = term().v;
    while (peek() === "+" || peek() === "-") {
      const op = tk[p++].t;
      const b = term();
      const val = b.pct ? a * b.raw / 100 : b.v;   // 200 + 10 % = 220
      a = op === "+" ? a + val : a - val;
    }
    return { v: a };
  }
  function term() {
    let left = power();
    while (peek() === "*" || peek() === "/") {
      const op = tk[p++].t;
      const b = power().v;
      if (op === "/" && b === 0) throw new Error("Teilen durch 0 geht nicht");
      left = { v: op === "*" ? left.v * b : left.v / b };
    }
    return left;
  }
  function power() {
    const base = unary();
    if (peek() === "^") { p++; const e = power().v; return { v: Math.pow(base.v, e) }; }
    return base;
  }
  function unary() {
    if (peek() === "-") { p++; const x = unary(); return { v: -x.v, pct: x.pct, raw: x.pct ? -x.raw : undefined }; }
    if (peek() === "+") { p++; return unary(); }
    return postfix();
  }
  function postfix() {
    const x = primary();
    if (peek() === "%") { p++; return { v: x.v / 100, pct: true, raw: x.v }; }
    return x;
  }
  function primary() {
    if (peek() === "num") return { v: tk[p++].v };
    if (peek() === "(") {
      p++;
      const x = expr();
      if (peek() === ")") p++;          // fehlende schließende Klammer verzeihen
      return x;
    }
    throw new Error("Rechnung unvollständig");
  }

  if (!tk.length) return null;
  const r = expr().v;
  if (p < tk.length) throw new Error("Rechnung unvollständig");
  if (!Number.isFinite(r)) throw new Error("Ergebnis zu groß");
  return Number(r.toPrecision(12));
}

const fmt = (n) => n.toLocaleString("de-DE", { maximumFractionDigits: 10 });
const toInput = (n) => String(n).replace("-", "−").replace(".", ",");

// ---------- Anzeige ----------
function update() {
  const src = exprEl.value;
  resultEl.classList.remove("error");
  if (!src.trim()) { resultEl.textContent = "0"; lastResult = null; return; }
  try {
    const r = evaluate(src);
    lastResult = r;
    resultEl.textContent = r == null ? "0" : fmt(r);
  } catch (e) {
    lastResult = null;
    // Während des Tippens (z. B. „12 +“) nur ruhig das Letzte stehen lassen
    if (/unvollständig/.test(e.message)) return;
    resultEl.textContent = e.message;
    resultEl.classList.add("error");
  }
}

// Tastatur-Zeichen in schöne Rechenzeichen umwandeln (gleich lang → Cursor bleibt)
exprEl.addEventListener("input", () => {
  const pos = exprEl.selectionStart;
  exprEl.value = exprEl.value.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−").replace(/\./g, ",");
  exprEl.setSelectionRange(pos, pos);
  update();
});

function insert(text) {
  const s = exprEl.selectionStart ?? exprEl.value.length, e = exprEl.selectionEnd ?? s;
  exprEl.setRangeText(text, s, e, "end");
  exprEl.focus();
  update();
}

function commit() {
  update();
  if (lastResult == null || !exprEl.value.trim()) return;
  const entry = { expr: exprEl.value, result: lastResult };
  if (history[0]?.expr !== entry.expr) history.unshift(entry);
  history = history.slice(0, 20);
  chrome.storage?.local.set({ calcHistory: history });
  exprEl.value = toInput(lastResult);
  renderHistory();
  update();
}

function renderHistory() {
  histEl.replaceChildren(...history.slice(0, 6).map((h) => {
    const b = document.createElement("button");
    b.title = "Ergebnis übernehmen";
    b.append(document.createTextNode(`${h.expr} = `));
    const strong = document.createElement("b");
    strong.textContent = fmt(h.result);
    b.append(strong);
    b.addEventListener("click", () => insert(toInput(h.result)));
    return b;
  }));
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 1200);
}
async function copyResult() {
  if (lastResult == null) return;
  try { await navigator.clipboard.writeText(fmt(lastResult)); toast("Ergebnis kopiert"); } catch { /* egal */ }
}

// ---------- Tasten ----------
document.querySelectorAll(".keys button").forEach((b) => b.addEventListener("click", () => {
  const k = b.dataset.k;
  if (k === "C") { exprEl.value = ""; update(); exprEl.focus(); return; }
  if (k === "=") return commit();
  if (k === "⌫") {
    const s = exprEl.selectionStart, e = exprEl.selectionEnd;
    if (s !== e) exprEl.setRangeText("", s, e, "end");
    else if (s > 0) exprEl.setRangeText("", s - 1, s, "end");
    exprEl.focus();
    return update();
  }
  if (k === "()") {
    const before = exprEl.value.slice(0, exprEl.selectionStart);
    const open = (before.match(/\(/g) || []).length - (before.match(/\)/g) || []).length;
    const last = before.trim().slice(-1);
    return insert(open > 0 && /[0-9,)%]/.test(last) ? ")" : "(");
  }
  insert(k);
}));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") return window.close();
  if (e.key === "Enter" || (e.key === "=" && !e.ctrlKey)) { e.preventDefault(); return commit(); }
  if (e.key === "Delete" && !exprEl.value.slice(exprEl.selectionStart).length) { exprEl.value = ""; return update(); }
  // Strg+C ohne Markierung kopiert das Ergebnis
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && exprEl.selectionStart === exprEl.selectionEnd) {
    e.preventDefault();
    return copyResult();
  }
  if (document.activeElement !== exprEl && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    exprEl.focus();
  }
});
resultEl.addEventListener("click", copyResult);

// Start
(async () => {
  try {
    const { calcHistory } = await chrome.storage.local.get("calcHistory");
    history = calcHistory || [];
  } catch { history = []; }
  renderHistory();
  update();
  exprEl.focus();
})();
