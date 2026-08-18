import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSupportedFont, scanPathsAsync } from "../scan.js";

let root: string;

beforeAll(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "glyph-scan-"));
  const sub = path.join(root, "子 目录");
  await fs.promises.mkdir(sub, { recursive: true });
  // 占位字体内容（仅测扫描，不解析内容）
  await fs.promises.writeFile(path.join(root, "方正黑体.ttf"), Buffer.from("font"));
  await fs.promises.writeFile(path.join(root, "b.OTF"), Buffer.from("font"));
  await fs.promises.writeFile(path.join(root, "note.txt"), "text");
  await fs.promises.writeFile(path.join(sub, "nested.woff2"), Buffer.from("font"));
});

afterAll(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
});

describe("isSupportedFont", () => {
  it("大小写不敏感识别 ttf/otf/woff/woff2", () => {
    expect(isSupportedFont("a.ttf")).toBe(true);
    expect(isSupportedFont("a.TTF")).toBe(true);
    expect(isSupportedFont("a.otf")).toBe(true);
    expect(isSupportedFont("a.woff")).toBe(true);
    expect(isSupportedFont("a.woff2")).toBe(true);
  });

  it("非字体格式被过滤", () => {
    expect(isSupportedFont("a.txt")).toBe(false);
    expect(isSupportedFont("a.png")).toBe(false);
    expect(isSupportedFont("a.jpg")).toBe(false);
  });
});

describe("scanPathsAsync", () => {
  it("目录非递归：只扫顶层字体", async () => {
    const entries = await scanPathsAsync([root], { recursive: false });
    const names = entries.map(e => e.fileName).sort();
    expect(names).toEqual(["b.OTF", "方正黑体.ttf"]);
  });

  it("目录递归：包含子目录，rootDir 为拖入目录", async () => {
    const entries = await scanPathsAsync([root], { recursive: true });
    expect(entries).toHaveLength(3);
    expect(entries.every(e => e.rootDir === root)).toBe(true);
    expect(entries.some(e => e.fileName === "nested.woff2")).toBe(true);
  });

  it("文件 + 所在目录同时传入时去重", async () => {
    const entries = await scanPathsAsync(
      [path.join(root, "方正黑体.ttf"), root],
      { recursive: false }
    );
    const count = entries.filter(e => e.fileName === "方正黑体.ttf").length;
    expect(count).toBe(1);
  });

  it("不存在的路径与非字体文件被跳过", async () => {
    const entries = await scanPathsAsync(
      [path.join(root, "不存在.ttf"), path.join(root, "note.txt")],
      { recursive: false }
    );
    expect(entries).toHaveLength(0);
  });

  it("AbortSignal 提前终止", async () => {
    const controller = new AbortController();
    controller.abort();
    const entries = await scanPathsAsync([root], { recursive: true }, {
      signal: controller.signal
    });
    expect(entries).toHaveLength(0);
  });
});
