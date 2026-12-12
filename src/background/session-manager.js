import { getProfiles, isInternalSession } from "../lib/session-store.js";
import { DEFAULT_HUE, badgeBackgroundRgba, badgeTextRgba } from "../lib/profile-color.js";
import { getIconSetForHue } from "./profile-icon-renderer.js";
let tabSessions = {};
async function restoreTabSessions() {
  try {
    const result = await chrome.storage.session.get(["tabSessions"]);
    if (result.tabSessions) {
      tabSessions = result.tabSessions;
    }
  } catch (e) {
    console.warn("[bg] restoreTabSessions failed:", e);
  }
}
async function persistTabSessions() {
  try {
    await chrome.storage.session.set({ tabSessions });
  } catch (e) {
    console.warn("[bg] persistTabSessions failed:", e);
  }
}
async function updateBadge(tabId, sessionId) {
  if (isInternalSession(sessionId)) {
    chrome.action.setBadgeText({ text: "", tabId });
    chrome.action.setIcon({ path: {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png"
    }, tabId }).catch(() => {
    });
    return;
  }
  let label = sessionId.replace(/^session_/, "").substring(0, 3).toUpperCase();
  let hue = DEFAULT_HUE;
  try {
    const list = await getProfiles();
    const session = list.find((s) => s.id === sessionId);
    if (session?.name) label = session.name.substring(0, 3).toUpperCase();
    if (session?.hue !== void 0) hue = session.hue;
  } catch (_) {
  }
  chrome.action.setBadgeBackgroundColor({ color: badgeBackgroundRgba(hue), tabId });
  if (typeof chrome.action.setBadgeTextColor === "function") {
    chrome.action.setBadgeTextColor({ color: badgeTextRgba(hue), tabId });
  }
  chrome.action.setBadgeText({ text: label, tabId });
  try {
    const imageData = await getIconSetForHue(hue);
    await chrome.action.setIcon({ imageData, tabId });
  } catch (_) {
  }
}
export {
  persistTabSessions,
  restoreTabSessions,
  tabSessions,
  updateBadge
};
