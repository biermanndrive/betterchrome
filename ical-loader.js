// Lädt die Kalender-Bibliothek ical.js (MPL 2.0) und meldet, wenn sie bereit ist.
import ICAL from "./lib/ical.min.js";
window.ICAL = ICAL;
window.dispatchEvent(new Event("ical-ready"));
