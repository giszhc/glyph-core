/**
 * fontverter 无自带类型声明，这里提供最小可用声明。
 * 仅用于「整字体格式转换」（字符集留空时），不暴露其全部 API。
 * 此声明同时被桌面端 node / web 两套编译单元引用（src/shared 被两者 include）。
 */
declare module "fontverter" {
  /** 将字体缓冲转换到目标格式；fromFormat 可省（自动探测）。 */
  export function convert(
    buffer: Buffer,
    toFormat: "sfnt" | "woff" | "woff2",
    fromFormat?: "sfnt" | "woff" | "woff2"
  ): Promise<Buffer>;
  /** 探测字体格式：sfnt / woff / woff2。 */
  export function detectFormat(buffer: Buffer): "sfnt" | "woff" | "woff2";
}
