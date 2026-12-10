"use strict";
// ===== Startseite: Termine aus deinen Google-Kalendern (iCal) =============
// Nutzt dieselben Kalender-Adressen wie die Seitenleiste (chrome.storage: calUrls)
// und zeigt die Termine von heute und morgen.

const hcReady = new Promise((resolve) => {
  if (window.ICAL) resolve();
  else window.addEventListener("ical-ready", resolve, { once: true });
});

async function hcParse(texts) {
  await hcReady;
  const events = [];
  for (const text of texts) {
    const comp = new ICAL.Component(ICAL.parse(text));
    for (const tz of comp.getAllSubcomponents("vtimezone")) {
      try { ICAL.TimezoneService.register(tz); } catch { /* schon bekannt */ }
    }
    const all = comp.getAllSubcomponents("vevent").map((v) => new ICAL.Event(v));
    const masters = new Map();
    for (const ev of all) if (!ev.isRecurrenceException()) masters.set(ev.uid, ev);
    for (const ev of all) {
      if (!ev.isRecurrenceException()) continue;
      const master = masters.get(ev.uid);
      if (master) master.relateException(ev); else events.push(ev);
    }
    events.push(...masters.values());
  }
  return events;
}

function hcOccurrences(events, from, to) {
  const out = [];
  const push = (item, sd, ed) => {
    if (!sd) return;
    const status = item.component.getFirstPropertyValue("status");
    if (status && String(status).toUpperCase() === "CANCELLED") return;
    const allDay = sd.isDate;
    const start = sd.toJSDate();
    let end = ed ? ed.toJSDate() : new Date(start.getTime() + (allDay ? 86400000 : 0));
    if (end <= start) end = new Date(start.getTime() + (allDay ? 86400000 : 1));
    if (end <= from || start >= to) return;
    out.push({ start, end, allDay, title: item.summary || "(Ohne Titel)", location: item.location || "" });
  };
  for (const ev of events) {
    try {
      if (ev.isRecurring()) {
        const it = ev.iterator();
        let next, guard = 0;
        while ((next = it.next()) && guard++ < 6000) {
          if (next.toJSDate() >= to) break;
          const d = ev.getOccurrenceDetails(next);
          push(d.item, d.startDate, d.endDate);
        }
      } else push(ev, ev.startDate, ev.endDate);
    } catch (e) { console.warn("Termin übersprungen", e); }
  }
  return out.sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
}

// Liefert { connected, days: [{ label, items }] } – erst aus dem Zwischenspeicher, dann frisch
async function hcLoadDays(onUpdate) {
  const { calUrls = [], icsCache = [] } = await chrome.storage.local.get(["calUrls", "icsCache"]);
  if (!calUrls.length) return onUpdate({ connected: false, days: [] });
  const build = async (texts) => {
    const events = await hcParse(texts);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = [0, 1].map((n) => {
      const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
      const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n + 1);
      return { label: n === 0 ? "Heute" : "Morgen", items: hcOccurrences(events, from, to) };
    });
    onUpdate({ connected: true, days });
  };
  if (icsCache.length) await build(icsCache).catch(() => {});
  try {
    const texts = await Promise.all(calUrls.map(async (u) => {
      const res = await fetch(u, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    }));
    chrome.storage.local.set({ icsCache: texts }).catch(() => {});
    await build(texts);
  } catch (e) {
    console.warn("Kalender", e);
    if (!icsCache.length) onUpdate({ connected: true, days: [], error: true });
  }
}
