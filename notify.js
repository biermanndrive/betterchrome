// Kleines Hinweis-Fenster für Erinnerungen („Hinweis in Chrome“)
const p = new URLSearchParams(location.search);
document.getElementById("t").textContent = p.get("t") || "Better Chrome";
document.getElementById("m").textContent = p.get("m") || "";
document.getElementById("ok").addEventListener("click", () => window.close());
setTimeout(() => window.close(), 20000);
