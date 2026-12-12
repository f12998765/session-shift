import { getExtSettings } from "../lib/settings-store.js";
import { nearestTabGroupColor, resolveProfileHue } from "../lib/profile-color.js";
import { getProfiles, isInternalSession } from "../lib/session-store.js";
import { reconcileTabGroupsSetting } from "../lib/tab-groups-permission.js";
import {
  groupRegistryRestored,
  getGroupId,
  setGroupId,
  dropWindow,
  dropGroupById,
  isManagedGroup,
  allEntries,
  clearRegistry
} from "./tab-group-registry.js";
let reconciling = false;
async function reconcileIfPermissionLost() {
  if (reconciling) return;
  reconciling = true;
  try {
    if (await reconcileTabGroupsSetting()) {
      forgetAllAppearances();
      await clearRegistry();
    }
  } finally {
    reconciling = false;
  }
}
async function withTabGroups(fn) {
  if (typeof chrome.tabGroups === "undefined") return null;
  try {
    return await fn();
  } catch (e) {
    console.warn("[bg] tab-group-sync call failed:", e);
    await reconcileIfPermissionLost();
    return null;
  }
}
let mutationQueue = Promise.resolve();
function enqueue(fn) {
  const task = mutationQueue.then(fn, fn);
  mutationQueue = task.then(() => void 0, () => void 0);
  return task;
}
async function isEnabled() {
  const settings = await getExtSettings();
  return settings.groupTabsByProfile === true;
}
async function resolveGroupAppearance(sessionId) {
  const list = await getProfiles();
  const index = list.findIndex((s) => s.id === sessionId);
  if (index === -1) return { title: sessionId, color: "grey" };
  const profile = list[index];
  return { title: profile.name, color: nearestTabGroupColor(resolveProfileHue(profile, index)) };
}
const lastKnownAppearance = /* @__PURE__ */ new Map();
async function applyGroupAppearance(groupId, title, color) {
  lastKnownAppearance.set(groupId, { title, color });
  await chrome.tabGroups.update(groupId, { title, color });
}
async function forgetGroup(groupId) {
  lastKnownAppearance.delete(groupId);
  await dropGroupById(groupId);
}
function forgetAllAppearances() {
  lastKnownAppearance.clear();
}
const syncTabToGroup = (tabId, windowId, sessionId) => enqueue(() => syncTabToGroupImpl(tabId, windowId, sessionId));
async function syncTabToGroupImpl(tabId, windowId, sessionId) {
  if (typeof chrome.tabGroups === "undefined" || isInternalSession(sessionId)) return;
  await groupRegistryRestored;
  if (!await isEnabled()) return;
  await withTabGroups(async () => {
    let groupId = getGroupId(windowId, sessionId);
    if (groupId !== void 0) {
      try {
        const group = await chrome.tabGroups.get(groupId);
        if (group.windowId !== windowId) groupId = void 0;
      } catch {
        groupId = void 0;
      }
    }
    if (groupId === void 0) {
      groupId = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId } });
      const { title, color } = await resolveGroupAppearance(sessionId);
      await applyGroupAppearance(groupId, title, color);
      await setGroupId(windowId, sessionId, groupId);
    } else {
      await chrome.tabs.group({ tabIds: [tabId], groupId });
    }
  });
}
const syncProfileGroupAppearance = (sessionId) => enqueue(() => syncProfileGroupAppearanceImpl(sessionId));
async function syncProfileGroupAppearanceImpl(sessionId) {
  if (typeof chrome.tabGroups === "undefined") return;
  await groupRegistryRestored;
  if (!await isEnabled()) return;
  const { title, color } = await resolveGroupAppearance(sessionId);
  await withTabGroups(async () => {
    for (const entry of allEntries()) {
      if (entry.profileId !== sessionId) continue;
      try {
        await applyGroupAppearance(entry.groupId, title, color);
      } catch {
        await forgetGroup(entry.groupId);
      }
    }
  });
}
async function handleTabAttached(tabId, windowId, sessionId) {
  if (!sessionId) return;
  await syncTabToGroup(tabId, windowId, sessionId);
}
async function handleWindowRemoved(windowId) {
  await groupRegistryRestored;
  await dropWindow(windowId);
}
async function handleGroupUpdated(group) {
  await groupRegistryRestored;
  if (!isManagedGroup(group.id)) return;
  const known = lastKnownAppearance.get(group.id);
  if (known && group.title === known.title && group.color === known.color) return;
  await forgetGroup(group.id);
}
function registerGuardedListeners() {
  if (typeof chrome.tabGroups === "undefined") return;
  chrome.tabGroups.onRemoved.addListener((group) => {
    void forgetGroup(group.id);
  });
  chrome.tabGroups.onUpdated.addListener((group) => {
    void handleGroupUpdated(group);
  });
}
const ungroupAllManaged = () => enqueue(ungroupAllManagedImpl);
async function ungroupAllManagedImpl() {
  await groupRegistryRestored;
  const ran = await withTabGroups(async () => {
    for (const entry of allEntries()) {
      try {
        const tabs = await chrome.tabs.query({ windowId: entry.windowId, groupId: entry.groupId });
        const tabIds = tabs.map((t) => t.id).filter((id) => id !== void 0);
        if (tabIds.length > 0) await chrome.tabs.ungroup(tabIds);
      } catch {
      }
    }
    return true;
  });
  if (ran === null) return false;
  forgetAllAppearances();
  await clearRegistry();
  return true;
}
export {
  enqueue,
  forgetAllAppearances,
  handleTabAttached,
  handleWindowRemoved,
  reconcileIfPermissionLost,
  registerGuardedListeners,
  syncProfileGroupAppearance,
  syncTabToGroup,
  ungroupAllManaged,
  withTabGroups
};
