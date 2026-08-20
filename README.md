# 字域引擎 GlyphCore（桌面端）

跨平台字体子集化桌面应用。拖入字体文件或文件夹，输入需要保留的字符集文本，一键生成仅含所需字符的精简字体（TTF / WOFF / WOFF2），输出永不覆盖源字体。

> 简称「字域引擎」。代码标识 **GlyphCore**。基于 HarfBuzz WASM（subset-font，纯 JS 零外部二进制），dev 与安装版行为完全一致。
>
> 官网与下载：https://giszhc.github.io/glyph-core

## 特性

- **批量子集化**：支持单个字体、多个字体或整个文件夹（可递归子目录）。
- **字符集可控**：粘贴任意文本或导入 .txt，仅保留字符集中出现的字形。
- **多格式输入**：TTF / OTF / WOFF / WOFF2 / TTC（含字体集合自动展开为单字体）；输出 TTF（sfnt）/ WOFF / WOFF2，默认 WOFF2（体积最小）。
- **TTC 集合展开**：.ttc 一拖即自动列出内含每个 face，逐个进入队列、独立处理（Python + fontTools 后端）。
- **目录结构保留**：输出时可选保留源字体的相对目录层级。
- **并发处理**：可配置同时处理的字体数量（1–4）。
- **安全输出**：输出到独立目录（默认源目录旁 subset），自动去重命名，永不覆盖源字体。
- **自动打开**：任务结束后可自动打开输出目录。
- **双引擎后端**：单字体走 HarfBuzz 编译的 WASM（纯 JS）；TTC 集合走 Python + fontTools（PyInstaller 单文件打包，用户端无需装 Python）。

## 项目结构

```
glyphcore-desktop/
├── apps/desktop/     # 桌面端（Electron 43 + React 19 + TypeScript）
├── packages/core/    # 字体子集化核心模块（扫描 / 队列 / 输出规划 / subset-font 封装）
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
| `pnpm --filter glyphcore-desktop dist:mac:arm64` | 打包 macOS Apple 芯片（M 系列）安装包（DMG） |
| `pnpm --filter glyphcore-desktop dist:mac:x64` | 打包 macOS Intel 安装包（DMG） |
| `pnpm release:docs` | 部署官网提示（安装包托管在 GitHub Releases，不再拷贝进 `docs/`） |

## 打包要点（wasm / asar）

- `subset-font` 族（harfbuzzjs 含 `hb-subset.wasm`）在 `electron.vite.config.ts` 的 main 中设为 external，运行时从 node_modules 解析；
- `electron-builder.yml` 对 `subset-font / harfbuzzjs / wawoff2` 做了 `asarUnpack`，确保 wasm 以真实文件存在；
- 输入格式：TTF / OTF / WOFF / WOFF2 / TTC（集合自动展开为单字体逐个处理）；输出格式：TTF / WOFF / WOFF2。

## 官网与安装包发布

- 官网为独立仓库（GitHub Pages 纯静态站，根目录 index.html），下载按钮使用 GitHub Releases 的 `latest` 直链，永远指向最新版。
- 在线地址：https://giszhc.github.io/glyph-core
- 安装包托管在 GitHub Releases；资产名带版本号（如 `glyphcore-desktop-1.0.2.exe`），发版后需同步更新官网/本 README 链接：
  - Windows：https://github.com/giszhc/glyph-core/releases/latest/download/glyphcore-desktop-1.0.2.exe
  - macOS（Apple 芯片 M 系列，当前 v1.0.2）：https://github.com/giszhc/glyph-core/releases/download/v1.0.2/glyphcore-desktop-1.0.2-arm64.dmg
  - macOS（Intel，当前 v1.0.2）：https://github.com/giszhc/glyph-core/releases/download/v1.0.2/glyphcore-desktop-1.0.2-x64.dmg
- 发布流程：
  1. `pnpm dist:win`（Windows）/ `pnpm dist:mac:arm64` + `dist:mac:x64`（macOS）完成打包；
  2. `pnpm publish:application`（`scripts/publish-to-github-release.mjs`）自动：版本号递增（可 `RELEASE_VERSION` 覆盖）→ 更新 package.json 并提交 → 打 tag 推送 → 创建 GitHub Release（含详细日志：git log 区间 + SHA256）并上传安装包；需 `GITHUB_TOKEN` 或 `scripts/.github-token`（gitignored）；
  3. 官网 `index.html` 无需改动——`latest` 直链自动指向最新 Release。

## License

MIT © giszhc
