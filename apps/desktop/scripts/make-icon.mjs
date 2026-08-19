/**
 * 以 build/icon.svg 为唯一源文件，生成打包使用的 PNG、多尺寸 ICO 与 macOS ICNS。
 * 用法：node scripts/make-icon.mjs
 *
 * SVG → PNG 渲染使用 @resvg/resvg-js（纯 Node 原生绑定，无浏览器依赖）。
 * 历史：曾用无头 Edge/Chrome --screenshot 渲染，但在部分非交互 shell 下
 * 退出码为 0 却不产出 PNG（本机 agent 环境复现），故改用 resvg 根治。
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const currentDir = dirname(fileURLToPath(import.meta.url));
const outDir = join(currentDir, "..", "build");
const svgPath = join(outDir, "icon.svg");
const pngPath = join(outDir, "icon.png");
const icoPath = join(outDir, "icon.ico");
const icnsPath = join(outDir, "icon.icns");

mkdirSync(outDir, { recursive: true });

if (!existsSync(svgPath)) {
  throw new Error(`未找到 SVG 图标源文件：${svgPath}`);
}

/** 用 resvg-js 把 SVG 渲染成指定尺寸 PNG（Node 原生，无浏览器依赖） */
function renderPng(size, targetPath) {
  const svg = readFileSync(svgPath, "utf8");
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    background: "rgba(0,0,0,0)"
  });
  const png = resvg.render();
  const data = png.asPng();
  if (!data || data.length === 0) {
    throw new Error(`SVG 渲染失败（${size}px）：未产出 PNG 数据`);
  }
  writeFileSync(targetPath, data);
}

/**
 * 生成渲染进程标题栏 logo（64px）：macOS 用系统 sips 从 1024px 主图缩放（可靠、零依赖）；
 * 其他平台无 sips，跳过（保留仓库中已有的有效 app-icon.png）。
 */
function makeRendererAppIcon() {
  const dstPath = join(currentDir, "..", "src", "renderer", "src", "assets", "app-icon.png");
  if (process.platform === "darwin") {
    const result = spawnSync("sips", ["-z", "64", "64", pngPath, "--out", dstPath], {
      stdio: "ignore"
    });
    if (result.status !== 0) {
      throw new Error(`sips 生成 app-icon.png 失败，退出码：${result.status ?? "未知"}`);
    }
  } else {
    console.log(`非 macOS 平台：跳过 app-icon.png 生成（${dstPath} 保持现有文件不变）`);
  }
}

/**
 * 生成 macOS 菜单栏（status bar / Tray）图标：标准 22pt 高。
 * tray-icon@2x.png = 44px（@2x），tray-icon.png = 22px（@1x）。
 * 若尺寸过大，Electron 在 macOS 菜单栏会按原始像素比例放大显示（图标超级大），
 * 因此这里直接产出正确尺寸的资源，从源头杜绝该问题。
 */
function makeTrayIcons() {
  renderPng(22, join(outDir, "tray-icon.png"));
  renderPng(44, join(outDir, "tray-icon@2x.png"));
  console.log(`已生成菜单栏 Tray 图标：tray-icon.png (22px)、tray-icon@2x.png (44px)`);
}

/**
 * 生成 ICNS：容器格式为 "icns" + 总长度 + 若干 (OSType + 长度 + PNG 数据) 条目。
 * 现代 macOS 支持 PNG 载荷的条目类型。
 * 注意：此手工拼接方案在 Launchpad/Dock 上渲染不完整（只显示局部），
 * 仅作历史参考，当前代码已不再调用（非 macOS 平台直接跳过 ICNS 生成）。
 */
function buildIcns(entries) {
  const chunks = entries.map(({ type, data }) => {
    const header = Buffer.alloc(8);
    header.write(type, 0, "ascii");
    header.writeUInt32BE(8 + data.length, 4);
    return Buffer.concat([header, data]);
  });
  const body = Buffer.concat(chunks);
  const fileHeader = Buffer.alloc(8);
  fileHeader.write("icns", 0, "ascii");
  fileHeader.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([fileHeader, body]);
}

/**
 * macOS 专用：用系统 sips + iconutil 从 1024px 主图生成标准 ICNS。
 * 这是 Apple 官方工具链，保证 Launchpad / Dock / Finder 全部正确显示。
 */
function buildIcnsWithIconutil(sourcePng, targetIcns) {
  const iconsetDir = join(outDir, "icon.iconset");
  rmSync(iconsetDir, { recursive: true, force: true });
  mkdirSync(iconsetDir, { recursive: true });

  const variants = [
    { name: "icon_16x16.png", size: 16 },
    { name: "icon_16x16@2x.png", size: 32 },
    { name: "icon_32x32.png", size: 32 },
    { name: "icon_32x32@2x.png", size: 64 },
    { name: "icon_128x128.png", size: 128 },
    { name: "icon_128x128@2x.png", size: 256 },
    { name: "icon_256x256.png", size: 256 },
    { name: "icon_256x256@2x.png", size: 512 },
    { name: "icon_512x512.png", size: 512 },
    { name: "icon_512x512@2x.png", size: 1024 }
  ];

  for (const { name, size } of variants) {
    const result = spawnSync(
      "sips",
      ["-z", String(size), String(size), sourcePng, "--out", join(iconsetDir, name)],
      { stdio: "ignore" }
    );
    if (result.status !== 0) {
      throw new Error(`sips 缩放失败（${size}px），退出码：${result.status ?? "未知"}`);
    }
  }

  const result = spawnSync("iconutil", ["-c", "icns", iconsetDir, "-o", targetIcns], {
    stdio: "inherit"
  });
  if (result.status !== 0) {
    throw new Error(`iconutil 生成 ICNS 失败，退出码：${result.status ?? "未知"}`);
  }
  rmSync(iconsetDir, { recursive: true, force: true });
}

// 1) 渲染各尺寸 PNG（1024 为主图标，其余用于 ICNS）
const icnsSizes = [
  { size: 128, type: "ic07" },
  { size: 256, type: "ic08" },
  { size: 512, type: "ic09" },
  { size: 1024, type: "ic10" }
];

renderPng(1024, pngPath);

const icnsEntries = [];
for (const { size, type } of icnsSizes) {
  if (size === 1024) {
    icnsEntries.push({ type, data: readFileSync(pngPath) });
    continue;
  }
  const tmpPng = join(outDir, `icon-${size}.png`);
  renderPng(size, tmpPng);
  icnsEntries.push({ type, data: readFileSync(tmpPng) });
  rmSync(tmpPng, { force: true });
}

// 2) ICO（Windows）
const { default: pngToIco } = await import("png-to-ico");
const ico = await pngToIco(pngPath);
writeFileSync(icoPath, ico);

// 2.5) 渲染进程标题栏 logo（64px，随系统图标同步）
// 注意：无头浏览器在极小窗口（如 64x64）下截图不可靠，会生成全透明 PNG，
// 因此 macOS 上用 sips 从已渲染的 1024px 主图缩放，保证内容正确。
makeRendererAppIcon();

// 3) ICNS（macOS）：仅在 macOS 上生成，使用 Apple 官方 iconutil（sips + iconutil）。
// 其他平台（Windows/Linux）没有 iconutil，且手工拼接的 ICNS 在 Launchpad/Dock 上
// 渲染不完整（启动台只显示一角、程序坞显示 Electron 默认图标），会污染仓库图标。
// 因此非 macOS 平台跳过 ICNS 生成，保留仓库中已有的有效 icon.icns。
if (process.platform === "darwin") {
  buildIcnsWithIconutil(pngPath, icnsPath);
} else {
  console.log(`非 macOS 平台：跳过 ICNS 生成（${icnsPath} 保持现有文件不变）`);
}

// 4) 菜单栏 Tray 图标（跨平台，PNG 源即可）：22pt 标准高度
makeTrayIcons();

console.log(`图标源文件：${svgPath}`);
console.log(`已生成 PNG：${pngPath}`);
console.log(`已生成 ICO：${icoPath}`);
console.log(`已生成 ICNS：${icnsPath}`);
