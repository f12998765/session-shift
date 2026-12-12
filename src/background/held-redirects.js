import { whenCapturesSettled } from "./redirect-hop-stale-cookie-guard.js";
const RESOLVE_TIMEOUT_MS = 2e3;
const heldRedirects = /* @__PURE__ */ new Map();
const replays = /* @__PURE__ */ new Map();
const arrivalWaiters = /* @__PURE__ */ new Map();
const frameKey = (tabId, frameId) => `${tabId}:${frameId}`;
function heldRedirectTarget(details) {
  if (details.type !== "main_frame" && details.type !== "sub_frame") return null;
  if (details.statusCode < 300 || details.statusCode > 399) return null;
  const location = details.responseHeaders?.find((h) => h.name.toLowerCase() === "location")?.value;
  if (!location) return null;
  try {
    return new URL(location, details.url).href;
  } catch {
    return null;
  }
}
function noteHeldRedirect(tabId, frameId, requestId, target) {
  const key = frameKey(tabId, frameId);
  heldRedirects.set(key, { requestId, target });
  const waiters = arrivalWaiters.get(key) ?? [];
  arrivalWaiters.delete(key);
  for (const resolve of waiters) resolve();
}
function waitForArrival(key) {
  if (heldRedirects.has(key)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(heldRedirects.has(key)), RESOLVE_TIMEOUT_MS);
    arrivalWaiters.set(key, [...arrivalWaiters.get(key) ?? [], () => {
      clearTimeout(timer);
      resolve(true);
    }]);
  });
}
async function resolveHeldRedirect(tabId, frameId) {
  const key = frameKey(tabId, frameId);
  if (!await waitForArrival(key)) return null;
  const held = heldRedirects.get(key);
  if (!held) return null;
  heldRedirects.delete(key);
  await whenCapturesSettled(held.requestId);
  const replay = replays.get(key);
  if (replay?.requestId === held.requestId) {
    replays.delete(key);
    if (await replay.replayed) return null;
  }
  return held.target;
}
function deferHeldRedirectToReplay(tabId, frameId, requestId, replayed) {
  replays.set(frameKey(tabId, frameId), { requestId, replayed });
}
function forgetHeldRedirectsForTab(tabId) {
  for (const key of [...heldRedirects.keys(), ...replays.keys()]) {
    if (!key.startsWith(`${tabId}:`)) continue;
    heldRedirects.delete(key);
    replays.delete(key);
  }
}
export {
  deferHeldRedirectToReplay,
  forgetHeldRedirectsForTab,
  heldRedirectTarget,
  noteHeldRedirect,
  resolveHeldRedirect
};
