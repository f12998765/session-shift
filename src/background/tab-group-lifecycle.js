import { getExtSettings } from "../lib/settings-store.js";
import { reconcileTabGroupsSetting } from "../lib/tab-groups-permission.js";
import { tabSessions } from "./session-manager.js";
import { groupRegistryRestored, clearRegistry } from "./tab-group-registry.js";
import { reconcileIfPermissionLost, syncTabToGroup, ungroupAllManaged } from "./tab-group-sync.js";
function registerPermissionRemovedListener() {
  chrome.permissions.onRemoved.addListener(async (removed) => {
    if (removed.permissions?.includes("tabGroups")) await reconcileIfPermissionLost();
  });
}
async function releaseTabGroupsOnToggleOff() {
  const didUngroup = await ungroupAllManaged();
  if (!didUngroup) return;
  try {
    await chrome.permissions.remove({ permissions: ["tabGroups"] });
  } catch (e) {
    console.warn("[bg] releasing tabGroups permission failed:", e);
  }
}
async function syncAllOpenTabs() {
  await groupRegistryRestored;
  let tabs;
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  for (const tab of tabs) {
    if (tab.id === void 0 || tab.windowId === void 0) continue;
    const sessionId = tabSessions[tab.id];
    if (sessionId) await syncTabToGroup(tab.id, tab.windowId, sessionId);
  }
}
function registerSettingsListener() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !("ext_settings" in changes)) return;
    const before = changes.ext_settings.oldValue;
    const after = changes.ext_settings.newValue;
    if (before?.groupTabsByProfile === after?.groupTabsByProfile) return;
    if (after?.groupTabsByProfile === true) {
      void syncAllOpenTabs();
    } else {
      void releaseTabGroupsOnToggleOff();
    }
  });
}
async function startupReconcile() {
  await groupRegistryRestored;
  const settings = await getExtSettings();
  if (settings.groupTabsByProfile !== true) return;
  if (await reconcileTabGroupsSetting()) await clearRegistry();
}
export {
  registerPermissionRemovedListener,
  registerSettingsListener,
  startupReconcile
};
