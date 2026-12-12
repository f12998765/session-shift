const PROFILES_KEY = "profiles";
function getSavedSessions() {
  return new Promise((resolve) => {
    chrome.storage.local.get([PROFILES_KEY], (result) => {
      const value = result[PROFILES_KEY];
      resolve(Array.isArray(value) ? value : []);
    });
  });
}
function setSavedSessions(list) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [PROFILES_KEY]: list }, resolve);
  });
}
async function renameSession(sessionId, newName) {
  if (!newName || !newName.trim()) return false;
  const sessions = await getSavedSessions();
  const idx = sessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) return false;
  sessions[idx].name = newName.trim();
  await setSavedSessions(sessions);
  return sessions[idx];
}
export {
  getSavedSessions,
  renameSession,
  setSavedSessions
};
