const REGISTRY_KEY = "tabGroupRegistry";
let registry = {};
async function restoreGroupRegistry() {
  try {
    const result = await chrome.storage.session.get([REGISTRY_KEY]);
    if (result[REGISTRY_KEY]) registry = result[REGISTRY_KEY];
  } catch (e) {
    console.warn("[bg] restoreGroupRegistry failed:", e);
  }
}
const groupRegistryRestored = restoreGroupRegistry();
async function persist() {
  try {
    await chrome.storage.session.set({ [REGISTRY_KEY]: registry });
  } catch (e) {
    console.warn("[bg] persistGroupRegistry failed:", e);
  }
}
function getGroupId(windowId, profileId) {
  return registry[windowId]?.[profileId];
}
async function setGroupId(windowId, profileId, groupId) {
  registry[windowId] ??= {};
  registry[windowId][profileId] = groupId;
  await persist();
}
async function dropGroupId(windowId, profileId) {
  if (!registry[windowId]) return;
  delete registry[windowId][profileId];
  if (Object.keys(registry[windowId]).length === 0) delete registry[windowId];
  await persist();
}
async function dropWindow(windowId) {
  if (!(windowId in registry)) return;
  delete registry[windowId];
  await persist();
}
async function dropGroupById(groupId) {
  let changed = false;
  for (const windowId of Object.keys(registry)) {
    for (const profileId of Object.keys(registry[windowId])) {
      if (registry[windowId][profileId] === groupId) {
        delete registry[windowId][profileId];
        changed = true;
      }
    }
    if (Object.keys(registry[windowId]).length === 0) delete registry[windowId];
  }
  if (changed) await persist();
}
function isManagedGroup(groupId) {
  return Object.values(registry).some((byProfile) => Object.values(byProfile).includes(groupId));
}
function allEntries() {
  const out = [];
  for (const [windowId, byProfile] of Object.entries(registry)) {
    for (const [profileId, groupId] of Object.entries(byProfile)) {
      out.push({ windowId: Number(windowId), profileId, groupId });
    }
  }
  return out;
}
async function clearRegistry() {
  registry = {};
  await persist();
}
export {
  allEntries,
  clearRegistry,
  dropGroupById,
  dropGroupId,
  dropWindow,
  getGroupId,
  groupRegistryRestored,
  isManagedGroup,
  restoreGroupRegistry,
  setGroupId
};
