import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors.js";
import { planOutput, planOutputs, resolveTargetExt } from "../output.js";
import { TARGET_FORMAT_MAP } from "../constants.js";
import type { OutputExt } from "../types.js";

const never = () => false;

describe("resolveTargetExt", () => {
  it("显式输出格式优先", () => {
    expect(resolveTargetExt("a.ttf", ".woff2")).toBe(".woff2");
    expect(resolveTargetExt("a.otf", TARGET_FORMAT_MAP.woff)).toBe(".woff");
  });

  it("null 时保持原扩展名（小写化）", () => {
    expect(resolveTargetExt("a.TTF", null)).toBe(".ttf");
    expect(resolveTargetExt("b.Woff2", null)).toBe(".woff2");
  });
});

describe("planOutput - flat 模式", () => {
  it("输出到 outDir/<base><ext>", () => {
    const result = planOutput(
      { input: path.join("src", "子目录", "方正黑体.ttf"), outDir: "out", mode: "flat", ext: null },
      undefined,
      never
    );
    expect(result).toBe(path.join("out", "方正黑体.ttf"));
  });

  it("显式转换扩展名（ttf → woff2）", () => {
    const result = planOutput(
      { input: "a.ttf", outDir: "out", mode: "flat", ext: ".woff2" },
      undefined,
      never
    );
    expect(result).toBe(path.join("out", "a.woff2"));
  });
});

describe("planOutput - preserve 模式", () => {
  it("保留相对 baseDir 的子目录结构", () => {
    const base = path.resolve("root");
    const input = path.join(base, "sub", "deep", "思源黑体.otf");
    const result = planOutput(
      { input, outDir: "out", mode: "preserve", ext: null, baseDir: base },
      undefined,
      never
    );
    expect(result).toBe(path.join("out", "sub", "deep", "思源黑体.otf"));
  });

  it("baseDir 之外的输入退化为顶层", () => {
    const result = planOutput(
      {
        input: path.resolve("elsewhere", "x.ttf"),
        outDir: "out",
        mode: "preserve",
        ext: null,
        baseDir: path.resolve("root")
      },
      undefined,
      never
    );
    expect(result).toBe(path.join("out", "x.ttf"));
  });
});

describe("planOutput - 去重", () => {
  it("同批重名追加 -1/-2", () => {
    const taken = new Set<string>();
    const first = planOutput(
      { input: path.join("a", "font.ttf"), outDir: "out", mode: "flat", ext: ".woff2" as OutputExt, dedup: true },
      taken,
      never
    );
    const second = planOutput(
      { input: path.join("b", "font.ttf"), outDir: "out", mode: "flat", ext: ".woff2" as OutputExt, dedup: true },
      taken,
      never
    );
    expect(first).toBe(path.join("out", "font.woff2"));
    expect(second).toBe(path.join("out", "font-1.woff2"));
  });

  it("磁盘已存在也追加序号", () => {
    const existsOnDisk = (p: string) => path.basename(p) === "font.woff2";
    const result = planOutput(
      { input: path.join("a", "font.ttf"), outDir: "out", mode: "flat", ext: ".woff2" as OutputExt, dedup: true },
      new Set(),
      existsOnDisk
    );
    expect(result).toBe(path.join("out", "font-1.woff2"));
  });

  it("dedup=false 保持覆盖行为", () => {
    const taken = new Set<string>();
    const a = planOutput(
      { input: path.join("a", "font.ttf"), outDir: "out", mode: "flat", ext: ".woff2" as OutputExt },
      taken,
      never
    );
    const b = planOutput(
      { input: path.join("b", "font.ttf"), outDir: "out", mode: "flat", ext: ".woff2" as OutputExt },
      taken,
      never
    );
    expect(a).toBe(b);
  });
});

describe("planOutput - 永不覆盖源字体", () => {
  it("输出等于输入时抛错", () => {
    const input = path.resolve("out", "a.ttf");
    expect(() =>
      planOutput(
        { input, outDir: path.resolve("out"), mode: "flat", ext: null },
        undefined,
        never
      )
    ).toThrow(ConfigError);
  });

  it("dedup=true 时通过序号避开源字体路径", () => {
    const input = path.resolve("out", "a.ttf");
    const result = planOutput(
      { input, outDir: path.resolve("out"), mode: "flat", ext: null, dedup: true },
      new Set(),
      p => path.resolve(p) === input
    );
    expect(result).toBe(path.resolve("out", "a-1.ttf"));
  });
});

describe("planOutputs", () => {
  it("批量规划保证全局唯一", () => {
    const requests = ["a", "b", "c"].map(dir => ({
      input: path.join(dir, "font.ttf"),
      outDir: "out",
      mode: "flat" as const,
      ext: ".woff2" as OutputExt,
      dedup: true
    }));
    const result = planOutputs(requests, never);
    const outputs = [...result.values()];
    expect(new Set(outputs).size).toBe(3);
  });
});
