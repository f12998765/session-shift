import { renameSession } from "./popup-session-storage.js";
const RENAME_ICON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11 2.5a1.5 1.5 0 0 1 2.12 2.12L4.85 12.88l-2.83.7.7-2.83L11 2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CONFIRM_ICON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function startRename(card, renameBtn, session, tabId, currentSessionId) {
  const existing = card.querySelector(".v2-rename-input");
  if (existing) {
    existing.blur();
    return;
  }
  const nameEl = card.querySelector(".v2-card-name");
  if (!nameEl) return;
  const input = document.createElement("input");
  input.type = "text";
  input.className = "v2-rename-input";
  input.dir = "auto";
  input.value = session.name || session.id;
  input.maxLength = 40;
  input.addEventListener("click", (e) => e.stopPropagation());
  nameEl.replaceWith(input);
  renameBtn.innerHTML = CONFIRM_ICON;
  renameBtn.classList.add("editing");
  const keepFocus = (e) => {
    e.preventDefault();
  };
  renameBtn.addEventListener("mousedown", keepFocus);
  input.focus();
  input.select();
  let done = false;
  function finish(name) {
    const span = document.createElement("div");
    span.className = "v2-card-name";
    span.dir = "auto";
    span.textContent = name;
    span.title = name;
    input.replaceWith(span);
    renameBtn.innerHTML = RENAME_ICON;
    renameBtn.classList.remove("editing");
    renameBtn.removeEventListener("mousedown", keepFocus);
  }
  async function commit() {
    if (done) return;
    done = true;
    input.disabled = true;
    const newName = input.value.trim() || session.name || session.id;
    session.name = newName;
    await renameSession(session.id, newName);
    finish(newName);
    if (session.id === currentSessionId) {
      document.getElementById("heroName").textContent = newName;
    }
    chrome.runtime.sendMessage({ action: "refreshBadge", payload: { tabId } });
    chrome.runtime.sendMessage({ action: "renameProfileGroups", payload: { sessionId: session.id } });
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      done = true;
      input.disabled = true;
      finish(session.name || session.id);
    }
  });
  input.addEventListener("blur", () => commit());
}
export {
  CONFIRM_ICON,
  RENAME_ICON,
  startRename
};
