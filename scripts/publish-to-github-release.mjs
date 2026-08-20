#!/usr/bin/env node
/**
 * publish:application — 发布安装包到 GitHub Releases（giszhc/glyph-core）
 *
 * 背景（2026-08-05）：安装包托管从 Gitee 迁移到 GitHub Releases，官网下载地址改为
 *   https://github.com/giszhc/glyph-core/releases/latest/download/<资产名>
 *   （latest 直链永远指向最新 release 的资产）。
 *
 * 流程：
 *   1. 找安装包：
 *        - 优先 apps/desktop/release/（新构建产物）
 *        - 无则回退 ../application-software/字域引擎/（Gitee 旧资产，仅首次迁移用）
 *      重命名规则（资产名带版本号，如 v1.2.2）：
 *                  glyphcore-desktop-setup-*.exe → glyphcore-desktop-<版本>.exe
 *                  glyphcore-desktop-*-arm64.dmg → glyphcore-desktop-arm64-<版本>.dmg
 *                  glyphcore-desktop-*-x64.dmg   → glyphcore-desktop-x64-<版本>.dmg
 *   2. 版本号：
 *        - 默认自动递增 patch（读 apps/desktop/package.json，如 1.2.0 → 1.2.1）
 *        - 环境变量 RELEASE_VERSION=vX.Y.Z 可指定（首次迁移用 v1.2.0）
 *   3. 若版本号与 apps/desktop/package.json 不一致，更新（含根 package.json）并 git commit
 *   4. git tag vX.Y.Z && git push origin vX.Y.Z（SSH 免密，无需 token）
 *   5. 生成详细 Release Notes：自上个 tag 以来的 git log + 文件 SHA256/大小 + 构建信息
 *   6. GITHUB_TOKEN 调 GitHub API 创建 Release（幂等：同名 tag 已存在则中止）并上传资产
 *
 * 认证（创建 Release 必须）：
 *   - 环境变量 GITHUB_TOKEN，或
 *   - scripts/.github-token 文件（gitignored，不会被提交）
 *   Token 需有该仓库 Contents: write 权限（fine-grained PAT）。
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const OWNER = "giszhc";
const REPO = "glyph-core";
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
/** 资产上传必须走 uploads.github.com（api.github.com 会 404） */
const UPLOAD_API = `https://uploads.github.com/repos/${OWNER}/${REPO}`;
const DOWNLOAD_BASE = `https://github.com/${OWNER}/${REPO}/releases/latest/download`;

const releaseDir = path.join(repoRoot, "apps", "desktop", "release");
const legacyDir = path.join(repoRoot, "..", "application-software", "字域引擎");

// 使用系统 Git（WorkBuddy 捆绑的 PortableGit 在本机对 .git 写入会被锁，
// 系统 Git 位于 C:/Program Files/Git/bin/git.exe；可用环境变量 GIT_BIN 覆盖）
const GIT = process.env.GIT_BIN || "C:/Program Files/Git/bin/git.exe";

/** 双仓架构（2026-08-18 起）：
 *   - origin（code 仓）：giszhc/glyph-core-source，承载源码 / main 分支
 *   - deploy（release 仓）：giszhc/glyph-core，仅放 tag + GitHub Release / 安装包
 *  tag 必须推到 deploy 仓，GitHub Release 才会挂到 release 仓的页面。
 *  可通过环境变量 DEPLOY_REMOTE / DEPLOY_REPO_URL 覆盖。 */
const DEPLOY_REMOTE = process.env.DEPLOY_REMOTE || "deploy";
const DEPLOY_REPO_URL = process.env.DEPLOY_REPO_URL || "git@github.com:giszhc/glyph-core.git";

// ---- 工具函数 ----
function log(msg) {
  console.log(`[publish:application] ${msg}`);
}
function run(cmd, cwd = repoRoot) {
  return execSync(cmd, { cwd, encoding: "utf8" });
}

/** 查找目录中最新的匹配文件（按 mtime） */
function findArtifact(dir, regex) {
  if (!fs.existsSync(dir)) return null;
  const matches = fs
    .readdirSync(dir)
    .filter((f) => regex.test(f))
    .map((f) => ({ name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return matches.length ? matches[0].name : null;
}

// ---- 1. 找安装包 ----
const winArtifact = findArtifact(releaseDir, /^glyphcore-desktop-setup-.*\.exe$/);
const macArmArtifact = findArtifact(releaseDir, /^glyphcore-desktop-.*-arm64\.dmg$/) ?? findArtifact(legacyDir, /^glyphcore-desktop-arm64\.dmg$/);
const macX64Artifact = findArtifact(releaseDir, /^glyphcore-desktop-.*-x64\.dmg$/) ?? findArtifact(legacyDir, /^glyphcore-desktop-x64\.dmg$/);

const assetDefs = [];

// 确定每个资产的实际源路径（releaseDir 优先，其次 legacyDir）
// 资产名带版本号（如 glyphcore-desktop-1.2.2.exe），assetDefs 在版本号确定后创建
function assetSource(name) {
  const inRelease = path.join(releaseDir, name);
  const inLegacy = path.join(legacyDir, name);
  if (fs.existsSync(inRelease)) return inRelease;
  if (fs.existsSync(inLegacy)) return inLegacy;
  // release 产物可能是 vips-thumbnail-* 命名，需要转换
  if (name === `glyphcore-desktop-${version}.exe` && winArtifact) return path.join(releaseDir, winArtifact);
  if (name === `glyphcore-desktop-arm64-${version}.dmg` && macArmArtifact) return path.join(releaseDir, macArmArtifact);
  if (name === `glyphcore-desktop-x64-${version}.dmg` && macX64Artifact) return path.join(releaseDir, macX64Artifact);
  return null;
}

// ---- 2. 版本号 ----
const desktopPkgPath = path.join(repoRoot, "apps", "desktop", "package.json");
const rootPkgPath = path.join(repoRoot, "package.json");
const desktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, "utf8"));

const requested = (process.env.RELEASE_VERSION || "").replace(/^v/i, "").trim();
let version = requested;
let autoBumped = false;
if (!version) {
  // 自动递增 patch：1.2.0 → 1.2.1
  const parts = String(desktopPkg.version || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] += 1;
  version = parts.join(".");
  autoBumped = true;
}
const tag = `v${version}`;
log(`发布版本：v${version}${autoBumped ? `（自动递增自 ${desktopPkg.version}）` : "（手动指定）"}`);

// ---- 1b. 按版本号生成资产定义（资产名带版本，如 glyphcore-desktop-1.2.2.exe） ----
if (winArtifact) assetDefs.push({ label: "Windows", name: `glyphcore-desktop-${version}.exe` });
if (macArmArtifact) assetDefs.push({ label: "macOS(Apple芯片)", name: `glyphcore-desktop-arm64-${version}.dmg` });
if (macX64Artifact) assetDefs.push({ label: "macOS(Intel)", name: `glyphcore-desktop-x64-${version}.dmg` });

if (assetDefs.length === 0) {
  console.error("[publish:application] 未找到安装包（检查 apps/desktop/release/ 或 ../application-software/字域引擎/）。");
  console.error("[publish:application] 请先运行 pnpm dist:win / pnpm dist:mac:* 打包。");
  process.exit(1);
}
log(`检出安装包：${assetDefs.map((p) => `${p.label}=${p.name}`).join(", ")}`);

// ---- 3. 同步 package.json 版本并提交 ----
if (desktopPkg.version !== version) {
  desktopPkg.version = version;
  fs.writeFileSync(desktopPkgPath, JSON.stringify(desktopPkg, null, 2) + "\n", "utf8");
  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, "utf8"));
  if (rootPkg.version !== version) {
    rootPkg.version = version;
    fs.writeFileSync(rootPkgPath, JSON.stringify(rootPkg, null, 2) + "\n", "utf8");
  }
  const dirty = run(`"${GIT}" -C "${repoRoot}" status --short`).trim();
  run(`"${GIT}" -C "${repoRoot}" add apps/desktop/package.json package.json`);
  try {
    run(`"${GIT}" -C "${repoRoot}" commit -m "chore: 发布 ${tag}"`);
    log(`版本号已更新并提交：${desktopPkg.version} → ${version}`);
  } catch (err) {
    // 本机 .git 被 WorkBuddy 服务锁定时 commit 可能失败；远端以 commit-tree 推送为准，不阻断
    log(`警告：本地 commit 失败（${err.message.split("\n")[0]}），版本号已写入 package.json，继续发布`);
  }
} else {
  log(`package.json 已是 ${version}，无需更新版本号`);
}

// ---- 4. 打 tag 并推送 ----
// 配置 release 仓的 deploy remote（已存在则忽略）
try {
  const existing = run(`"${GIT}" -C "${repoRoot}" remote get-url "${DEPLOY_REMOTE}"`).trim();
  if (existing !== DEPLOY_REPO_URL) {
    log(`已有 remote "${DEPLOY_REMOTE}" -> ${existing}，与预期 ${DEPLOY_REPO_URL} 不一致，仍沿用现有配置`);
  }
} catch {
  run(`"${GIT}" -C "${repoRoot}" remote add "${DEPLOY_REMOTE}" "${DEPLOY_REPO_URL}"`);
  log(`已添加 remote：${DEPLOY_REMOTE} -> ${DEPLOY_REPO_URL}`);
}
const tagExists = run(`"${GIT}" -C "${repoRoot}" tag -l "${tag}"`).trim().length > 0;
if (!tagExists) {
  try {
    run(`"${GIT}" -C "${repoRoot}" tag "${tag}"`);
    // tag 必须推到 release 仓，GitHub Release API 才会挂到正确仓库
    run(`"${GIT}" -C "${repoRoot}" push "${DEPLOY_REMOTE}" "${tag}"`);
    log(`已创建并推送 tag：${tag} -> ${DEPLOY_REMOTE}`);
  } catch (err) {
    // 本地 tag 写入被锁时：GitHub API 创建 Release 会自动创建同名 tag（指向默认分支 HEAD），不阻断
    log(`警告：本地 tag 创建/推送失败（${err.message.split("\n")[0]}），将由 GitHub API 自动创建 tag ${tag}`);
  }
} else {
  log(`tag ${tag} 已存在，跳过创建`);
}
// 确保主分支也推送（版本号提交）；本机 main 可能因锁落后远端，失败仅警告
try {
  run(`"${GIT}" -C "${repoRoot}" push origin main`);
  log("main 分支已推送");
} catch (err) {
  log(`警告：push origin main 失败（${err.message.split("\n")[0]}），远端 main 若已最新则无影响`);
}

// ---- 5. 生成 Release Notes（详细日志） ----
function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
const notes = buildReleaseNotes(version, assetDefs.map((a) => ({ ...a, file: assetSource(a.name) })));

function buildReleaseNotes(ver, assets) {
  const lines = [];
  lines.push(`## 字域引擎 v${ver}`);
  lines.push("");
  lines.push("> 官网：https://giszhc.github.io/glyph-core");
  lines.push("");
  // 变更日志：自上一个 tag
  const tags = run(`"${GIT}" -C "${repoRoot}" tag --sort=-v:refname`).trim().split("\n").filter(Boolean);
  const prevTag = tags.find((t) => t !== tag);
  let changes = "";
  if (prevTag) {
    changes = run(`"${GIT}" -C "${repoRoot}" log "${prevTag}..HEAD" --oneline --no-merges`).trim();
  } else {
    changes = run(`"${GIT}" -C "${repoRoot}" log --oneline -20 --no-merges`).trim();
  }
  if (changes) {
    lines.push("### 本次变更");
    lines.push("");
    lines.push("```text");
    lines.push(changes);
    lines.push("```");
  }
  // 构建信息
  const buildTime = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  lines.push("### 构建信息");
  lines.push("");
  lines.push(`- 构建时间：${buildTime}`);
  lines.push(`- 版本号：v${ver}`);
  lines.push("");
  // 安装包与校验
  lines.push("### 安装包（SHA256）");
  lines.push("");
  for (const a of assets) {
    if (!a.file || !fs.existsSync(a.file)) continue;
    const size = fs.statSync(a.file).size;
    const sizeMB = (size / 1024 / 1024).toFixed(1);
    const hash = sha256(a.file);
    lines.push(`- **${a.label}**：[${a.name}](${DOWNLOAD_BASE}/${a.name})`);
    lines.push(`  - 大小：${sizeMB} MB`);
    lines.push(`  - SHA256：\`${hash}\``);
    lines.push("");
  }
  return lines.join("\n").trim();
}

// ---- 6. 创建 Release 并上传资产 ----
const token = getToken();
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "glyphcore-publish-script",
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

// 幂等检查：tag 对应的 release 是否已存在
const existing = await apiFetch(`${API}/releases/tags/${tag}`);
if (existing.ok) {
  console.error(`[publish:application] Release ${tag} 已存在，中止（如需覆盖请先删除 GitHub 上的 release/tag）。`);
  process.exit(1);
}
if (existing.status !== 404) {
  console.error(`[publish:application] 查询 release 失败（HTTP ${existing.status}）：${JSON.stringify(existing.data)}`);
  process.exit(1);
}

log("创建 Release…");
const created = await apiFetch(`${API}/releases`, {
  method: "POST",
  body: JSON.stringify({
    tag_name: tag,
    name: tag,
    body: notes,
    draft: false,
    prerelease: false
  })
});
if (!created.ok) {
  console.error(`[publish:application] 创建 Release 失败（HTTP ${created.status}）：${JSON.stringify(created.data)}`);
  process.exit(1);
}
const releaseId = created.data.id;
log(`Release 已创建：${created.data.html_url}`);

// 上传资产
for (const a of assetDefs) {
  const file = assetSource(a.name);
  if (!file || !fs.existsSync(file)) {
    log(`跳过上传（源文件不存在）：${a.name}`);
    continue;
  }
  const buffer = fs.readFileSync(file);
  log(`上传资产 ${a.name}（${(buffer.length / 1024 / 1024).toFixed(1)} MB）…`);
  const up = await apiFetch(`${UPLOAD_API}/releases/${releaseId}/assets?name=${encodeURIComponent(a.name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: buffer
  });
  if (!up.ok) {
    console.error(`[publish:application] 上传 ${a.name} 失败（HTTP ${up.status}）：${JSON.stringify(up.data)}`);
    process.exit(1);
  }
  log(`✅ ${a.label} 上传完成：${up.data.browser_download_url}`);
}

// ---- 完成 ----
log("————————————————————————");
log(`发布完成 ✅ 版本 v${version}`);
log("下载地址（永远指向最新 release）：");
log(`  Windows：${DOWNLOAD_BASE}/glyphcore-desktop-${version}.exe`);
log(`  macOS(Apple芯片)：${DOWNLOAD_BASE}/glyphcore-desktop-arm64-${version}.dmg`);
log(`  macOS(Intel)：${DOWNLOAD_BASE}/glyphcore-desktop-x64-${version}.dmg`);

function getToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const tokenFile = path.join(__dirname, ".github-token");
  if (fs.existsSync(tokenFile)) {
    const t = fs.readFileSync(tokenFile, "utf8").trim();
    if (t) return t;
  }
  console.error("[publish:application] 未找到 GitHub Token：请设置 GITHUB_TOKEN 环境变量，或在 scripts/.github-token 文件中填入（该文件已在 .gitignore，不会入库）。");
  console.error("[publish:application] 生成方式：GitHub → Settings → Developer settings → Fine-grained tokens → 选仓库 giszhc/glyph-core → 权限 Contents: Read and write。");
  process.exit(1);
}
