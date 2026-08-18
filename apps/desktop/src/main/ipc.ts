/**
 * IPC 注册：所有 handler 先经 validate 校验，再调 service。
 */
import fs from "node:fs";
import { BrowserWindow, app, ipcMain, nativeTheme, shell } from "electron";
import { ConfigError } from "@giszhc/glyphcore";
import { IPC, IPC_EVENTS } from "../shared/ipc-types";
import type { DialogService } from "./services/dialogService";
import type { FeedbackService } from "./services/feedbackService";
import type { HistoryService } from "./services/historyService";
import type { ProcessService } from "./services/processService";
import type { SettingsService } from "./services/settingsService";
import type { UpdateService } from "./services/updateService";
import { logCrash } from "./crash-logger";
import {
  assertAbsolutePath,
  validateFeedbackRequest,
  validateScanRequest,
  validateSettingsPatch,
  validateTaskId,
  validateTaskStartRequest,
  validateWindowControl
} from "./validate";

export interface Services {
  process: ProcessService;
  dialog: DialogService;
  settings: SettingsService;
  history: HistoryService;
  update: UpdateService;
  feedback: FeedbackService;
}

/** 文本文件读取大小上限（导入字符集 .txt 用，防超大文件拖垮内存） */
const MAX_TEXT_FILE_SIZE = 5 * 1024 * 1024; // 5MB

export function sendToAll(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue;
    try {
      // 单窗口发送失败（窗口正在销毁、payload 不可序列化等）不应中断主进程，
      // 否则会冒泡成未捕获 rejection / 异常导致整个程序闪退。
      if (!window.webContents.isDestroyed()) {
        window.webContents.send(channel, payload);
      }
    } catch (err) {
      logCrash("sendToAll", `${channel}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export function registerIpc(services: Services): void {
  // ---- 对话框 ----
  ipcMain.handle(IPC.dialogOpenFiles, () => services.dialog.openFiles());
  ipcMain.handle(IPC.dialogOpenTextFile, () => services.dialog.openTextFile());
  ipcMain.handle(IPC.dialogOpenDirectory, () => services.dialog.openDirectory());
  ipcMain.handle(IPC.dialogPickOutputDir, () =>
    services.dialog.pickOutputDirectory()
  );

  // ---- 扫描 / 文件 ----
  ipcMain.handle(IPC.fsScan, (_event, raw) =>
    services.process.scan(validateScanRequest(raw))
  );
  // 读取文本文件内容（导入字符集 .txt）；UTF-8、5MB 上限
  ipcMain.handle(IPC.fsReadTextFile, async (_event, raw) => {
    const filePath = assertAbsolutePath(raw, "文件路径");
    const stat = await fs.promises.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile()) throw new ConfigError("文件不存在或不可读取");
    if (stat.size > MAX_TEXT_FILE_SIZE) {
      throw new ConfigError("文件过大（超过 5MB），请直接粘贴字符集文本");
    }
    const content = await fs.promises.readFile(filePath, "utf8");
    return { content };
  });
  ipcMain.handle(IPC.fsOpenInExplorer, (_event, raw) =>
    services.dialog.openInExplorer(assertAbsolutePath(raw, "路径"))
  );

  // ---- 任务 ----
  ipcMain.handle(IPC.taskStart, (_event, raw) =>
    services.process.start(validateTaskStartRequest(raw))
  );
  ipcMain.handle(IPC.taskCancel, (_event, raw) => {
    services.process.cancel(validateTaskId(raw));
  });

  // ---- 设置 ----
  ipcMain.handle(IPC.settingsGet, () => services.settings.get());
  ipcMain.handle(IPC.settingsSet, (_event, raw) =>
    services.settings.set(validateSettingsPatch(raw))
  );
  ipcMain.handle(IPC.settingsReset, () => services.settings.reset());

  // ---- 历史转换记录 ----
  ipcMain.handle(IPC.historyGet, () => services.history.get());
  ipcMain.handle(IPC.historyClear, () => services.history.clear());

  // ---- 应用 / 窗口 ----
  ipcMain.handle(IPC.appGetVersion, () => app.getVersion());
  ipcMain.handle(IPC.appGetSystemTheme, () =>
    nativeTheme.shouldUseDarkColors ? "dark" : "light"
  );
  ipcMain.handle(IPC.appCheckUpdate, () => services.update.check());
  ipcMain.handle(IPC.appInstallUpdate, () => services.update.install());
  ipcMain.handle(IPC.appCancelUpdateDownload, () => services.update.cancelDownload());
  ipcMain.handle(IPC.appOpenExternal, (_event, raw) => {
    if (typeof raw !== "string" || !/^https?:\/\//i.test(raw)) {
      throw new ConfigError("仅支持打开 http/https 链接");
    }
    return shell.openExternal(raw);
  });

  // ---- 用户反馈 ----
  ipcMain.handle(IPC.feedbackSend, (_event, raw) =>
    services.feedback.send(validateFeedbackRequest(raw))
  );
  ipcMain.handle(IPC.windowControl, (event, raw) => {
    const { action } = validateWindowControl(raw);
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return;
    if (action === "min") window.minimize();
    else if (action === "max") {
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
    } else window.close();
  });
  ipcMain.handle(IPC.windowIsMaximized, event => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window?.isMaximized() ?? false;
  });

  // 渲染进程把全局错误转发到主进程日志（打包后无 console 输出）
  ipcMain.handle(IPC.appLog, (_event, raw) => {
    logCrash("renderer", typeof raw === "string" ? raw : JSON.stringify(raw));
    return true;
  });

  // ---- 系统主题变化推送 ----
  nativeTheme.on("updated", () => {
    sendToAll(
      IPC_EVENTS.systemTheme,
      nativeTheme.shouldUseDarkColors ? "dark" : "light"
    );
  });
}
