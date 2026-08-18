#!/usr/bin/env node
/**
 * 官网截图生成脚本（需在真实交互桌面环境运行）：
 * 启动字域引擎应用，截图主界面（含标题栏/空状态/参数面板），输出到 glyph-core-web/screenshot.png。
 *
 * 用法（先 pnpm build 生成 out/）：
 *   node scripts/screenshot-app.mjs
 *   或
 *   pnpm --filter glyphcore-desktop build && node apps/desktop/scripts/screenshot-app.mjs
 *
 * 生成后：
 *   cp apps/desktop/screenshots/app-main.png F:/AI/WorkBuddy/glyph-core-web/screenshot.png
 *   cd F:/AI/WorkBuddy/glyph-core-web && git add screenshot.png && git commit -m "docs: 更新官网应用截图" && git push
 */
import { _electron as electron } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const APP_ROOT = resolve(import.meta.dirname ?? __dirname, "..");
const OUT_DIR = join(APP_ROOT, "screenshots");

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), "glyph-screenshot-"));
  const app = await electron.launch({
    args: [
      join(APP_ROOT, "out", "main", "index.js"),
      `--user-data-dir=${userDataDir}`,
      "--no-tray",
      "--force-theme=light"
    ],
    cwd: APP_ROOT
  });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector(".app-shell .titlebar", { timeout: 30_000 });
    // 等待布局稳定（虚拟列表 / 毛玻璃 / reveal 动画）
    await page.waitForTimeout(1200);
    // 主界面（默认尺寸 1120×760 由 BrowserWindow 决定）
    const win = await app.browserWindow(page);
    await win.evaluate(bw => {
      bw.setSize(1120, 760);
      bw.center();
    });
    await page.waitForTimeout(800);
    mkdirSync(OUT_DIR, { recursive: true });
    await page.screenshot({ path: join(OUT_DIR, "app-main.png") });
    console.log(`[screenshot] OK -> ${join(OUT_DIR, "app-main.png")}`);
    console.log("[screenshot] 复制到官网目录：cp " + join(OUT_DIR, "app-main.png") + " F:/AI/WorkBuddy/glyph-core-web/screenshot.png");
  } finally {
    await app.close();
  }
}

main().catch(err => {
  console.error("[screenshot] 失败：", err.message);
  process.exit(1);
});
