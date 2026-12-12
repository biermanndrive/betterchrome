"use strict";
// ===== Better Chrome · Instagram: Spulleiste für Reels und Videos ===========
// Inhaltsskript auf instagram.com. Gesteuert über die Einstellung instagram.seekBar
// (Seitenleiste → Einstellungen → Instagram, oder Startseite → Zahnrad).
// Legt über jedes sichtbare Video eine eigene Leiste: Fortschritt zum Ziehen,
// Zeitanzeige, 10 s zurück/vor und „Letzte 10 s“. Tastatur: Umschalt + ←/→ = 10 s.
//
// Die Leiste hängt nicht im Instagram-Seitenaufbau, sondern liegt fest über dem Video
// (position: fixed) und folgt ihm bei jedem Bild. So stört sie Instagram nicht und
// Instagram fängt die Klicks nicht ab. Liegt etwas anderes über dem Video
// (z. B. ein geöffneter Beitrag), wird sie ausgeblendet.
(() => {
  const MIN_SIZE = 160;        // kleinere Videos (Vorschaubilder) bekommen keine Leiste
  const BAR_H = 52;
  const STEP = 10;             // Sekunden

  let on = true;
  const items = new Map();     // video → Zustand
  const visible = new Set();
  let raf = 0;
  let frameNo = 0;
  let mouse = { x: -1, y: -1 };

  const css = `
.bc-ig-seek { position: fixed; z-index: 2147483646; left: 0; top: 0; height: ${BAR_H}px; box-sizing: border-box;
  display: none; flex-direction: column; justify-content: flex-end; gap: 6px; padding: 0 10px 7px;
  font: 600 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #fff;
  pointer-events: none; background: linear-gradient(to top, rgba(0,0,0,.42), rgba(0,0,0,0)); opacity: .9;
  transition: background .15s; }
.bc-ig-seek.show { display: flex; }
.bc-ig-seek:not(.hot) { background: none; }
.bc-ig-row { display: flex; align-items: center; gap: 6px; opacity: 0; transition: opacity .15s; pointer-events: none; }
.bc-ig-seek.hot .bc-ig-row { opacity: 1; pointer-events: auto; }
.bc-ig-row button { all: unset; cursor: pointer; padding: 5px 9px; border-radius: 999px; background: rgba(255,255,255,.2);
  font: inherit; color: #fff; white-space: nowrap; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.bc-ig-row button:hover { background: rgba(255,255,255,.34); }
.bc-ig-row button.bc-ig-last { background: rgba(255,255,255,.9); color: #111; }
.bc-ig-row button.bc-ig-last:hover { background: #fff; }
.bc-ig-time { font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px rgba(0,0,0,.6); padding: 0 4px; }
.bc-ig-gap { flex: 1; }
.bc-ig-track { position: relative; height: 14px; cursor: pointer; pointer-events: auto; touch-action: none; }
.bc-ig-track::before, .bc-ig-buf, .bc-ig-fill { content: ""; position: absolute; left: 0; top: 50%; height: 3px; transform: translateY(-50%);
  border-radius: 2px; transition: height .12s; }
.bc-ig-track::before { right: 0; background: rgba(255,255,255,.3); }
.bc-ig-buf { background: rgba(255,255,255,.45); width: 0; }
.bc-ig-fill { background: #fff; width: 0; }
.bc-ig-knob { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: #fff;
  box-shadow: 0 1px 4px rgba(0,0,0,.4); left: 0; transform: scale(0); transition: transform .12s; }
.bc-ig-seek.hot .bc-ig-track::before, .bc-ig-seek.hot .bc-ig-buf, .bc-ig-seek.hot .bc-ig-fill { height: 5px; }
.bc-ig-seek.hot .bc-ig-knob, .bc-ig-seek.drag .bc-ig-knob { transform: scale(1); }
.bc-ig-tip { position: absolute; bottom: 16px; padding: 3px 6px; border-radius: 6px; background: rgba(0,0,0,.75); color: #fff;
  font-size: 11px; transform: translateX(-50%); display: none; pointer-events: none; }
.bc-ig-track:hover .bc-ig-tip { display: block; }`;

  const style = document.createElement("style");
  style.id = "bc-ig-seek-style";
  style.textContent = css;
  (document.head || document.documentElement).append(style);

  // ---------- Hilfen ----------
  function duration(v) {
    if (Number.isFinite(v.duration) && v.duration > 0) return v.duration;
    const s = v.seekable;
    return s && s.length ? s.end(s.length - 1) : 0;
  }
  function fmt(t) {
    t = Math.max(0, Math.floor(t || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  }
  function seekTo(v, t) {
    const d = duration(v);
    if (!d) return;
    v.currentTime = Math.max(0, Math.min(d - 0.05, t));
  }
  function bufferedEnd(v) {
    const b = v.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= v.currentTime + 0.5 && b.end(i) >= v.currentTime) return b.end(i);
    return 0;
  }
  const swallow = (e) => e.stopPropagation();

  // ---------- Leiste bauen ----------
  function build(v) {
    const bar = document.createElement("div");
    bar.className = "bc-ig-seek";
    const mk = (tag, cls, text, attrs = {}) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val);
      return n;
    };
    const row = mk("div", "bc-ig-row");
    row.append(
      mk("button", "", "−10 s", { type: "button", "data-act": "back", title: "10 Sekunden zurück (Umschalt + ←)" }),
      mk("span", "bc-ig-time", "0:00 / 0:00"),
      mk("span", "bc-ig-gap"),
      mk("button", "", "+10 s", { type: "button", "data-act": "fwd", title: "10 Sekunden vor (Umschalt + →)" }),
      mk("button", "bc-ig-last", "Letzte 10 s", { type: "button", "data-act": "last", title: "Zu den letzten 10 Sekunden springen" }),
    );
    const trackEl = mk("div", "bc-ig-track");
    trackEl.append(mk("div", "bc-ig-buf"), mk("div", "bc-ig-fill"), mk("div", "bc-ig-knob"), mk("div", "bc-ig-tip"));
    bar.append(row, trackEl);
    // Klicks gehören nur der Leiste – Instagram soll weder pausieren noch „liken“
    for (const t of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "touchstart", "touchend", "contextmenu"]) bar.addEventListener(t, swallow);

    const st = {
      bar,
      track: bar.querySelector(".bc-ig-track"),
      fill: bar.querySelector(".bc-ig-fill"),
      buf: bar.querySelector(".bc-ig-buf"),
      knob: bar.querySelector(".bc-ig-knob"),
      tip: bar.querySelector(".bc-ig-tip"),
      time: bar.querySelector(".bc-ig-time"),
      lastTime: "",
      covered: false,
      dragging: false,
      wasPaused: true,
    };

    bar.querySelector(".bc-ig-row").addEventListener("click", (e) => {
      const act = e.target.closest("button")?.dataset.act;
      if (!act) return;
      const d = duration(v);
      if (act === "back") seekTo(v, v.currentTime - STEP);
      if (act === "fwd") seekTo(v, v.currentTime + STEP);
      if (act === "last") seekTo(v, d - STEP);
      if (v.paused && act === "last") v.play().catch(() => {});
    });

    // Ziehen und Klicken auf dem Balken
    const ratioAt = (e) => {
      const r = st.track.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    };
    st.track.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      st.dragging = true;
      st.wasPaused = v.paused;
      bar.classList.add("drag");
      st.track.setPointerCapture(e.pointerId);
      v.pause();
      seekTo(v, ratioAt(e) * duration(v));
    });
    st.track.addEventListener("pointermove", (e) => {
      const d = duration(v);
      const ratio = ratioAt(e);
      st.tip.textContent = fmt(ratio * d);
      st.tip.style.left = `${ratio * 100}%`;
      if (st.dragging) seekTo(v, ratio * d);
    });
    const end = () => {
      if (!st.dragging) return;
      st.dragging = false;
      bar.classList.remove("drag");
      if (!st.wasPaused) v.play().catch(() => {});
    };
    st.track.addEventListener("pointerup", end);
    st.track.addEventListener("pointercancel", end);

    document.documentElement.append(bar);
    return st;
  }

  // ---------- Videos finden ----------
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting && e.intersectionRatio >= 0.25) visible.add(e.target);
      else { visible.delete(e.target); items.get(e.target)?.bar.classList.remove("show"); }
    }
    kick();
  }, { threshold: [0, 0.25, 0.5, 1] });

  function scan() {
    for (const [v, st] of items) {
      if (!v.isConnected) { io.unobserve(v); visible.delete(v); st.bar.remove(); items.delete(v); }
    }
    if (!on) return;
    for (const v of document.querySelectorAll("video")) {
      if (items.has(v)) continue;
      items.set(v, build(v));
      io.observe(v);
    }
  }

  // ---------- Jedes Bild: Lage und Fortschritt ----------
  // Liegt an der Stelle der Leiste etwas, das nicht zum Video gehört (z. B. ein offener Beitrag)?
  function isCovered(v, r, bar) {
    const x = r.left + r.width / 2;
    const y = Math.min(r.bottom, window.innerHeight) - 20;
    const top = document.elementsFromPoint(x, y).find((el) => !bar.contains(el) && !el.classList?.contains("bc-ig-seek"));
    if (!top || top === v) return false;
    const t = top.getBoundingClientRect();
    // Ebenen über dem Video (Antipp-Fläche, Bildunterschrift) sind etwa so groß wie das Video oder kleiner
    const inside = t.left >= r.left - 6 && t.right <= r.right + 6 && t.top >= r.top - 6 && t.bottom <= r.bottom + 6;
    if (inside) return false;
    const ix = Math.max(0, Math.min(t.right, r.right) - Math.max(t.left, r.left));
    const iy = Math.max(0, Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top));
    const area = t.width * t.height;
    return !(area <= r.width * r.height * 1.6 && (ix * iy) / (r.width * r.height) > 0.8);
  }

  function frame() {
    raf = 0;
    frameNo++;
    for (const v of visible) {
      const st = items.get(v);
      if (!st) continue;
      const r = v.getBoundingClientRect();
      if (!on || r.width < MIN_SIZE || r.height < MIN_SIZE) { st.bar.classList.remove("show"); continue; }
      if (frameNo % 8 === 1 || !st.bar.classList.contains("show")) st.covered = isCovered(v, r, st.bar);
      if (st.covered) { st.bar.classList.remove("show"); continue; }
      const bottom = Math.min(r.bottom, window.innerHeight);
      const top = Math.max(r.top, 0);
      if (bottom - top < BAR_H + 20) { st.bar.classList.remove("show"); continue; }
      const b = st.bar;
      b.classList.add("show");
      b.style.left = `${r.left}px`;
      b.style.top = `${bottom - BAR_H}px`;
      b.style.width = `${r.width}px`;
      const hot = st.dragging || (mouse.x >= r.left && mouse.x <= r.right && mouse.y >= top && mouse.y <= bottom);
      b.classList.toggle("hot", hot);
      const d = duration(v);
      const p = d ? Math.min(1, v.currentTime / d) : 0;
      st.fill.style.width = `${p * 100}%`;
      st.knob.style.left = `${p * 100}%`;
      st.buf.style.width = `${d ? Math.min(1, bufferedEnd(v) / d) * 100 : 0}%`;
      const label = `${fmt(v.currentTime)} / ${fmt(d)}`;
      if (label !== st.lastTime) { st.time.textContent = label; st.lastTime = label; }
    }
    if (visible.size && on) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && on && visible.size) raf = requestAnimationFrame(frame); }

  document.addEventListener("mousemove", (e) => { mouse = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
  document.addEventListener("mouseleave", () => { mouse = { x: -1, y: -1 }; });

  // Tastatur: Umschalt + ←/→ spult das Video unter der Maus (oder das größte sichtbare)
  document.addEventListener("keydown", (e) => {
    if (!on || !e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    let best = null, bestArea = 0;
    for (const v of visible) {
      const r = v.getBoundingClientRect();
      const under = mouse.x >= r.left && mouse.x <= r.right && mouse.y >= r.top && mouse.y <= r.bottom;
      const area = r.width * r.height + (under ? 1e9 : 0);
      if (area > bestArea) { best = v; bestArea = area; }
    }
    if (!best) return;
    e.preventDefault();
    e.stopPropagation();
    seekTo(best, best.currentTime + (e.key === "ArrowRight" ? STEP : -STEP));
  }, true);

  let scanTimer = null;
  new MutationObserver(() => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 300);
  }).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(scan, 2000);

  // ---------- Einstellung ----------
  function setFrom(settingsCache) {
    on = settingsCache?.instagram?.seekBar !== false;   // Standard: an
    if (!on) for (const st of items.values()) st.bar.classList.remove("show");
    scan();
    kick();
  }
  chrome.storage.local.get("settingsCache").then(({ settingsCache }) => setFrom(settingsCache)).catch(() => setFrom(null));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settingsCache) setFrom(changes.settingsCache.newValue);
  });
})();
