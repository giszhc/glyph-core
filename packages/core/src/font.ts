/**
 * 字体子集化核心：基于 subset-font（HarfBuzz WASM，纯 JS 无外部二进制）。
 * - 输入：ttf/otf/woff/woff2 字体文件 + 一段字符文本；
 * - 输出：sfnt(ttf)/woff/woff2 子集字体文件；
 * - 错误统一包装为 ConfigError（中文，三阶段：读取 / 子集化 / 写入）。
 */
import fs from "node:fs";
import path from "node:path";
import subsetFont from "subset-font";
import fontverter from "fontverter";
import { ConfigError } from "./errors.js";
import type { TargetFormat } from "./types.js";

/** 字符集文本长度上限（防超大文本拖垮 WASM 内存） */
export const MAX_CHARS_LENGTH = 100_000;

/** 按 Unicode 去重后统计字符数 */
export function countUniqueChars(text: string): number {
  return new Set(Array.from(text)).size;
}

/**
 * 对单个字体文件执行子集化。
 * @param inputPath  源字体绝对路径（ttf/otf/woff/woff2）
 * @param outputPath 输出文件绝对路径（扩展名须与 targetFormat 匹配）
 * @param text       需要保留的字符集文本
 * @param targetFormat 输出格式：sfnt / woff / woff2
 */
export async function subsetFontToFile(
  inputPath: string,
  outputPath: string,
  text: string,
  targetFormat: TargetFormat
): Promise<void> {
  let inputBuffer: Buffer;
  try {
    inputBuffer = await fs.promises.readFile(inputPath);
  } catch (error) {
    throw new ConfigError(
      `读取字体文件失败：${error instanceof Error ? error.message : String(error)}`
    );
  }

  const chars = text.trim();
  let outputBuffer: Buffer;

  if (chars.length === 0) {
    // 字符集留空：直接把整个字体转换到目标格式（不做子集化）
    try {
      outputBuffer = await fontverter.convert(inputBuffer, targetFormat);
    } catch (error) {
      throw new ConfigError(
        `字体转换失败：${error instanceof Error ? error.message : String(error)}`
      );
    }
  } else {
    if (chars.length > MAX_CHARS_LENGTH) {
      throw new ConfigError(`字符集文本过长（最多 ${MAX_CHARS_LENGTH} 字）`);
    }
    try {
      outputBuffer = await subsetFont(inputBuffer, chars, { targetFormat });
    } catch (error) {
      throw new ConfigError(
        `字体子集化失败：${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  try {
    await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.promises.writeFile(outputPath, outputBuffer);
  } catch (error) {
    throw new ConfigError(
      `写入输出文件失败：${error instanceof Error ? error.message : String(error)}`
    );
  }
}
