/**
 * IPC 入参校验单测：非法输入必须被拒绝（中文 ConfigError）。
 */
import { describe, expect, it } from "vitest";
import {
  assertAbsolutePath,
  validateChars,
  validateFeedbackRequest,
  validateScanRequest,
  validateSettingsPatch,
  validateTargetFormat,
  validateTaskId,
  validateTaskStartRequest,
  validateWindowControl
} from "../validate";

const abs = process.platform === "win32" ? "C:\\tmp\\font.ttf" : "/tmp/font.ttf";

function entry(overrides: Record<string, unknown> = {}) {
  return {
    absolutePath: abs,
    fileName: "font.ttf",
    baseName: "font",
    ext: ".ttf",
    size: 100,
    mtimeMs: 1,
    rootDir: process.platform === "win32" ? "C:\\tmp" : "/tmp",
    ...overrides
  };
}

describe("assertAbsolutePath", () => {
  it("接受绝对路径", () => {
    expect(() => assertAbsolutePath(abs, "路径")).not.toThrow();
  });

  it.each(["", "relative/font.ttf", "font.ttf", "..\\b.ttf"])(
    "拒绝相对/空路径 %s",
    p => {
      expect(() => assertAbsolutePath(p, "路径")).toThrow();
    }
  );

  it("拒绝包含空字节的路径", () => {
    expect(() => assertAbsolutePath(`${abs}\0x`, "路径")).toThrow();
  });

  it("拒绝非字符串", () => {
    expect(() => assertAbsolutePath(123 as unknown as string, "路径")).toThrow();
  });
});

describe("validateScanRequest", () => {
  it("接受合法请求", () => {
    expect(() =>
      validateScanRequest({ paths: [abs], recursive: true })
    ).not.toThrow();
  });

  it("拒绝空路径数组", () => {
    expect(() => validateScanRequest({ paths: [], recursive: true })).toThrow();
  });

  it("拒绝非对象", () => {
    expect(() => validateScanRequest(null)).toThrow();
    expect(() => validateScanRequest("x")).toThrow();
  });

  it("拒绝 recursive 非布尔", () => {
    expect(() =>
      validateScanRequest({ paths: [abs], recursive: "yes" })
    ).toThrow();
  });
});

describe("validateTargetFormat", () => {
  it("接受 sfnt/woff/woff2", () => {
    expect(validateTargetFormat("sfnt")).toBe("sfnt");
    expect(validateTargetFormat("woff")).toBe("woff");
    expect(validateTargetFormat("woff2")).toBe("woff2");
  });

  it("拒绝非法格式", () => {
    for (const bad of ["otf", "eot", "", null, undefined, 42]) {
      expect(() => validateTargetFormat(bad)).toThrow();
    }
  });
});

describe("validateChars", () => {
  it("接受非空文本并去除首尾空白", () => {
    expect(validateChars("  你好世界  ")).toBe("你好世界");
  });

  it("拒绝非字符串字符集", () => {
    expect(() => validateChars(42 as unknown as string)).toThrow();
  });

  it("允许空 / 全空白字符集（空 = 转换整个字体，不做子集化）", () => {
    expect(validateChars("")).toBe("");
    expect(validateChars("   ")).toBe("");
  });

  it("拒绝超长文本（>100000）", () => {
    expect(() => validateChars("字".repeat(100001))).toThrow();
  });
});

describe("validateTaskStartRequest", () => {
  const good = {
    entries: [entry()],
    chars: "你好世界",
    targetFormat: "woff2",
    outputDir: null,
    mode: "preserve",
    concurrency: 2
  };

  it("接受合法请求", () => {
    expect(() => validateTaskStartRequest(good)).not.toThrow();
  });

  it("拒绝空 entries", () => {
    expect(() => validateTaskStartRequest({ ...good, entries: [] })).toThrow();
  });

  it("接受空字符集（空 = 转换整个字体）", () => {
    expect(() => validateTaskStartRequest({ ...good, chars: "" })).not.toThrow();
  });

  it("拒绝非法 targetFormat", () => {
    expect(() =>
      validateTaskStartRequest({ ...good, targetFormat: "otf" })
    ).toThrow();
  });

  it("拒绝不支持的字体扩展名", () => {
    expect(() =>
      validateTaskStartRequest({
        ...good,
        entries: [entry({ ext: ".png", fileName: "a.png" })]
      })
    ).toThrow();
  });

  it("拒绝非法 mode", () => {
    expect(() => validateTaskStartRequest({ ...good, mode: "hybrid" })).toThrow();
  });

  it("拒绝越界并发", () => {
    expect(() => validateTaskStartRequest({ ...good, concurrency: 0 })).toThrow();
    expect(() => validateTaskStartRequest({ ...good, concurrency: 9 })).toThrow();
  });

  it("拒绝相对路径 entry", () => {
    expect(() =>
      validateTaskStartRequest({
        ...good,
        entries: [entry({ absolutePath: "font.ttf" })]
      })
    ).toThrow();
  });
});

describe("validateSettingsPatch", () => {
  it("接受合法 patch", () => {
    expect(() =>
      validateSettingsPatch({ targetFormat: "woff", theme: "dark" })
    ).not.toThrow();
  });

  it("拒绝未知键", () => {
    expect(() => validateSettingsPatch({ hacker: true })).toThrow();
  });

  it("拒绝非法主题", () => {
    expect(() => validateSettingsPatch({ theme: "blue" })).toThrow();
  });

  it("拒绝非法 targetFormat", () => {
    expect(() => validateSettingsPatch({ targetFormat: "ico" })).toThrow();
  });
});

describe("validateWindowControl", () => {
  it.each(["min", "max", "close"])("接受 %s", action => {
    expect(() => validateWindowControl({ action })).not.toThrow();
  });

  it("拒绝非法 action", () => {
    expect(() => validateWindowControl({ action: "destroy" })).toThrow();
  });
});

describe("validateTaskId", () => {
  it("接受 task-123", () => {
    expect(() => validateTaskId("task-123")).not.toThrow();
  });

  it.each(["", "task-", "abc", "task-1x", "../etc"])("拒绝 %s", id => {
    expect(() => validateTaskId(id)).toThrow();
  });
});

describe("validateFeedbackRequest", () => {
  const good = { name: "小李", email: "li@example.com", content: "很好用，希望能加一个深色图标。" };

  it("接受合法反馈", () => {
    expect(() => validateFeedbackRequest(good)).not.toThrow();
  });

  it("自动去除首尾空白", () => {
    const result = validateFeedbackRequest({
      name: " 小李 ",
      email: " li@example.com ",
      content: " 内容 "
    });
    expect(result).toEqual({ name: "小李", email: "li@example.com", content: "内容" });
  });

  it("拒绝缺少称呼 / 邮箱 / 内容", () => {
    expect(() => validateFeedbackRequest({ ...good, name: "" })).toThrow();
    expect(() => validateFeedbackRequest({ ...good, email: "" })).toThrow();
    expect(() => validateFeedbackRequest({ ...good, content: "" })).toThrow();
  });

  it("拒绝非法邮箱", () => {
    for (const email of ["abc", "a@b", "a b@c.com", "@x.com", "x@.com"]) {
      expect(() => validateFeedbackRequest({ ...good, email })).toThrow();
    }
  });

  it("拒绝超过 500 字的反馈内容", () => {
    expect(() =>
      validateFeedbackRequest({ ...good, content: "字".repeat(501) })
    ).toThrow();
  });

  it("接受恰好 500 字", () => {
    expect(() =>
      validateFeedbackRequest({ ...good, content: "字".repeat(500) })
    ).not.toThrow();
  });

  it("拒绝称呼过长 / 非对象", () => {
    expect(() => validateFeedbackRequest({ ...good, name: "名".repeat(31) })).toThrow();
    expect(() => validateFeedbackRequest(null)).toThrow();
    expect(() => validateFeedbackRequest("x")).toThrow();
  });
});
