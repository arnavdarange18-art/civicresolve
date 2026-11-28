export interface Prefs { textSize: "normal" | "large" | "xlarge"; theme: "light" | "dark" }
const KEY = "cr_prefs";
const DEFAULT: Prefs = { textSize: "normal", theme: "light" };

export function loadPrefs(): Prefs {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT; }
}
export function applyPrefs(p: Prefs) {
  const r = document.documentElement;
  r.style.setProperty("zoom", p.textSize === "xlarge" ? "1.25" : p.textSize === "large" ? "1.12" : "1");
  if (p.theme === "dark") r.setAttribute("data-theme", "dark"); else r.removeAttribute("data-theme");
}
export function savePrefs(p: Prefs) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } applyPrefs(p); }
