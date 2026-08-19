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
    const result = await dialog.showOpenDialog(window, {
      title: "选择字体文件",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "字体文件",
          extensions: ["ttf", "otf", "woff", "woff2", "ttc"]
        },
        {
          name: "所有文件",
          extensions: ["*"]
        }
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
