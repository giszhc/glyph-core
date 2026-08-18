import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors.js";
import {
  validateConcurrency,
  validateTargetFormat
} from "../options.js";

describe("validateTargetFormat", () => {
  it("接受 sfnt/woff/woff2", () => {
    expect(validateTargetFormat("sfnt")).toBe("sfnt");
    expect(validateTargetFormat("woff")).toBe("woff");
    expect(validateTargetFormat("woff2")).toBe("woff2");
  });

  it("大小写不敏感", () => {
    expect(validateTargetFormat("WOFF2")).toBe("woff2");
    expect(validateTargetFormat("Sfnt")).toBe("sfnt");
  });

  it("兼容别名 truetype/ttf → sfnt", () => {
    expect(validateTargetFormat("truetype")).toBe("sfnt");
    expect(validateTargetFormat("ttf")).toBe("sfnt");
  });

  it("拒绝非法格式", () => {
    for (const bad of ["otf", "eot", "", null, undefined, 42]) {
      expect(() => validateTargetFormat(bad)).toThrow(ConfigError);
    }
  });
});

describe("validateConcurrency", () => {
  it("接受 1-4", () => {
    expect(validateConcurrency(1)).toBe(1);
    expect(validateConcurrency(4)).toBe(4);
  });

  it("拒绝越界", () => {
    for (const bad of [0, 5, 2.5, "x"]) {
      expect(() => validateConcurrency(bad)).toThrow(ConfigError);
    }
  });
});
