import { describe, expect, it } from "vitest";
import { grayscaleSvg } from "../svg.js";

describe("grayscaleSvg", () => {
  it("注入灰度滤镜并包裹 <g filter>", () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect fill="red"/></svg>';
    const output = grayscaleSvg(input);
    expect(output).toContain('<filter id="grayscale">');
    expect(output).toContain('<feColorMatrix type="saturate" values="0"/>');
    expect(output).toContain('<g filter="url(#grayscale)">');
    expect(output).toContain('<rect fill="red"/>');
    expect(output).toContain("</g>");
    // 原内容仍被保留
    expect(output).toContain('width="10"');
  });

  it("幂等：已含 id=grayscale 时原样返回", () => {
    const input =
      '<svg><defs><filter id="grayscale"><feColorMatrix type="saturate" values="0"/></filter></defs><rect/></svg>';
    expect(grayscaleSvg(input)).toBe(input);
  });

  it("无 <svg> 起始标签时原样透传", () => {
    const input = "<div>not svg</div>";
    expect(grayscaleSvg(input)).toBe(input);
  });

  it("无 </svg> 闭合标签时原样透传", () => {
    const input = '<svg><rect fill="red"/></svg  '; // 无完整闭合
    expect(grayscaleSvg(input)).toBe(input);
  });

  it("大小写不敏感的 <SVG> 标签也能注入", () => {
    const input = '<SVG viewBox="0 0 10 10"><path/></SVG>';
    const output = grayscaleSvg(input);
    expect(output).toContain('id="grayscale"');
    expect(output).toContain('<g filter="url(#grayscale)">');
  });
});
