#!/usr/bin/env node
// 安装包不再拷贝进官网仓库。
//
// 自 2026-08-05 起，Windows / macOS 安装包托管在 GitHub Releases（giszhc/shuntu-optimize）：
//   Windows:  https://github.com/giszhc/shuntu-optimize/releases/latest/download/glyphcore-desktop.exe
//   macOS:    https://github.com/giszhc/shuntu-optimize/releases/latest/download/glyphcore-desktop-arm64.dmg
//             https://github.com/giszhc/shuntu-optimize/releases/latest/download/glyphcore-desktop-x64.dmg
//
// 官网 index.html 的下载按钮使用上述 latest 直链，永远指向最新 Release，
// 因此本脚本不再执行拷贝，仅作提示，避免把大安装包重新写回官网仓库。
console.log('[release:docs] 安装包已改为托管在 GitHub Releases，不再拷贝进官网仓库。');
console.log('[release:docs] 官网 index.html 使用 latest 直链，发布新版本后无需改动官网。');
