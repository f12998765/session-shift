const JOIN_WINDOW_MS = 1e4;
const joinedAt = /* @__PURE__ */ new Map();
const unassignedNavigations = /* @__PURE__ */ new Map();
const untrustedResponses = /* @__PURE__ */ new Set();
const reloadedTabs = /* @__PURE__ */ new Set();
function reloadOnce(tabId) {
  if (reloadedTabs.has(tabId)) return;
  reloadedTabs.add(tabId);
  chrome.tabs.reload(tabId, { bypassCache: true }).catch(() => {
  });
}
function distrust(tabId, navigation) {
  untrustedResponses.add(navigation.requestId);
  if (navigation.method === "GET") reloadOnce(tabId);
}
function noteNavigationRequest(tabId, requestId, method, sentAt, assigned) {
  const navigation = { requestId, method, sentAt };
  if (!assigned) {
    unassignedNavigations.set(tabId, [...unassignedNavigations.get(tabId) ?? [], navigation]);
    return;
  }
  const liveAt = joinedAt.get(tabId);
  if (liveAt === void 0) return;
  if (sentAt < liveAt) distrust(tabId, navigation);
  else if (sentAt - liveAt > JOIN_WINDOW_MS) joinedAt.delete(tabId);
}
function markTabJoinedProfile(tabId, liveAt) {
  joinedAt.set(tabId, liveAt);
  reloadedTabs.delete(tabId);
  for (const navigation of unassignedNavigations.get(tabId) ?? []) {
    if (navigation.sentAt < liveAt) distrust(tabId, navigation);
  }
  unassignedNavigations.delete(tabId);
}
function isPreAssignmentResponse(requestId) {
  return untrustedResponses.has(requestId);
}
function forgetPreAssignmentRequest(requestId) {
  untrustedResponses.delete(requestId);
}
function forgetPreAssignmentTab(tabId) {
  joinedAt.delete(tabId);
  unassignedNavigations.delete(tabId);
  reloadedTabs.delete(tabId);
}
export {
  forgetPreAssignmentRequest,
  forgetPreAssignmentTab,
  isPreAssignmentResponse,
  markTabJoinedProfile,
  noteNavigationRequest
};
