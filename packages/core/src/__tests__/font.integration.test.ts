/**
 * core 集成测试：用系统真实字体验证 subsetFontToFile 完整链路
 * （读取 → HarfBuzz WASM 子集化 → 写文件，等价主进程 processService 的调用契约）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { subsetFontToFile, countUniqueChars } from "../font.js";
import { TARGET_FORMAT_MAP } from "../constants.js";

const SYSTEM_FONTS = [
  "C:\\Windows\\Fonts\\simhei.ttf",
  "C:\\Windows\\Fonts\\arial.ttf",
  "C:\\Windows\\Fonts\\segoeui.ttf"
];

let root: string;
let inputFont: string;

beforeAll(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "glyph-core-"));
  const found = SYSTEM_FONTS.find(f => fs.existsSync(f));
  if (!found) throw new Error("未找到系统字体（ttf）");
  inputFont = found;
});

afterAll(async () => {
  await fs.promises.rm(root, { recursive: true, force: true }).catch(() => {});
});

describe("subsetFontToFile（真实字体链路）", () => {
  const text = "你好世界，字域引擎 GlyphCore 字体子集化测试 0123456789";

  it("三种目标格式均产出有效文件且体积显著小于源字体", async () => {
    const originalSize = fs.statSync(inputFont).size;
    for (const format of ["sfnt", "woff", "woff2"] as const) {
      const out = path.join(root, `out.${TARGET_FORMAT_MAP[format]}`);
      await subsetFontToFile(inputFont, out, text, format);
      const stat = fs.statSync(out);
      expect(stat.size).toBeGreaterThan(0);
      expect(stat.size).toBeLessThan(originalSize);
    }
  });

  it("countUniqueChars 去重计数", () => {
    expect(countUniqueChars("你好你好")).toBe(2);
    expect(countUniqueChars("aabbcc")).toBe(3);
    expect(countUniqueChars("")).toBe(0);
  });

  it("读取不存在的字体文件抛中文 ConfigError", async () => {
    await expect(
      subsetFontToFile(path.join(root, "不存在.ttf"), path.join(root, "o.ttf"), "测试", "woff2")
    ).rejects.toThrow("读取字体文件失败");
  });

  it("超长字符集抛 ConfigError", async () => {
    await expect(
      subsetFontToFile(inputFont, path.join(root, "o.ttf"), "字".repeat(100_001), "woff2")
    ).rejects.toThrow("字符集文本过长");
  });
});
