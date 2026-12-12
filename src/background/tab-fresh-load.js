function forceFreshLoadOnce(tabId) {
  const onUpdated = async (updatedTabId, changeInfo) => {
    if (updatedTabId !== tabId || changeInfo.status !== "complete") return;
    stop();
    chrome.tabs.reload(tabId, { bypassCache: true }).catch(() => {
    });
  };
  const onRemoved = (removedTabId) => {
    if (removedTabId !== tabId) return;
    stop();
  };
  function stop() {
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
  }
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);
}
export {
  forceFreshLoadOnce
};
