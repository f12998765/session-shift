// SessionShift — Popup（图标栅格）
import { getSavedSessions } from "./popup-session-storage.js";
import { getFavorites, addFavorite, deleteFavorite, findFavorite, favoriteColor } from "../lib/favorites-store.js";

const $ = (id) => document.getElementById(id);
const send = (action, payload) => chrome.runtime.sendMessage({ action, payload }).catch(() => null);
const initial = (t) => String(t || "?").trim().slice(0, 1).toUpperCase();
const hueOf = (h) => Number.isFinite(Number(h)) ? Number(h) : 212;
const iconBg = (hue) => `linear-gradient(180deg,hsl(${hueOf(hue)} 62% 56%),hsl(${hueOf(hue)} 58% 45%))`;

const state = { tab: null, url: "", supported: false, profiles: [], favorites: [], sessionId: "default", starred: false };
const profileOf = (id) => state.profiles.find((p) => p.id === id);

async function applyTheme() {
  const stored = await chrome.storage.local.get(["ext_settings"]);
  const theme = stored.ext_settings?.theme;
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
}

function renderStar() {
  const star = $("saveFavorite");
  star.textContent = state.starred ? "★" : "☆";
  star.classList.toggle("on", state.starred);
  star.disabled = !state.supported;
  star.style.opacity = state.supported ? "" : ".4";
}

function renderFavorites() {
  const grid = $("favGrid");
  grid.replaceChildren();
  $("favEmpty").hidden = state.favorites.length > 0;

  for (const fav of state.favorites) {
    const profile = profileOf(fav.sessionId);
    const hue = profile?.hue ?? 212;

    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile fav";
    tile.title = `${fav.label}\n${fav.url}`;

    const box = document.createElement("span");
    box.className = "box";
    box.style.setProperty("--fav", favoriteColor(fav));
    box.textContent = initial(fav.label);

    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = `hsl(${hueOf(hue)} 62% 52%)`;
    const label = document.createElement("span");
    label.textContent = profile ? profile.name : "已删除";
    dot.appendChild(label);
    box.appendChild(dot);

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = fav.label;

    tile.append(box, name);
    tile.addEventListener("click", async () => {
      await send("createSessionTab", { url: fav.url, sessionId: fav.sessionId });
      window.close();
    });
    grid.appendChild(tile);
  }
}

function renderProfiles() {
  const grid = $("profileGrid");
  grid.replaceChildren();
  $("profileNote").hidden = state.supported;

  for (const profile of state.profiles) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile" + (profile.id === state.sessionId ? " on" : "");
    tile.style.setProperty("--glow", `hsl(${hueOf(profile.hue)} 62% 50%)`);
    tile.title = profile.name;

    const box = document.createElement("span");
    box.className = "box";
    box.style.background = iconBg(profile.hue);
    box.textContent = initial(profile.name);

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = profile.name;

    tile.append(box, name);
    tile.addEventListener("click", async () => {
      if (!state.supported || profile.id === state.sessionId) return;
      await send("setSession", { tabId: state.tab.id, sessionId: profile.id });
      await chrome.tabs.reload(state.tab.id, { bypassCache: true });
      window.close();
    });
    grid.appendChild(tile);
  }

  const add = document.createElement("button");
  add.type = "button";
  add.className = "tile add";
  add.title = "新建配置";
  const addBox = document.createElement("span");
  addBox.className = "box";
  addBox.textContent = "＋";
  const addName = document.createElement("span");
  addName.className = "name";
  addName.textContent = "新建";
  add.append(addBox, addName);
  add.addEventListener("click", createProfile);
  grid.appendChild(add);
}

async function createProfile() {
  const name = prompt("新配置名称", `配置 ${state.profiles.length + 1}`);
  if (name === null) return;
  const profile = {
    id: `session_${crypto.randomUUID()}`,
    name: (name || "").trim().slice(0, 100) || `配置 ${state.profiles.length + 1}`,
    hue: [212, 158, 24, 278, 196, 340, 45, 0][state.profiles.length % 8]
  };
  await chrome.storage.local.set({ profiles: [...state.profiles, profile] });
  const url = state.supported ? state.url : "https://www.google.com/";
  await send("createSessionTab", { url, sessionId: profile.id });
  window.close();
}

async function toggleFavorite() {
  if (!state.supported) return;
  if (state.starred) {
    const fav = await findFavorite(state.url, state.sessionId);
    if (fav) await deleteFavorite(fav.id);
    state.starred = false;
  } else {
    await addFavorite({ label: state.tab?.title || state.url, url: state.url, sessionId: state.sessionId });
    state.starred = true;
  }
  state.favorites = await getFavorites();
  renderFavorites();
  renderStar();
}

function switchTab(tab) {
  for (const b of document.querySelectorAll(".tabs button")) {
    b.classList.toggle("on", b.dataset.tab === tab);
    b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  }
  $("tab-fav").classList.toggle("hidden", tab !== "fav");
  $("tab-profiles").classList.toggle("hidden", tab !== "profiles");
}

async function boot() {
  await applyTheme();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tab = tab || null;
  state.url = tab?.url || "";
  state.supported = /^https?:/.test(state.url);

  state.profiles = await getSavedSessions();
  state.favorites = await getFavorites();
  const session = state.supported ? await send("getSession", { tabId: state.tab?.id }) : null;
  state.sessionId = session?.sessionId || "default";
  state.starred = state.supported ? Boolean(await findFavorite(state.url, state.sessionId)) : false;

  renderStar();
  renderFavorites();
  renderProfiles();

  for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => switchTab(b.dataset.tab));
  $("saveFavorite").addEventListener("click", toggleFavorite);
  $("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") window.close(); });

  $("app").removeAttribute("aria-busy");
}

boot();
