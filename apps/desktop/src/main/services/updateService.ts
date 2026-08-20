/**
 * 自动更新服务：检查 GitHub Releases 的最新版，下载新安装包并静默安装。
 *
 * 版本源（2026-08-05 起由 Gitee latest.json 迁移到 GitHub Releases；
 *         2026-08-18 双仓迁移至 giszhc/glyph-core）：
 *   GET https://api.github.com/repos/giszhc/glyph-core/releases/latest
 *   返回最新 release：tag_name（版本号，如 v1.0.0）、body（发布日志，作为更新说明）、assets（安装包资产）。
 *   公开仓库无需 token；未认证限流 60 次/小时/IP，对更新检查足够。
 *
 * 资产命名约定（与 scripts/publish-to-github-release.mjs 一致）：
 *   - glyphcore-desktop-<版本>.exe        （Windows，如 glyphcore-desktop-1.0.0.exe）
 *   - glyphcore-desktop-arm64-<版本>.dmg  （macOS Apple 芯片）
 *   - glyphcore-desktop-x64-<版本>.dmg    （macOS Intel）
 *   官网下载按钮使用 https://github.com/giszhc/glyph-core/releases/latest/download/<资产名> 直链，
 *   永远指向最新 release 的资产。
 *
 * 流程：
 *   check()      → 拉取 latest release，与当前版本对比，返回 UpdateCheckResult
 *                  （downloadUrl 按平台/架构选择：Windows→exe；macOS arm64→arm64.dmg；macOS x64→x64.dmg）
 *   install()    → Windows：下载安装包 → NSIS /S 静默安装 → 退出应用
 *                  macOS：不支持命令行静默安装，改为打开浏览器下载对应架构的 DMG，
 *                  提示用户手动拖入「应用程序」完成安装
 */
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { app, shell } from "electron";
import { IPC_EVENTS, type UpdateCheckResult, type UpdateStatusEvent } from "../../shared/ipc-types";
import { logInfo } from "../crash-logger";

/** GitHub Releases API（latest release 实时查询） */
const RELEASES_API = "https://api.github.com/repos/giszhc/glyph-core/releases/latest";

/**
 * 请求 User-Agent。
 * GitHub REST API 强制要求请求头必须带 User-Agent（缺失直接返回 403
 * "Request forbidden by administrative rules"）；Node https.get 默认不带，
 * 必须显式设置（2026-08-05 实锤修复）。
 */
const USER_AGENT = "glyphcore-desktop-updater/1.0";

/**
 * 国内镜像加速：ghproxy（社区维护）。对 GitHub Releases 资产直链镜像，
 * 大陆环境下通常从直连几十 KB/s 提到 1–3 MB/s。仅对
 * `github.com/<owner>/<repo>/releases/download/` 路径生效，其他 URL 原样返回。
 */
const GHPROXY_PREFIX = "https://mirror.ghproxy.com/";
const GITHUB_ASSET_RX = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//;
function buildMirrorUrl(url: string): string {
  if (!GITHUB_ASSET_RX.test(url)) return url;
  return GHPROXY_PREFIX + url;
}

/** 安装包下载超时（5 分钟）：覆盖默认 socket idle 60s。
 *  大陆 GitHub 直链 ~80 MB NSIS 安装包常被限速 / 偶发断流，
 *  60 秒内下不完很常见，因此放宽到 5 分钟。 */
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubRelease {
  tag_name?: string;
  body?: string;
  assets?: GitHubAsset[];
}

/**
 * 从 GitHub Release 资产中按平台/架构选择安装包直链。
 * 资产名带版本号（2026-08-05 起，如 glyphcore-desktop-1.2.2.exe）；兼容旧版无版本命名。
 * - Windows 任意架构 → glyphcore-desktop-<版本>.exe
 * - macOS arm64      → glyphcore-desktop-arm64-<版本>.dmg
 * - macOS x64        → glyphcore-desktop-x64-<版本>.dmg
 * 缺失对应资产时回退到第一个可用资产；都没有返回 undefined。
 */
export function pickDownloadUrl(assets: GitHubAsset[] = []): string | undefined {
  const byPattern = (pattern: RegExp) => assets.find((a) => a.name && pattern.test(a.name))?.browser_download_url;
  // 带版本命名优先，兼容旧版固定命名
  const winUrl = byPattern(/^glyphcore-desktop-\d+\.\d+\.\d+\.exe$/);
  if (process.platform === "darwin") {
    const macUrl =
      process.arch === "arm64"
        ? byPattern(/^glyphcore-desktop-arm64-\d+\.\d+\.\d+\.dmg$/) ?? byPattern(/^glyphcore-desktop-arm64\.dmg$/)
        : byPattern(/^glyphcore-desktop-x64-\d+\.\d+\.\d+\.dmg$/) ?? byPattern(/^glyphcore-desktop-x64\.dmg$/);
    return macUrl ?? winUrl ?? assets.find((a) => a.browser_download_url)?.browser_download_url;
  }
  return winUrl ?? assets.find((a) => a.browser_download_url)?.browser_download_url;
}

function parseVersion(v: string): number[] {
  return v
    .replace(/^v/i, "")
    .split(".")
    .map(n => parseInt(n, 10) || 0);
}

/** 语义化版本比较：a > b 返回 1，相等 0，小于 -1 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function fetchText(url: string, timeoutMs = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": USER_AGENT } }, res => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolve(fetchText(res.headers.location, timeoutMs));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`检查更新失败（HTTP ${res.statusCode}）`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on("data", c => chunks.push(c as Buffer));
      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      res.on("error", reject);
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("检查更新超时"));
    });
    req.on("error", reject);
  });
}

export interface UpdateServiceCallbacks {
  /** 向渲染层推送更新状态事件 */
  onStatus: (event: UpdateStatusEvent) => void;
}

/** 官网地址（GitHub Pages 静态站） */
export const OFFICIAL_SITE_URL = "https://giszhc.github.io/glyph-core";

export class UpdateService {
  private constructor(private readonly callbacks: UpdateServiceCallbacks) {}

  /** 当前下载的中止控制器（渲染层点「取消」时 abort，避免 downloading 事件把弹窗重新打开） */
  private downloadAbort: AbortController | null = null;

  static create(callbacks: UpdateServiceCallbacks): UpdateService {
    return new UpdateService(callbacks);
  }

  private push(event: UpdateStatusEvent): void {
    try {
      this.callbacks.onStatus(event);
    } catch {
      // 推送失败不阻断更新流程
    }
  }

  /** 检查是否有可用更新（同时推送 checking 状态） */
  async check(): Promise<UpdateCheckResult> {
    const currentVersion = app.getVersion();
    this.push({ phase: "checking" });
    try {
      const raw = await fetchText(RELEASES_API);
      const release = JSON.parse(raw) as GitHubRelease;
      const latestVersion = String(release.tag_name ?? "").replace(/^v/i, "").trim();
      if (!latestVersion) throw new Error("版本文件格式无效");
      const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
      logInfo("update", `检查更新完成：current=${currentVersion} latest=${latestVersion} hasUpdate=${hasUpdate}`);
      if (hasUpdate) {
        this.push({
          phase: "available",
          currentVersion,
          latestVersion,
          notes: release.body
        });
      } else {
        this.push({ phase: "none", currentVersion });
      }
      return {
        hasUpdate,
        currentVersion,
        latestVersion,
        notes: release.body,
        downloadUrl: pickDownloadUrl(release.assets)
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "检查更新失败";
      logInfo("update", `检查更新失败：${message}`);
      this.push({ phase: "error", message });
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        downloadUrl: undefined,
        error: message
      };
    }
  }

/**
 * 下载并静默安装新版本（Windows NSIS /S）。
 * macOS 不支持命令行静默安装，改为打开浏览器下载对应架构（arm64/x64）的 DMG，
 * 提示用户手动拖入「应用程序」完成安装。
 *  下载走 GitHub Releases 资产直链（浏览器下载/静默下载均可用）。
 *  主源失败时自动切 ghproxy 镜像重试一次，缓解大陆网络下 GitHub 直链慢速 / 偶发断流。
 *  用户取消永远不触发 fallback，立即静默关闭弹窗。 */
  async install(): Promise<void> {
    const result = await this.check();
    if (!result.hasUpdate || !result.downloadUrl) {
      throw new Error("没有可安装的更新");
    }
    if (process.platform !== "win32") {
      // macOS：打开浏览器下载对应架构的 DMG（release 资产直链，走镜像加速）
      const dl = buildMirrorUrl(result.downloadUrl);
      logInfo("update", `macOS 不支持静默安装，打开浏览器下载：${dl}`);
      try {
        await shell.openExternal(dl);
        logInfo("update", "已打开浏览器开始下载 DMG");
        this.push({
          phase: "error",
          message:
            "macOS 无法自动安装，已打开浏览器下载对应芯片的安装包，请拖入「应用程序」完成更新。"
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logInfo("update", `打开浏览器失败：${message}`);
        throw new Error("无法打开浏览器下载更新，请前往官网手动下载。");
      }
      return;
    }
    const target = path.join(
      os.tmpdir(),
      `glyphcore-desktop-setup-${result.latestVersion}.exe`
    );
    // 主源 → ghproxy 镜像依次重试；任一源成功即启动安装器，失败时换下一源
    const sources = [result.downloadUrl, buildMirrorUrl(result.downloadUrl)];
    logInfo("update", `开始下载更新：计划尝试 ${sources.length} 个源，目标 ${target}`);
    // 取消控制器：渲染层「取消」时中止下载；取消后不再推送事件，弹窗保持关闭
    const controller = new AbortController();
    this.downloadAbort = controller;

    let lastError: Error | null = null;
    for (const url of sources) {
      try {
        await this.downloadAndLaunchInstaller(url, target, controller.signal);
        return; // 任一源成功即返回
      } catch (err) {
        // 用户取消下载：不重试、保持现有"静默关闭弹窗"行为（promise resolve 而非 reject，
        // 因此 UpdateModal 的 .catch 不会弹错 toast）
        if (err instanceof Error && err.name === "AbortError") {
          logInfo("update", "下载已被用户取消");
          this.downloadAbort = null;
          try {
            if (fs.existsSync(target)) fs.unlinkSync(target);
          } catch {
            // 清理失败可忽略
          }
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        logInfo("update", `源 ${url} 失败：${message}`);
        lastError = err instanceof Error ? err : new Error(message);
      }
    }
    // 所有源都失败：网络类错误触发"开官网"兜底；其他错误原样向上抛
    this.downloadAbort = null;
    const finalMessage = lastError?.message ?? "下载更新失败";
    const isNetworkIssue = /HTTP\s*403|HTTP\s*429|ENOTFOUND|ETIMEDOUT|ECONNRESET|下载更新超时/i.test(
      finalMessage
    );
    logInfo("update", `所有源都失败（${finalMessage}），isNetworkIssue=${isNetworkIssue}`);
    if (isNetworkIssue) {
      try {
        await shell.openExternal(OFFICIAL_SITE_URL);
        logInfo("update", `已打开官网：${OFFICIAL_SITE_URL}`);
      } catch (openErr) {
        logInfo(
          "update",
          `打开官网失败：${openErr instanceof Error ? openErr.message : String(openErr)}`
        );
      }
      throw new Error(
        `当前版本过旧，自动更新暂不可用。已为你打开官网（${OFFICIAL_SITE_URL}），请下载最新版本重新安装。`
      );
    }
    throw lastError ?? new Error("下载更新失败");
  }

  /**
   * 下载单个源的安装包并启动 NSIS 静默安装器。失败抛错，由 install() 决定是否换源 / 兜底。
   */
  private async downloadAndLaunchInstaller(
    url: string,
    target: string,
    signal: AbortSignal
  ): Promise<void> {
    logInfo("update", `下载自 ${url} → ${target}`);
    // 开始下载前先推送一次 downloading（附带直链，渲染层用于「在浏览器中下载」外链）
    this.push({ phase: "downloading", received: 0, total: 0, percent: 0, downloadUrl: url });
    await this.downloadFile(url, target, signal);
    const stat = fs.statSync(target);
    if (stat.size < 1024 * 1024) {
      throw new Error("下载的安装包无效（文件过小）");
    }
    logInfo("update", `下载完成（${stat.size} 字节），启动安装器…`);
    // NSIS 静默安装：/S 不弹向导；安装完成后自动启动新版本（默认行为）。
    // detached + unref：安装器独立于本进程运行，随后本应用退出。
    const child = spawn(target, ["/S"], {
      detached: true,
      stdio: "ignore"
    });
    child.unref();
    // 让渲染层有足够时间收到推送，再退出应用
    setTimeout(() => {
      app.quit();
    }, 800);
  }

  /** 取消进行中的更新下载（渲染层「取消」按钮调用） */
  cancelDownload(): void {
    this.downloadAbort?.abort();
    this.downloadAbort = null;
  }

  private downloadFile(url: string, target: string, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("aborted", "AbortError"));
        return;
      }
      const file = fs.createWriteStream(target);
      let received = 0;
      let total = 0;
      const req = https.get(url, { headers: { "User-Agent": USER_AGENT } }, res => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          file.close();
          fs.unlinkSync(target);
          resolve(this.downloadFile(res.headers.location, target, signal));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          file.close();
          fs.unlinkSync(target);
          reject(new Error(`下载更新失败（HTTP ${res.statusCode}）`));
          return;
        }
        total = Number(res.headers["content-length"] ?? 0);
        res.on("data", chunk => {
          received += (chunk as Buffer).length;
          if (total > 0) {
            this.push({
              phase: "downloading",
              received,
              total,
              percent: Math.min(100, Math.round((received / total) * 100))
            });
          }
        });
        res.pipe(file);
      });
      req.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
        req.destroy(new Error("下载更新超时"));
      });
      // 支持渲染层「取消」：abort 时销毁请求、清理半成品并 reject（AbortError，install() 静默处理）
      const onAbort = () => {
        req.destroy();
        file.close();
        try {
          fs.unlinkSync(target);
        } catch {
          // 清理失败可忽略
        }
        reject(new DOMException("aborted", "AbortError"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      req.on("error", err => {
        signal?.removeEventListener("abort", onAbort);
        file.close();
        try {
          fs.unlinkSync(target);
        } catch {
          // 清理失败可忽略
        }
        reject(err);
      });
      file.on("finish", () => file.close());
      file.on("close", () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      });
      file.on("error", err => {
        signal?.removeEventListener("abort", onAbort);
        req.destroy();
        reject(err);
      });
    });
  }
}
