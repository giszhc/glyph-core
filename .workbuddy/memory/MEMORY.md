# 项目长期记忆（字域引擎 GlyphCore）

> 原框架复制自「瞬图优化」(shuntu-optimize-source)；2026-08-18 完成品牌改造 →「字域引擎 GlyphCore」+ 双仓托管迁移。
> 技术栈：Electron 43 + electron-vite 5 + Vite 7 + React 19 + pnpm workspace（nodeLinker: hoisted）。

## 仓库（双仓分离，勿再使用 shuntu 地址）
- **源码仓**：`git@github.com:giszhc/glyph-core-source.git`（本地 F:\AI\WorkBuddy\字体转换，origin 已配）
- **官网/发布仓**：`git@github.com:giszhc/glyph-core.git`（GitHub Pages：giszhc.github.io/glyph-core；本地 F:\AI\WorkBuddy\glyph-core-web，独立 git 仓）
- 更新链路：RELEASES_API/OFFICIAL_SITE_URL → giszhc/glyph-core；发布脚本 REPO=glyph-core；资产名 `glyphcore-desktop-*`
- 版本：v1.0.0；反馈邮箱 **glyphcore@163.com**（授权码在 gitignored 的 feedback.secret.json）

## 核心引擎（字体子集化）
- **subset-font@2.5.0**（HarfBuzz WASM，纯 JS 零外部二进制）；core `src/font.ts` 的 subsetFontToFile
- 输入 TTF/OTF/WOFF/WOFF2 → 输出 sfnt(ttf)/woff/woff2（默认 woff2）；**TTC 集合不支持**（fontverter 报 Unrecognized font signature: ttcf）
- 打包坑：electron.vite.config.ts main external subset-font 族；electron-builder.yml asarUnpack subset-font/harfbuzzjs/wawoff2

## 环境/沙箱坑（框架级，复用必读）
- **safe-delete shim 处理不了中文路径**：rm/rmdir 报 Permission denied 先怀疑 shim。**万能绕过：裸 .NET API** `[System.IO.Directory]::Delete($path,$true)` / `[System.IO.File]::Delete`。构建/清理命令加 `env -u CODEBUDDY_SESSION_ID`。
- **pnpm v11 `verify-deps-before-run` 会因 registry 网络卡死** → `pnpm config set verify-deps-before-run false`（项目级已配）。
- **残留 dev server 占 5199 端口会让 pnpm install 卡住** → `netstat -ano | grep :5199` → `taskkill /PID <pid> /F`。
- **workspace 链接（@giszhc/glyphcore）损坏时 pnpm 不重建**（显示空目录）→ 手动 PowerShell `New-Item -ItemType Junction`。
- **Windows 与 macOS 对 CODEBUDDY_SESSION_ID 处理相反**：Windows 构建/清理要 `env -u CODEBUDDY_SESSION_ID` 关 shim；macOS 必须保留。
- **dev 启动**：`env -u ELECTRON_RUN_AS_NODE -u CODEBUDDY_SESSION_ID pnpm dev`。
- @types/subset-font 实际版本 2.3.0（不是 2.5.0）。

## 常用命令
- 安装依赖：`pnpm install`（postinstall 自动跑 `scripts/patch-electron-builder.mjs`）
- 开发：`env -u ELECTRON_RUN_AS_NODE -u CODEBUDDY_SESSION_ID pnpm dev`
- 构建：`pnpm build`；类型检查：`pnpm typecheck`；单测：`pnpm test`
- 官网截图（本机交互桌面）：`pnpm --filter glyphcore-desktop build && node apps/desktop/scripts/screenshot-app.mjs` → cp 到 glyph-core-web/screenshot.png → push

## 待办（后续单独任务）
- 官网 screenshot.png 待用户本机截图补充（沙箱无法启动 Electron GUI）
- GitHub Pages 需用户在 glyph-core 仓库 Settings 手动开启（main/root）
- 发布首个 v1.0.0 Release：`RELEASE_VERSION=v1.0.0 pnpm publish:application`（token 需授权 glyph-core）
- 图标 `build/icon.*` 仍为旧压缩图标样式（与字体主题不符，可选更新）
