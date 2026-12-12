// 备份 / 恢复：配置（含 cookie）、收藏
const BACKUP_FORMAT = "sessionshift-backup/1";
const FAVORITES_FORMAT = "sessionshift-favorites/1";
const PROFILES_FORMAT = "sessionshift-profiles/1";
const MAX_FAVORITES = 50;

async function readAll() {
  return chrome.storage.local.get(null);
}

function jsonDownload(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

async function buildBackup() {
  const all = await readAll();
  const profiles = Array.isArray(all.profiles) ? all.profiles : [];
  const cookies = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith("cookies_")) cookies[key.slice("cookies_".length)] = value;
  }
  return {
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    profiles,
    cookies,
    favorites: Array.isArray(all.favorites) ? all.favorites : []
  };
}

async function buildProfilesBackup() {
  const all = await readAll();
  const profiles = Array.isArray(all.profiles) ? all.profiles : [];
  const cookies = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith("cookies_")) cookies[key.slice("cookies_".length)] = value;
  }
  const storage = {};
  for (const profile of profiles) {
    try {
      const res = await chrome.runtime.sendMessage({ action: "collectProfileStorage", payload: { profileId: profile.id } });
      if (res?.entries?.length) storage[profile.id] = res.entries;
    } catch (_) { /* 后台不可用时跳过 localStorage */ }
  }
  return { format: PROFILES_FORMAT, exportedAt: new Date().toISOString(), profiles, cookies, storage };
}

async function downloadProfiles() {
  const data = await buildProfilesBackup();
  jsonDownload(`sessionshift-profiles-${stamp()}.json`, data);
  return { profiles: data.profiles.length, cookies: Object.keys(data.cookies).length };
}

async function importProfilesFile(file) {
  return importProfilesText(await readFileAsJson(file));
}

async function importProfilesText(data) {
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { throw new Error("不是合法的 JSON"); }
  }
  if (!data || !Array.isArray(data.profiles)) throw new Error("内容里没有配置数据");
  const stats = await applyImport({ profiles: data.profiles, cookies: data.cookies || {} }, { includeFavorites: false, includeProfiles: true });
  stats.storage = 0;
  if (data.storage && typeof data.storage === "object") {
    for (const [profileId, entries] of Object.entries(data.storage)) {
      if (!Array.isArray(entries) || entries.length === 0) continue;
      try {
        await chrome.runtime.sendMessage({ action: "queueProfileStorage", payload: { profileId, entries } });
        stats.storage += entries.length;
      } catch (_) { /* ignore */ }
    }
  }
  return stats;
}

async function buildProfilesText() {
  return JSON.stringify(await buildProfilesBackup(), null, 2);
}

async function buildFavoritesText() {
  return JSON.stringify(await buildFavoritesBackup(), null, 2);
}

async function importFavoritesText(data) {
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { throw new Error("不是合法的 JSON"); }
  }
  if (!data || !Array.isArray(data.favorites)) throw new Error("内容里没有收藏数据");
  return applyImport({ favorites: data.favorites }, { includeFavorites: true, includeProfiles: false });
}

async function buildFavoritesBackup() {
  const all = await readAll();
  return {
    format: FAVORITES_FORMAT,
    exportedAt: new Date().toISOString(),
    favorites: Array.isArray(all.favorites) ? all.favorites : []
  };
}

async function downloadBackup() {
  const data = await buildBackup();
  jsonDownload(`sessionshift-backup-${stamp()}.json`, data);
  return { profiles: data.profiles.length, favorites: data.favorites.length, cookies: Object.keys(data.cookies).length };
}

async function downloadFavorites() {
  const data = await buildFavoritesBackup();
  jsonDownload(`sessionshift-favorites-${stamp()}.json`, data);
  return { favorites: data.favorites.length };
}

function readFileAsJson(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch (e) {
        reject(new Error("文件不是合法的 JSON"));
      }
    };
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsText(file);
  });
}

function normalizeProfile(p) {
  if (!p || typeof p.id !== "string" || !p.id) return null;
  return {
    id: p.id,
    name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 100) : p.id,
    hue: Number.isFinite(Number(p.hue)) ? Number(p.hue) : 210
  };
}

function normalizeFavorite(f) {
  if (!f || typeof f.url !== "string" || typeof f.sessionId !== "string") return null;
  let url;
  try {
    const parsed = new URL(f.url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    url = parsed.href;
  } catch {
    return null;
  }
  return {
    id: typeof f.id === "string" && f.id ? f.id : `fav_${crypto.randomUUID()}`,
    label: typeof f.label === "string" && f.label.trim() ? f.label.trim().slice(0, 100) : url,
    url,
    sessionId: f.sessionId,
    createdAt: Number.isFinite(Number(f.createdAt)) ? Number(f.createdAt) : Date.now()
  };
}

async function applyImport(data, { includeFavorites = true, includeProfiles = true } = {}) {
  const all = await readAll();
  const stats = { profilesAdded: 0, profilesUpdated: 0, cookies: 0, favoritesAdded: 0, favoritesSkipped: 0 };

  if (includeProfiles) {
    const incoming = (data.profiles || []).map(normalizeProfile).filter(Boolean);
    const existing = Array.isArray(all.profiles) ? [...all.profiles] : [];
    const byId = new Map(existing.map((p) => [p.id, p]));
    for (const p of incoming) {
      if (byId.has(p.id)) {
        Object.assign(byId.get(p.id), { name: p.name, hue: p.hue });
        stats.profilesUpdated += 1;
      } else {
        existing.push(p);
        byId.set(p.id, p);
        stats.profilesAdded += 1;
      }
    }
    await chrome.storage.local.set({ profiles: existing });

    if (data.cookies && typeof data.cookies === "object") {
      const cookiePatch = {};
      for (const [sessionId, store] of Object.entries(data.cookies)) {
        if (!sessionId || typeof store !== "object") continue;
        cookiePatch[`cookies_${sessionId}`] = store;
        stats.cookies += 1;
      }
      if (Object.keys(cookiePatch).length) await chrome.storage.local.set(cookiePatch);
    }
  }

  if (includeFavorites) {
    const incoming = (data.favorites || []).map(normalizeFavorite).filter(Boolean);
    const existing = Array.isArray(all.favorites) ? [...all.favorites] : [];
    const seen = new Set(existing.map((f) => `${f.url}|${f.sessionId}`));
    for (const f of incoming) {
      const key = `${f.url}|${f.sessionId}`;
      if (seen.has(key) || existing.length >= MAX_FAVORITES) {
        stats.favoritesSkipped += 1;
        continue;
      }
      existing.push(f);
      seen.add(key);
      stats.favoritesAdded += 1;
    }
    await chrome.storage.local.set({ favorites: existing });
  }

  return stats;
}

async function importBackupFile(file) {
  const data = await readFileAsJson(file);
  if (!data || !String(data.format || "").startsWith("sessionshift-")) {
    throw new Error("不是 SessionShift 的备份文件");
  }
  return applyImport(data, { includeFavorites: true, includeProfiles: true });
}

async function importFavoritesFile(file) {
  return importFavoritesText(await readFileAsJson(file));
}


// ---------- 单条：配置 ----------
function safeName(name) {
  return String(name || "profile").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40);
}

async function buildProfileBackup(profileId) {
  const all = await readAll();
  const profile = (Array.isArray(all.profiles) ? all.profiles : []).find((p) => p.id === profileId);
  if (!profile) throw new Error("找不到这个配置");
  return {
    format: "sessionshift-profile/1",
    exportedAt: new Date().toISOString(),
    profile,
    cookies: all[`cookies_${profileId}`] || {},
    favorites: (Array.isArray(all.favorites) ? all.favorites : []).filter((f) => f.sessionId === profileId)
  };
}

async function downloadProfile(profileId) {
  const data = await buildProfileBackup(profileId);
  jsonDownload(`sessionshift-profile-${safeName(data.profile.name)}.json`, data);
  return {
    name: data.profile.name,
    cookies: Object.keys(data.cookies).length,
    favorites: data.favorites.length
  };
}

async function importProfileFile(file, { targetId = null } = {}) {
  const data = await readFileAsJson(file);
  if (!data || !data.profile || typeof data.profile.id !== "string") {
    throw new Error("不是 SessionShift 的配置文件");
  }
  const all = await readAll();
  const profiles = Array.isArray(all.profiles) ? [...all.profiles] : [];
  const favorites = Array.isArray(all.favorites) ? [...all.favorites] : [];

  let dest = targetId
    ? profiles.find((p) => p.id === targetId)
    : profiles.find((p) => p.id === data.profile.id);

  if (!dest) {
    dest = normalizeProfile(data.profile) || { id: data.profile.id, name: data.profile.name || "导入的配置", hue: 210 };
    profiles.push(dest);
  } else if (!targetId) {
    dest.name = normalizeProfile(data.profile)?.name || dest.name;
    const hue = Number(data.profile.hue);
    if (Number.isFinite(hue)) dest.hue = hue;
  }

  const cookiePatch = {};
  const incomingCookies = data.cookies && typeof data.cookies === "object" ? data.cookies : {};
  const merged = { ...(all[`cookies_${dest.id}`] || {}) };
  let cookieCount = 0;
  for (const [key, value] of Object.entries(incomingCookies)) {
    merged[key] = value;
    cookieCount += 1;
  }
  if (cookieCount) cookiePatch[`cookies_${dest.id}`] = merged;

  const incomingFavs = (data.favorites || []).map(normalizeFavorite).filter(Boolean);
  const seen = new Set(favorites.map((f) => `${f.url}|${f.sessionId}`));
  let favoritesAdded = 0;
  for (const fav of incomingFavs) {
    const key = `${fav.url}|${dest.id}`;
    if (seen.has(key) || favorites.length >= MAX_FAVORITES) continue;
    favorites.push({ ...fav, id: `fav_${crypto.randomUUID()}`, sessionId: dest.id });
    seen.add(key);
    favoritesAdded += 1;
  }

  await chrome.storage.local.set({ profiles, favorites, ...cookiePatch });
  return { profile: dest.name, cookies: cookieCount, favorites: favoritesAdded };
}

// ---------- 单条：收藏 ----------
async function buildFavoriteBackup(favoriteId) {
  const all = await readAll();
  const favorite = (Array.isArray(all.favorites) ? all.favorites : []).find((f) => f.id === favoriteId);
  if (!favorite) throw new Error("找不到这条收藏");
  return {
    format: "sessionshift-favorite/1",
    exportedAt: new Date().toISOString(),
    favorite
  };
}

async function downloadFavorite(favoriteId) {
  const data = await buildFavoriteBackup(favoriteId);
  jsonDownload(`sessionshift-favorite-${safeName(data.favorite.label)}.json`, data);
  return { label: data.favorite.label };
}

export {
  BACKUP_FORMAT,
  FAVORITES_FORMAT,
  applyImport,
  buildBackup,
  buildFavoritesText,
  buildProfilesText,
  downloadBackup,
  downloadFavorite,
  downloadFavorites,
  downloadProfile,
  downloadProfiles,
  importBackupFile,
  importFavoritesFile,
  importFavoritesText,
  importProfileFile,
  importProfilesFile,
  importProfilesText
};
