import { addFavorite, deleteFavorite, findFavorite } from "../lib/favorites-store.js";
function disable(button, title) {
  button.disabled = true;
  button.setAttribute("aria-pressed", "false");
  button.classList.remove("saved");
  button.title = title;
}
async function initSaveFavoriteButton(context) {
  const { button, url, sessionId, localizer } = context;
  const text = (key, fallback) => localizer.getMessage(key) || fallback;
  button.setAttribute("aria-label", text("saveFavoriteAriaLabel", "Save as favorite"));
  if (!/^https?:/.test(url)) {
    disable(button, text("saveFavoriteUnavailableTitle", "This page cannot be saved as a favorite."));
    return { refresh: async () => {
    } };
  }
  if (sessionId === "default") {
    disable(button, text("saveFavoriteDefaultDisabledTitle", "Switch this tab to a profile first to save it as a favorite."));
    return { refresh: async () => {
    } };
  }
  let current = null;
  function paint() {
    const saved = current !== null;
    button.setAttribute("aria-pressed", String(saved));
    button.classList.toggle("saved", saved);
    button.title = saved ? text("savedFavoriteTitle", "Saved \u2014 click to remove") : text("saveFavoriteTitle", "Save as favorite");
  }
  async function refresh() {
    current = await findFavorite(url, sessionId);
    paint();
  }
  await refresh();
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (current) {
        await deleteFavorite(current.id);
        current = null;
      } else {
        const result = await addFavorite({ url, sessionId, label: context.title });
        if (result.status === "limit") {
          button.title = text("favoritesLimitReached", "Favorite limit reached.");
          return;
        }
        current = result.status === "added" || result.status === "exists" ? result.favorite : null;
      }
      paint();
      document.dispatchEvent(new CustomEvent("favoritesChanged"));
    } finally {
      button.disabled = false;
    }
  });
  return { refresh };
}
export {
  initSaveFavoriteButton
};
