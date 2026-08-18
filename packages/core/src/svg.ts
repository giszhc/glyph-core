/**
 * SVG 处理：矢量图「保持原格式」时 vips 无法重编码（无 svgsave 保存算子），
 * 故在原 SVG 层直接注入灰度滤镜，保留 .svg 输出（不栅格化）。
 *
 * 灰度实现参考 feColorMatrix type="saturate" values="0"（与 svgo 等工具一致）：
 * 将色彩饱和度归零得到灰度，同时保留 alpha 通道（透明区域不受影响）。
 */

const GRAYSCALE_FILTER_DEFS =
  '<defs><filter id="grayscale"><feColorMatrix type="saturate" values="0"/></filter></defs>';

/** 大小写不敏感地定位指定标签最后一个闭合标签的起始下标；找不到返回 -1。 */
function findLastClosingTag(source: string, tag: string): number {
  const re = new RegExp(`</${tag}\\s*>`, "gi");
  let match: RegExpExecArray | null;
  let last = -1;
  while ((match = re.exec(source)) !== null) {
    last = match.index;
  }
  return last;
}

/**
 * 给 SVG 文本注入灰度滤镜，返回处理后的 SVG 文本；幂等。
 * - 已含同名 id="grayscale"（任意元素）时原样返回，避免重复注入与 id 冲突；
 * - 无法定位 <svg> 起始标签或 </svg> 闭合标签时原样透传（非标准 SVG 兜底）；
 * - 采用字符串插桩而非 XML 解析，可原样保留 SVG 其余字节、不引入额外依赖。
 */
export function grayscaleSvg(source: string): string {
  if (/id=["']grayscale["']/i.test(source)) return source;

  const openMatch = /<svg\b[^>]*>/i.exec(source);
  if (!openMatch) return source;
  const openEnd = openMatch.index + openMatch[0].length;

  const closeIndex = findLastClosingTag(source, "svg");
  if (closeIndex < 0) return source;

  const inner = source.slice(openEnd, closeIndex);
  return (
    source.slice(0, openEnd) +
    GRAYSCALE_FILTER_DEFS +
    '<g filter="url(#grayscale)">' +
    inner +
    "</g>" +
    source.slice(closeIndex)
  );
}
