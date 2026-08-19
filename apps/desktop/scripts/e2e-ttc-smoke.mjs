#!/usr/bin/env node
/**
 * TTC 端到端冒烟测试（Playwright 驱动真实 Electron 应用）：
 *  1) 把 cambria.ttc 拷到临时目录 → __e2e.addPaths 触发扫描
 *  2) 断言扫描结果被展开为 2 个 face 条目
 *  3) __e2e.start 启动子集化 → 轮询至任务结束
 *  4) 断言 2 个 face 全部成功、产物落盘
 *
 * 用法（先 pnpm build 生成 out/）：
 *   env -u CODEBUDDY_SESSION_ID -u ELECTRON_RUN_AS_NODE node apps/desktop/scripts/e2e-ttc-smoke.mjs
 */
import { _electron as electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";

const APP_ROOT = path.resolve(import.meta.dirname ?? __dirname, "..");
const SOURCE_TTC = "C:/Windows/Fonts/cambria.ttc";

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  if (!fs.existsSync(SOURCE_TTC)) {
    console.error("未找到测试 TTC：" + SOURCE_TTC);
    process.exit(1);
  }
  // 拷贝到临时目录，避免向 C:/Windows/Fonts 写入需管理员权限
  const workDir = mkdtempSync(path.join(tmpdir(), "glyph-e2e-"));
  const ttcPath = path.join(workDir, "cambria.ttc");
  copyFileSync(SOURCE_TTC, ttcPath);
  console.log("[e2e] 测试 TTC：", ttcPath);

  const userDataDir = mkdtempSync(path.join(tmpdir(), "glyph-e2e-userdata-"));
  const app = await electron.launch({
    args: [
      path.join(APP_ROOT, "out", "main", "index.js"),
      `--user-data-dir=${userDataDir}`,
      "--no-tray",
      "--force-theme=light"
    ],
    cwd: APP_ROOT
  });

  try {
    const page = await app.firstWindow();
    await page.waitForSelector(".app-shell .titlebar", { timeout: 30_000 });
    await page.waitForTimeout(1000);

    // 1) 添加 TTC（触发扫描 + face 展开）
    await page.evaluate(p => window.__e2e.addPaths([p]), ttcPath);
    await page.waitForTimeout(2500);
    let snap = await page.evaluate(() => window.__e2e.getSnapshot());
    console.log("[e2e] 扫描后 entryCount =", snap.entryCount);
    if (snap.entryCount !== 2) {
      console.error("[e2e] ✗ 期望 cambria.ttc 展开为 2 个 face，实际", snap.entryCount);
      console.error("[e2e] items =", JSON.stringify(snap.items, null, 2));
      process.exit(1);
    }
    console.log("[e2e] ✓ TTC 已展开为 2 个 face 条目");

    // 2) 启动任务
    await page.evaluate(() => window.__e2e.start());
    console.log("[e2e] 任务已启动，等待完成…");

    // 3) 轮询至任务结束
    for (let i = 0; i < 240; i++) {
      await sleep(500);
      snap = await page.evaluate(() => window.__e2e.getSnapshot());
      if (!snap.running && snap.summary) break;
    }
    console.log("[e2e] summary =", JSON.stringify(snap.summary, null, 2));
    console.log("[e2e] items =", JSON.stringify(snap.items, null, 2));

    if (!snap.summary || snap.summary.success !== 2 || snap.summary.failed > 0) {
      console.error("[e2e] ✗ 任务未全部成功");
      process.exit(1);
    }

    // 4) 校验产物落盘
    const outDir = snap.summary.outputDir;
    const files = fs.existsSync(outDir)
      ? fs.readdirSync(outDir).filter(f => /\.(woff2|woff|ttf)$/i.test(f)).sort()
      : [];
    console.log("[e2e] 输出目录：", outDir, "→", files.join(", "));
    if (files.length !== 2) {
      console.error("[e2e] ✗ 期望 2 个产物文件，实际", files.length);
      process.exit(1);
    }
    for (const f of files) {
      const st = fs.statSync(path.join(outDir, f));
      console.log(`[e2e]    ${f}  ${st.size} 字节`);
      if (st.size === 0) {
        console.error("[e2e] ✗ 产物为空文件");
        process.exit(1);
      }
    }
    console.log("[e2e] ✅ TTC 端到端 PASS");
  } finally {
    await app.close();
  }
}

main().catch(err => {
  console.error("[e2e] 失败：", err);
  process.exit(1);
});
