import { serializeCookieHeader } from "../lib/cookie-parser.js";
import { getEtld1 } from "../lib/public-suffix.js";
import { buildCookieRuleScopes, UNRANKED } from "./dnr-cookie-rule-scopes.js";
const HELD_REDIRECT_MARKER = "sessionshift-held";
function pathFilterSuffix(path) {
  if (path === "/") return "/";
  return path.endsWith("/") ? path : `${path}^`;
}
function escapeRegex(value) {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}
function exactHostRegexFilter(scheme, host, path) {
  const hostPattern = escapeRegex(host);
  if (path === "/") return `^${scheme}://${hostPattern}(?::[0-9]+)?/`;
  const pathPattern = escapeRegex(path);
  return `^${scheme}://${hostPattern}(?::[0-9]+)?${pathPattern}(?:[/?#]|$)`;
}
function exactHostUrlFilter(scheme, host, path) {
  return `|${scheme}://${host}${pathFilterSuffix(path)}`;
}
function domainUrlFilter(scheme, path) {
  if (path === "/") return `|${scheme}://`;
  return `|${scheme}://*${pathFilterSuffix(path)}`;
}
function boundHostCondition(boundHost, scheme, resourceTypes) {
  if (scheme) {
    return { urlFilter: `|${scheme}://`, requestDomains: [getEtld1(boundHost)], resourceTypes };
  }
  return { requestDomains: [getEtld1(boundHost)], resourceTypes };
}
function buildRequestStripCondition(boundHost, scheme, resourceTypes, firstPartyDomain) {
  if (!boundHost) {
    void firstPartyDomain;
    return { resourceTypes };
  }
  return boundHostCondition(boundHost, scheme, resourceTypes);
}
function buildResponseStripCondition(boundHost, scheme, resourceTypes) {
  if (!boundHost) {
    return { resourceTypes };
  }
  return boundHostCondition(boundHost, scheme, resourceTypes);
}
function buildCookieCondition(scope, scheme, resourceTypes, anyPort) {
  if (scheme && scope.type === "host") {
    return anyPort ? { regexFilter: exactHostRegexFilter(scheme, scope.host, scope.path), resourceTypes } : { urlFilter: exactHostUrlFilter(scheme, scope.host, scope.path), resourceTypes };
  }
  if (scheme) {
    return {
      urlFilter: domainUrlFilter(scheme, scope.path),
      requestDomains: [scope.host],
      resourceTypes
    };
  }
  return { requestDomains: [scope.host], resourceTypes };
}
function addDroppedPath(paths, host, path) {
  paths.set(host, [...paths.get(host) ?? [], path]);
}
function buildDnrRulesForCookieStore(options) {
  const requestStripResourceTypes = options.requestStripResourceTypes ?? options.resourceTypes;
  const requestCondition = buildRequestStripCondition(
    options.boundHost,
    options.scheme,
    requestStripResourceTypes,
    options.firstPartyDomain
  );
  requestCondition.tabIds = [options.tabId];
  const strictResponseResourceTypes = options.responseStripResourceTypes ?? options.resourceTypes;
  const addRules = [
    {
      id: options.ruleIds[0],
      priority: 100,
      action: { type: "modifyHeaders", requestHeaders: [{ header: "Cookie", operation: "remove" }] },
      condition: requestCondition
    }
  ];
  if (strictResponseResourceTypes.length > 0) {
    const responseCondition = buildResponseStripCondition(
      options.boundHost,
      options.scheme,
      strictResponseResourceTypes
    );
    responseCondition.tabIds = [options.tabId];
    addRules.push({
      id: options.ruleIds[addRules.length],
      priority: 100,
      action: { type: "modifyHeaders", responseHeaders: [{ header: "set-cookie", operation: "remove" }] },
      condition: responseCondition
    });
  }
  addRules.push({
    id: options.ruleIds[addRules.length],
    priority: 100,
    action: {
      type: "modifyHeaders",
      responseHeaders: [
        { header: "location", operation: "remove" },
        { header: "server-timing", operation: "append", value: HELD_REDIRECT_MARKER }
      ]
    },
    condition: {
      tabIds: [options.tabId],
      resourceTypes: ["main_frame", "sub_frame"],
      responseHeaders: [{ header: "set-cookie" }]
    }
  });
  const coverage = {
    scopedHosts: /* @__PURE__ */ new Set(),
    droppedHostPaths: /* @__PURE__ */ new Map(),
    droppedDomainPaths: /* @__PURE__ */ new Map(),
    defaultPortOnlyHosts: /* @__PURE__ */ new Set()
  };
  const scopes = buildCookieRuleScopes(
    options.store,
    options.boundHost,
    options.serializeOpts,
    options.prioritySites ?? []
  );
  let regexRulesLeft = options.regexRuleBudget ?? Infinity;
  let droppedPriorityScopes = 0;
  const domainCookies = Object.fromEntries(
    Object.entries(options.store).filter(([, entry]) => entry.domain?.startsWith("."))
  );
  for (const scope of scopes) {
    if (scope.type === "host") coverage.scopedHosts.add(scope.host);
    const prioritised = scope.rank !== UNRANKED;
    if (addRules.length >= options.ruleIds.length || options.prioritySitesOnly && !prioritised) {
      addDroppedPath(
        scope.type === "host" ? coverage.droppedHostPaths : coverage.droppedDomainPaths,
        scope.host,
        scope.path
      );
      if (prioritised) droppedPriorityScopes++;
      continue;
    }
    const requestScheme = options.scheme ?? "https";
    const requestUrl = `${requestScheme}://${scope.host}${scope.path}`;
    const cookieStr = serializeCookieHeader(
      scope.type === "domain" ? domainCookies : options.store,
      { ...options.serializeOpts, requestUrl }
    );
    if (!cookieStr) continue;
    const needsExactHost = Boolean(options.scheme) && scope.type === "host";
    const anyPort = needsExactHost && regexRulesLeft > 0;
    if (anyPort) regexRulesLeft--;
    else if (needsExactHost) coverage.defaultPortOnlyHosts.add(scope.host);
    const condition = buildCookieCondition(scope, options.scheme, options.resourceTypes, anyPort);
    condition.tabIds = [options.tabId];
    addRules.push({
      id: options.ruleIds[addRules.length],
      priority: 100 + scope.path.length * 2 + (scope.type === "host" ? 1 : 0),
      action: {
        type: "modifyHeaders",
        requestHeaders: [{ header: "Cookie", operation: "set", value: cookieStr }]
      },
      condition
    });
  }
  if (droppedPriorityScopes > 0) {
    console.warn(
      `[dnr] rule budget (${options.ruleIds.length}) exhausted for tab ${options.tabId}; ${droppedPriorityScopes} cookie scope(s) of the tab's own sites dropped`
    );
  }
  return { rules: addRules, coverage };
}
export {
  HELD_REDIRECT_MARKER,
  buildDnrRulesForCookieStore
};
