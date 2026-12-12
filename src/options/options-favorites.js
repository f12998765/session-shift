import { MAX_FAVORITES, getFavorites } from "../lib/favorites-store.js";
import { getProfiles } from "../lib/session-store.js";
import { buildFavoriteRow, cancelActiveFavoriteRowConfirm } from "./options-favorites-row.js";
function buildEmptyState(ctx) {
  const empty = document.createElement("div");
  empty.className = "opt-fav-empty";
  const title = document.createElement("div");
  title.className = "opt-fav-empty-title";
  title.textContent = ctx.text("favoritesEmptyTitle", "No favorites yet");
  const sub = document.createElement("div");
  sub.className = "opt-fav-empty-sub";
  sub.textContent = ctx.text(
    "favoritesEmptySub",
    "Open a page in a profile, then click the star in the SessionShift popup to save it here."
  );
  empty.append(title, sub);
  return empty;
}
async function initFavoritesPanel(localizer) {
  const body = document.getElementById("favoritesPanelBody");
  const status = document.getElementById("favoritesStatus");
  if (!body || !status) return;
  const ctx = {
    profiles: [],
    localizer,
    text: (key, fallback) => localizer.getMessage(key) || fallback,
    named: (key, name, fallback) => localizer.getMessage(key, [name]) || fallback,
    announce: (message) => {
      status.textContent = message;
    },
    refresh: async (favId, action) => {
      await render();
      if (!favId || !action) return;
      const target = body.querySelector(`[data-fav-id="${favId}"][data-fav-action="${action}"]`);
      if (target && !target.matches(":disabled")) {
        target.focus();
        return;
      }
      const opposite = action === "up" ? "down" : action === "down" ? "up" : null;
      if (!opposite) return;
      const fallback = body.querySelector(`[data-fav-id="${favId}"][data-fav-action="${opposite}"]`);
      if (fallback && !fallback.matches(":disabled")) fallback.focus();
    }
  };
  async function render() {
    const [favorites, profiles] = await Promise.all([getFavorites(), getProfiles()]);
    ctx.profiles = profiles;
    cancelActiveFavoriteRowConfirm();
    body.replaceChildren();
    if (favorites.length === 0) {
      body.appendChild(buildEmptyState(ctx));
      return;
    }
    const list = document.createElement("div");
    list.className = "opt-fav-list";
    favorites.forEach((favorite, index) => {
      list.appendChild(buildFavoriteRow(favorite, index, favorites.length, ctx));
    });
    body.appendChild(list);
    if (favorites.length >= MAX_FAVORITES) {
      const cap = document.createElement("p");
      cap.className = "opt-fav-cap";
      cap.textContent = ctx.text("favoritesLimitReached", "Favorite limit reached.");
      body.appendChild(cap);
    }
  }
  await render();
}
export {
  initFavoritesPanel
};
