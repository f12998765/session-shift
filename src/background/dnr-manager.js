import { getCookieStore, setCookieStore } from "../lib/session-store.js";
import { parseSetCookie, cookieKey } from "../lib/cookie-parser.js";
import { tabSessions } from "./session-manager.js";
import { withCookieLock } from "../lib/cookie-write-lock.js";
import { AUTH_BRIDGE_HEADER } from "../lib/auth-transition-bridge.js";
import { updateDNRRulesForProfileTabs } from "./dnr-tab-rule-publisher.js";
import {
  beginCookieCapture,
  endCookieCapture,
  forgetRequestChain,
  isStaleHopResponse,
  noteRequestHop,
  whenCapturesSettled
} from "./redirect-hop-stale-cookie-guard.js";
import {
  forgetPreAssignmentRequest,
  isPreAssignmentResponse,
  noteNavigationRequest
} from "./pre-assignment-navigations.js";
import { heldRedirectTarget, noteHeldRedirect } from "./held-redirects.js";
import { isDistrustedChain } from "./tab-cookie-rule-coverage.js";
import { ensureRequestJudged, noteRequestFinished, noteRequestStarted } from "./left-out-request-recovery.js";
const authBridgeRequests = /* @__PURE__ */ new Map();
async function handleHeadersReceived(details) {
  const { tabId, url: requestUrl } = details;
  if (tabId < 0) return;
  const sessionId = tabSessions[tabId];
  if (!sessionId || sessionId === "default") return;
  const setCookieHeaders = (details.responseHeaders || []).filter(
    (h) => h.name.toLowerCase() === "set-cookie"
  );
  if (setCookieHeaders.length === 0) return;
  const heldTarget = heldRedirectTarget(details);
  if (heldTarget) noteHeldRedirect(tabId, details.frameId, details.requestId, heldTarget);
  if (isPreAssignmentResponse(details.requestId)) return;
  if (isDistrustedChain(details.requestId)) return;
  if (isStaleHopResponse(details.requestId, requestUrl)) return;
  beginCookieCapture(details.requestId, tabId, details.type === "main_frame" || details.type === "sub_frame");
  try {
    await ensureRequestJudged(details, sessionId);
    if (isDistrustedChain(details.requestId)) return;
    await captureAndPublish(details, sessionId, setCookieHeaders);
  } finally {
    endCookieCapture(details.requestId);
  }
}
async function captureAndPublish(details, sessionId, setCookieHeaders) {
  const { tabId, url: requestUrl } = details;
  await withCookieLock(sessionId, async () => {
    const store = await getCookieStore(sessionId);
    if (tabSessions[tabId] !== sessionId) return;
    const requestHost = new URL(requestUrl).hostname;
    for (const header of setCookieHeaders) {
      if (!header.value) continue;
      const parsed = parseSetCookie(header.value, requestUrl);
      if (!parsed) continue;
      const domain = parsed.domain ?? requestHost;
      const path = parsed.path ?? "/";
      const key = cookieKey(parsed.name, domain, path);
      if (parsed.expires === 0) {
        delete store[key];
      } else {
        store[key] = {
          name: parsed.name,
          value: parsed.value,
          expires: parsed.expires,
          domain,
          path,
          secure: parsed.secure,
          httpOnly: parsed.httpOnly
        };
      }
      if (key !== parsed.name && parsed.name in store) delete store[parsed.name];
    }
    await setCookieStore(sessionId, store);
  });
  if (tabSessions[tabId] !== sessionId) return;
  await updateDNRRulesForProfileTabs(sessionId, tabId);
}
function handleBeforeSendHeaders(details) {
  const { requestId, requestHeaders, tabId, frameId } = details;
  if (tabId < 0) return;
  const sessionId = tabSessions[tabId];
  const assigned = Boolean(sessionId) && sessionId !== "default";
  if (details.type === "main_frame") {
    noteNavigationRequest(tabId, requestId, details.method, details.timeStamp, assigned);
  }
  if (!assigned) return;
  noteRequestHop(requestId, details.url, tabId);
  const bridgeHeader = requestHeaders?.find(
    (header) => header.name.toLowerCase() === AUTH_BRIDGE_HEADER.toLowerCase()
  );
  if (!bridgeHeader?.value) return;
  authBridgeRequests.set(requestId, {
    bridgeId: bridgeHeader.value,
    tabId,
    frameId: typeof frameId === "number" && frameId >= 0 ? frameId : void 0,
    url: details.url
  });
}
async function handleRequestCompleted(details) {
  forgetRequestChain(details.requestId);
  forgetPreAssignmentRequest(details.requestId);
  await whenCapturesSettled(details.requestId);
  noteRequestFinished(details);
  if (authBridgeRequests.has(details.requestId)) {
    await whenCapturesSettled(details.requestId);
    await resolveAuthBridgeRequest(details.requestId);
  }
}
async function resolveAuthBridgeRequest(requestId) {
  const pending = authBridgeRequests.get(requestId);
  if (!pending) return;
  authBridgeRequests.delete(requestId);
  try {
    await chrome.tabs.sendMessage(
      pending.tabId,
      { action: "bridgeCookieSyncDone", bridgeId: pending.bridgeId },
      pending.frameId !== void 0 ? { frameId: pending.frameId } : void 0
    );
  } catch {
  }
}
function registerWebRequestListener() {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      noteRequestStarted(details);
    },
    { urls: ["<all_urls>"] }
  );
  chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      handleBeforeSendHeaders(details);
    },
    { urls: ["<all_urls>"] },
    ["requestHeaders", "extraHeaders"]
  );
  chrome.webRequest.onHeadersReceived.addListener(
    (details) => {
      void handleHeadersReceived(details).catch((error) => console.error(`[dnr] capturing cookies for tab ${details.tabId} failed:`, error));
    },
    { urls: ["<all_urls>"] },
    ["responseHeaders", "extraHeaders"]
  );
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      void handleRequestCompleted(details);
    },
    { urls: ["<all_urls>"] }
  );
  chrome.webRequest.onErrorOccurred.addListener(
    (details) => {
      void handleRequestCompleted(details);
    },
    { urls: ["<all_urls>"] }
  );
}
export {
  handleBeforeSendHeaders,
  handleHeadersReceived,
  handleRequestCompleted,
  registerWebRequestListener
};
