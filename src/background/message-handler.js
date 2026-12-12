import { getCookieStore, setCookieStore, getProfiles, isInternalSession, duplicateSession, updateSessionHue } from "../lib/session-store.js";
import { removeFavoritesForSession } from "../lib/favorites-store.js";
import { withCookieLock } from "../lib/cookie-write-lock.js";
import { parseCookieString, parseDocumentCookie, cookieKey, cookieMatchesRequest, defaultCookiePath, normalizeCookiePath, isValidCookieName, isValidCookieValue } from "../lib/cookie-parser.js";
import { tabSessions, persistTabSessions, updateBadge } from "./session-manager.js";
import { updateDNRRulesForTab, updateDNRRulesForProfileTabs } from "./dnr-tab-rule-publisher.js";
import { forceFreshLoadOnce } from "./tab-fresh-load.js";
import { getLanguagePreference, createLocalizer } from "../lib/localization.js";
import { syncTabToGroup, syncProfileGroupAppearance } from "./tab-group-sync.js";
import { documentCookieUrl, serializeDocumentCookie } from "./document-cookie-sync.js";
import { resolveHeldRedirect } from "./held-redirects.js";
async function handleMessage(request, sender) {
  switch (request.action) {
    case "setSession": {
      const { tabId, sessionId } = request.payload;
      if (typeof tabId !== "number" || typeof sessionId !== "string") {
        return { error: "invalid payload" };
      }
      if (sessionId !== "default") {
        const list = await getProfiles();
        if (!list.find((s) => s.id === sessionId)) return { error: "unknown session" };
      }
      tabSessions[tabId] = sessionId;
      await persistTabSessions();
      await updateDNRRulesForTab(tabId, sessionId);
      updateBadge(tabId, sessionId);
      if (sessionId !== "default") {
        await chrome.tabs.sendMessage(tabId, { action: "sessionBootstrapChanged" }).catch(() => null);
        try {
          const tab = await chrome.tabs.get(tabId);
          if (tab.windowId !== void 0) void syncTabToGroup(tabId, tab.windowId, sessionId).catch(() => {
          });
        } catch (_) {
        }
      }
      return { success: true, sessionId };
    }
    case "getSession": {
      const tabId = request.payload?.tabId ?? sender.tab?.id;
      if (tabId === void 0) return { sessionId: "default" };
      return { sessionId: tabSessions[tabId] || "default" };
    }
    case "resolveHeldRedirect": {
      const tabId = sender.tab?.id;
      if (tabId === void 0) return { url: null };
      return { url: await resolveHeldRedirect(tabId, sender.frameId ?? 0) };
    }
    case "collectProfileStorage": {
      const { profileId } = request.payload ?? {};
      if (typeof profileId !== "string") return { error: "invalid payload" };
      const tabs = await chrome.tabs.query({});
      const entries = [];
      for (const tab of tabs) {
        if (tab.id === undefined || !tab.url) continue;
        if (tabSessions[tab.id] !== profileId) continue;
        try {
          const [injection] = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            args: [profileId],
            func: (sid) => {
              const prefix = `__ext_${sid}_`;
              const out = {};
              for (let i = 0; i < localStorage.length; i += 1) {
                const key = localStorage.key(i);
                if (key && key.startsWith(prefix)) out[key.slice(prefix.length)] = localStorage.getItem(key);
              }
              return out;
            }
          });
          const items = injection?.result || {};
          if (Object.keys(items).length) {
            const origin = new URL(tab.url).origin;
            const existing = entries.find((e) => e.origin === origin);
            if (existing) Object.assign(existing.items, items);
            else entries.push({ origin, items });
          }
        } catch (e) {
          // 页面不可注入（chrome:// 等）时跳过
        }
      }
      return { entries };
    }
    case "queueProfileStorage": {
      const { profileId, entries } = request.payload ?? {};
      if (typeof profileId !== "string" || !Array.isArray(entries) || entries.length === 0) {
        return { ok: false };
      }
      await chrome.storage.local.set({ [`pending_storage_${profileId}`]: entries });
      return { ok: true };
    }
    case "pullPendingStorage": {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return { items: null };
      const sessionId = tabSessions[tabId];
      if (!sessionId || isInternalSession(sessionId)) return { items: null };
      const key = `pending_storage_${sessionId}`;
      const stored = await chrome.storage.local.get([key]);
      const list = Array.isArray(stored[key]) ? stored[key] : [];
      const origin = (() => { try { return new URL(sender.tab?.url || "").origin; } catch { return ""; } })();
      const entry = list.find((e) => e.origin === origin);
      return { sessionId, origin, items: entry ? entry.items : null };
    }
    case "consumePendingStorage": {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return { ok: false };
      const sessionId = tabSessions[tabId];
      if (!sessionId) return { ok: false };
      const key = `pending_storage_${sessionId}`;
      const stored = await chrome.storage.local.get([key]);
      const list = Array.isArray(stored[key]) ? stored[key] : [];
      const origin = (() => { try { return new URL(sender.tab?.url || "").origin; } catch { return ""; } })();
      const next = list.filter((e) => e.origin !== origin);
      if (next.length) await chrome.storage.local.set({ [key]: next });
      else await chrome.storage.local.remove([key]);
      return { ok: true };
    }
    case "getSessionForBootstrap": {
      const tabId = request.payload?.tabId ?? sender.tab?.id;
      if (tabId === void 0) return { sessionId: "default", cookieStr: "" };
      const sessionId = tabSessions[tabId] || "default";
      if (isInternalSession(sessionId)) return { sessionId: "default", cookieStr: "" };
      const store = await getCookieStore(sessionId);
      const cookieStr = serializeDocumentCookie(store, documentCookieUrl(sender));
      return { sessionId, cookieStr };
    }
    // Trust model: sessionId is derived from tabSessions[sender.tab.id] (server-side
    // authority). The cross-world nonce in page-api-proxy is defense-in-depth only;
    // do not add new trust on it.
    case "updateCookie": {
      const { cookieStr, setCookieStr, deletedNames, deleteTargets } = request.payload;
      const hasSet = typeof setCookieStr === "string" || typeof cookieStr === "string";
      const hasDelete = Array.isArray(deletedNames) || Array.isArray(deleteTargets);
      if (!hasSet && !hasDelete) return { error: "invalid payload" };
      const tabId = sender.tab?.id;
      if (tabId === void 0) return { error: "no tab context" };
      const sessionId = tabSessions[tabId];
      if (!sessionId || isInternalSession(sessionId)) {
        return { success: false, reason: "no isolated session" };
      }
      await withCookieLock(sessionId, async () => {
        const existing = await getCookieStore(sessionId);
        let currentUrl = null;
        try {
          currentUrl = new URL(request.payload.url ?? sender.tab?.url ?? "");
        } catch {
          currentUrl = null;
        }
        if (!currentUrl || currentUrl.protocol !== "https:" && currentUrl.protocol !== "http:") return;
        const cookieDomain = currentUrl.hostname;
        const requestUrl = currentUrl.href;
        const hasHttpOnlyCookie = (name) => Object.entries(existing).some(
          ([key, entry]) => (entry?.name ?? key) === name && entry?.httpOnly && cookieMatchesRequest(entry, requestUrl)
        );
        const deleteByName = (name) => {
          for (const [key, entry] of Object.entries(existing)) {
            if ((entry?.name ?? key) === name && !entry?.httpOnly && cookieMatchesRequest(entry, requestUrl)) {
              delete existing[key];
            }
          }
        };
        const setCookie = (name, value, path, expires) => {
          if (hasHttpOnlyCookie(name)) return;
          const key = cookieKey(name, cookieDomain, path);
          existing[key] = existing[key] ? { ...existing[key], name, domain: cookieDomain, path, value, expires } : { name, domain: cookieDomain, path, value, expires };
          if (key !== name && name in existing) delete existing[name];
        };
        if (typeof setCookieStr === "string") {
          const parsed = parseDocumentCookie(setCookieStr, requestUrl);
          if (parsed && isValidCookieName(parsed.name) && isValidCookieValue(parsed.value)) {
            if (parsed.expires !== null && parsed.expires <= Date.now()) {
              if (!hasHttpOnlyCookie(parsed.name)) deleteByName(parsed.name);
            } else {
              setCookie(parsed.name, parsed.value, parsed.path, parsed.expires);
            }
          }
        } else if (typeof cookieStr === "string") {
          for (const [name, value] of parseCookieString(cookieStr)) {
            if (!isValidCookieName(name) || !isValidCookieValue(value)) continue;
            setCookie(name, value, defaultCookiePath(currentUrl.pathname), null);
          }
        }
        if (Array.isArray(deletedNames)) {
          for (const name of deletedNames) {
            if (typeof name !== "string") continue;
            if (hasHttpOnlyCookie(name)) continue;
            deleteByName(name);
          }
        }
        if (Array.isArray(deleteTargets)) {
          for (const target of deleteTargets) {
            if (typeof target?.name !== "string") continue;
            const targetPath = typeof target.path === "string" ? normalizeCookiePath(target.path) : null;
            const targetDomain = typeof target.domain === "string" ? target.domain.replace(/^\./, "").toLowerCase() : null;
            for (const [key, entry] of Object.entries(existing)) {
              if ((entry?.name ?? key) !== target.name || entry?.httpOnly) continue;
              if (targetPath && normalizeCookiePath(entry.path) !== targetPath) continue;
              if (targetDomain && (entry.domain ?? "").replace(/^\./, "").toLowerCase() !== targetDomain) continue;
              delete existing[key];
            }
          }
        }
        await setCookieStore(sessionId, existing);
      });
      await updateDNRRulesForProfileTabs(sessionId, tabId);
      return { success: true };
    }
    case "refreshBadge": {
      const { tabId } = request.payload;
      if (typeof tabId !== "number") return { error: "invalid payload" };
      const sessionId = tabSessions[tabId] || "default";
      await updateBadge(tabId, sessionId);
      return { success: true };
    }
    case "deleteSession": {
      const { sessionId } = request.payload;
      if (typeof sessionId !== "string") return { error: "invalid payload" };
      const affectedTabIds = [];
      for (const [tid, sid] of Object.entries(tabSessions)) {
        if (sid === sessionId) {
          affectedTabIds.push(Number(tid));
          delete tabSessions[tid];
        }
      }
      await persistTabSessions();
      for (const tid of affectedTabIds) {
        await updateDNRRulesForTab(tid, "default");
        updateBadge(tid, "default");
      }
      await removeFavoritesForSession(sessionId);
      return { success: true, affectedTabIds };
    }
    case "createSessionTab": {
      const { url, sessionId } = request.payload;
      if (typeof url !== "string" || typeof sessionId !== "string") {
        return { error: "invalid payload" };
      }
      if (!/^https?:/.test(url)) return { error: "invalid url scheme" };
      const list = await getProfiles();
      if (!list.find((s) => s.id === sessionId)) return { error: "unknown session" };
      const newTab = await chrome.tabs.create({ url: "about:blank", active: true });
      if (newTab.id === void 0) return { error: "tab creation failed" };
      const tabId = newTab.id;
      tabSessions[tabId] = sessionId;
      await persistTabSessions();
      await updateDNRRulesForTab(tabId, sessionId, url);
      updateBadge(tabId, sessionId);
      if (newTab.windowId !== void 0) void syncTabToGroup(tabId, newTab.windowId, sessionId).catch(() => {
      });
      forceFreshLoadOnce(tabId);
      await chrome.tabs.update(tabId, { url });
      return { success: true, tabId };
    }
    case "duplicateSession": {
      const { sessionId } = request.payload ?? {};
      if (typeof sessionId !== "string") {
        return { error: "invalid payload" };
      }
      const localizer = await createLocalizer(await getLanguagePreference());
      const newSession = await duplicateSession(
        sessionId,
        (name) => localizer.getMessage("duplicatedSessionName", [name]) || `${name} (copy)`
      );
      return { success: true, session: newSession };
    }
    case "colorSession": {
      const { sessionId, hue } = request.payload;
      if (typeof sessionId !== "string" || typeof hue !== "number" || hue < 0 || hue > 360) {
        return { error: "invalid payload" };
      }
      await updateSessionHue(sessionId, hue);
      for (const [tid, sid] of Object.entries(tabSessions)) {
        if (sid === sessionId) updateBadge(Number(tid), sessionId);
      }
      void syncProfileGroupAppearance(sessionId).catch(() => {
      });
      return { success: true };
    }
    case "renameProfileGroups": {
      const { sessionId } = request.payload;
      if (typeof sessionId !== "string") return { error: "invalid payload" };
      void syncProfileGroupAppearance(sessionId).catch(() => {
      });
      return { success: true };
    }
    default:
      return { error: `unknown action: ${request.action}` };
  }
}
export {
  handleMessage
};
