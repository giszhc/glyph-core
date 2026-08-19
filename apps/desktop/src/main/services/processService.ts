/**
 * 字体子集化任务编排：扫描 → 输出规划 → 并发队列 → 进度/结果事件。
 * 全部在主进程执行，渲染进程只收事件。
 */
import path from "node:path";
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
    return entries;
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
      input: entry.absolutePath,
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
    const pool = new SubsetWorkerPool(request.concurrency);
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
            const output = outputPlan.get(entry.absolutePath);
            if (!output) {
              return {
                input: entry.absolutePath,
                output: "",
                status: "failed",
                originalSize: entry.size,
                compressedSize: 0,
                error: "无法规划输出路径"
              };
            }
            try {
              logInfo("item", `开始处理：${entry.absolutePath}`);
              // 重活交给 worker 线程（读取 + 子集化 + 写出）
              const res = await pool.subset(
                entry.absolutePath,
                output,
                chars,
                targetFormat,
                signal
              );
              logInfo("item", `子集化完成：${output}`);
              logInfo("item", `产物大小：${res.compressedSize} 字节`);
              return {
                input: entry.absolutePath,
                output,
                status: "done",
                originalSize: entry.size,
                compressedSize: res.compressedSize ?? 0,
                charCount
              };
            } catch (error) {
              if (isAbortError(error)) {
                return {
                  input: entry.absolutePath,
                  output,
                  status: "canceled",
                  originalSize: entry.size,
                  compressedSize: 0
                };
              }
              logCrash("item", error);
              const msg = error instanceof Error ? error.message : String(error);
              return {
                input: entry.absolutePath,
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
      }

      // 修复：队列对"未启动"的任务标为 canceled，但其 input 为空（队列不感知
      // absolutePath），渲染层无法据此定位条目，会导致取消后这些条目卡在 pending，
      // 进而文件夹聚合行的"处理中"图标一直转圈。这里用 entries[i].absolutePath
      // 统一回填 key。
      results = results.map((r, i) =>
        r.input ? r : { ...r, input: request.entries[i]?.absolutePath ?? r.input }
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
  }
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
