import { mutateExtSettingsField } from "./settings-store.js";
import { getExtSettings } from "./settings-store.js";
async function hasTabGroupsPermission() {
  try {
    return await chrome.permissions.contains({ permissions: ["tabGroups"] });
  } catch (e) {
    console.warn("[lib] hasTabGroupsPermission failed:", e);
    return false;
  }
}
async function reconcileTabGroupsSetting() {
  const settings = await getExtSettings();
  if (settings.groupTabsByProfile !== true) return false;
  if (await hasTabGroupsPermission()) return false;
  await mutateExtSettingsField("groupTabsByProfile", false);
  return true;
}
export {
  hasTabGroupsPermission,
  reconcileTabGroupsSetting
};
