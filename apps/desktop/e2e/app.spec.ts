/**
 * 桌面端 e2e：真实 Electron + 真实 subset-font（HarfBuzz WASM）。
 * 覆盖：启动、添加文件（中文/空格路径）、子集化、结果面板、页面切换、截图矩阵。
 */
import { expect, test } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { launchApp, makeTestFonts } from "./helpers";

test.describe("字域引擎桌面端", () => {
  test("启动后显示空状态与标题栏", async () => {
    const { app, page } = await launchApp();
    try {
      await expect(page.locator(".titlebar-title")).toContainText("字域引擎");
      await expect(page.locator(".compress-drop-title")).toContainText("拖入字体");
      await expect(page.locator(".action-bar .btn-primary")).toBeDisabled();
    } finally {
      await app.close();
    }
  });

  test("添加目录（中文/空格路径）→ 字体处理 → 结果面板", async () => {
    const fontRoot = makeTestFonts();
    const { app, page } = await launchApp();
    try {
      // 通过 e2e 钩子确定性添加（绕过系统文件对话框）
      await page.evaluate(async root => {
        await window.__e2e!.addPaths([root]);
      }, fontRoot);

      await expect(page.locator(".file-row").first()).toBeVisible({ timeout: 15_000 });
      const rowCount = await page.locator(".file-row").count();
      expect(rowCount).toBeGreaterThanOrEqual(2);

      // 输入字符集
      await page.locator(".compress-chars-input").fill("你好世界，字域引擎 GlyphCore 0123456789");

      // 开始字体处理
      await page.locator(".action-bar .btn-primary").click();

      // 等待结果面板（真实 subset-font WASM 处理）
      await expect(page.locator(".result-panel")).toBeVisible({ timeout: 90_000 });
      await expect(page.locator(".result-panel h2")).toContainText("字体处理完成");

      // 校验输出目录存在且不覆盖源字体
      const snapshot = (await page.evaluate(() => window.__e2e!.getSnapshot())) as {
        summary: { success: number; outputDir: string };
      };
      expect(snapshot.summary.success).toBeGreaterThanOrEqual(2);
      expect(existsSync(snapshot.summary.outputDir)).toBe(true);
      expect(readdirSync(snapshot.summary.outputDir).length).toBeGreaterThan(0);
      // 源字体仍在
      expect(readdirSync(fontRoot).length).toBeGreaterThan(0);

      // 关闭结果面板
      await page.locator(".result-footer .btn-primary").click();
      await expect(page.locator(".result-panel")).toBeHidden();
    } finally {
      await app.close();
    }
  });

  test("设置页与关于页可切换", async () => {
    const { app, page } = await launchApp();
    try {
      await page.locator(".titlebar-nav button", { hasText: "设置" }).click();
      await expect(page.locator(".page h1")).toContainText("设置");
      await page.locator(".titlebar-nav button", { hasText: "关于" }).click();
      await expect(page.locator(".page h1")).toContainText("关于");
      await page.locator(".titlebar-nav button", { hasText: "历史" }).click();
      await expect(page.locator(".page h1")).toContainText("历史转换记录");
      await page.locator(".titlebar-nav button", { hasText: "字体处理" }).click();
      await expect(page.locator(".compress-drop-empty, .compress-file-list").first()).toBeVisible();
    } finally {
      await app.close();
    }
  });
});

test.describe("截图矩阵（3 尺寸 × 亮/暗）", () => {
  const sizes = [
    { name: "min", width: 880, height: 620 },
    { name: "default", width: 1120, height: 760 },
    { name: "large", width: 1600, height: 1000 }
  ];
  const themes = ["light", "dark"] as const;

  for (const theme of themes) {
    for (const size of sizes) {
      test(`截图 ${theme}-${size.name}`, async () => {
        const { app, page } = await launchApp({ theme });
        try {
          const win = await app.browserWindow(page);
          await win.evaluate((bw, s) => {
            bw.setSize(s.width, s.height);
            bw.center();
          }, size);
          await page.waitForTimeout(400);
          await page.screenshot({
            path: join(__dirname, "screenshots", `${theme}-${size.name}.png`)
          });
        } finally {
          await app.close();
        }
      });
    }
  }
});
