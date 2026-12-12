async function migrateToProfiles() {
  const all = await chrome.storage.local.get(null);
  const listKeys = Object.keys(all).filter((k) => k.startsWith("list_"));
  if (listKeys.length === 0) return;
  const seen = /* @__PURE__ */ new Set();
  const profiles = Array.isArray(all.profiles) ? [...all.profiles] : [];
  for (const p of profiles) if (p && typeof p.id === "string") seen.add(p.id);
  for (const key of listKeys) {
    const list = all[key];
    if (!Array.isArray(list)) continue;
    for (const s of list) {
      if (!s || typeof s.id !== "string" || seen.has(s.id)) continue;
      seen.add(s.id);
      profiles.push({ id: s.id, name: s.name || s.id, hue: s.hue });
    }
  }
  await chrome.storage.local.set({ profiles });
  await chrome.storage.local.remove(listKeys);
}
export {
  migrateToProfiles
};
