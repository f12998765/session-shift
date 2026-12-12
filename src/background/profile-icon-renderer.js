import { profileColorCss } from "../lib/profile-color.js";
const ICON_SIZES = [16, 32];
const MARK_SCALE = 0.68;
const CORNER_SCALE = 0.22;
let baseBitmapPromise = null;
const iconCache = /* @__PURE__ */ new Map();
function loadBaseBitmap() {
  if (!baseBitmapPromise) {
    baseBitmapPromise = (async () => {
      const res = await fetch(chrome.runtime.getURL("icons/icon-128.png"));
      return createImageBitmap(await res.blob());
    })();
    baseBitmapPromise.catch(() => {
      baseBitmapPromise = null;
    });
  }
  return baseBitmapPromise;
}
function drawSilhouette(base, size) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0, size, size);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  return canvas;
}
function fillTile(ctx, size, hue) {
  ctx.fillStyle = profileColorCss(hue);
  const radius = size * CORNER_SCALE;
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, radius);
    ctx.fill();
  } else {
    ctx.fillRect(0, 0, size, size);
  }
}
function renderIcon(base, size, hue) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  fillTile(ctx, size, hue);
  const markSize = Math.round(size * MARK_SCALE);
  const offset = Math.round((size - markSize) / 2);
  ctx.drawImage(drawSilhouette(base, markSize), offset, offset);
  return ctx.getImageData(0, 0, size, size);
}
function getIconSetForHue(hue) {
  const cached = iconCache.get(hue);
  if (cached) return cached;
  const pending = (async () => {
    if (typeof OffscreenCanvas === "undefined") throw new Error("OffscreenCanvas unavailable");
    const base = await loadBaseBitmap();
    const set = {};
    for (const size of ICON_SIZES) set[size] = renderIcon(base, size, hue);
    return set;
  })();
  pending.catch(() => {
    iconCache.delete(hue);
  });
  iconCache.set(hue, pending);
  return pending;
}
function resetIconCache() {
  baseBitmapPromise = null;
  iconCache.clear();
}
export {
  getIconSetForHue,
  resetIconCache
};
