import { resolveProfileHue } from "../lib/profile-color.js";
import { HUE_PALETTE, DEFAULT_HUE, profileSwatchCss } from "../lib/profile-color.js";
const getSessionHue = resolveProfileHue;
export {
  DEFAULT_HUE,
  HUE_PALETTE,
  getSessionHue,
  profileSwatchCss
};
