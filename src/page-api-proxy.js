(function() {
  window.addEventListener("message", function onInitNonce(event) {
    if (event.source !== window || !event.data || event.data.source !== "ext-content" || event.data.action !== "initNonce" || !event.data.sessionId || event.data.sessionId === "default") {
      return;
    }
    window.removeEventListener("message", onInitNonce);
    initialize(event.data.sessionId, event.data.nonce || "");
  });
  function initialize(sessionId, nonce) {
    const prefix = "__ext_" + sessionId + "_";
    function makeStorageProxy(realStorage) {
      return {
        getItem(key) {
          return realStorage.getItem(prefix + key);
        },
        setItem(key, value) {
          realStorage.setItem(prefix + key, String(value));
        },
        removeItem(key) {
          realStorage.removeItem(prefix + key);
        },
        clear() {
          const keysToRemove = [];
          for (let i = 0; i < realStorage.length; i++) {
            const k = realStorage.key(i);
            if (k && k.startsWith(prefix)) keysToRemove.push(k);
          }
          keysToRemove.forEach((k) => realStorage.removeItem(k));
        },
        key(index) {
          let cur = 0;
          for (let i = 0; i < realStorage.length; i++) {
            const k = realStorage.key(i);
            if (k && k.startsWith(prefix)) {
              if (cur === index) return k.substring(prefix.length);
              cur++;
            }
          }
          return null;
        },
        get length() {
          let n = 0;
          for (let i = 0; i < realStorage.length; i++) {
            const k = realStorage.key(i);
            if (k && k.startsWith(prefix)) n++;
          }
          return n;
        }
      };
    }
    const realLocalStorage = window.localStorage;
    const realSessionStorage = window.sessionStorage;
    const localStorageProxy = makeStorageProxy(realLocalStorage);
    const sessionStorageProxy = makeStorageProxy(realSessionStorage);
    if (typeof Storage !== "undefined") {
      Object.setPrototypeOf(localStorageProxy, Storage.prototype);
      Object.setPrototypeOf(sessionStorageProxy, Storage.prototype);
    }
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      enumerable: true,
      get: function() {
        return localStorageProxy;
      }
    });
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      enumerable: true,
      get: function() {
        return sessionStorageProxy;
      }
    });
    const SYNTHETIC = /* @__PURE__ */ Symbol.for("__ext_synthetic_storage_event");
    window.addEventListener("storage", function(e) {
      if (e[SYNTHETIC]) return;
      e.stopImmediatePropagation();
      const key = e.key;
      if (key !== null && !key.startsWith(prefix)) return;
      const strippedKey = key === null ? null : key.substring(prefix.length);
      const area = e.storageArea === realSessionStorage ? sessionStorageProxy : localStorageProxy;
      const synthetic = new StorageEvent("storage", {
        key: strippedKey,
        oldValue: e.oldValue,
        newValue: e.newValue,
        url: e.url
      });
      synthetic[SYNTHETIC] = true;
      try {
        Object.defineProperty(synthetic, "storageArea", { configurable: true, value: area });
      } catch {
      }
      queueMicrotask(() => window.dispatchEvent(synthetic));
    }, true);
    const cookieMap = /* @__PURE__ */ new Map();
    let cookiesReady = false;
    function replaceCookieMap(cookieStr) {
      cookieMap.clear();
      if (!cookieStr) return;
      for (const pair of cookieStr.split("; ")) {
        const eqIdx = pair.indexOf("=");
        if (eqIdx !== -1) cookieMap.set(pair.substring(0, eqIdx), pair.substring(eqIdx + 1));
      }
    }
    function serializeCookieMap() {
      return Array.from(cookieMap.entries()).map((e) => e[0] + "=" + e[1]).join("; ");
    }
    function isValidCookieName(n) {
      return n.length > 0 && n.length <= 1024 && /^[!#$%&'*+\-.0-9A-Z^_`a-z|~]+$/.test(n);
    }
    function isValidCookieValue(v) {
      return v.length <= 4096 && !/[\r\n\0]/.test(v);
    }
    function postUpdateCookie(payload) {
      const origin = window.location.origin;
      if (origin === "null") return;
      window.postMessage({
        source: "page-api-proxy",
        nonce,
        action: "updateCookie",
        payload: { url: window.location.href, ...payload }
      }, origin);
    }
    const AUTH_BRIDGE_HEADER = "X-SessionShift-Bridge";
    const AUTH_BRIDGE_TIMEOUT_MS = 2e3;
    const nativeFetch = window.fetch?.bind(window);
    const pendingAuthBridgeWaiters = /* @__PURE__ */ new Map();
    function resolveAuthBridge(bridgeId) {
      const resolve = pendingAuthBridgeWaiters.get(bridgeId);
      if (!resolve) return;
      pendingAuthBridgeWaiters.delete(bridgeId);
      resolve();
    }
    function waitForAuthBridge(bridgeId) {
      return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
          pendingAuthBridgeWaiters.delete(bridgeId);
          resolve();
        }, AUTH_BRIDGE_TIMEOUT_MS);
        pendingAuthBridgeWaiters.set(bridgeId, () => {
          window.clearTimeout(timer);
          resolve();
        });
      });
    }
    function buildBridgedRequest(input, init) {
      const request = input instanceof Request ? new Request(input, init) : new Request(new URL(String(input), document.baseURI).href, init);
      if (!isBridgeableUrl(request.url)) {
        return null;
      }
      const headers = new Headers(request.headers);
      headers.set(AUTH_BRIDGE_HEADER, crypto.randomUUID());
      return new Request(request, { headers });
    }
    if (nativeFetch) {
      Object.defineProperty(window, "fetch", {
        configurable: true,
        enumerable: true,
        value: async function(input, init) {
          const bridgedRequest = buildBridgedRequest(input, init);
          if (!bridgedRequest) return nativeFetch(input, init);
          const bridgeId = bridgedRequest.headers.get(AUTH_BRIDGE_HEADER);
          if (!bridgeId) return nativeFetch(bridgedRequest);
          const waitForBridge = waitForAuthBridge(bridgeId);
          try {
            const response = await nativeFetch(bridgedRequest);
            await waitForBridge;
            return response;
          } catch (error) {
            pendingAuthBridgeWaiters.delete(bridgeId);
            throw error;
          }
        }
      });
    }
    function isBridgeableUrl(rawUrl) {
      try {
        const url = new URL(rawUrl, document.baseURI);
        return url.origin === window.location.origin && (url.protocol === "https:" || url.protocol === "http:");
      } catch {
        return false;
      }
    }
    const NativeXHR = window.XMLHttpRequest;
    if (NativeXHR) {
      let releaseHeldEvents2 = function(xhr, state) {
        const held = state.held;
        state.held = [];
        state.bridgeId = null;
        state.bridgeDone = null;
        state.releasing = true;
        try {
          for (const type of held) {
            xhr.dispatchEvent(type === "readystatechange" ? new Event(type) : new ProgressEvent(type));
          }
        } finally {
          state.releasing = false;
        }
      }, holdCompletionEvent2 = function(event) {
        const state = xhrStates.get(this);
        if (!state || state.releasing || !state.bridgeId || !state.bridgeDone) return;
        if (event.type === "readystatechange" && this.readyState !== NativeXHR.DONE) return;
        if (this.status === 0) {
          pendingAuthBridgeWaiters.delete(state.bridgeId);
          state.bridgeId = null;
          state.bridgeDone = null;
          return;
        }
        event.stopImmediatePropagation();
        state.held.push(event.type);
        if (state.held.length === 1) {
          void state.bridgeDone.then(() => releaseHeldEvents2(this, state));
        }
      };
      var releaseHeldEvents = releaseHeldEvents2, holdCompletionEvent = holdCompletionEvent2;
      const HELD_XHR_EVENTS = ["readystatechange", "load", "loadend"];
      const xhrStates = /* @__PURE__ */ new WeakMap();
      const nativeOpen = NativeXHR.prototype.open;
      const nativeSend = NativeXHR.prototype.send;
      NativeXHR.prototype.open = function(...args) {
        let state = xhrStates.get(this);
        if (!state) {
          state = { url: "", async: true, bridgeId: null, bridgeDone: null, held: [], releasing: false };
          xhrStates.set(this, state);
          for (const type of HELD_XHR_EVENTS) this.addEventListener(type, holdCompletionEvent2, true);
        }
        state.url = String(args[1]);
        state.async = args.length < 3 || args[2] !== false;
        state.bridgeId = null;
        state.bridgeDone = null;
        state.held = [];
        return nativeOpen.apply(this, args);
      };
      NativeXHR.prototype.send = function(body) {
        const state = xhrStates.get(this);
        if (state && state.async && isBridgeableUrl(state.url)) {
          const bridgeId = crypto.randomUUID();
          try {
            this.setRequestHeader(AUTH_BRIDGE_HEADER, bridgeId);
            state.bridgeId = bridgeId;
            state.bridgeDone = waitForAuthBridge(bridgeId);
          } catch {
            state.bridgeId = null;
            state.bridgeDone = null;
          }
        }
        return nativeSend.call(this, body);
      };
    }
    const readyOrigin = window.location.origin;
    if (readyOrigin !== "null") {
      window.postMessage({
        source: "page-api-proxy",
        action: "initReady",
        nonce
      }, readyOrigin);
    }
    Object.defineProperty(document, "cookie", {
      configurable: true,
      enumerable: true,
      get: function() {
        return serializeCookieMap();
      },
      set: function(val) {
        if (typeof val !== "string") return;
        const parts = val.split(";");
        const kv = parts[0].trim();
        const eqIdx = kv.indexOf("=");
        if (eqIdx === -1) return;
        const name = kv.substring(0, eqIdx);
        const value = kv.substring(eqIdx + 1);
        if (!isValidCookieName(name) || !isValidCookieValue(value)) return;
        const lowerVal = val.toLowerCase();
        const maxAgeMatch = lowerVal.match(/max-age\s*=\s*(-?\d+)/);
        const isDeleting = maxAgeMatch && parseInt(maxAgeMatch[1], 10) <= 0;
        if (isDeleting) {
          cookieMap.delete(name);
          postUpdateCookie({ deletedNames: [name] });
        } else {
          cookieMap.set(name, value);
          postUpdateCookie({ setCookieStr: val });
        }
      }
    });
    if (window.cookieStore) {
      const cookieStoreProxy = {
        get(name) {
          const n = typeof name === "string" ? name : name && typeof name === "object" ? name.name : void 0;
          if (n !== void 0 && cookieMap.has(n)) {
            return Promise.resolve({ name: n, value: cookieMap.get(n) });
          }
          return Promise.resolve(null);
        },
        getAll(_opts) {
          const out = [];
          for (const [n, v] of cookieMap.entries()) out.push({ name: n, value: v });
          return Promise.resolve(out);
        },
        set(name, value) {
          let n;
          let v = "";
          let path;
          let expires;
          if (typeof name === "string") {
            n = name;
            v = String(value ?? "");
          } else if (name && typeof name === "object") {
            const opts = name;
            n = opts.name;
            v = String(opts.value ?? "");
            path = opts.path;
            expires = opts.expires;
          }
          if (n === void 0 || !isValidCookieName(n) || !isValidCookieValue(v)) {
            return Promise.reject(new TypeError("Invalid cookie name or value"));
          }
          let cookieStr = `${n}=${v}`;
          if (path) cookieStr += `; Path=${path}`;
          if (expires) cookieStr += `; Expires=${new Date(expires).toUTCString()}`;
          cookieMap.set(n, v);
          postUpdateCookie({ setCookieStr: cookieStr });
          return Promise.resolve();
        },
        delete(name) {
          const opts = typeof name === "string" ? { name } : name && typeof name === "object" ? name : {};
          if (typeof opts.name !== "string") {
            return Promise.reject(new TypeError("cookieStore.delete requires a name"));
          }
          cookieMap.delete(opts.name);
          postUpdateCookie({
            deleteTargets: [{ name: opts.name, domain: opts.domain, path: opts.path }]
          });
          return Promise.resolve();
        }
        // onchange is NOT supported: it could only observe page JS writes, never
        // server-set or DNR-injected cookie changes, so partial support misleads.
      };
      Object.defineProperty(window, "cookieStore", {
        configurable: true,
        enumerable: true,
        get: function() {
          return cookieStoreProxy;
        }
      });
    }
    window.addEventListener("message", function onBootstrap(event) {
      if (event.source !== window || !event.data || event.data.source !== "ext-content" || event.data.action !== "bootstrapCookies" || event.data.nonce !== nonce) {
        return;
      }
      window.removeEventListener("message", onBootstrap);
      cookiesReady = true;
      replaceCookieMap(event.data.cookieStr || "");
    });
    window.addEventListener("message", function onCookieSync(event) {
      if (event.source !== window || !event.data || event.data.source !== "ext-content" || event.data.action !== "syncCookies" || event.data.nonce !== nonce || typeof event.data.cookieStr !== "string") {
        return;
      }
      cookiesReady = true;
      replaceCookieMap(event.data.cookieStr);
    });
    let retries = 0;
    const MAX_RETRIES = 40;
    const RETRY_MS = 50;
    function sendCookieRequest() {
      if (cookiesReady) return;
      if (retries >= MAX_RETRIES) {
        console.warn("[page-api-proxy] cookie bootstrap timed out \u2014 document.cookie reads will return empty");
        return;
      }
      retries++;
      const _reqOrigin = window.location.origin;
      if (_reqOrigin === "null") return;
      window.postMessage({
        source: "page-api-proxy",
        nonce,
        action: "requestCookies"
      }, _reqOrigin);
      setTimeout(sendCookieRequest, RETRY_MS);
    }
    sendCookieRequest();
    window.addEventListener("message", function onBridgeDone(event) {
      if (event.source !== window || !event.data || event.data.source !== "ext-content" || event.data.action !== "bridgeCookieSyncDone" || event.data.nonce !== nonce || typeof event.data.bridgeId !== "string") {
        return;
      }
      resolveAuthBridge(event.data.bridgeId);
    });
    if (window.indexedDB) {
      const realIndexedDBOpen = window.indexedDB.open.bind(window.indexedDB);
      const realIndexedDBDeleteDatabase = window.indexedDB.deleteDatabase.bind(window.indexedDB);
      Object.defineProperty(window.indexedDB, "open", {
        configurable: false,
        value: (name, version) => realIndexedDBOpen(prefix + name, version)
      });
      Object.defineProperty(window.indexedDB, "deleteDatabase", {
        configurable: false,
        value: (name) => realIndexedDBDeleteDatabase(prefix + name)
      });
      if (typeof window.indexedDB.databases === "function") {
        const realIndexedDBDatabases = window.indexedDB.databases.bind(window.indexedDB);
        Object.defineProperty(window.indexedDB, "databases", {
          configurable: false,
          value: async () => {
            const dbs = await realIndexedDBDatabases();
            return dbs.filter((d) => typeof d.name === "string" && d.name.startsWith(prefix)).map((d) => ({ ...d, name: d.name.substring(prefix.length) }));
          }
        });
      }
    }
    if (window.caches) {
      const realCachesOpen = window.caches.open.bind(window.caches);
      const realCachesDelete = window.caches.delete.bind(window.caches);
      const realCachesHas = window.caches.has.bind(window.caches);
      const realCachesKeys = window.caches.keys.bind(window.caches);
      Object.defineProperty(window.caches, "open", {
        configurable: false,
        value: (name) => realCachesOpen(prefix + name)
      });
      Object.defineProperty(window.caches, "delete", {
        configurable: false,
        value: (name) => realCachesDelete(prefix + name)
      });
      Object.defineProperty(window.caches, "has", {
        configurable: false,
        value: (name) => realCachesHas(prefix + name)
      });
      Object.defineProperty(window.caches, "keys", {
        configurable: false,
        value: async () => {
          const keys = await realCachesKeys();
          return keys.filter((k) => k.startsWith(prefix)).map((k) => k.substring(prefix.length));
        }
      });
      const realCachesMatch = window.caches.match.bind(window.caches);
      Object.defineProperty(window.caches, "match", {
        configurable: false,
        value: async (request, options) => {
          if (options?.cacheName !== void 0) {
            return realCachesMatch(request, { ...options, cacheName: prefix + options.cacheName });
          }
          const names = (await realCachesKeys()).filter((k) => k.startsWith(prefix));
          for (const name of names) {
            const cache = await realCachesOpen(name);
            const hit = await cache.match(request, options);
            if (hit) return hit;
          }
          return void 0;
        }
      });
    }
  }
})();
