'use strict';
/**
 * electron-builder afterSign 钩子：macOS 免费（ad-hoc）签名。
 *
 * 背景：没有 Apple Developer 证书时无法做 Developer ID 签名 + notarize（公证）；
 * 但 Apple Silicon 内核要求二进制"至少被签名"，完全不签名的会拒绝启动。
 *
 * 方案：electron-builder.yml 里配 mac.identity: null 跳过 electron-builder 自身签名流程，
 * 本钩子在打成 dmg 之前对整个 .app 做 ad-hoc 签名（codesign -s -），免费、无需证书。
 *
 * 效果：
 *  - 构建所在 Mac 上可直接运行；
 *  - 分发到其他 Mac 会被 Gatekeeper 拦一次（右键→打开→"仍要打开"，
 *    或 系统设置→隐私与安全→"仍要打开"），属预期行为，可用。
 */
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

module.exports = async function afterSign(context) {
  if (context.electronPlatformName !== "darwin") return; // 仅 macOS 需要

  const { appOutDir } = context;
  // 扫描目录里的 .app，避免 productName（中文）转义导致文件名对不上
  const appName = fs.readdirSync(appOutDir).find((f) => f.endsWith(".app"));
  if (!appName) {
    throw new Error(`[afterSign] 未在 ${appOutDir} 找到 .app`);
  }
  const appPath = path.join(appOutDir, appName);

  console.log(`🍎 ad-hoc 签名（免费，无需开发者证书）：${appPath}`);
  // --deep：连带签名 app 内所有嵌套二进制（含 Electron 框架与 extraResources 里的 python 后端）
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", appPath], { stdio: "inherit" });
  console.log("✅ ad-hoc 签名完成");
};
