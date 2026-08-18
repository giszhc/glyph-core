# 瞬图优化（桌面端）

跨平台图片压缩桌面应用。拖入图片或文件夹，一键批量压缩，输出永不覆盖原图。

> 简称「瞬图」。本仓库为桌面端（Electron）独立仓库，与 npm 命令行工具 `@giszhc/vips-thumbnail` 分离维护。
>
> 官网与下载：https://giszhc.github.io/shuntu-optimize/（GitHub Pages，源仓库 `shuntu-optimize`）

## 特性

- **批量压缩**：支持单张图片、多张图片或整个文件夹（可递归子目录）。
- **参数可调**：压缩质量（1–100）、最长边尺寸、输出格式（JPG / PNG）。
- **目录结构保留**：输出时可选保留原图的相对目录层级。
- **并发处理**：可配置同时处理的图片数量（1–4）。
- **安全输出**：输出文件自动命名，永不覆盖原图。
- **自动打开**：任务结束后可自动打开输出目录。
- **引擎自管理**：首次压缩时自动下载并安装压缩引擎（约 40 MB）到当前用户目录，无需管理员权限。

## 项目结构

```
shuntu-desktop/
├── apps/desktop/     # 桌面端（Electron + React 19 + TypeScript）
├── packages/core/    # 图片处理核心模块（扫描 / 压缩 / 引擎安装）
├── docs/             # 静态落地页（GitHub Pages 官网 / 安装包下载）
└── scripts/          # 构建与发布辅助脚本
```

## 快速开始

```bash
pnpm install          # 安装依赖
pnpm dev              # 开发模式（热更新）
```

## 脚本

| 命令 | 说明 |
| --- | --- |
| `pnpm install` | 安装依赖 |
| `pnpm dev` | 启动桌面端开发模式 |
| `pnpm build` | 构建桌面端 |
| `pnpm typecheck` | 类型检查（core + desktop） |
| `pnpm test` | 单元测试（core + desktop） |
| `pnpm dist:win` | 打包 Windows 安装包（NSIS，输出至 `apps/desktop/release/`） |
| `pnpm dist:mac:universal` | 打包 macOS 通用安装包（DMG，Intel + Apple 芯片，输出至 `apps/desktop/release/`） |
| `pnpm --filter vips-thumbnail-desktop dist:mac:arm64` | 打包 macOS Apple 芯片（M 系列）安装包（DMG） |
| `pnpm --filter vips-thumbnail-desktop dist:mac:x64` | 打包 macOS Intel 安装包（DMG） |
| `pnpm release:docs` | 部署官网提示（安装包托管在 Gitee，不再拷贝进 `docs/`） |

## 压缩引擎

- 首次执行压缩时，应用会自动下载并安装压缩引擎到 `%LOCALAPPDATA%\vips-thumbnail\`（Windows）。
- 在「设置 → 下载缓存」中可清除已下载的引擎安装包缓存。
- 输出文件永不覆盖原图。

## 官网与安装包发布

- 官网为独立仓库 `shuntu-optimize`（GitHub Pages 纯静态站，根目录 index.html），下载按钮使用 GitHub Releases 的 `latest` 直链，永远指向最新版。
- 在线地址：https://giszhc.github.io/shuntu-optimize/
- 安装包托管在 GitHub Releases（`shuntu-optimize` 仓库的 Release，不再使用 Gitee）；资产名带版本号（如 `shuntu-desktop-1.2.4.exe`），latest 直链文件名随版本变化，发版后需同步更新官网/本 README 链接：
  - Windows：https://github.com/giszhc/shuntu-optimize/releases/latest/download/shuntu-desktop-1.2.4.exe
  - macOS（Apple 芯片 M 系列）：https://github.com/giszhc/shuntu-optimize/releases/latest/download/shuntu-desktop-arm64-1.2.4.dmg
  - macOS（Intel）：https://github.com/giszhc/shuntu-optimize/releases/latest/download/shuntu-desktop-x64-1.2.4.dmg
- 发布流程：
  1. `pnpm dist:win`（Windows）/ `pnpm dist:mac:arm64` + `dist:mac:x64`（macOS）完成打包；
  2. `pnpm publish:application`（`scripts/publish-to-github-release.mjs`）自动：版本号递增（可 `RELEASE_VERSION` 覆盖）→ 更新 package.json 并提交 → 打 tag 推送 → 创建 GitHub Release（含详细日志：git log 区间 + SHA256）并上传安装包；需 `GITHUB_TOKEN` 或 `scripts/.github-token`（gitignored）；
  3. 官网 `index.html` 无需改动——`latest` 直链自动指向最新 Release。

## License

MIT © giszhc
