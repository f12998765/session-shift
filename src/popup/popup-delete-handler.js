let activeCancel = null;
function cancelActiveConfirm() {
  if (activeCancel) {
    activeCancel();
    activeCancel = null;
  }
}
function startDeleteConfirm(actions, hiddenButtons, onConfirm, localizer) {
  if (activeCancel) {
    activeCancel();
    activeCancel = null;
  }
  hiddenButtons.forEach((b) => {
    b.style.display = "none";
  });
  const cancelBtn = document.createElement("button");
  cancelBtn.className = "v2-card-del-cancel";
  cancelBtn.setAttribute("data-action", "cancel-delete");
  cancelBtn.textContent = localizer.getMessage("cancelButton") || "Cancel";
  cancelBtn.title = localizer.getMessage("cancelDeleteTitle") || "Cancel delete";
  const confirmBtn = document.createElement("button");
  confirmBtn.className = "v2-card-del-confirm";
  confirmBtn.setAttribute("data-action", "confirm-delete");
  confirmBtn.textContent = localizer.getMessage("deleteTitle") || "Delete";
  confirmBtn.title = localizer.getMessage("confirmDeleteTitle") || "Confirm delete";
  function cancel() {
    cancelBtn.remove();
    confirmBtn.remove();
    hiddenButtons.forEach((b) => {
      b.style.display = "";
    });
    document.removeEventListener("keydown", onKey);
    if (activeCancel === cancel) activeCancel = null;
  }
  function onKey(e) {
    if (e.key === "Escape") cancel();
  }
  cancelBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cancel();
  });
  confirmBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    document.removeEventListener("keydown", onKey);
    activeCancel = null;
    try {
      await onConfirm();
    } catch (_err) {
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      document.addEventListener("keydown", onKey);
      activeCancel = cancel;
    }
  });
  document.addEventListener("keydown", onKey);
  activeCancel = cancel;
  actions.appendChild(cancelBtn);
  actions.appendChild(confirmBtn);
  cancelBtn.focus();
}
export {
  cancelActiveConfirm,
  startDeleteConfirm
};
