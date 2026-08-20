/**
 * 系统对话框与资源管理器操作。
 */
import fs from "node:fs";
import { spawn } from "node:child_process";
import { BrowserWindow, dialog, shell } from "electron";
import { ConfigError } from "@giszhc/glyphcore";

export class DialogService {
  constructor(private readonly getWindow: () => BrowserWindow | null) {}

  async openFiles(): Promise<string[]> {
    const window = this.getWindow();
    if (!window) return [];
    // 平台分支：
    // - Windows/Linux：扩展名匹配稳定，5 种输入格式全部列入（ttf/otf/woff/woff2/ttc），
    //   用户在「字体文件」下拉里直接选 woff/woff2，无需切到「所有文件」；
    // - macOS：ttf/otf/ttc 有标准 UTI（public.truetype-font / public.opentype-font / public.collection），
    //   而 woff/woff2 在 NSOpenPanel 是动态 dyn.* UTI，放进 filters 会让其它类型被误灰显
    //   （历史实测：放 woff 后 ttc 被错误禁用），故仅列 3 种；woff/woff2 仍可通过「所有文件」
    //   选项选择（选择后由 scan 阶段 SUPPORTED_EXTS 严格过滤，不会丢失功能）。
    const isMac = process.platform === "darwin";
    const result = await dialog.showOpenDialog(window, {
      title: "选择字体文件",
      properties: ["openFile", "multiSelections"],
      filters: isMac
        ? [
            { name: "字体文件", extensions: ["ttf", "otf", "ttc"] },
            { name: "所有文件", extensions: ["*"] }
          ]
        : [
            { name: "字体文件", extensions: ["ttf", "otf", "woff", "woff2", "ttc"] },
            { name: "所有文件", extensions: ["*"] }
          ]
    });
    return result.canceled ? [] : result.filePaths;
  }

  async openTextFile(): Promise<string[]> {
    const window = this.getWindow();
    if (!window) return [];
    const result = await dialog.showOpenDialog(window, {
      title: "选择字符集文件",
      properties: ["openFile"],
      filters: [
        { name: "文本文件", extensions: ["txt", "text"] },
        { name: "所有文件", extensions: ["*"] }
      ]
    });
    return result.canceled ? [] : result.filePaths;
  }

  async openDirectory(): Promise<string[]> {
    const window = this.getWindow();
    if (!window) return [];
    const result = await dialog.showOpenDialog(window, {
      title: "选择文件夹",
      properties: ["openDirectory", "multiSelections"]
    });
    return result.canceled ? [] : result.filePaths;
  }

  async pickOutputDirectory(): Promise<string | null> {
    const window = this.getWindow();
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: "选择输出目录",
      properties: ["openDirectory", "createDirectory"]
    });
    return result.canceled || result.filePaths.length === 0
      ? null
      : result.filePaths[0];
  }

  async openInExplorer(targetPath: string): Promise<void> {
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(targetPath);
    } catch {
      throw new ConfigError("路径不存在或已被移动");
    }
    if (stat.isDirectory()) {
      if (process.platform === "win32") {
        // Windows 下 shell.openPath 对“已打开的目录”常无反应（第二次点击不再聚焦），
        // 改用 explorer.exe 直接打开/聚焦，重复点击稳定生效。detached+unref 避免拖住主进程。
        const child = spawn("explorer.exe", [targetPath], {
          detached: true,
          stdio: "ignore"
        });
        child.unref();
      } else {
        const error = await shell.openPath(targetPath);
        if (error) throw new ConfigError(`无法打开目录：${error}`);
      }
    } else {
      shell.showItemInFolder(targetPath);
    }
  }
}
