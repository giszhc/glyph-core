/** 用户取消 */
export class AbortError extends Error {
  constructor(message = "任务已取消") {
    super(message);
    this.name = "AbortError";
  }
}

/** 参数不合法 / 处理失败（中文提示，直接展示给用户） */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof AbortError ||
    (error instanceof Error && error.name === "AbortError")
  );
}
