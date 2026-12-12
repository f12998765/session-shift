import { getFavorites, deleteFavorite, updateFavorite, MAX_LABEL_LENGTH } from "../lib/favorites-store.js";
import { createInlineConfirmController } from "../lib/inline-confirm.js";
import { getSessionHue, profileSwatchCss } from "./popup-types.js";
import { RENAME_ICON, CONFIRM_ICON } from "./popup-rename-handler.js";
const confirmController = createInlineConfirmController();
const REMOVE_ICON = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
function startFavoriteRename(row, favorite, launch, labelEl, dot, rename, hiddenElements) {
  const existing = row.querySelector(".v2-rename-input");
  if (existing) {
    existing.blur();
    return;
  }
  confirmController.cancelActive();
  const edit = document.createElement("span");
  edit.className = "v2-fav-edit";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "v2-rename-input";
  input.dir = "auto";
  input.value = favorite.label;
  input.maxLength = MAX_LABEL_LENGTH;
  edit.append(dot.cloneNode(), input);
  launch.style.display = "none";
  hiddenElements.forEach((el) => {
    el.style.display = "none";
  });
  launch.after(edit);
  rename.innerHTML = CONFIRM_ICON;
  rename.classList.add("editing");
  const keepFocus = (e) => {
    e.preventDefault();
  };
  rename.addEventListener("mousedown", keepFocus);
  input.focus();
  input.select();
  let done = false;
  function restore() {
    edit.remove();
    rename.innerHTML = RENAME_ICON;
    rename.classList.remove("editing");
    rename.removeEventListener("mousedown", keepFocus);
    launch.style.display = "";
    hiddenElements.forEach((el) => {
      el.style.display = "";
    });
  }
  async function commit() {
    if (done) return;
    done = true;
    input.disabled = true;
    if (input.value === favorite.label) {
      restore();
      return;
    }
    const result = await updateFavorite(favorite.id, { label: input.value }).catch(() => null);
    if (result?.status === "updated") {
      favorite.label = result.favorite.label;
      labelEl.textContent = favorite.label;
    }
    restore();
    if (result?.status === "updated") document.dispatchEvent(new CustomEvent("favoritesChanged"));
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      done = true;
      restore();
    }
  });
  input.addEventListener("blur", () => commit());
}
function markMissing(row, launch, text, label) {
  row.classList.add("missing");
  launch.disabled = true;
  if (!text.querySelector(".v2-fav-missing")) {
    const note = document.createElement("span");
    note.className = "v2-fav-missing";
    note.textContent = label;
    text.appendChild(note);
  }
}
function buildRow(favorite, profiles, localizer) {
  const text = (key, fallback) => localizer.getMessage(key) || fallback;
  const index = profiles.findIndex((p) => p.id === favorite.sessionId);
  const profile = index === -1 ? null : profiles[index];
  const host = hostnameOf(favorite.url);
  const row = document.createElement("div");
  row.className = "v2-fav-row";
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "v2-fav-launch";
  launch.setAttribute("data-action", "launch-favorite");
  launch.setAttribute(
    "aria-label",
    localizer.getMessage("launchFavoriteAriaLabel", [favorite.label]) || `Open favorite ${favorite.label}`
  );
  launch.title = `${favorite.label} \u2014 ${host}`;
  const dot = document.createElement("span");
  dot.className = "v2-fav-dot";
  if (profile) dot.style.background = profileSwatchCss(getSessionHue(profile, index));
  const body = document.createElement("span");
  body.className = "v2-fav-text";
  const label = document.createElement("span");
  label.className = "v2-fav-label";
  label.dir = "auto";
  label.textContent = favorite.label;
  const hostEl = document.createElement("span");
  hostEl.className = "v2-fav-host";
  hostEl.dir = "ltr";
  hostEl.textContent = host;
  body.append(label, hostEl);
  launch.append(dot, body);
  const missingLabel = text("favoriteMissingProfile", "Profile no longer exists");
  if (!profile) markMissing(row, launch, body, missingLabel);
  launch.addEventListener("click", async () => {
    if (row.querySelector(".v2-card-del-confirm")) return;
    launch.disabled = true;
    const response = await chrome.runtime.sendMessage({
      action: "createSessionTab",
      payload: { url: favorite.url, sessionId: favorite.sessionId }
    });
    if (response?.error) {
      markMissing(row, launch, body, missingLabel);
      return;
    }
    window.close();
  });
  const rename = document.createElement("button");
  rename.type = "button";
  rename.className = "v2-fav-rename";
  rename.setAttribute("data-action", "rename-favorite");
  rename.title = text("renameTitle", "Rename");
  rename.setAttribute("aria-label", `${text("renameTitle", "Rename")} ${favorite.label}`);
  rename.innerHTML = RENAME_ICON;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "v2-fav-remove";
  remove.setAttribute("data-action", "remove-favorite");
  remove.title = text("removeFavoriteTitle", "Remove favorite");
  remove.setAttribute(
    "aria-label",
    localizer.getMessage("removeFavoriteAriaLabel", [favorite.label]) || `Remove favorite ${favorite.label}`
  );
  remove.innerHTML = REMOVE_ICON;
  remove.addEventListener("click", (e) => {
    e.stopPropagation();
    confirmController.start({
      container: row,
      hiddenElements: [rename, remove],
      cancelClassName: "v2-card-del-cancel",
      confirmClassName: "v2-card-del-confirm",
      labels: {
        cancelText: text("cancelButton", "Cancel"),
        cancelTitle: text("cancelDeleteTitle", "Cancel delete"),
        confirmText: text("deleteTitle", "Delete"),
        confirmTitle: text("confirmDeleteTitle", "Confirm delete")
      },
      onConfirm: async () => {
        await deleteFavorite(favorite.id);
        document.dispatchEvent(new CustomEvent("favoritesChanged"));
      }
    });
  });
  rename.addEventListener("click", (e) => {
    e.stopPropagation();
    startFavoriteRename(row, favorite, launch, label, dot, rename, [remove]);
  });
  row.append(launch, rename, remove);
  return row;
}
async function renderFavoritesList(container, profiles, localizer, query = "", isCurrent = () => true) {
  confirmController.cancelActive();
  const favorites = await getFavorites();
  if (!isCurrent()) return;
  const q = query.toLowerCase().trim();
  const filtered = q ? favorites.filter((f) => f.label.toLowerCase().includes(q) || hostnameOf(f.url).toLowerCase().includes(q)) : favorites;
  container.replaceChildren();
  container.classList.toggle("hidden", filtered.length === 0);
  if (filtered.length === 0) {
    if (q) return;
    // 空状态：给一个入口去设置里导入 / 管理收藏
    container.classList.remove("hidden");
    const empty = document.createElement("div");
    empty.className = "v2-fav-empty";
    const title = document.createElement("div");
    title.className = "v2-fav-empty-title";
    title.textContent = localizer.getMessage("favoritesEmptyShort") || "还没有收藏";
    const action = document.createElement("button");
    action.type = "button";
    action.className = "v2-fav-empty-action";
    action.textContent = "导入 / 管理收藏";
    action.addEventListener("click", () => chrome.runtime.openOptionsPage());
    empty.append(title, action);
    container.appendChild(empty);
    return;
  }
  const head = document.createElement("div");
  head.className = "v2-fav-head";
  const headLabel = document.createElement("span");
  headLabel.textContent = localizer.getMessage("favoritesSectionTitle") || "Favorites";
  const count = document.createElement("span");
  count.className = "v2-list-count";
  count.textContent = String(filtered.length);
  head.append(headLabel, count);
  const list = document.createElement("div");
  list.className = "v2-fav-list";
  for (const favorite of filtered) list.appendChild(buildRow(favorite, profiles, localizer));
  container.append(head, list);
}
export {
  renderFavoritesList
};
