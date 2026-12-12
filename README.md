# SessionShift

> 在同一个 Chrome 里维护多套互相隔离的登录身份。每个「配置」是一套独立的 cookie 与网页存储，切换配置时整页重载，互不串号。

**版本：v0.2.0** · Manifest V3 · 无依赖、无编译步骤

![配置管理](docs/screenshot-options.png)

![弹窗](docs/screenshot-popup.png)

## 它解决什么

同一个网站要同时登录大号和小号，又不想来回退出——Chrome 的原生方案只有「无痕窗口」或「多开用户资料」。SessionShift 用扩展层做到：

- 每个**配置** = 一套身份（cookie + localStorage + 收藏）
- 标签页**绑定**到某个配置，切换配置就是换一套 cookie 并重载页面
- 弹窗一屏完成「看收藏 / 切配置」

## 功能

**弹窗**
- 收藏 / 配置两个标签页，图标栅格
- 点收藏直接在对应配置里打开
- 当前配置用自身颜色发光
- 收藏图标显示收藏色描边，右下角色点展开为配置名

**配置页**
- 列表 → 点行进详情（域名存储、该配置的收藏）
- 每行可编辑（名称 / 颜色 / ID）与删除
- 「数据」按钮：文本形式导出/导入配置 + cookie + localStorage，可复制出去改完再粘回来

**收藏页**
- 按配置分组；每条可编辑（名称 / 地址 / 颜色）与删除
- 颜色用色带 + HEX 输入

**设置**
- 主题（浅色 / 深色 / 跟随系统）
- 链接继承：从隔离配置点开的链接留在该配置
- 标签页分组（需 tabGroups 权限）
- 界面语言、键盘快捷键、全量备份与恢复

## 安装

不需要本地安装依赖或编译，`src/` 就是可直接加载的扩展目录：

```bash
git clone <this-repo> && cd session-shift
```

1. 打开 `chrome://extensions`
2. 右上角开启「开发者模式」
3. 「加载已解压的扩展程序」→ 选择仓库里的 **`src/`**

（`npm run build` 只是把 `src/` 拷成 `dist/`，`npm run package` 打 zip，两者都只在发布时用得到。）

## 目录结构

```
src/
├── manifest.json
├── background/        # Service Worker：cookie 拦截、DNR 规则、消息处理
├── lib/               # 存储、cookie 解析、备份格式、本地化
├── popup/             # 弹窗（图标栅格）
├── options/           # 设置页（配置 / 收藏 / 设置）
├── content.js         # 隔离引导、localStorage 写入
├── page-api-proxy.js  # MAIN world 的 document.cookie / storage 代理
├── icons/
└── _locales/
scripts/
├── build.sh           # src → dist
└── package.sh         # 打 zip 到 releases/
```

## 数据与隐私

- 所有数据只存在 `chrome.storage.local` 与站点自身的存储里，**不联网、不上传**
- 导出的 JSON 含**明文 cookie**，等同登录凭据，请自行保管
- 需要 `scripting` 权限来读取/写入页面的 localStorage；`<all_urls>` 用于按标签页改写 cookie 头

## 发布

版本号写在 `src/manifest.json`：`version`（纯数字，Chrome 要求）+ `version_name`（展示名）。当前是 `0.2.0`。

**方式一：推送到 main（推荐）**

```bash
git push origin main
```

`.github/workflows/release.yml` 会在每次 push 到 `main`/`master` 时自动：读取 `manifest.json` 的版本 → 打包 `releases/session_shift_v*.zip` → 创建/更新对应 tag `v<版本>` 的 GitHub Release 并附上 zip。

**方式二：打 tag**

```bash
git tag v0.2.0 && git push origin v0.2.0
```

tag 必须是 `v<version_name>` 或 `v<version>`，否则 workflow 会直接失败，避免版本号对不上。

也可以在 Actions 页面手动触发（`workflow_dispatch`）。

> 注意：main 上每次 push 都会重发同一个版本号。发版前先改 `manifest.json` 的版本，否则只是覆盖同名 Release。

## 已知限制

- 依赖 DNR 改写请求头做隔离，站点若在 Service Worker 里直接读 cookie，隔离可能不完整
- 同一账号的站点若限制并发登录，切换后可能需要重新登录（这是站点行为）
- 导出的 localStorage 只覆盖导出时**已经打开**的站点（页面存储只能从标签页里读）
- 导入的 localStorage 会在下次打开对应站点时写入

## License

见 [LICENSE](LICENSE)。
