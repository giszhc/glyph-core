/**
 * 子集化 worker 线程池：
 * - subset-font / fontverter 的 WASM 是**同步**计算，直接在主进程跑会长时间阻塞事件循环，
 *   导致「开始处理」后界面像卡死、取消要等当前字体算完才生效。
 * - 这里把单个字体的读取 + 子集化 + 写出下放给 worker_threads，主进程只收发事件与汇总，
 *   窗口保持流畅、取消即时响应。
 * - 用 eval 字符串（而非独立 worker 文件）规避 asar 打包后脚本路径不可执行的问题；
 *   subset-font / fontverter / harfbuzzjs 已在 electron.vite.config 中 external 并在
 *   electron-builder 中 asarUnpack，worker 内 require 可在生产环境解析到真实文件。
 */
import { Worker } from "node:worker_threads";
import path from "node:path";
import { AbortError } from "./errors.js";
import type { TargetFormat } from "./types.js";

export interface SubsetJobResult {
  ok: boolean;
  compressedSize?: number;
  error?: string;
}

interface PendingJob {
  id: number;
  inputPath: string;
  outputPath: string;
  chars: string;
  targetFormat: TargetFormat;
}

interface ActiveJob {
  resolve: (r: SubsetJobResult) => void;
  reject: (e: unknown) => void;
  signal?: AbortSignal;
}

const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { createRequire } = require("node:module");
const fs = require("node:fs");
const path = require("node:path");
// 用 createRequire 锚定到 asar.unpacked/node_modules，让 worker 在 Electron 生产环境
// （cwd=/，常规 require 找不到依赖）也能解析到真实 fs 上的 subset-font/fontverter。
// dev 模式下锚定到项目根 node_modules，同样可靠。
const npmRequire = createRequire(workerData.npmAnchor);
const subsetFont = npmRequire("subset-font");
const fontverter = npmRequire("fontverter");

async function run(job) {
  const inputBuffer = fs.readFileSync(job.inputPath);
  const chars = (job.chars || "").trim();
  let outputBuffer;
  if (chars.length === 0) {
    outputBuffer = await fontverter.convert(inputBuffer, job.targetFormat);
  } else {
    outputBuffer = await subsetFont(inputBuffer, chars, { targetFormat: job.targetFormat });
  }
  fs.mkdirSync(path.dirname(job.outputPath), { recursive: true });
  fs.writeFileSync(job.outputPath, outputBuffer);
  return outputBuffer.length;
}

parentPort.on("message", async (job) => {
  try {
    const size = await run(job);
    parentPort.postMessage({ id: job.id, ok: true, compressedSize: size });
  } catch (e) {
    parentPort.postMessage({ id: job.id, ok: false, error: String((e && e.stack) || e) });
  }
});
`;

export interface SubsetWorkerPoolOptions {
  /** 锚定到 node_modules 子目录的虚拟文件路径，用于 createRequire 解析 npm 依赖。
   *  dev：项目根 node_modules 下的任意文件（通常 `path.join(rootNodeModules, 'x.js')`）。
   *  生产（Electron）：`app.asar.unpacked/node_modules` 下的任意文件名（Unpacked 路径为真实 fs）。 */
  nodeModulesDir: string;
}

export class SubsetWorkerPool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private queue: Array<{ job: PendingJob; active: ActiveJob }> = [];
  private nextId = 1;
  private terminated = false;

  constructor(public readonly size: number, private readonly options: SubsetWorkerPoolOptions) {
    const n = Math.max(1, Math.min(size, 8));
    const npmAnchor = path.join(options.nodeModulesDir, "_anchor.js");
    for (let i = 0; i < n; i++) {
      const w = new Worker(WORKER_SOURCE, { eval: true, workerData: { npmAnchor } });
      w.on("message", (res: { id: number; ok: boolean; compressedSize?: number; error?: string }) =>
        this.handleMessage(w, res)
      );
      w.on("error", (err: Error) => this.handleError(w, err));
      this.workers.push(w);
      this.idle.push(w);
    }
  }

  subset(
    inputPath: string,
    outputPath: string,
    chars: string,
    targetFormat: TargetFormat,
    signal?: AbortSignal
  ): Promise<SubsetJobResult> {
    return new Promise((resolve, reject) => {
      if (this.terminated) {
        reject(new Error("worker 池已终止"));
        return;
      }
      if (signal?.aborted) {
        reject(new AbortError());
        return;
      }
      const job: PendingJob = {
        id: this.nextId++,
        inputPath,
        outputPath,
        chars,
        targetFormat
      };
      this.queue.push({ job, active: { resolve, reject, signal } });
      this.pump();
    });
  }

  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const w = this.idle.pop() as Worker;
      const item = this.queue.shift() as { job: PendingJob; active: ActiveJob };
      // 排队期间被取消：不再下发，直接标记取消（进行中的任务无法中断 WASM）
      if (item.active.signal?.aborted) {
        this.idle.push(w);
        item.active.reject(new AbortError());
        continue;
      }
      (w as unknown as { __active: ActiveJob }).__active = item.active;
      w.postMessage(item.job);
    }
  }

  private handleMessage(
    w: Worker,
    res: { id: number; ok: boolean; compressedSize?: number; error?: string }
  ): void {
    const slot = w as unknown as { __active?: ActiveJob };
    const active = slot.__active;
    this.idle.push(w);
    if (!active) {
      this.pump();
      return;
    }
    slot.__active = undefined;
    if (res.ok) active.resolve({ ok: true, compressedSize: res.compressedSize });
    else active.reject(new Error(res.error || "字体子集化失败"));
    this.pump();
  }

  private handleError(w: Worker, err: Error): void {
    const slot = w as unknown as { __active?: ActiveJob };
    const active = slot.__active;
    this.idle.push(w);
    if (active) {
      slot.__active = undefined;
      active.reject(err);
    }
    this.pump();
  }

  terminate(): void {
    this.terminated = true;
    for (const w of this.workers) {
      try {
        w.terminate();
      } catch {
        /* ignore */
      }
    }
    this.workers = [];
    this.idle = [];
    this.queue = [];
  }
}
