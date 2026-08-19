#!/usr/bin/env node
/**
 * TTC 端到端验证：驱动真实 Electron 应用做一次 ADTNumeric.ttc 子集化。
 *
 * 目的：验证 pythonBridge 路径修复（apps/desktop/python-backend vs 旧 <root>/python-backend）。
 *
 * 用法：先 pnpm build 生成 out/，然后：
 *   node apps/desktop/scripts/e2e-ttc-verify.mjs
 */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const APP_ROOT = resolve(import.meta.dirname ?? __dirname, "..");
const TTC = "/System/Library/Fonts/ADTNumeric.ttc";
const OUT_DIR = "/tmp/glyph-ttc-verify-out";

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), "glyph-ttc-verify-"));
  const app = await electron.launch({
    args: [
      join(APP_ROOT, "out", "main", "index.js"),
      `--user-data-dir=${userDataDir}`,
      "--no-tray",
      "--force-theme=light"
    ],
    cwd: APP_ROOT,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "",
      CODEBUDDY_SESSION_ID: ""
    }
  });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector(".app-shell", { timeout: 30_000 });
    await page.waitForTimeout(800);

    // 通过钩子加文件，再走 IPC startTask（自定义参数）
    const result = await page.evaluate(
      async ({ ttc, outDir }) => {
        const w = /** @type {any} */ (window);
        await w.__e2e.addPaths([ttc]);
        // 等扫描+TTC展开完成
        await new Promise((res) => setTimeout(res, 1500));
        const snap = w.__e2e.getSnapshot();
        if (snap.entryCount === 0) throw new Error("扫描未产出条目");
        return await window.app.startTask({
          entries: snap.items,
          name: "TTC 验证",
          chars: "0123456789",
          targetFormat: "woff2",
          outputDir: outDir,
          mode: "flat",
          concurrency: 1
        });
      },
      { ttc: TTC, outDir: OUT_DIR }
    );
    console.log("[verify] 任务已启动：", result);

    // 轮询 summary（任务结束后 processService 会推 task:finished 事件，taskStore.onFinished 会写 summary）
    const final = await page.waitForFunction(
      () => {
        const w = /** @type {any} */ (window);
        const s = w.__e2e.getSnapshot();
        return !s.running && s.summary ? s.summary : null;
      },
      { timeout: 120_000 }
    );
    const summary = await final.jsonValue();
    console.log("[verify] summary =", JSON.stringify(summary, null, 2));

    if (summary.failed > 0) {
      console.error(`[verify] ✗ 有 ${summary.failed} 个任务失败，路径修复未生效`);
      process.exit(1);
    }
    console.log(`[verify] ✓ 全部 ${summary.success} 个 face 子集化成功`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error("[verify] 异常：", err);
  process.exit(1);
});