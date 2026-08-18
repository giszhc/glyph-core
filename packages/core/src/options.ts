import { ConfigError } from "./errors.js";
import {
  MAX_CONCURRENCY,
  MIN_CONCURRENCY,
  TARGET_FORMATS,
  TARGET_FORMAT_ALIASES
} from "./constants.js";
import type { TargetFormat } from "./types.js";

/** 校验并归一化目标格式；非法抛 ConfigError */
export function validateTargetFormat(value: unknown): TargetFormat {
  if (typeof value !== "string") throw new ConfigError("输出格式无效");
  const raw = value.toLowerCase();
  if (TARGET_FORMATS.includes(raw as TargetFormat)) return raw as TargetFormat;
  const alias = TARGET_FORMAT_ALIASES[raw];
  if (alias) return alias;
  throw new ConfigError("输出格式仅支持 ttf（sfnt）、woff 或 woff2");
}

export function validateConcurrency(value: unknown): number {
  const concurrency = Number(value);
  if (
    !Number.isInteger(concurrency) ||
    concurrency < MIN_CONCURRENCY ||
    concurrency > MAX_CONCURRENCY
  ) {
    throw new ConfigError(
      `并发数必须是 ${MIN_CONCURRENCY} 到 ${MAX_CONCURRENCY} 之间的整数`
    );
  }
  return concurrency;
}
