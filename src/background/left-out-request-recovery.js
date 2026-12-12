import { tabSessions } from "./session-manager.js";
import { updateDNRRulesForTab } from "./dnr-tab-rule-publisher.js";
import { deferHeldRedirectToReplay } from "./held-redirects.js";
import {
  distrustChain,
  forgetRequest,
  hasPublishedRules,
  isDistrustedChain,
  isHopJudged,
  isLatestTopNavigation,
  leftOutSite,
  markHopJudged,
  noteRequestStart,
  noteTopNavigation,
  promoteSite,
  requestStartedAt
} from "./tab-cookie-rule-coverage.js";
const coveringSites = /* @__PURE__ */ new Map();
const replayTargets = /* @__PURE__ */ new Map();
const replayRequests = /* @__PURE__ */ new Set();
const withoutFragment = (url) => url.split("#")[0];
function isTopNavigation(details) {
  return details.type === "main_frame" && details.frameId === 0 && details.documentLifecycle !== "prerender";
}
function noteRequestStarted(details) {
  if (details.tabId < 0) return;
  noteRequestStart(details.requestId, details.url, details.timeStamp);
  if (isTopNavigation(details)) {
    noteTopNavigation(details.tabId, details.requestId);
    if (replayTargets.get(details.tabId) === withoutFragment(details.url)) {
      replayTargets.delete(details.tabId);
      replayRequests.add(details.requestId);
    }
  }
  const sessionId = tabSessions[details.tabId];
  if (sessionId && sessionId !== "default") judgeRequest(details, sessionId);
}
function judgeRequest(details, sessionId) {
  const { requestId, tabId, url } = details;
  if (isHopJudged(requestId, url)) return;
  const site = leftOutSite(tabId, url, requestStartedAt(requestId, url));
  if (site === void 0) return;
  markHopJudged(requestId, url);
  if (site !== null) recoverLeftOutRequest(details, sessionId, site);
}
async function ensureRequestJudged(details, sessionId) {
  if (isHopJudged(details.requestId, details.url)) return;
  if (!hasPublishedRules(details.tabId)) await updateDNRRulesForTab(details.tabId, sessionId).catch(() => {
  });
  judgeRequest(details, sessionId);
}
function coverSite(tabId, sessionId, site) {
  const key = `${tabId}:${site}`;
  const promoted = promoteSite(tabId, site);
  let covering = coveringSites.get(key);
  if (!covering && promoted) {
    covering = updateDNRRulesForTab(tabId, sessionId).catch((error) => console.error(`[dnr] covering ${site} for tab ${tabId} failed:`, error)).finally(() => coveringSites.delete(key));
    coveringSites.set(key, covering);
  }
  return covering ?? null;
}
function recoverLeftOutRequest(details, sessionId, site) {
  const { requestId, tabId, url } = details;
  const firstBareHop = !isDistrustedChain(requestId);
  distrustChain(requestId);
  const covering = coverSite(tabId, sessionId, site);
  if (!firstBareHop || !isTopNavigation(details) || details.method !== "GET") return;
  const replayed = (covering ?? Promise.resolve()).then(() => replayNavigation(tabId, requestId, url)).catch((error) => {
    console.error(`[dnr] requesting ${site} again for tab ${tabId} failed:`, error);
    return false;
  });
  deferHeldRedirectToReplay(tabId, details.frameId, requestId, replayed);
}
async function replayNavigation(tabId, requestId, url) {
  if (!isLatestTopNavigation(tabId, requestId) || leftOutSite(tabId, url, Date.now()) !== null) return false;
  const tab = await chrome.tabs.get(tabId);
  const target = tab.pendingUrl && withoutFragment(tab.pendingUrl) === withoutFragment(url) ? tab.pendingUrl : url;
  replayTargets.set(tabId, withoutFragment(url));
  try {
    await chrome.tabs.update(tabId, { url: target });
  } catch (error) {
    replayTargets.delete(tabId);
    throw error;
  }
  return true;
}
async function refreshRulesBeforeNavigation(tabId, url) {
  const sessionId = tabSessions[tabId];
  if (!sessionId || sessionId === "default" || !/^https?:/.test(url)) return;
  if (!hasPublishedRules(tabId)) {
    await updateDNRRulesForTab(tabId, sessionId, url);
    return;
  }
  const site = leftOutSite(tabId, url, Date.now());
  if (site) await coverSite(tabId, sessionId, site);
}
function noteRequestFinished(details) {
  if (replayRequests.delete(details.requestId) && details.fromCache) {
    chrome.tabs.reload(details.tabId, { bypassCache: true }).catch(() => {
    });
  }
  forgetRequest(details.requestId);
}
export {
  ensureRequestJudged,
  noteRequestFinished,
  noteRequestStarted,
  refreshRulesBeforeNavigation
};
