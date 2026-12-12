import { getProfiles } from "../lib/session-store.js";
import { getLanguagePreference, createLocalizer } from "../lib/localization.js";
const CTX_PARENT_ID = "ss-open-in-session";
async function rebuildContextMenu() {
  try {
    const localizer = await createLocalizer(await getLanguagePreference());
    await chrome.contextMenus.removeAll();
    const sessions = await getProfiles();
    if (sessions.length === 0) return;
    chrome.contextMenus.create({
      id: CTX_PARENT_ID,
      title: localizer.getMessage("contextMenuParentTitle") || "Open in Session",
      contexts: ["link"]
    });
    for (const session of sessions) {
      chrome.contextMenus.create({
        id: `ss-session-${session.id}`,
        parentId: CTX_PARENT_ID,
        title: session.name,
        contexts: ["link"]
      });
    }
  } catch (e) {
    console.warn("[bg] setupContextMenu failed:", e);
  }
}
let inFlight = null;
let trailingRequested = false;
function setupContextMenu() {
  if (inFlight) {
    trailingRequested = true;
    return inFlight;
  }
  inFlight = (async () => {
    await rebuildContextMenu();
    while (trailingRequested) {
      trailingRequested = false;
      await rebuildContextMenu();
    }
  })();
  inFlight.finally(() => {
    inFlight = null;
  });
  return inFlight;
}
function registerStorageListener() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if ("profiles" in changes) {
      setupContextMenu();
      return;
    }
    if ("ext_settings" in changes) {
      const before = changes.ext_settings.oldValue;
      const after = changes.ext_settings.newValue;
      if (before?.language !== after?.language) setupContextMenu();
    }
  });
}
export {
  registerStorageListener,
  setupContextMenu
};
