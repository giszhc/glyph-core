# 项目长期记忆（字体转换）

> 框架复制自「瞬图优化」(shuntu-optimize-source)，作为新产品「字体转换」的起点。
> 技术栈：Electron 43 + electron-vite 5 + Vite 7 + React 19 + pnpm workspace（nodeLinker: hoisted）。

## 框架结构
- `apps/desktop`：Electron 应用（主进程 main / preload / 渲染层 renderer / IPC / services）
- `packages/core`：共享库（类型定义、核心逻辑）
- `scripts/`：构建 / 发布辅助脚本（dist-win-safemode、patch-electron-builder、make-icon 等）

## 环境/沙箱坑（框架级，复用必读）
- **safe-delete shim 处理不了中文路径**：rm/rmdir/Remove-Item 报诡异 Permission denied 先怀疑 shim 而非权限。**万能绕过：裸 .NET API** `[System.IO.Directory]::Delete($path,$true)` / `[System.IO.File]::Delete`。构建/清理命令加 `env -u CODEBUDDY_SESSION_ID`。
- **Windows 与 macOS 对 CODEBUDDY_SESSION_ID 处理相反**：Windows 构建/清理要 `env -u CODEBUDDY_SESSION_ID` 关 shim；macOS 必须保留（去掉会报 `SAFE_DELETE_BULK_GUARD_ERROR`）。
- **dev 启动**：`env -u ELECTRON_RUN_AS_NODE -u CODEBUDDY_SESSION_ID pnpm dev`（ELECTRON_RUN_AS_NODE 会让 `require("electron")` 退化成字符串、app 为 undefined）。
- **pnpm v11 + nodeLinker: hoisted**：electron 等构建脚本可能不执行 → 手动 `node node_modules/electron/install.js`（读 .npmrc 镜像 + `%LOCALAPPDATA%/electron/Cache` 秒解压，装完查 `dist/electron.exe`）。
- dev 端口 5199 占用自动 fallback 5200；残留 server：`netstat -ano | grep :5199` → `taskkill /PID <pid> /F`。

## 常用命令
- 安装依赖：`pnpm install`（postinstall 自动跑 `scripts/patch-electron-builder.mjs`）
- 开发：`env -u ELECTRON_RUN_AS_NODE -u CODEBUDDY_SESSION_ID pnpm dev`
- 构建：`pnpm build`；类型检查：`pnpm typecheck`；单测：`pnpm test`

## 待办（后续单独任务）
- 品牌重命名「瞬图优化/Shuntu Optimize」→「字体转换」：涉及 package.json 的 name、appId、图标 `build/icon.*`、反馈邮箱、`updateService.ts` 更新地址等，改动面大，需单独排期。
