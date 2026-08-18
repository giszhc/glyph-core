/**
 * 支持的输入字体格式白名单（稳定可靠优先）：
 * ttf/otf 为 TrueType/OpenType 原始格式；woff/woff2 为 Web 封装格式，
 * subset-font（HarfBuzz WASM）均可直接读取并子集化。
 */
export type SupportedExt = ".ttf" | ".otf" | ".woff" | ".woff2";

/** 输出格式：subset-font 的 targetFormat 对应的扩展名 */
export type OutputExt = ".ttf" | ".woff" | ".woff2";

/** 输出目录模式：flat 拍平 / preserve 保留相对结构 */
export type OutputMode = "flat" | "preserve";

/** 子集化目标格式（subset-font targetFormat；'truetype' 为 'sfnt' 别名） */
export type TargetFormat = "sfnt" | "woff" | "woff2";

export interface FileEntry {
  absolutePath: string;
  /** 文件名（含扩展名） */
  fileName: string;
  /** 不含扩展名的基础名 */
  baseName: string;
  ext: SupportedExt;
  /** 字节 */
  size: number;
  mtimeMs: number;
  /** 所属扫描根目录（目录拖入时用于计算相对路径），文件直接添加时为其所在目录 */
  rootDir: string;
  /** true 表示来自文件夹扫描（用于 UI 按文件夹聚合展示） */
  fromDir?: boolean;
}

export type TaskStatus =
  | "pending"
  | "processing"
  | "done"
  | "skipped"
  | "failed"
  | "canceled";

export interface TaskResult {
  input: string;
  output: string;
  status: TaskStatus;
  originalSize: number;
  compressedSize: number;
  /** 子集化后保留的字符数（去重后）；图片场景无此字段 */
  charCount?: number;
  error?: string;
}

export interface ScanOptions {
  recursive: boolean;
}

export interface QueueOptions {
  concurrency: number;
  signal?: AbortSignal;
}
