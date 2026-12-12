const FAVORITES_KEY = "favorites";
const MAX_FAVORITES = 50;
const MAX_LABEL_LENGTH = 100;
// 收藏色：用于列表与弹窗的描边，缺省时由 id 稳定哈希得到
const FAVORITE_PALETTE = ["#2F6FEB", "#7C3AED", "#D6336C", "#E8590C", "#12855A", "#0C8599", "#495057", "#B08900"];
function hashString(value) {
  let hash = 0;
  const text = String(value || "");
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(hash);
}
function defaultFavoriteColor(seed) {
  return FAVORITE_PALETTE[hashString(seed) % FAVORITE_PALETTE.length];
}
function normalizeFavoriteColor(color, fallbackSeed) {
  if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color.trim())) return color.trim().toUpperCase();
  return defaultFavoriteColor(fallbackSeed);
}
function favoriteColor(favorite) {
  return normalizeFavoriteColor(favorite?.color, favorite?.id ?? favorite?.url ?? "");
}
function isFavorite(value) {
  if (typeof value !== "object" || value === null) return false;
  const entry = value;
  return typeof entry.id === "string" && typeof entry.label === "string" && typeof entry.url === "string" && typeof entry.sessionId === "string";
}
async function getFavorites() {
  const result = await chrome.storage.local.get([FAVORITES_KEY]);
  const value = result[FAVORITES_KEY];
  return Array.isArray(value) ? value.filter(isFavorite) : [];
}
async function setFavorites(list) {
  await chrome.storage.local.set({ [FAVORITES_KEY]: list });
}
function normalizeFavoriteUrl(url) {
  if (typeof url !== "string") return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return parsed.href;
}
function normalizeFavoriteLabel(label, url) {
  const collapsed = (label ?? "").replace(/\s+/g, " ").trim();
  if (collapsed) return collapsed.slice(0, MAX_LABEL_LENGTH);
  try {
    return new URL(url).hostname;
  } catch {
    return url.slice(0, MAX_LABEL_LENGTH);
  }
}
let mutationQueue = Promise.resolve();
function mutateFavorites(mutator) {
  const task = mutationQueue.then(async () => {
    const current = await getFavorites();
    const { next, result } = mutator(current);
    if (next) await setFavorites(next);
    return result;
  });
  mutationQueue = task.catch(() => {
  });
  return task;
}
function addFavorite(input) {
  const url = normalizeFavoriteUrl(input.url);
  if (!url) return Promise.resolve({ status: "invalid-url" });
  return mutateFavorites((current) => {
    const existing = current.find((f) => f.url === url && f.sessionId === input.sessionId);
    if (existing) return { result: { status: "exists", favorite: existing } };
    if (current.length >= MAX_FAVORITES) return { result: { status: "limit" } };
    const id = "fav_" + crypto.randomUUID();
    const favorite = {
      id,
      label: normalizeFavoriteLabel(input.label, url),
      url,
      sessionId: input.sessionId,
      color: normalizeFavoriteColor(input.color, id + url),
      createdAt: Date.now()
    };
    return { next: [...current, favorite], result: { status: "added", favorite } };
  });
}
function updateFavorite(id, patch) {
  let patchedUrl = null;
  if (patch.url !== void 0) {
    patchedUrl = normalizeFavoriteUrl(patch.url);
    if (!patchedUrl) return Promise.resolve({ status: "invalid-url" });
  }
  return mutateFavorites((current) => {
    const index = current.findIndex((f) => f.id === id);
    if (index === -1) return { result: { status: "not-found" } };
    const previous = current[index];
    const url = patchedUrl ?? previous.url;
    const favorite = {
      ...previous,
      url,
      sessionId: patch.sessionId ?? previous.sessionId,
      // A cleared label falls back to the hostname of the URL actually being
      // stored, not the old one — editing URL and label together must not
      // resurrect the previous host as the label.
      label: patch.label !== void 0 ? normalizeFavoriteLabel(patch.label, url) : previous.label,
      color: patch.color !== void 0 ? normalizeFavoriteColor(patch.color, previous.id + url) : previous.color
    };
    const next = [...current];
    next[index] = favorite;
    return { next, result: { status: "updated", favorite } };
  });
}
function deleteFavorite(id) {
  return mutateFavorites((current) => {
    const next = current.filter((f) => f.id !== id);
    return next.length === current.length ? { result: false } : { next, result: true };
  });
}
function moveFavorite(id, direction) {
  return mutateFavorites((current) => {
    const index = current.findIndex((f) => f.id === id);
    if (index === -1) return { result: false };
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= current.length) return { result: false };
    const next = [...current];
    next[index] = current[target];
    next[target] = current[index];
    return { next, result: true };
  });
}
async function findFavorite(url, sessionId) {
  const normalized = normalizeFavoriteUrl(url);
  if (!normalized) return null;
  const list = await getFavorites();
  return list.find((f) => f.url === normalized && f.sessionId === sessionId) ?? null;
}
function removeFavoritesForSession(sessionId) {
  return mutateFavorites((current) => {
    const next = current.filter((f) => f.sessionId !== sessionId);
    const removed = current.length - next.length;
    return removed === 0 ? { result: 0 } : { next, result: removed };
  });
}
export {
  FAVORITE_PALETTE,
  MAX_FAVORITES,
  MAX_LABEL_LENGTH,
  favoriteColor,
  addFavorite,
  deleteFavorite,
  findFavorite,
  getFavorites,
  moveFavorite,
  normalizeFavoriteLabel,
  normalizeFavoriteUrl,
  removeFavoritesForSession,
  setFavorites,
  updateFavorite
};
