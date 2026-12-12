const pendingCaptures = /* @__PURE__ */ new Map();
const pendingNavigationCaptures = /* @__PURE__ */ new Map();
const navigationCaptureTabs = /* @__PURE__ */ new Map();
const staleHops = /* @__PURE__ */ new Map();
const settleWaiters = /* @__PURE__ */ new Map();
function beginCookieCapture(requestId, tabId, isNavigation = false) {
  pendingCaptures.set(requestId, (pendingCaptures.get(requestId) ?? 0) + 1);
  if (isNavigation && tabId !== void 0) {
    pendingNavigationCaptures.set(tabId, (pendingNavigationCaptures.get(tabId) ?? 0) + 1);
    navigationCaptureTabs.set(requestId, tabId);
  }
}
function endCookieCapture(requestId) {
  const navigationTab = navigationCaptureTabs.get(requestId);
  if (navigationTab !== void 0) {
    navigationCaptureTabs.delete(requestId);
    const left = (pendingNavigationCaptures.get(navigationTab) ?? 1) - 1;
    if (left > 0) pendingNavigationCaptures.set(navigationTab, left);
    else pendingNavigationCaptures.delete(navigationTab);
  }
  const remaining = (pendingCaptures.get(requestId) ?? 1) - 1;
  if (remaining > 0) {
    pendingCaptures.set(requestId, remaining);
    return;
  }
  pendingCaptures.delete(requestId);
  const waiters = settleWaiters.get(requestId) ?? [];
  settleWaiters.delete(requestId);
  for (const resolve of waiters) resolve();
}
function whenCapturesSettled(requestId) {
  if (!pendingCaptures.has(requestId)) return Promise.resolve();
  return new Promise((resolve) => {
    settleWaiters.set(requestId, [...settleWaiters.get(requestId) ?? [], resolve]);
  });
}
function noteRequestHop(requestId, url, tabId) {
  const tabDocumentPending = tabId !== void 0 && pendingNavigationCaptures.has(tabId) && navigationCaptureTabs.get(requestId) !== tabId;
  if (pendingCaptures.has(requestId) || tabDocumentPending) staleHops.set(requestId, url);
  else staleHops.delete(requestId);
}
function isStaleHopResponse(requestId, url) {
  return staleHops.get(requestId) === url;
}
function forgetRequestChain(requestId) {
  staleHops.delete(requestId);
}
export {
  beginCookieCapture,
  endCookieCapture,
  forgetRequestChain,
  isStaleHopResponse,
  noteRequestHop,
  whenCapturesSettled
};
