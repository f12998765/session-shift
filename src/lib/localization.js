import {
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  CRITICAL_MESSAGE_KEYS,
  isSupportedLocale
} from "./localization-types.js";
import { getExtSettings } from "./settings-store.js";
async function getLanguagePreference() {
  const settings = await getExtSettings();
  const value = settings.language;
  if (value === "system" || value === void 0) return "system";
  return isSupportedLocale(value) ? value : "system";
}
const catalogCache = /* @__PURE__ */ new Map();
function pruneCache(keep) {
  for (const locale of catalogCache.keys()) {
    if (!keep.includes(locale)) catalogCache.delete(locale);
  }
}
function isValidCatalogShape(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every(
    (entry) => typeof entry === "object" && entry !== null && typeof entry.message === "string"
  );
}
function loadCatalog(locale) {
  if (!isSupportedLocale(locale)) return Promise.resolve(null);
  const cached = catalogCache.get(locale);
  if (cached) return cached;
  const promise = (async () => {
    try {
      const response = await fetch(chrome.runtime.getURL(`_locales/${locale}/messages.json`));
      if (!response.ok) return null;
      const parsed = await response.json();
      return isValidCatalogShape(parsed) ? parsed : null;
    } catch {
      return null;
    }
  })();
  catalogCache.set(locale, promise);
  promise.then((result) => {
    if (result === null && catalogCache.get(locale) === promise) catalogCache.delete(locale);
  });
  return promise;
}
let qualityPromise = null;
function isValidQualityShape(value) {
  if (typeof value !== "object" || value === null) return false;
  const data = value;
  return Array.isArray(data.criticalKeys) && typeof data.locales === "object" && data.locales !== null;
}
function loadQualityMetadata() {
  if (qualityPromise) return qualityPromise;
  qualityPromise = (async () => {
    try {
      const response = await fetch(chrome.runtime.getURL("_locales/translation-quality.json"));
      if (!response.ok) return null;
      const parsed = await response.json();
      return isValidQualityShape(parsed) ? parsed : null;
    } catch {
      return null;
    }
  })();
  return qualityPromise;
}
function resolveCriticalFallback(key, preference, quality) {
  if (!CRITICAL_MESSAGE_KEYS.includes(key)) return false;
  const entry = quality?.locales[preference];
  if (!entry) return true;
  if (entry.tier === "reviewed" || entry.tier === "source") return false;
  return !entry.criticalKeyEligible.includes(key);
}
function substitute(message, entry, substitutions) {
  if (!substitutions || substitutions.length === 0) return message;
  const order = Object.keys(entry.placeholders ?? {});
  return message.replace(/\$([A-Za-z0-9_]+)\$/g, (full, name) => {
    const position = order.indexOf(name);
    return position === -1 ? full : String(substitutions[position] ?? "");
  });
}
function systemDirection() {
  return chrome.i18n.getMessage("@@bidi_dir") === "rtl" ? "rtl" : "ltr";
}
async function createLocalizer(preference) {
  if (preference === "system") {
    pruneCache([DEFAULT_LOCALE]);
    return {
      preference,
      languageTag: chrome.i18n.getUILanguage(),
      direction: systemDirection(),
      getMessage: (key, substitutions) => chrome.i18n.getMessage(key, substitutions)
    };
  }
  pruneCache([preference, DEFAULT_LOCALE]);
  const [manualCatalog, englishCatalog, quality] = await Promise.all([
    loadCatalog(preference),
    preference === DEFAULT_LOCALE ? Promise.resolve(null) : loadCatalog(DEFAULT_LOCALE),
    preference === DEFAULT_LOCALE ? Promise.resolve(null) : loadQualityMetadata()
  ]);
  const meta = LOCALE_METADATA[preference];
  return {
    preference,
    languageTag: meta.languageTag,
    direction: meta.direction,
    getMessage(key, substitutions) {
      const forceEnglish = preference !== DEFAULT_LOCALE && resolveCriticalFallback(key, preference, quality);
      const entry = forceEnglish ? englishCatalog?.[key] : manualCatalog?.[key] ?? englishCatalog?.[key];
      if (!entry) return "";
      return substitute(entry.message, entry, substitutions);
    }
  };
}
function getResolvedLanguageTag(localizer) {
  return localizer.languageTag;
}
function getLocaleDisplayName(locale) {
  try {
    const tag = LOCALE_METADATA[locale].languageTag;
    return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? locale;
  } catch {
    return locale;
  }
}
function getTextDirection(localizer) {
  return localizer.direction;
}
function applyDocumentLocale(document, localizer) {
  const root = document.documentElement;
  if (root.lang !== localizer.languageTag) root.lang = localizer.languageTag;
  if (root.dir !== localizer.direction) root.dir = localizer.direction;
}
function createGenerationGuard() {
  let current = 0;
  return {
    next: () => ++current,
    isLatest: (generation) => generation === current
  };
}
const MARKER_ATTRIBUTES = {
  "data-i18n": "textContent",
  "data-i18n-aria-label": "aria-label",
  "data-i18n-title": "title",
  "data-i18n-placeholder": "placeholder"
};
function localizeDocument(root, localizer) {
  for (const [attribute, target] of Object.entries(MARKER_ATTRIBUTES)) {
    for (const element of Array.from(root.querySelectorAll(`[${attribute}]`))) {
      const key = element.getAttribute(attribute);
      if (!key) continue;
      const message = localizer.getMessage(key);
      if (!message) {
        console.warn(`[i18n] unresolved key "${key}" for ${attribute} on`, element);
        continue;
      }
      if (target === "textContent") element.textContent = message;
      else element.setAttribute(target, message);
    }
  }
}
export {
  applyDocumentLocale,
  createGenerationGuard,
  createLocalizer,
  getLanguagePreference,
  getLocaleDisplayName,
  getResolvedLanguageTag,
  getTextDirection,
  loadCatalog,
  localizeDocument
};
