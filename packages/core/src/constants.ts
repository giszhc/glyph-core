import type { OutputExt, SupportedExt, TargetFormat } from "./types.js";

export const DEFAULT_CONCURRENCY = 2;
export const MIN_CONCURRENCY = 1;
export const MAX_CONCURRENCY = 4;

export const SUPPORTED_EXTS: SupportedExt[] = [".ttf", ".otf", ".woff", ".woff2", ".ttc"];

/** 默认输出子目录名（桌面端：源目录旁 subset） */
export const DEFAULT_OUTPUT_DIR_NAME = "subset";

/** 支持的子集化目标格式（subset-font targetFormat） */
export const TARGET_FORMATS: TargetFormat[] = ["sfnt", "woff", "woff2"];

/** targetFormat → 输出扩展名 */
export const TARGET_FORMAT_MAP: Record<TargetFormat, OutputExt> = {
  sfnt: ".ttf",
  woff: ".woff",
  woff2: ".woff2"
};

/** 兼容别名：'truetype' 等价 'sfnt'（subset-font 官方别名） */
export const TARGET_FORMAT_ALIASES: Record<string, TargetFormat> = {
  truetype: "sfnt",
  ttf: "sfnt"
};
