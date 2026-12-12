const SUPPORTED_LOCALES = [
  "am",
  "ar",
  "bg",
  "bn",
  "ca",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "en_AU",
  "en_GB",
  "en_US",
  "es",
  "es_419",
  "et",
  "fa",
  "fi",
  "fil",
  "fr",
  "gu",
  "he",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "kn",
  "ko",
  "lt",
  "lv",
  "ml",
  "mr",
  "ms",
  "nl",
  "no",
  "pl",
  "pt_BR",
  "pt_PT",
  "ro",
  "ru",
  "sk",
  "sl",
  "sr",
  "sv",
  "sw",
  "ta",
  "te",
  "th",
  "tr",
  "uk",
  "vi",
  "zh_CN",
  "zh_TW"
];
const RTL_LOCALES = ["ar", "fa", "he"];
const DEFAULT_LOCALE = "en";
function toLanguageTag(code) {
  return code.replace("_", "-");
}
const LOCALE_METADATA = Object.fromEntries(
  SUPPORTED_LOCALES.map((code) => [
    code,
    {
      code,
      languageTag: toLanguageTag(code),
      direction: RTL_LOCALES.includes(code) ? "rtl" : "ltr"
    }
  ])
);
function isSupportedLocale(value) {
  return SUPPORTED_LOCALES.includes(value);
}
function directionFor(locale) {
  return LOCALE_METADATA[locale].direction;
}
const MANIFEST_ONLY_KEYS = [
  "extensionName",
  "extensionDescription",
  "commandExecuteActionDescription",
  "commandSessionNextDescription",
  "commandSessionPrevDescription"
];
const MESSAGE_PLACEHOLDERS = {
  themeToggleLabel: ["theme"],
  generatedSessionName: ["index"],
  duplicatedSessionName: ["name"],
  duplicateProfileAriaLabel: ["name"],
  renameAriaLabel: ["name"],
  deleteAriaLabel: ["name"],
  hueSwatchTitle: ["hue"],
  launchFavoriteAriaLabel: ["name"],
  removeFavoriteAriaLabel: ["name"],
  favoriteMoveUpAriaLabel: ["name"],
  favoriteMoveDownAriaLabel: ["name"],
  favoriteDeleteAriaLabel: ["name"],
  favoriteRemovedAnnouncement: ["name"]
};
const CRITICAL_MESSAGE_KEYS = [
  "resetToDefault",
  "switchToDefaultConfirm",
  "resetButton",
  "deleteTitle",
  "deleteAriaLabel",
  "confirmDeleteTitle"
];
export {
  CRITICAL_MESSAGE_KEYS,
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  MANIFEST_ONLY_KEYS,
  MESSAGE_PLACEHOLDERS,
  RTL_LOCALES,
  SUPPORTED_LOCALES,
  directionFor,
  isSupportedLocale
};
