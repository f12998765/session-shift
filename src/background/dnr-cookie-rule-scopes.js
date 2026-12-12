import { normalizeCookiePath } from "../lib/cookie-parser.js";
const UNRANKED = Number.MAX_SAFE_INTEGER;
function normalizeStoredDomain(domain, boundHost) {
  return (domain ?? boundHost)?.replace(/\.$/, "").toLowerCase() ?? null;
}
function addPath(pathsByHost, host, path) {
  pathsByHost.set(host, (pathsByHost.get(host) ?? /* @__PURE__ */ new Set()).add(path));
}
function isSendable(entry, opts, now) {
  if (entry.expires != null && entry.expires <= now) return false;
  if (opts.excludeSecure && entry.secure) return false;
  if (opts.excludeHttpOnly && entry.httpOnly) return false;
  return true;
}
function siteRanker(prioritySites) {
  const ranks = /* @__PURE__ */ new Map();
  return (host) => {
    let rank = ranks.get(host);
    if (rank === void 0) {
      const index = prioritySites.findIndex((site) => host === site || host.endsWith("." + site));
      rank = index === -1 ? UNRANKED : index;
      ranks.set(host, rank);
    }
    return rank;
  };
}
function buildCookieRuleScopes(store, boundHost, serializeOpts, prioritySites) {
  const exactHosts = /* @__PURE__ */ new Set();
  const pathsByHost = /* @__PURE__ */ new Map();
  const pathsByDomain = /* @__PURE__ */ new Map();
  const now = Date.now();
  if (boundHost) exactHosts.add(boundHost.toLowerCase());
  for (const entry of Object.values(store)) {
    if (!isSendable(entry, serializeOpts, now)) continue;
    const domain = normalizeStoredDomain(entry.domain, boundHost);
    if (!domain) continue;
    const path = normalizeCookiePath(entry.path);
    const domainWithoutDot = domain.replace(/^\./, "");
    if (domain.startsWith(".")) {
      addPath(pathsByDomain, domainWithoutDot, path);
      for (const host of exactHosts) {
        if (host === domainWithoutDot || host.endsWith("." + domainWithoutDot)) addPath(pathsByHost, host, path);
      }
    } else {
      exactHosts.add(domain);
      addPath(pathsByHost, domain, path);
    }
  }
  for (const host of exactHosts) {
    for (const [domain, paths] of pathsByDomain) {
      if (host === domain || host.endsWith("." + domain)) {
        for (const path of paths) addPath(pathsByHost, host, path);
      }
    }
  }
  const rankOf = siteRanker(prioritySites);
  const scopes = [];
  for (const [host, paths] of pathsByHost) {
    for (const path of paths) scopes.push({ type: "host", host, path, rank: rankOf(host) });
  }
  for (const [host, paths] of pathsByDomain) {
    for (const path of paths) scopes.push({ type: "domain", host, path, rank: rankOf(host) });
  }
  return scopes.sort(
    (left, right) => left.rank - right.rank || left.path.length - right.path.length || (left.type === right.type ? left.host.localeCompare(right.host) : left.type === "host" ? -1 : 1)
  );
}
export {
  UNRANKED,
  buildCookieRuleScopes
};
