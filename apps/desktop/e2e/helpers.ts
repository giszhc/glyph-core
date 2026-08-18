/**
 * e2e 公共工具：启动 Electron 应用、准备测试字体。
 */
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtempSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const APP_ROOT = resolve(__dirname, "..");

export interface LaunchOptions {
  theme?: "light" | "dark";
  extraArgs?: string[];
}

export async function launchApp(
  options: LaunchOptions = {}
): Promise<{ app: ElectronApplication; page: Page; userDataDir: string }> {
  const userDataDir = mkdtempSync(join(tmpdir(), "glyphcore-e2e-"));
  const args = [
    join(APP_ROOT, "out", "main", "index.js"),
    `--user-data-dir=${userDataDir}`,
    // 测试环境禁用托盘拦截，保证窗口关闭即退出
    "--no-tray"
  ];
  if (options.theme) args.push(`--force-theme=${options.theme}`);
  if (options.extraArgs) args.push(...options.extraArgs);

  const app = await electron.launch({ args, cwd: APP_ROOT });
  const page = await app.firstWindow();
  await page.waitForSelector(".app-shell .titlebar", { timeout: 30_000 });
  return { app, page, userDataDir };
}

/** 系统字体候选（优先单文件 ttf；ttc 集合不支持子集化） */
const SYSTEM_FONTS = [
  "C:\\Windows\\Fonts\\simhei.ttf",
  "C:\\Windows\\Fonts\\arial.ttf",
  "C:\\Windows\\Fonts\\segoeui.ttf",
  "C:\\Windows\\Fonts\\arialbd.ttf"
];

/**
 * 生成测试字体目录（含中文/空格路径、子目录）。
 * 从系统字体目录复制 ttf 文件（本机必有 arial.ttf）。
 */
export function makeTestFonts(): string {
  const root = mkdtempSync(join(tmpdir(), "glyph-e2e-字体 集-"));
  const sub = join(root, "子目录 A");
  const { mkdirSync } = require("node:fs") as typeof import("node:fs");
  mkdirSync(sub, { recursive: true });

  const fonts = SYSTEM_FONTS.filter(f => existsSync(f));
  if (fonts.length === 0) {
    throw new Error("未找到可用的系统字体（ttf）");
  }
  // 至少 2 个文件：一个在根目录、一个在子目录
  copyFileSync(fonts[0], join(root, "测试 字体 A.ttf"));
  if (fonts.length > 1) {
    copyFileSync(fonts[1], join(sub, "字体 B.ttf"));
  } else {
    copyFileSync(fonts[0], join(sub, "字体 B.ttf"));
  }
  return root;
}
