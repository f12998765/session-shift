import { serializeCookieHeader } from "../lib/cookie-parser.js";
import { tabSessions } from "./session-manager.js";
const BROADCAST_DEBOUNCE_MS = 30;
const COOKIE_STORE_KEY_PREFIX = "cookies_";
function documentCookieUrl(sender) {
  for (const candidate of [sender.url, sender.origin ? `${sender.origin}/` : void 0]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" || url.protocol === "http:") return url.href;
    } catch {
    }
  }
  return null;
}
function serializeDocumentCookie(store, url) {
  if (!url) return "";
  return serializeCookieHeader(store, {
    excludeHttpOnly: true,
    excludeSecure: new URL(url).protocol !== "https:",
    requestUrl: url
  });
}
const pendingBroadcasts = /* @__PURE__ */ new Map();
function broadcastCookiesChanged(sessionId) {
  if (pendingBroadcasts.has(sessionId)) return;
  pendingBroadcasts.set(sessionId, setTimeout(() => {
    pendingBroadcasts.delete(sessionId);
    for (const [tabId, tabSessionId] of Object.entries(tabSessions)) {
      if (tabSessionId !== sessionId) continue;
      chrome.tabs.sendMessage(Number(tabId), { action: "cookiesChanged" }).catch(() => {
      });
    }
  }, BROADCAST_DEBOUNCE_MS));
}
function registerDocumentCookieBroadcast() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of Object.keys(changes)) {
      if (key.startsWith(COOKIE_STORE_KEY_PREFIX)) {
        broadcastCookiesChanged(key.slice(COOKIE_STORE_KEY_PREFIX.length));
      }
    }
  });
}
export {
  documentCookieUrl,
  registerDocumentCookieBroadcast,
  serializeDocumentCookie
};
