import { cookieMatchesRequest } from "../lib/cookie-parser.js";
import { getEtld1 } from "../lib/public-suffix.js";
const MAX_PROMOTED_SITES = 100;
const PROMOTED_SITES_KEY = "tabPromotedSites";
const MAX_RULE_SETS = 8;
const ruleSets = /* @__PURE__ */ new Map();
const promotedSites = /* @__PURE__ */ new Map();
const navigationTargets = /* @__PURE__ */ new Map();
const requestStarts = /* @__PURE__ */ new Map();
const judgedHops = /* @__PURE__ */ new Map();
const distrustedChains = /* @__PURE__ */ new Set();
const latestNavigations = /* @__PURE__ */ new Map();
function parseWebUrl(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
  } catch {
    return null;
  }
}
function siteOfUrl(url) {
  const parsed = parseWebUrl(url);
  return parsed ? getEtld1(parsed.hostname) : null;
}
const leavesNothingOut = (rules) => rules.droppedHostPaths.size === 0 && rules.droppedDomainPaths.size === 0 && rules.defaultPortOnlyHosts.size === 0;
function leavesCookiesBehind(rules, url) {
  const host = url.hostname.toLowerCase();
  const matchesAny = (paths, domain) => (paths ?? []).some((path) => cookieMatchesRequest({ value: "", domain, path }, url.href));
  if (rules.scopedHosts.has(host)) {
    if (url.port && rules.defaultPortOnlyHosts.has(host)) return true;
    return matchesAny(rules.droppedHostPaths.get(host), host);
  }
  for (let domain = host; ; domain = domain.slice(domain.indexOf(".") + 1)) {
    if (matchesAny(rules.droppedDomainPaths.get(domain), "." + domain)) return true;
    if (!domain.includes(".")) return false;
  }
}
function ruleSetsPossiblyLiveAt(sets, at) {
  let confirmed = null;
  const inFlight = [];
  for (const rules of sets) {
    if (rules.liveAt !== null && rules.liveAt <= at) confirmed = rules;
    else if (rules.sentAt <= at) inFlight.push(rules);
  }
  return [confirmed ?? sets[0], ...inFlight];
}
function hasPublishedRules(tabId) {
  return ruleSets.has(tabId);
}
function beginRuleSet(tabId, coverage) {
  const rules = { ...coverage, sentAt: Date.now(), liveAt: null };
  ruleSets.set(tabId, [...ruleSets.get(tabId) ?? [], rules].slice(-MAX_RULE_SETS));
  return rules;
}
function confirmRuleSet(rules) {
  rules.liveAt = Date.now();
}
function discardRuleSet(tabId, rules) {
  const sets = ruleSets.get(tabId);
  if (sets) ruleSets.set(tabId, sets.filter((other) => other !== rules));
}
function recordAssumedRuleSet(tabId, coverage) {
  if (!ruleSets.has(tabId)) ruleSets.set(tabId, [{ ...coverage, sentAt: 0, liveAt: 0 }]);
}
function leftOutSite(tabId, url, at) {
  const sets = ruleSets.get(tabId);
  if (!sets || sets.length === 0) return void 0;
  const candidates = ruleSetsPossiblyLiveAt(sets, at).filter((rules) => !leavesNothingOut(rules));
  if (candidates.length === 0) return null;
  const parsed = parseWebUrl(url);
  if (!parsed) return null;
  return candidates.some((rules) => leavesCookiesBehind(rules, parsed)) ? getEtld1(parsed.hostname) : null;
}
function noteRequestStart(requestId, url, at) {
  requestStarts.set(requestId, { url, at });
}
function requestStartedAt(requestId, url) {
  const start = requestStarts.get(requestId);
  return start?.url === url ? start.at : 0;
}
function markHopJudged(requestId, url) {
  judgedHops.set(requestId, url);
}
function isHopJudged(requestId, url) {
  return judgedHops.get(requestId) === url;
}
function distrustChain(requestId) {
  distrustedChains.add(requestId);
}
function isDistrustedChain(requestId) {
  return distrustedChains.has(requestId);
}
function forgetRequest(requestId) {
  requestStarts.delete(requestId);
  judgedHops.delete(requestId);
  distrustedChains.delete(requestId);
}
function noteTopNavigation(tabId, requestId) {
  latestNavigations.set(tabId, requestId);
}
function isLatestTopNavigation(tabId, requestId) {
  return latestNavigations.get(tabId) === requestId;
}
function promoteSite(tabId, site) {
  const current = promotedSites.get(tabId) ?? [];
  if (current[0] === site) return false;
  promotedSites.set(tabId, [site, ...current.filter((other) => other !== site)].slice(0, MAX_PROMOTED_SITES));
  persistPromotedSites();
  return true;
}
function rememberNavigationTarget(tabId, url) {
  navigationTargets.set(tabId, url);
}
function navigationTargetOf(tabId) {
  return navigationTargets.get(tabId);
}
function clearNavigationTarget(tabId) {
  navigationTargets.delete(tabId);
}
function prioritySitesForTab(tabId, urls) {
  const sites = urls.map(siteOfUrl).filter((site) => site !== null);
  return [.../* @__PURE__ */ new Set([...sites, ...promotedSites.get(tabId) ?? []])];
}
function forgetTabRuleCoverage(tabId) {
  ruleSets.delete(tabId);
  navigationTargets.delete(tabId);
  latestNavigations.delete(tabId);
  if (promotedSites.delete(tabId)) persistPromotedSites();
}
function persistPromotedSites() {
  chrome.storage.session.set({ [PROMOTED_SITES_KEY]: Object.fromEntries(promotedSites) }).catch((e) => console.warn("[dnr] persisting promoted sites failed:", e));
}
async function restorePromotedSites() {
  try {
    const result = await chrome.storage.session.get([PROMOTED_SITES_KEY]);
    const stored = result[PROMOTED_SITES_KEY] ?? {};
    for (const [tabId, sites] of Object.entries(stored)) {
      if (!promotedSites.has(Number(tabId)) && Array.isArray(sites)) promotedSites.set(Number(tabId), sites);
    }
  } catch (e) {
    console.warn("[dnr] restoring promoted sites failed:", e);
  }
}
export {
  beginRuleSet,
  clearNavigationTarget,
  confirmRuleSet,
  discardRuleSet,
  distrustChain,
  forgetRequest,
  forgetTabRuleCoverage,
  hasPublishedRules,
  isDistrustedChain,
  isHopJudged,
  isLatestTopNavigation,
  leftOutSite,
  markHopJudged,
  navigationTargetOf,
  noteRequestStart,
  noteTopNavigation,
  prioritySitesForTab,
  promoteSite,
  recordAssumedRuleSet,
  rememberNavigationTarget,
  requestStartedAt,
  restorePromotedSites,
  siteOfUrl
};
