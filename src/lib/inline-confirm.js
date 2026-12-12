function createInlineConfirmController() {
  let activeCancel = null;
  function cancelActive() {
    if (activeCancel) {
      activeCancel();
      activeCancel = null;
    }
  }
  function start(options) {
    cancelActive();
    const { container, hiddenElements, cancelClassName, confirmClassName, labels, onConfirm } = options;
    hiddenElements.forEach((el) => {
      el.style.display = "none";
    });
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = cancelClassName;
    cancelBtn.textContent = labels.cancelText;
    cancelBtn.title = labels.cancelTitle;
    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = confirmClassName;
    confirmBtn.textContent = labels.confirmText;
    confirmBtn.title = labels.confirmTitle;
    function cancel() {
      cancelBtn.remove();
      confirmBtn.remove();
      hiddenElements.forEach((el) => {
        el.style.display = "";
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
      } catch {
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        document.addEventListener("keydown", onKey);
        activeCancel = cancel;
      }
    });
    document.addEventListener("keydown", onKey);
    activeCancel = cancel;
    container.appendChild(cancelBtn);
    container.appendChild(confirmBtn);
    cancelBtn.focus();
  }
  return { start, cancelActive };
}
export {
  createInlineConfirmController
};
