import { getCookieStore } from "../lib/session-store.js";
import { tabSessions } from "./session-manager.js";
import { buildDnrRulesForCookieStore } from "./dnr-cookie-rule-builder.js";
import {
  beginRuleSet,
  clearNavigationTarget,
  confirmRuleSet,
  discardRuleSet,
  forgetTabRuleCoverage,
  hasPublishedRules,
  navigationTargetOf,
  prioritySitesForTab,
  recordAssumedRuleSet,
  rememberNavigationTarget,
  siteOfUrl
} from "./tab-cookie-rule-coverage.js";
const MAX_DNR_RULES_PER_TAB = 100;
const MAX_REGEX_RULES_PER_TAB = 20;
const DNR_RULE_ID_STRIDE = 1e6;
const ALL_RESOURCE_TYPES = [
  "main_frame",
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "xmlhttprequest",
  "ping",
  "csp_report",
  "media",
  "websocket",
  "webbundle",
  "other"
];
const tabPublishes = /* @__PURE__ */ new Map();
function dnrRuleId(tabId) {
  return tabId % 1e6 + 1;
}
function dnrRuleIdsForTab(tabId) {
  const baseId = dnrRuleId(tabId);
  return Array.from({ length: MAX_DNR_RULES_PER_TAB }, (_, index) => baseId + index * DNR_RULE_ID_STRIDE);
}
function schemeOf(url) {
  if (url?.startsWith("https:")) return "https";
  return url?.startsWith("http:") ? "http" : null;
}
async function updateDNRRulesForTab(tabId, sessionId, navigationUrl) {
  const publishes = tabPublishes.get(tabId) ?? { requested: 0, sent: 0, live: Promise.resolve() };
  tabPublishes.set(tabId, publishes);
  const request = ++publishes.requested;
  const sendUnlessSuperseded = (send) => {
    if (request < publishes.sent) return publishes.live;
    publishes.sent = request;
    publishes.live = send();
    return publishes.live;
  };
  const ruleIds = dnrRuleIdsForTab(tabId);
  if (!sessionId || sessionId === "default") {
    return sendUnlessSuperseded(async () => {
      forgetTabRuleCoverage(tabId);
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ruleIds, addRules: [] });
      if (publishes.requested === request) tabPublishes.delete(tabId);
    });
  }
  let tab = null;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return;
  }
  const boundHost = null;
  if (navigationUrl) rememberNavigationTarget(tabId, navigationUrl);
  const committedScheme = schemeOf(tab?.url);
  if (committedScheme) clearNavigationTarget(tabId);
  const navigationTarget = navigationTargetOf(tabId);
  const scheme = committedScheme ?? schemeOf(navigationTarget);
  const serializeOpts = scheme === "https" ? {} : { excludeSecure: true };
  const store = await getCookieStore(sessionId);
  if (request < publishes.sent) return publishes.live;
  const build = (prioritySites2, limits) => buildDnrRulesForCookieStore({
    tabId,
    ruleIds,
    boundHost,
    scheme,
    store,
    serializeOpts,
    resourceTypes: ALL_RESOURCE_TYPES,
    firstPartyDomain: siteOfUrl(tab?.url),
    prioritySites: prioritySites2,
    ...limits
  });
  const prioritySites = prioritySitesForTab(tabId, [navigationUrl, tab?.pendingUrl, tab?.url, navigationTarget]);
  if (!hasPublishedRules(tabId)) {
    const live = build(prioritySitesForTab(tabId, [tab?.url]), { regexRuleBudget: MAX_REGEX_RULES_PER_TAB });
    recordAssumedRuleSet(tabId, live.coverage);
  }
  const attempts = [
    { regexRuleBudget: MAX_REGEX_RULES_PER_TAB },
    { regexRuleBudget: 0, prioritySitesOnly: true }
  ];
  return sendUnlessSuperseded(async () => {
    let failure;
    for (const limits of attempts) {
      if (request < publishes.sent) return publishes.live;
      const { rules, coverage } = build(prioritySites, limits);
      const ruleSet = beginRuleSet(tabId, coverage);
      try {
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ruleIds, addRules: rules });
        confirmRuleSet(ruleSet);
        return;
      } catch (error) {
        discardRuleSet(tabId, ruleSet);
        failure = error;
        console.error(`[dnr] Chrome refused ${rules.length} rule(s) for tab ${tabId}:`, error);
      }
    }
    console.error(`[dnr] tab ${tabId} keeps its previous rules: no rule set was accepted`);
    throw failure;
  });
}
async function updateDNRRulesForProfileTabs(sessionId, originTabId) {
  for (const [tabId, tabSessionId] of Object.entries(tabSessions)) {
    if (tabSessionId !== sessionId || Number(tabId) === originTabId) continue;
    void updateDNRRulesForTab(Number(tabId), sessionId).catch(() => {
    });
  }
  await updateDNRRulesForTab(originTabId, sessionId);
}
export {
  dnrRuleId,
  dnrRuleIdsForTab,
  updateDNRRulesForProfileTabs,
  updateDNRRulesForTab
};
