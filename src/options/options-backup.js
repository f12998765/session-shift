// 配置管理 + 备份/恢复（配置与收藏）
import { getProfiles, setProfiles, updateSessionHue, duplicateSession } from "../lib/session-store.js";
import { downloadBackup, downloadFavorites, importBackupFile, importFavoritesFile } from "../lib/backup.js";

const $ = (id) => document.getElementById(id);
const hue = (h) => `hsl(${Number(h) || 210} 70% 60%)`;
const initial = (name) => String(name || "?").trim().slice(0, 1).toUpperCase();

function status(text, isError = false) {
  const el = $("backupStatus");
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "var(--danger, #d84545)" : "";
  if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 4000);
}

async function countsFor(profileId) {
  const all = await chrome.storage.local.get(null);
  const cookies = all[`cookies_${profileId}`];
  const cookieCount = cookies && typeof cookies === "object" ? Object.keys(cookies).length : 0;
  const favorites = Array.isArray(all.favorites) ? all.favorites.filter((f) => f.sessionId === profileId).length : 0;
  return { cookieCount, favorites };
}

function row(profile, counts) {
  const el = document.createElement("div");
  el.className = "opt-profile-row";

  const swatch = document.createElement("span");
  swatch.className = "opt-swatch";
  swatch.style.background = hue(profile.hue);
  swatch.textContent = initial(profile.name);

  const info = document.createElement("div");
  info.className = "opt-profile-info";
  const name = document.createElement("span");
  name.className = "opt-profile-name";
  name.textContent = profile.name;
  const meta = document.createElement("span");
  meta.className = "opt-profile-meta";
  meta.textContent = `${counts.cookieCount} 条 cookie · ${counts.favorites} 个收藏`;
  info.append(name, meta);

  const actions = document.createElement("div");
  actions.className = "opt-profile-actions";

  const mk = (label, title, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "opt-mini-btn";
    b.textContent = label;
    b.title = title || label;
    b.addEventListener("click", onClick);
    return b;
  };

  actions.append(
    mk("改名", "重命名配置", async () => {
      const next = prompt("配置名称", profile.name);
      if (next === null) return;
      const list = await getProfiles();
      await setProfiles(list.map((p) => (p.id === profile.id ? { ...p, name: (next || p.name).slice(0, 100) } : p)));
      await render();
    }),
    mk("颜色", "修改颜色", async () => {
      const input = prompt("色相 0-360（例如 200 蓝、340 粉、40 橙）", String(profile.hue ?? 210));
      if (input === null) return;
      const value = Number(input);
      if (!Number.isFinite(value)) return;
      await updateSessionHue(profile.id, ((Math.round(value) % 360) + 360) % 360);
      await render();
    }),
    mk("复制", "复制配置（含 cookie）", async () => {
      await duplicateSession(profile.id);
      await render();
      status("已复制配置");
    }),
    mk("删除", "删除配置及其 cookie", async () => {
      if (!confirm(`删除配置「${profile.name}」？它的 cookie 和收藏会被清除。`)) return;
      await chrome.runtime.sendMessage({ action: "deleteSession", payload: { sessionId: profile.id } });
      await render();
      status("已删除配置");
    })
  );

  el.append(swatch, info, actions);
  return el;
}

async function render() {
  const listEl = $("profileAdminList");
  if (!listEl) return;
  const profiles = await getProfiles();
  listEl.replaceChildren();
  if (!profiles.length) {
    const empty = document.createElement("p");
    empty.className = "opt-setting-desc";
    empty.textContent = "还没有配置。打开任意网页，用弹窗里的「新建配置」创建一个。";
    listEl.appendChild(empty);
    return;
  }
  for (const profile of profiles) {
    listEl.appendChild(row(profile, await countsFor(profile.id)));
  }
}

async function handleImport(file, importer, okText) {
  try {
    const stats = await importer(file);
    const parts = [];
    if (stats.profilesAdded) parts.push(`${stats.profilesAdded} 个新配置`);
    if (stats.profilesUpdated) parts.push(`${stats.profilesUpdated} 个已更新`);
    if (stats.cookies) parts.push(`${stats.cookies} 份 cookie`);
    if (stats.favoritesAdded) parts.push(`${stats.favoritesAdded} 个收藏`);
    if (stats.favoritesSkipped) parts.push(`${stats.favoritesSkipped} 个收藏跳过（重复或已满）`);
    status(`${okText}：${parts.join("，") || "没有新增内容"}`);
    setTimeout(() => location.reload(), 1200);
  } catch (e) {
    status("导入失败：" + e.message, true);
  }
}

function initBackupPanel() {
  const exportBtn = $("backupExportBtn");
  const importBtn = $("backupImportBtn");
  const fileInput = $("backupFileInput");
  if (exportBtn) {
    exportBtn.addEventListener("click", async () => {
      try {
        const stats = await downloadBackup();
        status(`已导出 ${stats.profiles} 个配置、${stats.favorites} 个收藏`);
      } catch (e) {
        status("导出失败：" + e.message, true);
      }
    });
  }
  if (importBtn && fileInput) {
    importBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      await handleImport(file, importBackupFile, "导入完成");
      fileInput.value = "";
    });
  }

  const favExportBtn = $("favExportBtn");
  const favImportBtn = $("favImportBtn");
  const favFileInput = $("favFileInput");
  const favStatus = $("favoritesStatus");
  const favSay = (text, isError = false) => {
    if (!favStatus) return;
    favStatus.textContent = text;
    favStatus.style.color = isError ? "var(--danger, #d84545)" : "";
    if (text) setTimeout(() => { if (favStatus.textContent === text) favStatus.textContent = ""; }, 4000);
  };
  if (favExportBtn) {
    favExportBtn.addEventListener("click", async () => {
      try {
        const stats = await downloadFavorites();
        favSay(`已导出 ${stats.favorites} 个收藏`);
      } catch (e) {
        favSay("导出失败：" + e.message, true);
      }
    });
  }
  if (favImportBtn && favFileInput) {
    favImportBtn.addEventListener("click", () => favFileInput.click());
    favFileInput.addEventListener("change", async () => {
      const file = favFileInput.files?.[0];
      if (!file) return;
      try {
        const stats = await importFavoritesFile(file);
        favSay(`导入完成：新增 ${stats.favoritesAdded} 个，跳过 ${stats.favoritesSkipped} 个`);
        setTimeout(() => location.reload(), 1200);
      } catch (e) {
        favSay("导入失败：" + e.message, true);
      }
      favFileInput.value = "";
    });
  }

  void render();
  document.addEventListener("favoritesChanged", () => void render());
}

export { initBackupPanel, render as renderProfileAdmin };
