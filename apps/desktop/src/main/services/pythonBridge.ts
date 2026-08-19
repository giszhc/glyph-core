/**
 * Python 子集化后端桥接（TTC 输入专用）。
 *
 * - 生产：spawn `resources/python-backend/<平台>/subset-ttc(.exe)`（PyInstaller 单文件，自包含）；
 * - dev：spawn `python-backend/.venv/bin/python python-backend/subset_ttc.py`（先跑 pnpm build:python 引导）。
 * - 协议：CLI 子命令 + stdout JSON（见 subset_ttc.py 的 --list / --subset）。
 * - 返回结构与 SubsetWorkerPool.subset 对齐（{ ok, compressedSize }）；失败抛错，
 *   由 processService 统一包装为「字体子集化失败：…」。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { app } from "electron";
import type { TargetFormat, SubsetJobResult } from "@giszhc/glyphcore";

const PLAT_DIR =
  process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
const EXE_NAME = process.platform === "win32" ? "subset-ttc.exe" : "subset-ttc";

/**
 * 全局存活 Python 子进程注册表。
 * 应用退出 / 任务收尾时必须整树清理，否则 subset-ttc.exe（PyInstaller onefile
 * 内部还带一个 python 子进程）会变成孤儿进程常驻用户机器。
 */
const liveChildren = new Set<ChildProcess>();

/** 杀单个子进程整棵树：Windows 用 taskkill /T /F（连带 PyInstaller 内部 python），其余 SIGKILL */
function killProcessTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === "win32") {
      const killer = spawn(
        "taskkill",
        ["/pid", String(child.pid), "/T", "/F"],
        { windowsHide: true, stdio: "ignore" }
      );
      killer.unref();
    } else {
      try {
        child.kill("SIGKILL");
      } catch {
        child.kill();
      }
    }
  } catch {
    /* 进程可能已退出，忽略 */
  }
}

/**
 * 终止全部存活的 Python 后端子进程（应用 before-quit / 任务 finally / 取消时调用）。
 * 与 worker_threads 不同，spawn 出来的子进程不会随主进程退出自动消亡，必须显式清理。
 */
export function terminateAllPythonChildren(): void {
  for (const child of liveChildren) {
    killProcessTree(child);
  }
  liveChildren.clear();
}

/** 解析后端可执行（cmd + 固定前置 args，真正的子命令参数随后拼接）
 *  dev 模式探测顺序：
 *    1) <root>/apps/desktop/python-backend   ← build-python-backend.mjs 实际输出位置（apps/desktop/scripts/ 下，相对 ../python-backend）
 *    2) <root>/python-backend                ← 旧布局兼容（项目根下直接放）
 *  其中 root 取 { process.cwd(), app.getAppPath() } 两个候选（electron-vite dev 时 cwd=项目根，
 *  app.getAppPath() 可能已是 apps/desktop，所以一并探测 dirname 退到项目根）
 *  packaged：直接走 process.resourcesPath（PyInstaller 单文件）。
 */
function resolveBackend(): { cmd: string; baseArgs: string[] } {
  if (app.isPackaged) {
    return {
      cmd: path.join(process.resourcesPath, "python-backend", PLAT_DIR, EXE_NAME),
      baseArgs: []
    };
  }
  const pyExe =
    process.platform === "win32" ? path.join("Scripts", "python.exe") : path.join("bin", "python");
  // 候选根：cwd、appPath、appPath 的父目录（dev 下 app.getAppPath 可能已经是 apps/desktop）
  const roots = new Set<string>([
    process.cwd(),
    app.getAppPath(),
    path.dirname(app.getAppPath())
  ]);
  for (const root of roots) {
    const baseDirs = [
      path.join(root, "apps", "desktop", "python-backend"), // 新布局
      path.join(root, "python-backend") // 旧布局兼容
    ];
    for (const baseDir of baseDirs) {
      const script = path.join(baseDir, "subset_ttc.py");
      if (!existsSync(script)) continue;
      const py = path.join(baseDir, ".venv", pyExe);
      return { cmd: py, baseArgs: [script] };
    }
  }
  throw new Error("未找到 Python 后端：请先运行 pnpm build:python 生成 python-backend/.venv");
}

/** 继承环境但剔除 Electron/Node 相关变量（避免误传给 python；契合 Windows shim 坑） */
function sanitizedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.PYTHONIOENCODING = "utf-8";
  env.PYTHONUTF8 = "1";
  return env;
}

interface SpawnJsonResult {
  ok: boolean;
  /** 解析出的最后一行 JSON（成功时含 ok/数据字段） */
  data?: Record<string, unknown>;
  error?: string;
}

/** spawn 后端并解析 stdout 最后一行 JSON（子命令参数直接拼接在 baseArgs 之后） */
function spawnJson(subArgs: string[], timeoutMs = 180_000): Promise<SpawnJsonResult> {
  return new Promise(resolve => {
    let cmd: string;
    let baseArgs: string[];
    try {
      ({ cmd, baseArgs } = resolveBackend());
    } catch (err) {
      resolve({ ok: false, error: String(err) });
      return;
    }
    const args = [...baseArgs, "--watch-stdin", ...subArgs];
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (r: SpawnJsonResult): void => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };

    let child: ChildProcess;
    try {
      child = spawn(cmd, args, {
        env: sanitizedEnv(),
        windowsHide: true,
        // stdin 保留为管道：父进程退出/崩溃时管道关闭，python 侧读 EOF 自行退出（防孤儿双保险）
        stdio: ["pipe", "pipe", "pipe"]
      });
    } catch (err) {
      finish({ ok: false, error: `无法启动 Python 后端：${String(err)}` });
      return;
    }
    liveChildren.add(child);
    const forget = (): void => {
      liveChildren.delete(child);
    };

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish({ ok: false, error: `Python 后端超时（>${timeoutMs / 1000}s）：${args.join(" ")}` });
    }, timeoutMs);

    child.stdout!.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr!.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", err => {
      clearTimeout(timer);
      forget();
      finish({ ok: false, error: `Python 后端启动失败：${err.message}` });
    });
    child.on("close", code => {
      clearTimeout(timer);
      forget();
      // 取最后一行可解析的 JSON（脚本可能在前几行输出无害 warning，如 meta table dropped）
      const lines = stdout
        .split("\n")
        .map(l => l.trim())
        .filter(Boolean);
      let parsed: Record<string, unknown> | null = null;
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          parsed = JSON.parse(lines[i]) as Record<string, unknown>;
          break;
        } catch {
          /* 非 JSON 行跳过 */
        }
      }
      if (parsed && parsed.ok !== undefined) {
        if (parsed.ok === true) finish({ ok: true, data: parsed });
        else finish({ ok: false, error: String(parsed.error || "Python 后端返回失败") });
      } else {
        finish({
          ok: false,
          error: stderr.trim() || stdout.trim() || `Python 后端异常退出（code=${code}）`
        });
      }
    });
  });
}

export class PythonBridge {
  /** 列出 TTC 内所有 face 名称（扫描/规划阶段展开用） */
  async listFaces(ttcPath: string): Promise<string[]> {
    const res = await spawnJson(["list", ttcPath]);
    if (!res.ok || !Array.isArray(res.data?.faces)) {
      throw new Error(res.error || "无法读取 TTC 字体集合");
    }
    return res.data.faces as string[];
  }

  /** 对 TTC 的指定 face 子集化（返回结构与 SubsetWorkerPool.subset 对齐；失败抛错） */
  async subset(
    inputPath: string,
    faceIndex: number,
    outputPath: string,
    chars: string,
    targetFormat: TargetFormat,
    _signal?: AbortSignal
  ): Promise<SubsetJobResult> {
    const res = await spawnJson([
      "subset",
      inputPath,
      "--face",
      String(faceIndex),
      "--text",
      chars ?? "",
      "--out",
      outputPath,
      "--fmt",
      targetFormat
    ]);
    if (!res.ok) {
      throw new Error(res.error || "字体子集化失败");
    }
    return { ok: true, compressedSize: Number(res.data?.compressed_size ?? 0) };
  }
}
