async function getCookieStore(sessionId) {
  const result = await chrome.storage.local.get([`cookies_${sessionId}`]);
  return result[`cookies_${sessionId}`] || {};
}
async function setCookieStore(sessionId, store) {
  await chrome.storage.local.set({ [`cookies_${sessionId}`]: store });
}
const PROFILES_KEY = "profiles";
async function getProfiles() {
  const result = await chrome.storage.local.get([PROFILES_KEY]);
  const value = result[PROFILES_KEY];
  return Array.isArray(value) ? value : [];
}
async function setProfiles(list) {
  await chrome.storage.local.set({ [PROFILES_KEY]: list });
}
function isInternalSession(sessionId) {
  return !sessionId || sessionId === "default";
}
async function findOrphanedCookieStores() {
  const all = await chrome.storage.local.get(null);
  const referenced = /* @__PURE__ */ new Set();
  const profiles = all[PROFILES_KEY];
  if (Array.isArray(profiles)) {
    for (const s of profiles) if (s && typeof s.id === "string") referenced.add(s.id);
  }
  const orphans = [];
  for (const key of Object.keys(all)) {
    if (!key.startsWith("cookies_")) continue;
    const id = key.slice("cookies_".length);
    if (isInternalSession(id)) continue;
    if (!referenced.has(id)) orphans.push(id);
  }
  return orphans;
}
async function duplicateSession(sessionId, buildDuplicateName = (name) => `${name} (copy)`) {
  const list = await getProfiles();
  const source = list.find((s) => s.id === sessionId);
  if (!source) throw new Error(`Session not found: ${sessionId}`);
  const newId = "session_" + crypto.randomUUID();
  const newSession = { id: newId, name: buildDuplicateName(source.name), hue: source.hue };
  await setProfiles([...list, newSession]);
  const store = await getCookieStore(sessionId);
  await setCookieStore(newId, { ...store });
  return newSession;
}
async function updateSessionHue(sessionId, hue) {
  const list = await getProfiles();
  let changed = false;
  const patched = list.map((s) => {
    if (s.id !== sessionId) return s;
    changed = true;
    return { ...s, hue };
  });
  if (changed) await setProfiles(patched);
}
async function deleteSessionData(sessionId) {
  const allKeys = await chrome.storage.local.get(null);
  const keysToRemove = [];
  for (const key of Object.keys(allKeys)) {
    if (key === `cookies_${sessionId}` || key.startsWith(`session_${sessionId}_`)) {
      keysToRemove.push(key);
    }
  }
  if (keysToRemove.length > 0) {
    await chrome.storage.local.remove(keysToRemove);
  }
}
export {
  deleteSessionData,
  duplicateSession,
  findOrphanedCookieStores,
  getCookieStore,
  getProfiles,
  isInternalSession,
  setCookieStore,
  setProfiles,
  updateSessionHue
};
