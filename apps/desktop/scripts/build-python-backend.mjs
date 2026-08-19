#!/usr/bin/env node
/**
 * 构建 Python 子集化后端（PyInstaller 单文件）。
 *
 * 特性：
 * - 自动引导 venv（python-backend/.venv），无需用户预装 Python 依赖；
 * - 在系统临时目录构建，避开 Windows 中文路径下 PyInstaller 解析不到脚本的问题；
 * - 产物输出到 python-backend/dist/<平台>/subset-ttc[.exe]，
 *   供 electron-builder 的 extraResources 打进安装包 resources/。
 *
 * 用法：
 *   node scripts/build-python-backend.mjs [--force]
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(__dirname, "..", "python-backend");
const entry = path.join(backendDir, "subset_ttc.py");

const plat = process.platform; // win32 | darwin | linux
const platDir = plat === "win32" ? "win32" : plat === "darwin" ? "darwin" : "linux";
const outName = plat === "win32" ? "subset-ttc.exe" : "subset-ttc";
const distDir = path.join(backendDir, "dist", platDir);
const outPath = path.join(distDir, outName);

const venvDir = path.join(backendDir, ".venv");
const pyExe =
  plat === "win32"
    ? path.join(venvDir, "Scripts", "python.exe")
    : path.join(venvDir, "bin", "python");
const basePy = plat === "win32" ? "python" : "python3";

const force = process.argv.includes("--force");

function run(cmd, args, opts = {}) {
  console.log(`\n$ ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { stdio: "inherit", ...opts });
}

try {
  if (!existsSync(entry)) {
    console.error(`❌ 未找到后端脚本：${entry}`);
    process.exit(1);
  }

  // 1) venv 引导（首次运行自动创建；pip 幂等，已装时秒过）
  if (!existsSync(pyExe)) {
    console.log("⏳ 首次运行：创建 venv（仅此一次）…");
    run(basePy, ["-m", "venv", venvDir]);
  }
  run(pyExe, [
    "-m", "pip", "install", "--quiet", "--disable-pip-version-check",
    "pyinstaller", "fonttools", "brotli",
  ]);

  // 2) 增量判断：产物比脚本新则跳过（--force 强制重建）
  if (!force && existsSync(outPath) && statSync(outPath).mtimeMs >= statSync(entry).mtimeMs) {
    console.log(`✅ Python 后端已是最新：${outPath}（--force 可强制重建）`);
    process.exit(0);
  }

  // 3) 在系统临时目录构建（Win 中文路径下 PyInstaller 会解析不到脚本）
  const tmp = mkdtempSync(path.join(os.tmpdir(), "glyphcore-py-"));
  try {
    const tmpEntry = path.join(tmp, "subset_ttc.py");
    copyFileSync(entry, tmpEntry);
    run(pyExe, [
      "-m", "PyInstaller",
      "--onefile", "--name", "subset-ttc",
      "--hidden-import", "brotli",
      "--distpath", path.join(tmp, "dist"),
      "--workpath", path.join(tmp, "build"),
      "--specpath", tmp,
      tmpEntry,
    ]);
    mkdirSync(distDir, { recursive: true });
    copyFileSync(path.join(tmp, "dist", outName), outPath);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`✅ Python 后端构建完成：${outPath}`);
} catch (err) {
  console.error("❌ Python 后端构建失败：", err.message);
  process.exit(1);
}
