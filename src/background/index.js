import { restoreTabSessions, tabSessions, persistTabSessions, updateBadge } from "./session-manager.js";
import { registerWebRequestListener } from "./dnr-manager.js";
import { refreshRulesBeforeNavigation } from "./left-out-request-recovery.js";
import { updateDNRRulesForTab } from "./dnr-tab-rule-publisher.js";
import { restorePromotedSites } from "./tab-cookie-rule-coverage.js";
import { setupContextMenu, registerStorageListener } from "./context-menu-manager.js";
import { registerLinkedTabInheritance } from "./linked-tab-inheritance.js";
import { handleMessage } from "./message-handler.js";
import { registerDocumentCookieBroadcast } from "./document-cookie-sync.js";
import { forgetHeldRedirectsForTab } from "./held-redirects.js";
import { forgetPreAssignmentTab } from "./pre-assignment-navigations.js";
import { getProfiles, isInternalSession } from "../lib/session-store.js";
import { runExpiredPurge, runOrphanPurge } from "./storage-gc.js";
import { migrateToProfiles } from "../lib/profile-migration.js";
import { registerGuardedListeners, handleTabAttached, handleWindowRemoved } from "./tab-group-sync.js";
import {
  registerPermissionRemovedListener,
  registerSettingsListener,
  startupReconcile
} from "./tab-group-lifecycle.js";
const restored = Promise.all([restoreTabSessions(), restorePromotedSites()]).then(() => {
});
setupContextMenu();
registerStorageListener();
registerWebRequestListener();
registerDocumentCookieBroadcast();
registerLinkedTabInheritance(restored);
registerGuardedListeners();
registerPermissionRemovedListener();
registerSettingsListener();
void startupReconcile().catch((e) => console.warn("[bg] startupReconcile failed:", e));
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install" || details.reason === "update") {
    void migrateToProfiles();
  }
});
chrome.alarms.create("session-gc", { periodInMinutes: 1440 });
chrome.runtime.onStartup.addListener(() => {
  void runExpiredPurge();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "session-gc") return;
  void (async () => {
    await runExpiredPurge();
    await runOrphanPurge();
  })();
});
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    sendResponse({ error: "unauthorized" });
    return false;
  }
  restored.then(() => handleMessage(request, sender)).then(sendResponse).catch((err) => {
    console.error("[bg] message error:", err);
    sendResponse({ error: err.message });
  });
  return true;
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await restored;
  if (tabSessions[tabId] !== void 0) {
    delete tabSessions[tabId];
    await persistTabSessions();
  }
  updateDNRRulesForTab(tabId, "default").catch(() => {
  });
  forgetHeldRedirectsForTab(tabId);
  forgetPreAssignmentTab(tabId);
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await restored;
  updateBadge(tabId, tabSessions[tabId] || "default");
});
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  await restored;
  if (changeInfo.status === "loading") {
    const sessionId = tabSessions[tabId] || "default";
    if (!isInternalSession(sessionId)) updateBadge(tabId, sessionId);
  }
});
chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return;
  await restored;
  await refreshRulesBeforeNavigation(details.tabId, details.url).catch(() => {
  });
});
chrome.tabs.onAttached.addListener(async (tabId, attachInfo) => {
  await restored;
  await handleTabAttached(tabId, attachInfo.newWindowId, tabSessions[tabId]);
});
chrome.windows.onRemoved.addListener((windowId) => {
  void handleWindowRemoved(windowId);
});
chrome.contextMenus.onClicked.addListener(async (info) => {
  await restored;
  if (!info.linkUrl || !String(info.menuItemId).startsWith("ss-session-")) return;
  const sessionId = String(info.menuItemId).replace("ss-session-", "");
  let url;
  try {
    url = new URL(info.linkUrl).href;
  } catch {
    return;
  }
  await handleMessage(
    { action: "createSessionTab", payload: { url, sessionId } },
    { id: chrome.runtime.id }
  );
});
chrome.commands.onCommand.addListener(async (command) => {
  await restored;
  if (command !== "session-next" && command !== "session-prev") return;
  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch (_) {
    return;
  }
  if (!tab?.url || tab.url.startsWith("chrome://") || tab.id === void 0) return;
  const list = await getProfiles();
  if (list.length === 0) return;
  const currentId = tabSessions[tab.id] || "default";
  const currentIdx = list.findIndex((s) => s.id === currentId);
  const nextIdx = command === "session-next" ? currentIdx === -1 ? 0 : (currentIdx + 1) % list.length : currentIdx === -1 ? list.length - 1 : (currentIdx - 1 + list.length) % list.length;
  await handleMessage(
    { action: "setSession", payload: { tabId: tab.id, sessionId: list[nextIdx].id } },
    { id: chrome.runtime.id }
  );
  chrome.tabs.reload(tab.id, { bypassCache: true });
});
export {
  handleMessage
};
