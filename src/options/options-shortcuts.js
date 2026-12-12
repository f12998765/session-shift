const SHORTCUTS_PAGE_URL = "chrome://extensions/shortcuts";
const COMMAND_ROWS = [
  { name: "_execute_action", labelKey: "shortcutOpenPopupLabel", fallback: "Open SessionShift popup" },
  { name: "session-next", labelKey: "shortcutNextProfileLabel", fallback: "Switch tab to next profile" },
  { name: "session-prev", labelKey: "shortcutPrevProfileLabel", fallback: "Switch tab to previous profile" }
];
let activeLocalizer = null;
let listenersBound = false;
async function readBindings() {
  const commands = await chrome.commands.getAll();
  return new Map(commands.map((c) => [c.name ?? "", c.shortcut ?? ""]));
}
async function renderShortcutRows() {
  const list = document.getElementById("shortcutList");
  if (!list || !activeLocalizer) return;
  const localizer = activeLocalizer;
  const bindings = await readBindings();
  list.replaceChildren(...COMMAND_ROWS.map(({ name, labelKey, fallback }) => {
    const row = document.createElement("li");
    row.className = "opt-shortcut-row";
    const label = document.createElement("span");
    label.className = "opt-setting-label";
    label.textContent = localizer.getMessage(labelKey) || fallback;
    const shortcut = bindings.get(name) ?? "";
    const key = document.createElement("kbd");
    key.className = shortcut ? "opt-shortcut-key" : "opt-shortcut-key opt-shortcut-key-unset";
    key.dataset.command = name;
    key.textContent = shortcut || localizer.getMessage("shortcutNotSet") || "Not set";
    row.append(label, key);
    return row;
  }));
}
async function initShortcutsPanel(localizer) {
  activeLocalizer = localizer;
  if (!listenersBound) {
    listenersBound = true;
    document.getElementById("openShortcutsBtn")?.addEventListener("click", () => {
      chrome.tabs.create({ url: SHORTCUTS_PAGE_URL });
    });
    const refresh = () => {
      void renderShortcutRows();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refresh();
    });
  }
  await renderShortcutRows();
}
export {
  initShortcutsPanel
};
