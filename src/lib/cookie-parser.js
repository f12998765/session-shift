import { isPublicSuffix } from "./public-suffix.js";
function isValidDomainAttribute(domainAttr, requestHost) {
  const cleaned = domainAttr.replace(/^\./, "").toLowerCase();
  const host = requestHost.toLowerCase();
  if (!cleaned) return false;
  const isIpLiteral = /^(\d+\.){3}\d+$/.test(cleaned) || /^\[?[0-9a-f:]+\]?$/.test(cleaned);
  if (!cleaned.includes(".") && cleaned !== "localhost" && !isIpLiteral) return false;
  if (cleaned === host) return true;
  return host.endsWith("." + cleaned);
}
function defaultCookiePath(pathname) {
  if (!pathname || !pathname.startsWith("/")) return "/";
  const rightmostSlash = pathname.lastIndexOf("/");
  if (rightmostSlash <= 0) return "/";
  return pathname.slice(0, rightmostSlash);
}
function normalizeCookiePath(path) {
  return path && path.startsWith("/") ? path : "/";
}
function domainMatches(cookieDomain, requestHost) {
  if (!cookieDomain) return true;
  const normalizedDomain = cookieDomain.toLowerCase();
  const normalizedHost = requestHost.toLowerCase();
  if (normalizedDomain.startsWith(".")) {
    const parentDomain = normalizedDomain.slice(1);
    return normalizedHost === parentDomain || normalizedHost.endsWith("." + parentDomain);
  }
  return normalizedHost === normalizedDomain;
}
function pathMatches(cookiePath, requestPath) {
  const normalizedCookiePath = normalizeCookiePath(cookiePath);
  const normalizedRequestPath = requestPath || "/";
  if (normalizedCookiePath === "/") return true;
  if (normalizedRequestPath === normalizedCookiePath) return true;
  if (!normalizedRequestPath.startsWith(normalizedCookiePath)) return false;
  if (normalizedCookiePath.endsWith("/")) return true;
  return normalizedRequestPath.charAt(normalizedCookiePath.length) === "/";
}
function cookieMatchesRequest(entry, requestUrl) {
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return true;
  }
  return domainMatches(entry.domain, url.hostname) && pathMatches(entry.path, url.pathname || "/");
}
function parseSetCookie(setCookieStr, requestUrl) {
  const parts = setCookieStr.split(";");
  if (parts.length === 0) {
    return null;
  }
  const [nameValue] = parts;
  const trimmed = nameValue.trim();
  const eqIndex = trimmed.indexOf("=");
  if (eqIndex === -1) {
    return null;
  }
  const name = trimmed.substring(0, eqIndex);
  const value = trimmed.substring(eqIndex + 1);
  const cookie = {
    name,
    value,
    domain: null,
    path: null,
    expires: null,
    secure: false,
    httpOnly: false,
    sameSite: null
  };
  let url;
  try {
    url = new URL(requestUrl);
  } catch (e) {
    url = null;
  }
  if (url) {
    cookie.domain = url.hostname;
    cookie.path = defaultCookiePath(url.pathname);
  }
  let maxAge = null;
  let expiresStr = null;
  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i].trim();
    if (!attr) continue;
    const attrEqIndex = attr.indexOf("=");
    let attrName, attrValue;
    if (attrEqIndex === -1) {
      attrName = attr.toLowerCase();
      attrValue = "";
    } else {
      attrName = attr.substring(0, attrEqIndex).trim().toLowerCase();
      attrValue = attr.substring(attrEqIndex + 1).trim();
    }
    switch (attrName) {
      case "domain": {
        const requestHost = url?.hostname;
        if (!requestHost || !isValidDomainAttribute(attrValue, requestHost)) return null;
        const cleaned = attrValue.replace(/^\./, "").toLowerCase();
        if (isPublicSuffix(cleaned)) return null;
        cookie.domain = cleaned === "localhost" ? cleaned : "." + cleaned;
        break;
      }
      case "path":
        cookie.path = attrValue.startsWith("/") ? attrValue : defaultCookiePath(url?.pathname);
        break;
      case "expires":
        expiresStr = attrValue;
        break;
      case "max-age":
        maxAge = parseInt(attrValue, 10);
        break;
      case "secure":
        cookie.secure = true;
        break;
      case "httponly":
        cookie.httpOnly = true;
        break;
      case "samesite":
        cookie.sameSite = attrValue;
        break;
    }
  }
  if (maxAge !== null) {
    if (maxAge === 0) {
      cookie.expires = 0;
    } else {
      cookie.expires = Date.now() + maxAge * 1e3;
    }
  } else if (expiresStr) {
    const expiresDate = new Date(expiresStr);
    if (!isNaN(expiresDate.getTime())) {
      cookie.expires = expiresDate.getTime();
    }
  }
  return cookie;
}
function serializeCookieHeader(store, opts = {}) {
  const now = Date.now();
  const cookiePairs = [];
  for (const [key, data] of Object.entries(store)) {
    if (data.expires != null && data.expires <= now) continue;
    if (opts.excludeHttpOnly && data.httpOnly) continue;
    if (opts.excludeSecure && data.secure) continue;
    if (opts.requestUrl && !cookieMatchesRequest(data, opts.requestUrl)) continue;
    cookiePairs.push({
      name: data.name ?? key,
      path: data.path ?? "/",
      value: data.value
    });
  }
  cookiePairs.sort((left, right) => right.path.length - left.path.length);
  return cookiePairs.map(({ name, value }) => `${name}=${value}`).join("; ");
}
function cookieKey(name, domain, path) {
  return `${name}|${domain}|${path}`;
}
function isValidCookieName(name) {
  return name.length > 0 && name.length <= 1024 && /^[!#$%&'*+\-.0-9A-Z^_`a-z|~]+$/.test(name);
}
function isValidCookieValue(value) {
  return value.length <= 4096 && !/[\r\n\0]/.test(value);
}
function parseDocumentCookie(cookieStr, requestUrl) {
  const parts = cookieStr.split(";");
  const trimmed = (parts[0] ?? "").trim();
  const eqIndex = trimmed.indexOf("=");
  if (eqIndex === -1) return null;
  const name = trimmed.substring(0, eqIndex);
  const value = trimmed.substring(eqIndex + 1);
  if (!name) return null;
  let url = null;
  try {
    url = new URL(requestUrl);
  } catch {
    url = null;
  }
  let path = defaultCookiePath(url?.pathname);
  let maxAge = null;
  let expiresStr = null;
  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i].trim();
    if (!attr) continue;
    const attrEq = attr.indexOf("=");
    const attrName = (attrEq === -1 ? attr : attr.substring(0, attrEq)).trim().toLowerCase();
    const attrValue = attrEq === -1 ? "" : attr.substring(attrEq + 1).trim();
    switch (attrName) {
      case "path":
        path = attrValue.startsWith("/") ? attrValue : defaultCookiePath(url?.pathname);
        break;
      case "expires":
        expiresStr = attrValue;
        break;
      case "max-age":
        maxAge = parseInt(attrValue, 10);
        break;
    }
  }
  let expires = null;
  if (maxAge !== null && !Number.isNaN(maxAge)) {
    expires = maxAge <= 0 ? 0 : Date.now() + maxAge * 1e3;
  } else if (expiresStr) {
    const d = new Date(expiresStr);
    if (!Number.isNaN(d.getTime())) expires = d.getTime();
  }
  return { name, value, path, expires };
}
function parseCookieString(cookieStr) {
  const map = /* @__PURE__ */ new Map();
  if (!cookieStr) return map;
  for (const pair of cookieStr.split("; ")) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx !== -1) {
      map.set(pair.substring(0, eqIdx), pair.substring(eqIdx + 1));
    }
  }
  return map;
}
export {
  cookieKey,
  cookieMatchesRequest,
  defaultCookiePath,
  isValidCookieName,
  isValidCookieValue,
  normalizeCookiePath,
  parseCookieString,
  parseDocumentCookie,
  parseSetCookie,
  serializeCookieHeader
};
