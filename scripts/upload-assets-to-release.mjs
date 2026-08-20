#!/usr/bin/env node
/**
 * 将打包产物（DMG/EXE）追加到指定 tag 的 GitHub Release。
 * 用途：当某个版本（如 v1.0.0）已存在 Release、但需要补齐其它平台安装包，
 *       或需要替换已存在的 exe/dmg 资产（删除旧资产后重新上传）时使用。
 * 用法：node scripts/upload-assets-to-release.mjs --tag v1.0.0
 *   脚本会从 <repo>/apps/desktop/release 自动扫描 *.dmg（排除 .blockmap）与
 *   glyphcore-desktop-setup-*.exe 作为待上传文件；exe 上传时的资产名去掉 "setup-"，
 *   例如 glyphcore-desktop-setup-1.0.0.exe → glyphcore-desktop-1.0.0.exe。
 *
 * 凭据：scripts/.github-token（gitignored）或环境变量 GITHUB_TOKEN。
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OWNER = "giszhc";
const REPO = "glyph-core";
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const UPLOAD = `https://uploads.github.com/repos/${OWNER}/${REPO}`;
const DL = `https://github.com/${OWNER}/${REPO}/releases/download`;
const ROOT = path.resolve(__dirname, "..");

const token =
  process.env.GITHUB_TOKEN ||
  (fs.existsSync(path.join(ROOT, "scripts", ".github-token"))
    ? fs.readFileSync(path.join(ROOT, "scripts", ".github-token"), "utf8").trim()
    : "");

function sha256(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}
/** 资产名：本地 setup 产物去掉 "setup-"（glyphcore-desktop-setup-1.0.0.exe → glyphcore-desktop-1.0.0.exe） */
function assetNameOf(file) {
  return path.basename(file).replace("setup-", "");
}
function auth(extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...extra,
  };
}
async function jfetch(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: auth(opts.headers || {}),
    headersTimeout: 900000,
    bodyTimeout: 900000,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok,  data };
}

/**
 * 用 curl 流式上传资产（POST multipart-free: --data-binary @file）。
 * 原因：Node undici fetch 上传 ~100MB 大文件会触发 UND_ERR_HEADERS_TIMEOUT
 * （昨天发布 Windows exe 时实测失败），curl 流式上传是验证过的可靠方案。
 */
function curlUpload(url, filePath) {
  const out = execFileSync(
    "curl",
    [
      "-sS", "-w", "\n%{http_code}",
      "-X", "POST",
      "-H", `Authorization: Bearer ${token}`,
      "-H", "Accept: application/vnd.github+json",
      "-H", "X-GitHub-Api-Version: 2022-11-28",
      "-H", "Content-Type: application/octet-stream",
      "--data-binary", `@${filePath}`,
      "--connect-timeout", "60",
      "--max-time", "3600",
      url
    ],
    { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 }
  );
  const lines = out.trim().split("\n");
  const status = Number(lines.pop());
  const body = lines.join("\n");
  let data = null;
  try { data = body ? JSON.parse(body) : null; } catch { data = body; }
  return { status, ok: status >= 200 && status < 300, data };
}

async function main() {
  const args = process.argv.slice(2);
  const tagIdx = args.indexOf("--tag");
  const tag = (tagIdx >= 0 && args[tagIdx + 1]) ? args[tagIdx + 1] : "v1.0.0";

  const isArtifact = (f) =>
    (f.endsWith(".dmg") && !f.endsWith(".blockmap")) || /^glyphcore-desktop-setup-.*\.exe$/.test(f);
  let files = args.filter(isArtifact);
  if (files.length === 0) {
    const relDir = path.join(ROOT, "apps", "desktop", "release");
    if (fs.existsSync(relDir)) {
      files = fs.readdirSync(relDir).filter(isArtifact).map((f) => path.join(relDir, f));
    }
  }
  if (!files.length) {
    console.error("未找到待上传的安装包文件（DMG 或 glyphcore-desktop-setup-*.exe）");
    process.exit(1);
  }

  const rel = await jfetch(`${API}/releases/tags/${tag}`);
  if (!rel.ok) {
    console.error(`获取 release ${tag} 失败:`, rel.status, JSON.stringify(rel.data));
    process.exit(1);
  }
  const releaseId = rel.data.id;
  const assets = rel.data.assets || [];
  const existing = new Set(assets.map((a) => a.name));
  console.log(`Release ${tag} ID=${releaseId}`);
  console.log("已有资产:", assets.map((a) => a.name).join(", ") || "(无)");

  for (const file of files) {
    const name = assetNameOf(file);
    if (existing.has(name)) {
      const a = assets.find((x) => x.name === name);
      if (a) {
        console.log(`资产 ${name} 已存在，先删除…`);
        const del = await jfetch(`${API}/releases/assets/${a.id}`, { method: "DELETE" });
        if (!del.ok) { console.error("删除失败:", del.status); process.exit(1); }
      }
    }
    const size = fs.statSync(file).size;
    console.log(`上传 ${name} (${(size / 1024 / 1024).toFixed(1)} MB)…`);
    const up = curlUpload(
      `${UPLOAD}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
      file
    );
    if (!up.ok) {
      console.error(`上传 ${name} 失败:`, up.status, JSON.stringify(up.data));
      process.exit(1);
    }
    console.log("  ✓", up.data.browser_download_url);
  }

  // 刷新 Release 说明：已存在的资产就地替换其大小/SHA256 块，新资产追加小节
  let body = rel.data.body || "";
  let changed = false;
  for (const f of files) {
    const name = assetNameOf(f);
    let label = "macOS";
    if (name.includes("arm64")) label = "macOS(Apple芯片)";
    else if (name.includes("x64")) label = "macOS(Intel)";
    if (name.endsWith(".exe")) label = "Windows";
    const size = (fs.statSync(f).size / 1024 / 1024).toFixed(1);
    const hash = sha256(f);
    const url = `${DL}/${tag}/${name}`;
    const block = `- **${label}**：[${name}](${url})\n  - 大小：${size} MB\n  - SHA256：\`${hash}\``;
    if (body.includes(name)) {
      // 替换该资产对应的旧块（bullet 行 + 后续缩进行）
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`- \\*\\*[^*]+\\*\\*：[\\[<]?${esc}[^\\n]*(?:\\n(?:  - |  > )[^\\n]*)*`);
      if (re.test(body)) {
        body = body.replace(re, block);
        changed = true;
      }
    } else {
      const header = label === "Windows" ? "### Windows 安装包（SHA256）" : "### macOS 安装包（SHA256）";
      body = body.replace(/\s*$/, "") + `\n\n${header}\n${block}\n`;
      changed = true;
    }
  }
  if (changed) {
    const upd = await jfetch(`${API}/releases/${releaseId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    });
    if (!upd.ok) { console.error("更新说明失败:", upd.status, JSON.stringify(upd.data)); process.exit(1); }
    console.log("✓ Release 说明已刷新下载信息（大小/SHA256）");
  } else {
    console.log("Release 说明无需更新");
  }

  console.log("全部完成 ✅");
}

main().catch((e) => { console.error(e); process.exit(1); });
