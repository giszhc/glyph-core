/**
 * 字体子集化任务编排：扫描 → 输出规划 → 并发队列 → 进度/结果事件。
 * 全部在主进程执行，渲染进程只收事件。
 */
import path from "node:path";
import { app } from "electron";
import {
  ConfigError,
  DEFAULT_OUTPUT_DIR_NAME,
  SubsetWorkerPool,
  TARGET_FORMAT_MAP,
  TaskQueue,
  countUniqueChars,
  isAbortError,
  planOutputs,
  scanPathsAsync
} from "@giszhc/glyphcore";
import type { FileEntry, OutputPlanRequest, TaskResult } from "@giszhc/glyphcore";
import type {
  ScanProgressEvent,
  ScanRequest,
  TaskFinishedEvent,
  TaskItemDoneEvent,
  TaskProgressEvent,
  TaskStartRequest,
  TaskSummary
} from "../../shared/ipc-types";
import { logCrash, logInfo } from "../crash-logger";
import { PythonBridge, terminateAllPythonChildren } from "./pythonBridge";

export interface ProcessServiceEvents {
  onScanProgress: (event: ScanProgressEvent) => void;
  onTaskProgress: (event: TaskProgressEvent) => void;
  onTaskItemDone: (event: TaskItemDoneEvent) => void;
  onTaskFinished: (event: TaskFinishedEvent) => void;
}

interface RunningTask {
  taskId: string;
  queue: TaskQueue;
}

export class ProcessService {
  private taskCounter = 0;
  private running: RunningTask | null = null;

  constructor(private readonly events: ProcessServiceEvents) {}

  get hasRunningTask(): boolean {
    return this.running !== null;
  }

  async scan(request: ScanRequest): Promise<FileEntry[]> {
    // 列表不展示缩略图/尺寸，无需解析字体内容；进度事件节流，避免海量文件时 IPC 风暴
    let lastEmit = 0;
    const emit = (scanned: number, currentPath: string, force = false): void => {
      const now = Date.now();
      if (!force && now - lastEmit < 100) return;
      lastEmit = now;
      this.events.onScanProgress({ scanned, currentPath });
    };
    const entries = await scanPathsAsync(
      request.paths,
      { recursive: request.recursive },
      {
        onProgress: progress => emit(progress.scanned, progress.currentPath)
      }
    );
    emit(entries.length, "", true);
    // TTC 展开：集合字体由 Python 后端拆分为逐 face 子条目。
    // 子条目 key 唯一（absolutePath 仍指向 .ttc），渲染层去重/状态定位互不冲突。
    return await expandTtcEntries(entries);
  }

  /**
   * 启动子集化任务。outputDir 为 null 时按「各文件源目录旁 subset」规则。
   * 返回 taskId；任务异步执行，完成后推 task:finished。
   */
  async start(request: TaskStartRequest): Promise<{ taskId: string }> {
    logInfo(
      "task",
      `start 请求：files=${request.entries.length} mode=${request.mode} concurrency=${request.concurrency} targetFormat=${request.targetFormat} outputDir=${request.outputDir ?? "(源目录/subset)"} chars=${request.chars.length} 字 name=${request.name ?? "字体处理"}`
    );
    if (this.running) {
      throw new ConfigError("已有任务进行中，请先取消或等待完成");
    }

    const taskId = `task-${++this.taskCounter}`;
    const startedAt = Date.now();
    const { chars, targetFormat } = request;
    const taskName = request.name?.trim() || "字体处理";
    const outExt = TARGET_FORMAT_MAP[targetFormat];
    // 字符数（去重后）用于结果展示
    const charCount = countUniqueChars(chars);

    // 输出规划：全局去重、永不覆盖源字体
    const planRequests: OutputPlanRequest[] = request.entries.map(entry => ({
      input: entryKey(entry),
      name: entry.isTtcFace ? faceOutputBase(entry) : undefined,
      outDir:
        request.outputDir ??
        path.join(entry.rootDir, DEFAULT_OUTPUT_DIR_NAME),
      mode: request.mode,
      ext: outExt,
      baseDir: entry.rootDir,
      dedup: true
    }));
    const outputPlan = planOutputs(planRequests);
    for (const [input, output] of outputPlan) {
      logInfo("task", `输出规划：${input} -> ${output}`);
    }

    // 子集化 worker 池：把同步 WASM 放到独立线程，主进程不再被长时间阻塞，
    // 取消可即时响应、窗口在处理大字体时也不卡顿。
    // nodeModulesDir：worker 用 createRequire 锚定到此处解析 subset-font/fontverter。
    // 生产：path.dirname(app.getAppPath()) = .../Resources，path.join(..., "app.asar.unpacked", "node_modules")
    //      ← Electron 应用从 / 启动，普通 require 找不到；
    // dev：path.dirname(app.getAppPath()) = 项目根（apps/desktop 的父目录），pnpm hoisted 把依赖放在这里。
    const nodeModulesDir = app.isPackaged
      ? path.join(path.dirname(app.getAppPath()), "app.asar.unpacked", "node_modules")
      : path.join(path.dirname(app.getAppPath()), "node_modules");
    const pool = new SubsetWorkerPool(request.concurrency, { nodeModulesDir });
    // TTC face 专用：Python(fontTools) 后端（仅 isTtcFace 条目使用）
    const bridge = new PythonBridge();
    const queue = new TaskQueue({ concurrency: request.concurrency });
    this.running = { taskId, queue };

    const total = request.entries.length;

    // 异步执行，不阻塞 IPC 返回
    void (async () => {
      let results: TaskResult[] = [];
      try {
        results = await queue.run(
          request.entries,
          async (entry, signal): Promise<TaskResult> => {
            const output = outputPlan.get(entryKey(entry));
            if (!output) {
              return {
                input: entryKey(entry),
                output: "",
                status: "failed",
                originalSize: entry.size,
                compressedSize: 0,
                error: "无法规划输出路径"
              };
            }
            try {
              logInfo("item", `开始处理：${entry.absolutePath}${entry.isTtcFace ? `（face ${entry.faceIndex}: ${entry.faceName}）` : ""}`);
              // TTC face → Python(fontTools) 后端；普通字体 → JS WASM worker 线程
              const res = entry.isTtcFace
                ? await bridge.subset(
                    entry.absolutePath,
                    entry.faceIndex ?? 0,
                    output,
                    chars,
                    targetFormat,
                    signal
                  )
                : await pool.subset(
                    entry.absolutePath,
                    output,
                    chars,
                    targetFormat,
                    signal
                  );
              logInfo("item", `子集化完成：${output}`);
              logInfo("item", `产物大小：${res.compressedSize} 字节`);
              return {
                input: entryKey(entry),
                output,
                status: "done",
                originalSize: entry.size,
                compressedSize: res.compressedSize ?? 0,
                charCount
              };
            } catch (error) {
              if (isAbortError(error)) {
                return {
                  input: entryKey(entry),
                  output,
                  status: "canceled",
                  originalSize: entry.size,
                  compressedSize: 0
                };
              }
              logCrash("item", error);
              const msg = error instanceof Error ? error.message : String(error);
              return {
                input: entryKey(entry),
                output,
                status: "failed",
                originalSize: entry.size,
                compressedSize: 0,
                error: `字体子集化失败：${msg}`
              };
            }
          },
          {
            onItemStart: index => {
              this.events.onTaskProgress({
                taskId,
                done: Math.min(index, total),
                total,
                percent: Math.round((index / total) * 100),
                currentFile: request.entries[index]?.absolutePath ?? ""
              });
            },
            onItemEnd: (result, index) => {
              logInfo(
                "item",
                `完成 #${index}: status=${result.status} ${result.originalSize}B -> ${result.compressedSize}B ${result.error ? `error=${result.error}` : ""}`
              );
              try {
                this.events.onTaskItemDone({ taskId, index, result });
              } catch (err) {
                logCrash("onItemEnd", err);
              }
            },
            onProgress: done => {
              this.events.onTaskProgress({
                taskId,
                done,
                total,
                percent: Math.round((done / total) * 100),
                currentFile: ""
              });
            }
          }
        );
      } finally {
        this.running = null;
        pool.terminate();
        // Python 后端子进程是 OS 级进程，不会随队列结束自动退出，必须显式整树清理
        terminateAllPythonChildren();
      }

      // 修复：队列对"未启动"的任务标为 canceled，但其 input 为空（队列不感知
      // absolutePath），渲染层无法据此定位条目，会导致取消后这些条目卡在 pending，
      // 进而文件夹聚合行的"处理中"图标一直转圈。这里用 entries[i] 的统一 key
      // 回填（TTC face 子条目用其唯一 key，而非共享的 .ttc absolutePath）。
      results = results.map((r, i) =>
        r.input ? r : { ...r, input: entryKey(request.entries[i]!) }
      );

      const summary = summarize(results, startedAt, request);
      logInfo("task", `任务结束：${JSON.stringify(summary)}`);
      this.events.onTaskFinished({ taskId, summary, results, name: taskName });
      logInfo("task", "finished 事件已推送");
    })().catch(err => {
      // 队列结构性异常（非单项失败）兜底记录，避免未捕获 rejection 杀掉主进程
      logCrash("processTask", err);
    });

    return { taskId };
  }

  cancel(taskId: string): void {
    if (this.running && this.running.taskId === taskId) {
      this.running.queue.cancel();
    }
  }

  cancelAll(): void {
    this.running?.queue.cancel();
    // 退出路径（window-all-closed / before-quit）同步清理 Python 子进程，
    // 避免应用退出后 subset-ttc.exe 变孤儿常驻
    terminateAllPythonChildren();
  }
}

/** 条目统一键：TTC face 子条目用其唯一 key，普通条目回退 absolutePath */
function entryKey(entry: FileEntry): string {
  return entry.key ?? entry.absolutePath;
}

/** 清洗为合法文件基础名（去非法字符/空白/尾部点，截断保底） */
function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\s]+/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 80);
  return cleaned || "face";
}

/** TTC face 子条目的输出基础名：`<源名>_<face 名>`（无名字回退 face<索引>） */
function faceOutputBase(entry: FileEntry): string {
  return `${entry.baseName}_${
    entry.faceName ? sanitizeFileName(entry.faceName) : `face${entry.faceIndex}`
  }`;
}

/**
 * 把扫描结果中的 .ttc 展开为逐 face 子条目。
 * - 成功：替换为 N 个 face 子条目（key=absolutePath#face<i>，absolutePath 仍指向 .ttc）；
 * - 失败/空列表：保留原单条目（处理时给出明确错误，不静默丢弃）。
 */
async function expandTtcEntries(entries: FileEntry[]): Promise<FileEntry[]> {
  const hasTtc = entries.some(e => e.ext === ".ttc");
  if (!hasTtc) return entries;

  const bridge = new PythonBridge();
  const expanded: FileEntry[] = [];
  for (const entry of entries) {
    if (entry.ext !== ".ttc") {
      expanded.push(entry);
      continue;
    }
    try {
      const faces = await bridge.listFaces(entry.absolutePath);
      if (faces.length > 0) {
        for (let i = 0; i < faces.length; i++) {
          expanded.push({
            ...entry,
            key: `${entry.absolutePath}#face${i}`,
            isTtcFace: true,
            faceIndex: i,
            faceName: faces[i]
          });
        }
        logInfo("ttc", `TTC ${entry.fileName} 展开 ${faces.length} 个 face：${faces.join(", ")}`);
        continue;
      }
      logInfo("ttc", `TTC ${entry.fileName} face 列表为空，保留单条目`);
    } catch (err) {
      logCrash("ttc", err);
      logInfo(
        "ttc",
        `TTC ${entry.fileName} 展开失败，保留单条目（处理时将报错）：${String(err)}`
      );
    }
    expanded.push(entry);
  }
  return expanded;
}

function summarize(
  results: TaskResult[],
  startedAt: number,
  request: TaskStartRequest
): TaskSummary {
  let success = 0;
  let failed = 0;
  let skipped = 0;
  let canceled = 0;
  let originalTotal = 0;
  let compressedTotal = 0;
  for (const result of results) {
    if (result.status === "done") {
      success += 1;
      originalTotal += result.originalSize;
      compressedTotal += result.compressedSize;
    } else if (result.status === "failed") failed += 1;
    else if (result.status === "skipped") skipped += 1;
    else if (result.status === "canceled") canceled += 1;
  }
  const outputDir =
    request.outputDir ??
    (request.entries[0]
      ? path.join(request.entries[0].rootDir, DEFAULT_OUTPUT_DIR_NAME)
      : "");
  return {
    success,
    failed,
    skipped,
    canceled,
    originalTotal,
    compressedTotal,
    durationMs: Date.now() - startedAt,
    outputDir
  };
}
