import { HUE_PALETTE, DEFAULT_HUE, profileSwatchCss } from "./popup-types.js";
let activePopover = null;
let activeCol = null;
function closeActivePopover() {
  if (!activePopover) return;
  activePopover.remove();
  activePopover = null;
  if (activeCol) {
    activeCol.setAttribute("aria-expanded", "false");
    activeCol = null;
  }
}
document.addEventListener("click", closeActivePopover);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeActivePopover();
});
document.addEventListener("scroll", closeActivePopover, true);
function buildColorDot(session, card, onColorChange, localizer) {
  const col = document.createElement("div");
  col.className = "v2-card-color";
  col.title = localizer.getMessage("changeColorTitle") || "Change color";
  col.setAttribute("aria-label", localizer.getMessage("changeColorAriaLabel") || "Change session color");
  col.setAttribute("aria-expanded", "false");
  col.setAttribute("role", "button");
  col.tabIndex = 0;
  const dot = document.createElement("span");
  dot.className = "v2-card-color-dot";
  col.appendChild(dot);
  function togglePopover(e) {
    e.stopPropagation();
    if (activeCol === col) {
      closeActivePopover();
      return;
    }
    closeActivePopover();
    const popover = buildPopover(session, card, onColorChange, localizer, () => placePopover(popover, col));
    document.body.appendChild(popover);
    col.setAttribute("aria-expanded", "true");
    activePopover = popover;
    activeCol = col;
    placePopover(popover, col);
  }
  col.addEventListener("click", togglePopover);
  col.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      togglePopover(e);
    }
  });
  return col;
}
function placePopover(popover, col) {
  const colRect = col.getBoundingClientRect();
  const popoverHeight = popover.offsetHeight || 80;
  const popoverWidth = popover.offsetWidth || 196;
  const viewportH = window.innerHeight;
  const viewportW = window.innerWidth;
  const gap = 4;
  const margin = 4;
  const spaceBelow = viewportH - colRect.bottom;
  const spaceAbove = colRect.top;
  const flipAbove = spaceBelow < popoverHeight + gap && spaceAbove > spaceBelow;
  const top = flipAbove ? Math.max(margin, colRect.top - popoverHeight - gap) : colRect.bottom + gap;
  const isRtl = document.documentElement.dir === "rtl";
  let left = isRtl ? colRect.right - popoverWidth : colRect.left;
  if (left + popoverWidth > viewportW - margin) left = viewportW - popoverWidth - margin;
  if (left < margin) left = margin;
  popover.style.top = `${top}px`;
  popover.style.left = `${left}px`;
}
function buildPopover(session, card, onColorChange, localizer, onResize) {
  const popover = document.createElement("div");
  popover.className = "v2-color-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", localizer.getMessage("pickColorAriaLabel") || "Pick session color");
  popover.addEventListener("click", (e) => e.stopPropagation());
  const label = document.createElement("div");
  label.className = "v2-color-popover-label";
  label.textContent = localizer.getMessage("sessionColorLabel") || "Session color";
  popover.appendChild(label);
  const swatchRow = document.createElement("div");
  swatchRow.className = "v2-color-swatches";
  HUE_PALETTE.forEach((h) => {
    const sw = document.createElement("button");
    sw.type = "button";
    sw.className = "v2-color-swatch";
    sw.style.background = profileSwatchCss(h);
    sw.title = localizer.getMessage("hueSwatchTitle", [String(h)]) || `Hue ${h}`;
    sw.setAttribute("aria-pressed", String(session.hue === h));
    sw.addEventListener("click", async () => {
      await applyColor(h);
      closeActivePopover();
    });
    swatchRow.appendChild(sw);
  });
  let sliderWrap = null;
  const customBtn = document.createElement("button");
  customBtn.type = "button";
  customBtn.className = "v2-color-swatch-custom";
  customBtn.title = localizer.getMessage("customHueTitle") || "Custom hue";
  customBtn.setAttribute("aria-label", localizer.getMessage("customHueAriaLabel") || "Custom hue");
  customBtn.setAttribute("aria-expanded", "false");
  customBtn.textContent = "+";
  customBtn.addEventListener("click", () => {
    if (customBtn.getAttribute("aria-expanded") === "true") {
      sliderWrap?.remove();
      sliderWrap = null;
      customBtn.setAttribute("aria-expanded", "false");
    } else {
      sliderWrap = buildSlider(session, card, onColorChange, localizer);
      popover.appendChild(sliderWrap);
      customBtn.setAttribute("aria-expanded", "true");
    }
    onResize?.();
  });
  swatchRow.appendChild(customBtn);
  popover.appendChild(swatchRow);
  async function applyColor(hue) {
    card.style.setProperty("--hue", String(hue));
    const res = await chrome.runtime.sendMessage({ action: "colorSession", payload: { sessionId: session.id, hue } }).catch(() => null);
    if (!res?.success) {
      card.style.setProperty("--hue", String(session.hue ?? DEFAULT_HUE));
      return;
    }
    session.hue = hue;
    onColorChange(hue);
  }
  return popover;
}
function buildSlider(session, card, onColorChange, localizer) {
  const wrap = document.createElement("div");
  wrap.className = "v2-hue-slider-wrap";
  const labelRow = document.createElement("div");
  labelRow.className = "v2-hue-slider-label";
  const spanLeft = document.createElement("span");
  spanLeft.textContent = localizer.getMessage("customLabel") || "Custom";
  const spanRight = document.createElement("span");
  spanRight.textContent = `${session.hue ?? DEFAULT_HUE}\xB0`;
  labelRow.appendChild(spanLeft);
  labelRow.appendChild(spanRight);
  wrap.appendChild(labelRow);
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "360";
  slider.value = String(session.hue ?? DEFAULT_HUE);
  slider.className = "v2-hue-slider";
  slider.setAttribute("aria-label", localizer.getMessage("customHueValueAriaLabel") || "Custom hue value");
  const preview = document.createElement("div");
  preview.className = "v2-hue-preview";
  preview.style.background = profileSwatchCss(session.hue ?? DEFAULT_HUE);
  slider.addEventListener("input", () => {
    const h = parseInt(slider.value, 10);
    spanRight.textContent = `${h}\xB0`;
    preview.style.background = profileSwatchCss(h);
    card.style.setProperty("--hue", String(h));
  });
  slider.addEventListener("change", async () => {
    const h = parseInt(slider.value, 10);
    const res = await chrome.runtime.sendMessage({ action: "colorSession", payload: { sessionId: session.id, hue: h } }).catch(() => null);
    if (!res?.success) {
      slider.value = String(session.hue ?? DEFAULT_HUE);
      card.style.setProperty("--hue", String(session.hue ?? DEFAULT_HUE));
      return;
    }
    session.hue = h;
    onColorChange(h);
  });
  wrap.appendChild(slider);
  wrap.appendChild(preview);
  return wrap;
}
export {
  buildColorDot
};
