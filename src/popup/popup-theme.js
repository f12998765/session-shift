import { mutateExtSettingsField } from "../lib/settings-store.js";
const THEME_NAME_KEY = {
  light: "themeNameLight",
  dark: "themeNameDark",
  system: "themeNameSystem"
};
const THEME_CYCLE = ["light", "dark", "system"];
const THEME_ICONS = {
  light: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8h1.5M13 8h1.5M3.05 3.05l1.06 1.06M11.89 11.89l1.06 1.06M3.05 12.95l1.06-1.06M11.89 4.11l1.06-1.06" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  dark: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  system: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 17.25v1.007a3 3 0 0 1-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0 1 15 18.257V17.25m6-12V15a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 15V5.25m18 0A2.25 2.25 0 0 0 18.75 3H5.25A2.25 2.25 0 0 0 3 5.25m18 0V12a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 12V5.25"/></svg>'
};
const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");
let systemThemeListener = null;
function applyTheme(theme) {
  if (systemThemeListener) {
    darkMedia.removeEventListener("change", systemThemeListener);
    systemThemeListener = null;
  }
  if (theme === "system") {
    delete document.documentElement.dataset.theme;
    document.documentElement.classList.toggle("dark", darkMedia.matches);
    systemThemeListener = (e) => document.documentElement.classList.toggle("dark", e.matches);
    darkMedia.addEventListener("change", systemThemeListener);
  } else {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
  }
}
function updateThemeToggle(theme, localizer) {
  const btn = document.getElementById("themeToggle");
  if (!btn) return;
  btn.innerHTML = THEME_ICONS[theme];
  const themeName = localizer.getMessage(THEME_NAME_KEY[theme]) || theme;
  const label = localizer.getMessage("themeToggleLabel", [themeName]) || `Theme: ${theme} (click to change)`;
  btn.setAttribute("aria-label", label);
  btn.title = label;
}
async function readSettings() {
  const result = await chrome.storage.local.get(["ext_settings"]);
  return result.ext_settings || {};
}
async function applyStoredTheme(localizer) {
  const settings = await readSettings();
  const theme = settings.theme || "system";
  applyTheme(theme);
  updateThemeToggle(theme, localizer);
}
let cyclingTheme = false;
async function cycleTheme(localizer) {
  if (cyclingTheme) return;
  cyclingTheme = true;
  try {
    const settings = await readSettings();
    const current = settings.theme || "system";
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(current) + 1) % THEME_CYCLE.length];
    await mutateExtSettingsField("theme", next);
    applyTheme(next);
    updateThemeToggle(next, localizer);
  } finally {
    cyclingTheme = false;
  }
}
export {
  THEME_CYCLE,
  THEME_ICONS,
  applyStoredTheme,
  applyTheme,
  cycleTheme,
  updateThemeToggle
};
