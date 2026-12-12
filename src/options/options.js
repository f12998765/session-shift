// SessionShift — Options（Apple 风格：配置 / 收藏 / 设置）
import { getProfiles, setProfiles, updateSessionHue, duplicateSession } from "../lib/session-store.js";
import { getFavorites, deleteFavorite, updateFavorite, favoriteColor } from "../lib/favorites-store.js";
import { getExtSettings, mutateExtSettingsField } from "../lib/settings-store.js";
import { reconcileTabGroupsSetting } from "../lib/tab-groups-permission.js";
import { SUPPORTED_LOCALES } from "../lib/localization-types.js";
import { getLocaleDisplayName } from "../lib/localization.js";
import {
  buildFavoritesText, buildProfilesText, downloadBackup, downloadFavorite, downloadProfile,
  importBackupFile, importFavoritesFile, importFavoritesText, importProfileFile, importProfilesText
} from "../lib/backup.js";

const $ = (id) => document.getElementById(id);
const initial = (t) => String(t || "?").trim().slice(0, 1).toUpperCase();
const hueOf = (h) => `hsl(${Number.isFinite(Number(h)) ? Number(h) : 212} 62% 52%)`;
const SHORTCUTS_PAGE = "chrome://extensions/shortcuts";

const state = {
  profiles: [], favorites: [], cookies: {},
  page: "profiles", selectedId: "", query: "",
  editing: null
};

/* ---------------- 数据 ---------------- */
async function loadAll() {
  state.profiles = await getProfiles();
  state.favorites = await getFavorites();
  const all = await chrome.storage.local.get(null);
  state.cookies = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith("cookies_")) state.cookies[key.slice(8)] = value && typeof value === "object" ? value : {};
  }
  if (!state.profiles.some((p) => p.id === state.selectedId)) state.selectedId = state.profiles[0]?.id || "";
}

const profileOf = (id) => state.profiles.find((p) => p.id === id);
const storeOf = (id) => state.cookies[id] || {};
const favsOf = (id) => state.favorites.filter((f) => f.sessionId === id);

function domainsOf(profileId) {
  const map = new Map();
  for (const entry of Object.values(storeOf(profileId))) {
    const host = String(entry?.domain || "").replace(/^\./, "").toLowerCase();
    if (!host) continue;
    if (!map.has(host)) map.set(host, []);
    map.get(host).push(entry);
  }
  return [...map.entries()].map(([host, list]) => ({ host, list })).sort((a, b) => b.list.length - a.list.length);
}

/* ---------------- 通用 ---------------- */
function setStatus(text, isError = false) {
  const el = $("statusLine");
  if (el) {
    el.textContent = text;
    el.style.color = isError ? "var(--red)" : "";
    if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 5000);
  }
  if (text) toast(text, isError);
}

let toastTimer = null;
function toast(text, isError = false) {
  let node = document.getElementById("ss-toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "ss-toast";
    node.className = "toast";
    document.body.appendChild(node);
  }
  node.textContent = text;
  node.classList.toggle("danger", isError);
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 2600);
}
async function runAction(fn) {
  try { const msg = await fn(); if (msg) setStatus(msg); }
  catch (e) { setStatus("出错了：" + (e?.message || e), true); }
}
function pickFile(handler) {
  const input = document.createElement("input");
  input.type = "file"; input.accept = "application/json,.json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    await runAction(async () => { const msg = await handler(file); await loadAll(); renderAll(); return msg; });
  });
  input.click();
}
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, v);
  }
  for (const child of children) if (child) node.appendChild(child);
  return node;
}
const chevron = () => el("span", { class: "chev", html: '<svg width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 1l4 5-4 5"/></svg>' });

/* ---------------- 页面切换 ---------------- */
const PAGE_META = {
  profiles: ["配置", ""],
  detail: ["", "一个配置 = 一套身份"],
  favorites: ["收藏", ""],
  settings: ["设置", "所有设置只保存在本地"]
};

function show(page) {
  state.page = page;
  const profile = profileOf(state.selectedId);
  if (page === "detail" && profile) {
    $("pageTitle").textContent = profile.name;
    $("pageSub").textContent = "一个配置 = 一套身份";
  } else if (page === "favorites") {
    $("pageTitle").textContent = "收藏";
    $("pageSub").textContent = state.favorites.length ? `${state.favorites.length} 条 · 按配置分组` : "还没有收藏";
  } else if (page === "settings") {
    $("pageTitle").textContent = "设置";
    $("pageSub").textContent = "所有设置只保存在本地";
  } else {
    $("pageTitle").textContent = "配置";
    $("pageSub").textContent = `${state.profiles.length} 个配置`;
  }
  for (const id of ["profiles", "detail", "favorites", "settings"]) {
    $(`page-${id}`).classList.toggle("on", id === page);
  }
  $("backBtn").classList.toggle("hidden", page !== "detail");
  $("navProfiles").classList.toggle("on", page === "profiles" || page === "detail");
  $("navFavorites").classList.toggle("on", page === "favorites");
  $("navSettings").classList.toggle("on", page === "settings");
  renderActions();
}

function renderActions() {
  const box = $("pageActions");
  box.replaceChildren();
  const mk = (label, primary, handler) => {
    const b = el("button", { class: "btn" + (primary ? " primary" : ""), text: label });
    b.addEventListener("click", handler);
    return b;
  };
  if (state.page === "profiles" || state.page === "favorites") {
    box.append(mk("数据", true, () => openDataSheet(state.page === "profiles" ? "profiles" : "favorites")));
  }
}

async function exportAll() {
  await runAction(async () => {
    const s = await downloadBackup();
    return `已导出 ${s.profiles} 个配置、${s.favorites} 个收藏`;
  });
}

/* ---------------- 配置列表 ---------------- */
function renderProfiles() {
  const list = $("profileList");
  list.replaceChildren();
  $("navProfileCount").textContent = state.profiles.length ? String(state.profiles.length) : "";
  $("navFavCount").textContent = state.favorites.length ? String(state.favorites.length) : "";
  $("pageTitle").textContent = "配置";
  $("pageSub").textContent = `${state.profiles.length} 个配置`;

  const q = state.query.trim().toLowerCase();
  const rows = state.profiles.filter((p) => !q || p.name.toLowerCase().includes(q));

  if (state.profiles.length === 0) {
    list.appendChild(emptyBlock("还没有配置", "新建一个配置，然后在网页里登录，cookie 会自动存进来。"));
    return;
  }
  if (rows.length === 0) {
    list.appendChild(emptyBlock("没有匹配的配置", "换个关键词试试。"));
    return;
  }

  for (const profile of rows) {
    const domains = domainsOf(profile.id).length;
    const cookies = Object.keys(storeOf(profile.id)).length;
    const favs = favsOf(profile.id).length;
    const row = el("div", { class: "row link" });
    row.append(
      el("span", { class: "chip", style: `background:${hueOf(profile.hue)}`, text: initial(profile.name) }),
      el("div", { class: "tx" }, [
        el("b", { text: profile.name }),
        el("small", { text: domains || favs ? `${domains} 个域名 · ${cookies} 条 cookie · ${favs} 个收藏` : "没有数据" })
      ])
    );

    const edit = el("button", { class: "icon-btn act", title: "编辑" });
    edit.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>';
    edit.addEventListener("click", (e) => { e.stopPropagation(); openProfileSheet(profile); });

    const del = el("button", { class: "icon-btn act danger", title: "删除" });
    del.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>';
    del.addEventListener("click", (e) => { e.stopPropagation(); removeProfile(profile); });

    row.append(edit, del);
    row.addEventListener("click", () => { state.selectedId = profile.id; show("detail"); renderDetail(); });
    list.appendChild(row);
  }
}

function emptyBlock(title, hint) {
  return el("div", { class: "empty" }, [el("b", { text: title }), document.createTextNode(hint)]);
}

/* ---------------- 配置详情 ---------------- */
function renderDetail() {
  const profile = profileOf(state.selectedId);
  if (!profile) { show("profiles"); return; }
  const domains = domainsOf(profile.id);
  const cookies = Object.keys(storeOf(profile.id)).length;
  const favs = favsOf(profile.id);

  $("pageTitle").textContent = profile.name;
  $("pageSub").textContent = "一个配置 = 一套身份";

  const avatar = $("dAvatar");
  avatar.style.background = hueOf(profile.hue);
  avatar.textContent = initial(profile.name);
  $("dId").textContent = String(profile.id);
  $("dMeta").textContent = `${domains.length} 个域名 · ${cookies} 条 cookie · ${favs.length} 个收藏`;

  const table = $("domainTable");
  table.replaceChildren();
  if (domains.length === 0) {
    table.appendChild(emptyBlock("还没有 cookie", "用这个配置打开网页并登录，cookie 会出现在这里。"));
  } else {
    for (const domain of domains) {
      const row = el("div", { class: "row" });
      row.append(
        el("div", { class: "tx" }, [
          el("b", { text: domain.host }),
          el("small", { class: "mono", text: domain.list.map((c) => c.name).slice(0, 4).join(" · ") })
        ]),
        el("span", { class: "count", text: `${domain.list.length} 条` })
      );
      table.appendChild(row);
    }
  }

  const favBox = $("detailFavorites");
  favBox.replaceChildren();
  if (favs.length === 0) {
    favBox.appendChild(emptyBlock("这个配置还没有收藏", "在弹窗里点星标即可收藏当前页面。"));
  } else {
    for (const fav of favs) favBox.appendChild(favoriteRow(fav, { compact: true }));
  }
}

/* ---------------- 收藏 ---------------- */
function favoriteRow(fav, { compact = false } = {}) {
  const color = favoriteColor(fav);
  const profile = profileOf(fav.sessionId);
  const row = el("div", { class: "row link", "data-fav": fav.id });

  const icon = el("span", { class: "favicon", style: `--fav:${color}` });
  icon.textContent = initial(fav.label);
  const dot = el("span", { class: "pdot", style: `--pc:${profile ? hueOf(profile.hue) : "var(--tx4)"}` });
  dot.appendChild(el("span", { text: profile ? profile.name : "已删除" }));
  icon.appendChild(dot);

  const tx = el("div", { class: "tx" }, [
    el("b", { text: fav.label }),
    el("small", { text: hostOf(fav.url) })
  ]);

  row.append(icon, tx);

  if (!compact) {
    const edit = el("button", { class: "icon-btn act", title: "编辑" });
    edit.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>';
    edit.addEventListener("click", (e) => { e.stopPropagation(); openEditSheet(fav); });

    const del = el("button", { class: "icon-btn act danger", title: "删除" });
    del.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>';
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm(`删除收藏「${fav.label}」？`)) return;
      await deleteFavorite(fav.id);
      await loadAll(); renderAll();
      setStatus("已删除收藏");
    });
    row.append(edit, del);
  } else {
    row.appendChild(chevron());
  }

  row.addEventListener("click", async (e) => {
    if (e.target.closest(".act")) return;
    await chrome.runtime.sendMessage({ action: "createSessionTab", payload: { url: fav.url, sessionId: fav.sessionId } });
  });
  return row;
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return url; } };

function renderFavorites() {
  const body = $("favoritesBody");
  body.replaceChildren();
  const q = state.query.trim().toLowerCase();
  const all = state.favorites.filter((f) => !q || f.label.toLowerCase().includes(q) || f.url.toLowerCase().includes(q));

  if (state.favorites.length === 0) {
    body.appendChild(emptyBlock("还没有收藏", "在某个配置下打开页面，点弹窗右上角星标即可收藏。"));
    return;
  }
  if (all.length === 0) {
    body.appendChild(emptyBlock("没有匹配的收藏", "换个关键词试试。"));
    return;
  }

  const groups = new Map();
  for (const fav of all) {
    if (!groups.has(fav.sessionId)) groups.set(fav.sessionId, []);
    groups.get(fav.sessionId).push(fav);
  }
  for (const [profileId, favs] of groups) {
    const profile = profileOf(profileId);
    body.appendChild(el("div", { class: "sec-h", text: profile ? profile.name : "已删除的配置" }));
    const card = el("div", { class: "card" });
    for (const fav of favs) card.appendChild(favoriteRow(fav));
    body.appendChild(card);
  }
}

/* ---------------- 编辑收藏（色带 + HEX） ---------------- */
function hexToHue(hex) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (hue * 60 + 360) % 360;
}
function hueToHex(hue) {
  const s = 0.62, l = 0.52, c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = l - c / 2;
  const seg = Math.floor(hue / 60) % 6;
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][seg];
  return "#" + rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function paintBand(hex) {
  const hue = hexToHue(hex);
  $("bandThumb").style.left = `${(hue / 360) * 100}%`;
  $("bandThumb").style.background = hex;
}
function openEditSheet(fav) {
  state.editing = fav;
  $("editLabel").value = fav.label;
  $("editUrl").value = fav.url;
  $("editHex").value = favoriteColor(fav);
  paintBand(favoriteColor(fav));
  $("editSheet").classList.remove("hidden");
  requestAnimationFrame(() => $("editSheet").classList.add("open"));
  setTimeout(() => $("editLabel").focus(), 60);
}
function closeEditSheet() {
  $("editSheet").classList.remove("open");
  setTimeout(() => $("editSheet").classList.add("hidden"), 180);
  state.editing = null;
}

/* ---------------- 数据弹窗（手动复制粘贴） ---------------- */
let dataKind = "profiles";

async function openDataSheet(kind) {
  dataKind = kind;
  const isProfiles = kind === "profiles";
  $("dataTitle").textContent = isProfiles ? "配置数据" : "收藏数据";
  $("dataHint").textContent = isProfiles
    ? "这是所有配置及其 cookie。可以复制走、改完再粘回来，点保存生效（按配置 id 合并）。"
    : "这是所有收藏。可以复制走、改完再粘回来，点保存生效（按「网址 + 配置」去重）。";
  $("dataText").value = "读取中…";
  $("dataSheet").classList.remove("hidden");
  requestAnimationFrame(() => $("dataSheet").classList.add("open"));
  try {
    $("dataText").value = isProfiles ? await buildProfilesText() : await buildFavoritesText();
  } catch (e) {
    $("dataText").value = "";
    setStatus("读取失败：" + e.message, true);
  }
}

function closeDataSheet() {
  $("dataSheet").classList.remove("open");
  setTimeout(() => $("dataSheet").classList.add("hidden"), 180);
}

/* ---------------- 编辑配置 ---------------- */
let editingProfile = null;

function openProfileSheet(profile) {
  editingProfile = profile;
  $("pEditName").value = profile.name;
  $("pId").value = profile.id;
  const hue = Number.isFinite(Number(profile.hue)) ? Number(profile.hue) : 212;
  $("pHex").value = colorFromHue(hue);
  paintProfileBand(hue);
  $("profileSheet").classList.remove("hidden");
  requestAnimationFrame(() => $("profileSheet").classList.add("open"));
  setTimeout(() => $("pEditName").focus(), 60);
}
function closeProfileSheet() {
  $("profileSheet").classList.remove("open");
  setTimeout(() => $("profileSheet").classList.add("hidden"), 180);
  editingProfile = null;
}
function colorFromHue(hue) {
  const s = 0.62, l = 0.52, c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = l - c / 2;
  const seg = Math.floor(hue / 60) % 6;
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][seg];
  return "#" + rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function paintProfileBand(hue) {
  $("pThumb").style.left = `${(hue / 360) * 100}%`;
  $("pThumb").style.background = colorFromHue(hue);
}

/* ---------------- 菜单 / 颜色 ---------------- */
let popover = null;
function closePopover() {
  if (!popover) return;
  popover.remove(); popover = null;
  document.removeEventListener("mousedown", onDocDown, true);
  document.removeEventListener("keydown", onKey, true);
}
const onDocDown = (e) => { if (popover && !popover.contains(e.target)) closePopover(); };
const onKey = (e) => { if (e.key === "Escape") closePopover(); };

function placePopover(pop, anchor) {
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = `${Math.min(Math.max(8, r.right - w), innerWidth - w - 8)}px`;
  let top = r.bottom + 6;
  if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
  pop.style.top = `${top}px`;
  pop.style.transformOrigin = `${r.right - 24}px ${r.top}px`;
}

function openProfileColor(anchor, profile) {
  closePopover();
  const pop = el("div", { class: "pop", style: "width:236px;padding:12px" });
  pop.innerHTML = `
    <div style="font-size:11.5px;color:var(--tx4);font-weight:600;margin:2px 2px 10px;letter-spacing:.04em">配置颜色</div>
    <div class="band" id="profileBand"><i></i><span class="thumb" id="profileThumb"></span></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
      <button class="btn ghost" id="profileColorCancel">取消</button>
      <button class="btn primary" id="profileColorOk">应用</button>
    </div>`;
  placePopover(pop, anchor);
  popover = pop;

  let hue = Number.isFinite(Number(profile.hue)) ? Number(profile.hue) : 212;
  const band = pop.querySelector("#profileBand");
  const thumb = pop.querySelector("#profileThumb");
  const paint = () => { thumb.style.left = `${(hue / 360) * 100}%`; thumb.style.background = hueOf(hue); };
  paint();
  const pick = (e) => {
    const r = band.getBoundingClientRect();
    hue = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 359);
    paint();
  };
  let dragging = false;
  band.addEventListener("pointerdown", (e) => { dragging = true; band.setPointerCapture(e.pointerId); pick(e); });
  band.addEventListener("pointermove", (e) => { if (dragging) pick(e); });
  band.addEventListener("pointerup", () => { dragging = false; });
  pop.querySelector("#profileColorCancel").addEventListener("click", closePopover);
  pop.querySelector("#profileColorOk").addEventListener("click", async () => {
    closePopover();
    await updateSessionHue(profile.id, hue);
    await loadAll(); renderAll();
  });

  setTimeout(() => {
    document.addEventListener("mousedown", onDocDown, true);
    document.addEventListener("keydown", onKey, true);
  }, 0);
}

/* ---------------- 配置动作 ---------------- */
async function newProfile() {
  const name = prompt("新配置名称", `配置 ${state.profiles.length + 1}`);
  if (name === null) return;
  const profile = {
    id: `session_${crypto.randomUUID()}`,
    name: (name || "").trim().slice(0, 100) || `配置 ${state.profiles.length + 1}`,
    hue: [212, 158, 24, 278, 196, 340, 45, 0][state.profiles.length % 8]
  };
  await setProfiles([...state.profiles, profile]);
  state.selectedId = profile.id;
  await loadAll(); show("detail"); renderAll();
  setStatus(`已创建「${profile.name}」`);
}

async function renameProfile(profile) {
  const name = prompt("配置名称", profile.name);
  if (name === null) return;
  await setProfiles(state.profiles.map((p) => (p.id === profile.id ? { ...p, name: (name || p.name).slice(0, 100) } : p)));
  await loadAll(); renderAll();
}

async function removeProfile(profile) {
  if (!confirm(`删除配置「${profile.name}」？它的 cookie 与收藏会一起删除。`)) return;
  await chrome.runtime.sendMessage({ action: "deleteSession", payload: { sessionId: profile.id } });
  await loadAll(); show("profiles"); renderAll();
  setStatus(`已删除「${profile.name}」`);
}

/* ---------------- 渲染入口 ---------------- */
function renderAll() {
  renderProfiles();
  renderFavorites();
  if (state.page === "detail") renderDetail();
  renderActions();
}

/* ---------------- 设置 ---------------- */
let settingsReady = false;
function applyTheme(value) {
  if (value === "dark" || value === "light") document.documentElement.dataset.theme = value;
  else delete document.documentElement.dataset.theme;
  for (const t of document.querySelectorAll(".theme")) t.classList.toggle("on", t.dataset.themeVal === value);
}

async function initSettings() {
  const settings = await getExtSettings();
  applyTheme(settings.theme || "system");
  if (settingsReady) return;
  settingsReady = true;

  for (const t of document.querySelectorAll(".theme")) {
    t.addEventListener("click", async () => {
      const v = t.dataset.themeVal || "system";
      applyTheme(v);
      await mutateExtSettingsField("theme", v);
    });
  }

  const setSwitch = (node, on) => { node.classList.toggle("on", on); node.setAttribute("aria-checked", String(on)); };
  const auto = $("autoInheritToggle");
  setSwitch(auto, settings.autoInheritProfileForLinkedTabs !== false);
  auto.addEventListener("click", async () => {
    const next = !auto.classList.contains("on");
    setSwitch(auto, next);
    await mutateExtSettingsField("autoInheritProfileForLinkedTabs", next);
  });

  const group = $("groupTabsToggle");
  const granted = settings.groupTabsByProfile === true ? await reconcileTabGroupsSetting() : false;
  setSwitch(group, settings.groupTabsByProfile === true && granted);
  group.addEventListener("click", async () => {
    $("groupTabsDeniedNotice").classList.add("hidden");
    if (group.classList.contains("on")) {
      setSwitch(group, false);
      await mutateExtSettingsField("groupTabsByProfile", false);
      return;
    }
    const ok = await chrome.permissions.request({ permissions: ["tabGroups"] });
    if (!ok) { $("groupTabsDeniedNotice").classList.remove("hidden"); return; }
    setSwitch(group, true);
    await mutateExtSettingsField("groupTabsByProfile", true);
  });

  const select = $("languageSelect");
  const sys = el("option", { value: "system", text: "系统（跟随浏览器）" });
  select.appendChild(sys);
  for (const locale of SUPPORTED_LOCALES) select.appendChild(el("option", { value: locale, text: `${getLocaleDisplayName(locale)} (${locale})` }));
  select.value = settings.language || "system";
  select.addEventListener("change", async () => {
    await mutateExtSettingsField("language", select.value === "system" ? undefined : select.value);
    setStatus("界面语言已保存");
  });

  const renderShortcuts = async () => {
    const commands = await chrome.commands.getAll();
    for (const node of document.querySelectorAll("[data-command]")) {
      const cmd = commands.find((c) => c.name === node.dataset.command);
      node.textContent = cmd?.shortcut || "未设置";
    }
  };
  for (const b of document.querySelectorAll("[data-shortcut-open]")) {
    b.addEventListener("click", () => chrome.tabs.create({ url: SHORTCUTS_PAGE }));
  }
  window.addEventListener("focus", () => void renderShortcuts());
  await renderShortcuts();

  $("backupExportBtn").addEventListener("click", exportAll);
  $("backupImportBtn").addEventListener("click", () => $("backupFileInput").click());
  $("backupFileInput").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    await runAction(async () => {
      const s = await importBackupFile(f);
      await loadAll(); renderAll();
      return `导入完成：${s.profilesAdded} 个新配置、${s.favoritesAdded} 个收藏`;
    });
    e.target.value = "";
  });

  $("importProfilesFile").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    await runAction(async () => {
      const s = await importProfilesFile(f);
      await loadAll(); renderAll();
      return `导入完成：${s.profilesAdded} 个新配置、${s.profilesUpdated} 个更新`;
    });
    e.target.value = "";
  });
  $("importFavFile").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    await runAction(async () => {
      const s = await importFavoritesFile(f);
      await loadAll(); renderAll();
      return `导入完成：新增 ${s.favoritesAdded} 个，跳过 ${s.favoritesSkipped} 个`;
    });
    e.target.value = "";
  });
  $("importProfileFile").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    await runAction(async () => {
      const s = await importProfileFile(f, { targetId: state.page === "detail" ? state.selectedId : null });
      await loadAll(); renderAll();
      return `已合并「${s.profile}」：${s.cookies} 条 cookie、${s.favorites} 个收藏`;
    });
    e.target.value = "";
  });
}

/* ---------------- 事件 ---------------- */
function wire() {
  $("navProfiles").addEventListener("click", () => { show("profiles"); });
  $("navFavorites").addEventListener("click", () => { show("favorites"); });
  $("navSettings").addEventListener("click", () => { show("settings"); void initSettings(); });
  $("backBtn").addEventListener("click", () => show("profiles"));
  $("newProfileRow").addEventListener("click", newProfile);

  $("searchInput").addEventListener("input", (e) => {
    state.query = e.target.value;
    if (state.page === "favorites") renderFavorites();
    else { show("profiles"); renderProfiles(); }
  });


  // 配置编辑弹层
  $("pCancel").addEventListener("click", closeProfileSheet);
  $("pSave").addEventListener("click", async () => {
    const profile = editingProfile;
    if (!profile) return;
    const name = $("pEditName").value.trim().slice(0, 100) || profile.name;
    const hue = hexToHue($("pHex").value.trim());
    closeProfileSheet();
    await setProfiles(state.profiles.map((p) => (p.id === profile.id ? { ...p, name } : p)));
    if (Number.isFinite(hue)) await updateSessionHue(profile.id, Math.round(((hue % 360) + 360) % 360));
    await loadAll(); renderAll();
    setStatus("已保存配置");
  });
  $("profileSheet").addEventListener("click", (e) => { if (e.target === $("profileSheet")) closeProfileSheet(); });

  const pBand = $("pBand");
  const pickProfile = (e) => {
    const r = pBand.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const hue = Math.round(ratio * 359);
    $("pHex").value = colorFromHue(hue);
    paintProfileBand(hue);
  };
  let pDragging = false;
  pBand.addEventListener("pointerdown", (e) => { pDragging = true; pBand.setPointerCapture(e.pointerId); pickProfile(e); });
  pBand.addEventListener("pointermove", (e) => { if (pDragging) pickProfile(e); });
  pBand.addEventListener("pointerup", () => { pDragging = false; });
  $("pHex").addEventListener("input", () => {
    const v = $("pHex").value.trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) paintProfileBand(hexToHue(v));
  });

  // 数据弹窗
  $("dataCancel").addEventListener("click", closeDataSheet);
  $("dataCopy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("dataText").value);
      setStatus("已复制到剪贴板");
    } catch {
      $("dataText").select();
      setStatus("已全选，按 ⌘C 复制", true);
    }
  });
  $("dataSave").addEventListener("click", async () => {
    const text = $("dataText").value;
    await runAction(async () => {
      const stats = dataKind === "profiles"
        ? await importProfilesText(text)
        : await importFavoritesText(text);
      closeDataSheet();
      await loadAll(); renderAll();
      if (dataKind === "profiles") {
        const bits = [`新增 ${stats.profilesAdded} 个配置`, `更新 ${stats.profilesUpdated} 个`];
        if (stats.storage) bits.push(`${stats.storage} 份网页存储待写入`);
        return `已保存：${bits.join("，")}`;
      }
      return `已保存：新增 ${stats.favoritesAdded} 个收藏，跳过 ${stats.favoritesSkipped} 个`;
    });
  });
  $("dataSheet").addEventListener("click", (e) => { if (e.target === $("dataSheet")) closeDataSheet(); });

  // 编辑收藏
  $("editCancel").addEventListener("click", closeEditSheet);
  $("editSave").addEventListener("click", async () => {
    const fav = state.editing;
    if (!fav) return;
    const raw = $("editHex").value.trim();
    const hex = /^#[0-9a-f]{6}$/i.test(raw) ? raw.toUpperCase() : favoriteColor(fav);
    const res = await updateFavorite(fav.id, {
      label: $("editLabel").value,
      url: $("editUrl").value,
      color: hex
    });
    if (res?.status === "invalid-url") { setStatus("地址必须是 http(s) 链接", true); return; }
    closeEditSheet();
    await loadAll(); renderAll();
    setStatus("已保存收藏");
  });
  $("editSheet").addEventListener("click", (e) => { if (e.target === $("editSheet")) closeEditSheet(); });

  const band = $("editBand");
  const pick = (e) => {
    const r = band.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const hex = hueToHex(ratio * 359);
    $("editHex").value = hex;
    paintBand(hex);
  };
  let dragging = false;
  band.addEventListener("pointerdown", (e) => { dragging = true; band.setPointerCapture(e.pointerId); pick(e); });
  band.addEventListener("pointermove", (e) => { if (dragging) pick(e); });
  band.addEventListener("pointerup", () => { dragging = false; });
  band.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const hue = (hexToHue($("editHex").value) + (e.key === "ArrowRight" ? 6 : -6) + 360) % 360;
    const hex = hueToHex(hue);
    $("editHex").value = hex;
    paintBand(hex);
  });
  $("editHex").addEventListener("input", () => {
    const v = $("editHex").value.trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) paintBand(v);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closePopover();
    if (!$("editSheet").classList.contains("hidden")) closeEditSheet();
    if (!$("dataSheet").classList.contains("hidden")) closeDataSheet();
    if (!$("profileSheet").classList.contains("hidden")) closeProfileSheet();
  });
}

async function boot() {
  $("brandVersion").textContent = chrome.runtime.getManifest().version;
  await loadAll();
  wire();
  await initSettings();
  renderAll();
}

boot();
