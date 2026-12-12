import { tabSessions, persistTabSessions, updateBadge } from "./session-manager.js";
import { updateDNRRulesForTab } from "./dnr-tab-rule-publisher.js";
import { markTabJoinedProfile } from "./pre-assignment-navigations.js";
import { isInternalSession } from "../lib/session-store.js";
import { getExtSettings } from "../lib/settings-store.js";
function registerLinkedTabInheritance(restored) {
  chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
    await restored;
    const { sourceTabId, tabId, url } = details;
    if (tabSessions[tabId] !== void 0) return;
    const settings = await getExtSettings();
    if (settings.autoInheritProfileForLinkedTabs === false) return;
    const openerSessionId = tabSessions[sourceTabId];
    if (!openerSessionId || isInternalSession(openerSessionId)) return;
    await updateDNRRulesForTab(tabId, openerSessionId, url);
    tabSessions[tabId] = openerSessionId;
    markTabJoinedProfile(tabId, Date.now());
    await persistTabSessions();
    updateBadge(tabId, openerSessionId);
  });
}
export {
  registerLinkedTabInheritance
};
