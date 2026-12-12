import { getCookieStore, setCookieStore, findOrphanedCookieStores } from "../lib/session-store.js";
import { withCookieLock } from "../lib/cookie-write-lock.js";
const ORPHAN_CANDIDATES_KEY = "gc_orphan_candidates";
async function runExpiredPurge() {
  const all = await chrome.storage.local.get(null);
  const now = Date.now();
  const sessionIds = Object.keys(all).filter((k) => k.startsWith("cookies_")).map((k) => k.slice("cookies_".length));
  for (const sessionId of sessionIds) {
    await withCookieLock(sessionId, async () => {
      const store = await getCookieStore(sessionId);
      let changed = false;
      for (const [key, entry] of Object.entries(store)) {
        const exp = entry?.expires;
        if (typeof exp === "number" && exp > 0 && exp <= now) {
          delete store[key];
          changed = true;
        }
      }
      if (changed) await setCookieStore(sessionId, store);
    });
  }
}
async function runOrphanPurge() {
  const stored = await chrome.storage.local.get(ORPHAN_CANDIDATES_KEY);
  const previousCandidates = Array.isArray(stored[ORPHAN_CANDIDATES_KEY]) ? stored[ORPHAN_CANDIDATES_KEY] : [];
  const currentOrphans = await findOrphanedCookieStores();
  const prevSet = new Set(previousCandidates);
  const confirmed = currentOrphans.filter((id) => prevSet.has(id));
  if (confirmed.length > 0) {
    await chrome.storage.local.remove(confirmed.map((id) => `cookies_${id}`));
  }
  const nextCandidates = currentOrphans.filter((id) => !confirmed.includes(id));
  await chrome.storage.local.set({ [ORPHAN_CANDIDATES_KEY]: nextCandidates });
}
export {
  runExpiredPurge,
  runOrphanPurge
};
