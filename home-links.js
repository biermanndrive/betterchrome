"use strict";
// ===== Startseite · Link-Vorlagen und Liquid-Glass-Symbole ==================
// Vorlagen: feste Liste häufiger Seiten. Daraus wählst du 5 Topfavoriten für die
// Startseite; alle anderen (und eigene Links) kommen in Quicklink-Felder im Dashboard.
//
// Glas-Symbole: Es werden keine Marken-Logos nachgezeichnet. Das Symbol entsteht zur
// Laufzeit aus dem Favicon der jeweiligen Seite (wie Chrome es selbst anzeigt): Die
// Form wird als weißes Zeichen auf eine Glas-Kachel gelegt. Das klappt auch für jeden
// eigenen Link. Ergebnis wird lokal zwischengespeichert.

const LINK_PRESETS = [
  { id: "claude", name: "Claude", url: "https://claude.ai/" },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "youtube", name: "YouTube", url: "https://www.youtube.com/" },
  { id: "twitch", name: "Twitch", url: "https://www.twitch.tv/" },
  { id: "instagram", name: "Instagram", url: "https://www.instagram.com/" },
  { id: "x", name: "X", url: "https://x.com/" },
  { id: "reddit", name: "Reddit", url: "https://www.reddit.com/" },
  { id: "github", name: "GitHub", url: "https://github.com/" },
  { id: "gmail", name: "Gmail", url: "https://mail.google.com/" },
  { id: "sheets", name: "Google Sheets", url: "https://docs.google.com/spreadsheets/" },
  { id: "drive", name: "Google Drive", url: "https://drive.google.com/" },
  { id: "higgsfield", name: "Higgsfield", url: "https://higgsfield.ai/" },
  { id: "elevenlabs", name: "ElevenLabs", url: "https://elevenlabs.io/" },
  { id: "chess", name: "Chess.com", url: "https://www.chess.com/" },
  { id: "maps", name: "Google Maps", url: "https://www.google.com/maps" },
  { id: "whatsapp", name: "WhatsApp Web", url: "https://web.whatsapp.com/" },
  { id: "adobe-cc", name: "Adobe Creative Cloud", url: "https://creativecloud.adobe.com/" },
  { id: "firefly", name: "Adobe Firefly", url: "https://firefly.adobe.com/" },
  { id: "notion", name: "Notion", url: "https://www.notion.so/" },
  { id: "fom", name: "FOM", url: "https://oc-digital.de/node/6148/course/1726200" },
  { id: "extensions", name: "Erweiterungen", url: "chrome://extensions/", glyph: "puzzle" },
];

// Adressen vergleichbar machen: ohne www., ohne Schrägstrich am Ende, ohne Groß/klein
function linkKey(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
  } catch { return String(url || "").toLowerCase(); }
}
const PRESET_BY_KEY = new Map(LINK_PRESETS.map((p) => [linkKey(p.url), p]));
const presetFor = (url) => PRESET_BY_KEY.get(linkKey(url)) || null;
function linkName(link) {
  if (link.name) return link.name;
  const p = presetFor(link.url);
  if (p) return p.name;
  return link.url.startsWith("chrome://") ? link.url : hostOf(link.url);
}

// chrome://-Seiten lassen sich nicht über einen normalen Link öffnen → über die Tabs-Schnittstelle
document.addEventListener("click", (e) => {
  const a = e.target.closest?.('a[href^="chrome://"]');
  if (!a) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey || e.shiftKey) chrome.tabs.create({ url: a.href });
  else chrome.tabs.update({ url: a.href });
});
document.addEventListener("auxclick", (e) => {
  const a = e.target.closest?.('a[href^="chrome://"]');
  if (!a || e.button !== 1) return;
  e.preventDefault();
  chrome.tabs.create({ url: a.href });
});

// ---------- Kachel ----------
// style: glass (weißes Zeichen auf klarem Glas) | tint (Glas leicht in der Farbe der Seite) | color (Original-Favicon auf Glas)
const iconStyle = () => (settings.home && settings.home.iconStyle) || "glass";

function faviconUrl64(url) {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", url);
  u.searchParams.set("size", "64");
  return u.toString();
}

// Baut <a class="gl"> mit Glas-Symbol; tag "span" für Kacheln ohne Link (z. B. in Auswahllisten)
function linkTile(link, { cls = "", tag = "a", title = true } = {}) {
  const t = el(tag, `gl ${cls}`.trim());
  const name = linkName(link);
  if (tag === "a") { t.href = link.url; t.setAttribute("aria-label", name); }
  if (title) t.title = name;
  const img = el("img", "gl-glyph");
  img.alt = "";
  img.decoding = "async";
  t.append(img);
  const style = iconStyle();
  t.dataset.style = style;
  if (style === "color") {
    img.src = faviconUrl64(link.url);
    return t;
  }
  glassGlyph(link).then((g) => {
    img.src = g.src;
    if (g.fallbackColor) { t.dataset.style = "color"; }
    if (style === "tint" && g.tint) t.style.setProperty("--tint", g.tint);
  }).catch(() => { img.src = faviconUrl64(link.url); t.dataset.style = "color"; });
  return t;
}

// ---------- Zeichen aus dem Favicon gewinnen ----------
const GLYPH_VERSION = 1;
const GLYPH_SIZE = 64;
let glyphCache = null;       // { v, items: { key: { src, tint, fallbackColor, at, letter } } }
let glyphSaveTimer = null;
const glyphJobs = new Map();
let defaultFaviconSig = null;

async function loadGlyphCache() {
  if (glyphCache) return glyphCache;
  const { glassGlyphs } = await chrome.storage.local.get("glassGlyphs");
  glyphCache = glassGlyphs?.v === GLYPH_VERSION ? glassGlyphs : { v: GLYPH_VERSION, items: {} };
  return glyphCache;
}
function saveGlyphCache() {
  clearTimeout(glyphSaveTimer);
  glyphSaveTimer = setTimeout(() => chrome.storage.local.set({ glassGlyphs: glyphCache }).catch(() => {}), 800);
}

function glassGlyph(link) {
  const key = linkKey(link.url);
  if (glyphJobs.has(key)) return glyphJobs.get(key);
  const job = (async () => {
    const cache = await loadGlyphCache();
    const hit = cache.items[key];
    // Buchstaben-Ersatz nur einen Tag merken (das Favicon kommt evtl. nach dem ersten Besuch)
    const maxAge = hit?.letter ? 86400000 : 14 * 86400000;
    if (hit && Date.now() - hit.at < maxAge) return hit;
    const out = await makeGlyph(link);
    cache.items[key] = { ...out, at: Date.now() };
    saveGlyphCache();
    return cache.items[key];
  })();
  glyphJobs.set(key, job);
  job.finally(() => setTimeout(() => glyphJobs.delete(key), 0));
  return job;
}

function loadImg(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = "anonymous";   // gleiche Herkunft in der Erweiterung; hält die Leinwand lesbar
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
}
function pixelsOf(im) {
  const c = document.createElement("canvas");
  c.width = c.height = GLYPH_SIZE;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(im, 0, 0, GLYPH_SIZE, GLYPH_SIZE);
  return ctx.getImageData(0, 0, GLYPH_SIZE, GLYPH_SIZE).data;
}
// Chromes Standard-Symbol (Weltkugel) erkennen, wenn eine Seite noch kein Favicon hat
async function defaultSig() {
  if (defaultFaviconSig) return defaultFaviconSig;
  try { defaultFaviconSig = pixelsOf(await loadImg(faviconUrl64("https://unbekannt.invalid/"))); }
  catch { defaultFaviconSig = new Uint8ClampedArray(0); }
  return defaultFaviconSig;
}
function samePixels(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) diff += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]);
  return diff / (a.length) < 2;
}

async function makeGlyph(link) {
  const preset = presetFor(link.url);
  if (preset?.glyph === "puzzle" || link.url.startsWith("chrome://")) return { src: drawSymbolGlyph("puzzle"), letter: false };
  let px;
  try { px = pixelsOf(await loadImg(faviconUrl64(link.url))); }
  catch { return { src: drawLetterGlyph(linkName(link)), letter: true }; }
  if (samePixels(px, await defaultSig())) return { src: drawLetterGlyph(linkName(link)), letter: true };
  const res = extractGlyph(px);
  if (!res) return { src: faviconUrl64(link.url), fallbackColor: true, tint: null };
  return { src: renderMask(res.mask), tint: res.tint };
}

const glLum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const glSat = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
const glDist = (r, g, b, c) => Math.sqrt((r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2);
const glSmooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Liefert eine Maske (0..1 je Pixel) für das weiße Zeichen – oder null, wenn kein sinnvolles Zeichen entsteht
function extractGlyph(px) {
  const N = GLYPH_SIZE * GLYPH_SIZE;
  const hist = new Map();
  let opaque = 0;
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    if (px[o + 3] < 200) continue;
    opaque++;
    const k = ((px[o] >> 4) << 8) | ((px[o + 1] >> 4) << 4) | (px[o + 2] >> 4);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  if (opaque < 24) return null;
  const buckets = [...hist.entries()].sort((a, b) => b[1] - a[1]);
  const centre = (k) => [((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8];
  const D = centre(buckets[0][0]);
  let near = 0;
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    if (px[o + 3] >= 200 && glDist(px[o], px[o + 1], px[o + 2], D) < 56) near++;
  }
  const share = near / opaque;
  // Tönung: kräftigste der häufigen Farben
  let tint = null;
  for (const [k] of buckets.slice(0, 6)) {
    const c = centre(k);
    if (glSat(...c) > 0.35 && glLum(...c) > 0.12 && glLum(...c) < 0.9) { tint = `rgb(${c[0]}, ${c[1]}, ${c[2]})`; break; }
  }

  const mask = new Float32Array(N);
  const coverage = () => mask.reduce((s, v) => s + v, 0) / N;

  // 1) Fläche in einer Farbe mit Zeichen darauf (z. B. farbiges Quadrat mit weißem Symbol)
  if (share >= 0.38) {
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      mask[i] = (px[o + 3] / 255) * glSmooth(glDist(px[o], px[o + 1], px[o + 2], D), 45, 120);
    }
    if (coverage() > 0.015 && hasStructure(mask)) return { mask, tint };
  }
  // 2) Verlauf mit hellem Zeichen darauf: helle, farblose Pixel sind das Zeichen
  let light = 0;
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    if (px[o + 3] >= 200 && glLum(px[o], px[o + 1], px[o + 2]) > 0.82 && glSat(px[o], px[o + 1], px[o + 2]) < 0.25) light++;
  }
  const lightShare = light / opaque;
  if (opaque / N > 0.4 && lightShare > 0.05 && lightShare < 0.5) {
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      const L = glLum(px[o], px[o + 1], px[o + 2]);
      mask[i] = (px[o + 3] / 255) * glSmooth(L, 0.62, 0.88) * (1 - glSmooth(glSat(px[o], px[o + 1], px[o + 2]), 0.25, 0.45));
    }
    if (coverage() > 0.015 && hasStructure(mask)) return { mask, tint };
  }
  // 3) Freistehende Form auf transparentem Grund: die Form selbst ist das Zeichen
  for (let i = 0; i < N; i++) mask[i] = px[i * 4 + 3] / 255;
  if (coverage() > 0.62 && !hasStructure(mask)) return null;   // nur ein Klotz → lieber Original-Farben
  return { mask, tint };
}

// Hat die Form innere Details (Löcher, Linien)? Zählt Kanten im Inneren der Umrisse.
function hasStructure(mask) {
  const S = GLYPH_SIZE;
  let inside = 0, holes = 0;
  for (let y = 0; y < S; y++) {
    let first = -1, last = -1;
    for (let x = 0; x < S; x++) if (mask[y * S + x] > 0.5) { if (first < 0) first = x; last = x; }
    if (first < 0) continue;
    for (let x = first; x <= last; x++) { inside++; if (mask[y * S + x] < 0.3) holes++; }
  }
  return inside > 0 && holes / inside > 0.04;
}

// Weißes Zeichen mit leichtem Glanz von oben
function renderMask(mask) {
  const S = GLYPH_SIZE;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const y = Math.floor(i / S);
    const shade = 255 - Math.round((y / S) * 30);
    img.data[i * 4] = shade; img.data[i * 4 + 1] = shade; img.data[i * 4 + 2] = shade;
    img.data[i * 4 + 3] = Math.round(Math.min(1, mask[i]) * 255);
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}
function drawLetterGlyph(name) {
  const S = GLYPH_SIZE;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.font = `600 ${Math.round(S * 0.62)}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText((name || "?").trim().charAt(0).toUpperCase(), S / 2, S / 2 + 2);
  return c.toDataURL("image/png");
}
// Allgemeines Puzzle-Symbol (für Erweiterungen / chrome://-Seiten)
function drawSymbolGlyph() {
  const S = GLYPH_SIZE;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  ctx.scale(S / 24, S / 24);
  ctx.fillStyle = "#fff";
  ctx.fill(new Path2D("M10 3.5a2.2 2.2 0 0 1 4.4 0V5H18a1.5 1.5 0 0 1 1.5 1.5V10H18a2.2 2.2 0 0 0 0 4.4h1.5v3.6A1.5 1.5 0 0 1 18 19.5h-3.6V18a2.2 2.2 0 0 0-4.4 0v1.5H6.5A1.5 1.5 0 0 1 5 18v-3.6h1.5a2.2 2.2 0 0 0 0-4.4H5V6.5A1.5 1.5 0 0 1 6.5 5H10z"));
  return c.toDataURL("image/png");
}

// ---------- Auswahl-Raster für Vorlagen ----------
// selected: Set von linkKeys; onToggle(preset, nowSelected)
function presetPicker(selected, onToggle, { marks = null } = {}) {
  const grid = el("div", "preset-grid");
  for (const p of LINK_PRESETS) {
    const on = selected.has(linkKey(p.url));
    const b = el("button", "preset" + (on ? " on" : ""));
    b.type = "button";
    b.title = p.name;
    b.setAttribute("aria-pressed", String(on));
    b.append(linkTile(p, { tag: "span", title: false }), el("span", "preset-name", p.name));
    const mark = marks?.(p);
    if (mark) b.append(el("span", "preset-mark", mark));
    b.addEventListener("click", () => onToggle(p, !selected.has(linkKey(p.url))));
    grid.append(b);
  }
  return grid;
}
