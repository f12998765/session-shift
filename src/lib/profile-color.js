const DEFAULT_HUE = 212;
const HUE_PALETTE = [212, 158, 24, 278, 196, 340, 45];
const BADGE_SATURATION_PCT = 85;
const BADGE_LIGHTNESS_PCT = 42;
const SWATCH_SATURATION_PCT = 70;
const SWATCH_LIGHTNESS_PCT = 55;
const HUE_FROM_COLOR = {
  "#7c3aed": 262,
  "#2563eb": 219,
  "#059669": 161,
  "#d97706": 36,
  "#dc2626": 0,
  "#db2777": 333,
  "#0891b2": 191
};
function resolveProfileHue(profile, index) {
  if (profile.hue !== void 0) return profile.hue;
  if (profile.color && HUE_FROM_COLOR[profile.color] !== void 0) return HUE_FROM_COLOR[profile.color];
  return HUE_PALETTE[index % HUE_PALETTE.length];
}
function normalizeHue(hue) {
  if (!Number.isFinite(hue)) return DEFAULT_HUE;
  return (hue % 360 + 360) % 360;
}
function hueToRgb(hue, saturation, lightness) {
  const h = normalizeHue(hue);
  const s = Math.min(1, Math.max(0, saturation));
  const l = Math.min(1, Math.max(0, lightness));
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const second = chroma * (1 - Math.abs(h / 60 % 2 - 1));
  const offset = l - chroma / 2;
  let rgb;
  if (h < 60) rgb = [chroma, second, 0];
  else if (h < 120) rgb = [second, chroma, 0];
  else if (h < 180) rgb = [0, chroma, second];
  else if (h < 240) rgb = [0, second, chroma];
  else if (h < 300) rgb = [second, 0, chroma];
  else rgb = [chroma, 0, second];
  return [
    Math.round((rgb[0] + offset) * 255),
    Math.round((rgb[1] + offset) * 255),
    Math.round((rgb[2] + offset) * 255)
  ];
}
function relativeLuminance([r, g, b]) {
  const linear = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function badgeBackgroundRgba(hue) {
  const [r, g, b] = hueToRgb(hue, BADGE_SATURATION_PCT / 100, BADGE_LIGHTNESS_PCT / 100);
  return [r, g, b, 255];
}
function badgeTextRgba(hue) {
  const [r, g, b] = badgeBackgroundRgba(hue);
  return relativeLuminance([r, g, b]) > 0.179 ? [0, 0, 0, 255] : [255, 255, 255, 255];
}
function profileColorCss(hue) {
  return `hsl(${normalizeHue(hue)}, ${BADGE_SATURATION_PCT}%, ${BADGE_LIGHTNESS_PCT}%)`;
}
function profileSwatchCss(hue) {
  return `hsl(${normalizeHue(hue)}, ${SWATCH_SATURATION_PCT}%, ${SWATCH_LIGHTNESS_PCT}%)`;
}
const TAB_GROUP_HUES = {
  red: 0,
  orange: 30,
  yellow: 55,
  green: 130,
  cyan: 190,
  blue: 217,
  purple: 270,
  pink: 330
};
function hueDistance(a, b) {
  const diff = Math.abs(a - b);
  return Math.min(diff, 360 - diff);
}
function nearestTabGroupColor(hue) {
  const target = normalizeHue(hue);
  let best = "grey";
  let bestDistance = Infinity;
  for (const [color, anchor] of Object.entries(TAB_GROUP_HUES)) {
    const distance = hueDistance(target, anchor);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = color;
    }
  }
  return best;
}
export {
  DEFAULT_HUE,
  HUE_PALETTE,
  badgeBackgroundRgba,
  badgeTextRgba,
  hueToRgb,
  nearestTabGroupColor,
  normalizeHue,
  profileColorCss,
  profileSwatchCss,
  relativeLuminance,
  resolveProfileHue
};
