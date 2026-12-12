const SETTINGS_KEY = "ext_settings";
async function getExtSettings() {
  const result = await chrome.storage.local.get([SETTINGS_KEY]);
  return result[SETTINGS_KEY] || { theme: "system" };
}
async function setExtSettings(settings) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}
let mutationQueue = Promise.resolve();
function mutateExtSettingsField(field, value) {
  const task = mutationQueue.then(async () => {
    const current = await getExtSettings();
    await setExtSettings({ ...current, [field]: value });
  });
  mutationQueue = task.catch(() => {
  });
  return task;
}
export {
  getExtSettings,
  mutateExtSettingsField,
  setExtSettings
};
