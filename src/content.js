(async () => {
  const navigation = performance.getEntriesByType("navigation")[0];
  const navigationStatus = navigation?.responseStatus ?? 0;
  const markedHeld = navigation?.serverTiming ? navigation.serverTiming.some((entry) => entry.name === "sessionshift-held") : true;
  if (navigationStatus >= 300 && navigationStatus < 400 && markedHeld) {
    window.stop();
    try {
      const response = await chrome.runtime.sendMessage({ action: "resolveHeldRedirect" });
      if (response?.url) window.location.replace(response.url);
    } catch (error) {
      console.debug("Failed to resolve held redirect:", error.message);
    }
    return;
  }
  let activeSessionId = "default";
  let activeCookieStr = "";
  let activeNonce = "";
  let isolationBootstrapped = false;
  let pendingBootstrapAck = null;
  function postInitNonce(sessionId, nonce) {
    const initOrigin = window.location.origin;
    if (initOrigin === "null") return;
    window.postMessage({
      source: "ext-content",
      action: "initNonce",
      sessionId,
      nonce
    }, initOrigin);
  }
  function ensureIsolationBootstrap(sessionId, cookieStr) {
    if (sessionId === "default" || isolationBootstrapped) return;
    activeSessionId = sessionId;
    activeCookieStr = cookieStr;
    activeNonce = crypto.randomUUID();
    isolationBootstrapped = true;
    postInitNonce(activeSessionId, activeNonce);
  }
  try {
    const response = await chrome.runtime.sendMessage({
      action: "getSessionForBootstrap"
    });
    if (response) {
      activeSessionId = response.sessionId || "default";
      activeCookieStr = response.cookieStr || "";
    }
  } catch (error) {
    console.debug("Failed to get session for bootstrap:", error.message);
  }
  ensureIsolationBootstrap(activeSessionId, activeCookieStr);
  async function syncDocumentCookies() {
    if (!isolationBootstrapped || !activeNonce) return;
    const targetOrigin = window.location.origin;
    if (targetOrigin === "null") return;
    try {
      const response = await chrome.runtime.sendMessage({ action: "getSessionForBootstrap" });
      void applyPendingStorage();
      if (!response || response.sessionId !== activeSessionId) return;
      activeCookieStr = response.cookieStr || "";
      window.postMessage({
        source: "ext-content",
        nonce: activeNonce,
        action: "syncCookies",
        cookieStr: activeCookieStr
      }, targetOrigin);
    } catch (error) {
      console.debug("Failed to sync document cookies:", error.message);
    }
  }
  window.addEventListener("message", function onRequest(event) {
    if (event.source !== window || !event.data || event.data.source !== "page-api-proxy" || event.data.action !== "requestCookies" || event.data.nonce !== activeNonce) {
      return;
    }
    const targetOrigin = window.location.origin;
    if (targetOrigin === "null") return;
    window.postMessage({
      source: "ext-content",
      nonce: activeNonce,
      action: "bootstrapCookies",
      cookieStr: activeCookieStr
    }, targetOrigin);
  });
  window.addEventListener("message", (event) => {
    if (event.source === window && event.data && event.data.source === "page-api-proxy" && event.data.action === "initReady" && event.data.nonce === activeNonce) {
      pendingBootstrapAck?.();
      pendingBootstrapAck = null;
      return;
    }
    if (event.source !== window || !event.data || event.data.source !== "page-api-proxy" || event.data.nonce !== activeNonce || event.data.action !== "updateCookie") {
      return;
    }
    try {
      chrome.runtime.sendMessage({
        action: "updateCookie",
        payload: event.data.payload
      });
    } catch (error) {
      console.debug("Failed to send updateCookie message:", error.message);
    }
  });
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message) return;
    if (message.action === "bridgeCookieSyncDone" && typeof message.bridgeId === "string" && activeNonce) {
      const targetOrigin = window.location.origin;
      if (targetOrigin === "null") return;
      void syncDocumentCookies().finally(() => {
        window.postMessage({
          source: "ext-content",
          nonce: activeNonce,
          action: "bridgeCookieSyncDone",
          bridgeId: message.bridgeId
        }, targetOrigin);
      });
      return;
    }
    if (message.action === "cookiesChanged") {
      void syncDocumentCookies();
      return;
    }
    if (message.action === "sessionBootstrapChanged") {
      void chrome.runtime.sendMessage({ action: "getSessionForBootstrap" }).then((response) => {
        if (!response) return;
        const nextSessionId = response.sessionId || "default";
        const nextCookieStr = response.cookieStr || "";
        const needsBootstrap = nextSessionId !== "default" && !isolationBootstrapped;
        const bootstrapReady = needsBootstrap ? new Promise((resolve) => {
          const timer = window.setTimeout(() => {
            pendingBootstrapAck = null;
            resolve();
          }, 500);
          pendingBootstrapAck = () => {
            window.clearTimeout(timer);
            resolve();
          };
        }) : Promise.resolve();
        ensureIsolationBootstrap(nextSessionId, nextCookieStr);
        void bootstrapReady.then(() => sendResponse({ success: true }));
      }).catch((error) => {
        console.debug("Failed to refresh session bootstrap:", error.message);
        sendResponse({ success: false });
      });
      return true;
    }
  });
})();
