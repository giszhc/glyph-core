/**
 * 参数面板（按设计图美化）：统一卡片 + 分组（图标徽章 / 标题 / 控件）。
 * - 与设置页同语言：标题在卡片上方、卡片承载控件，圆角 14px 卡片、彩色徽章、accent 强调。
 * - 会话级参数，默认值来自设置页；任务运行中禁用。
 */
import { useEffect, useState } from "react";
import {
  Cpu,
  FileImage,
  FolderOutput,
  FolderTree,
  Gauge,
  Layers,
  Maximize2,
  RotateCcw,
  Settings,
  Sparkles
} from "lucide-react";
import { useSettingsStore } from "../stores/settingsStore";
import { useTaskStore } from "../stores/taskStore";
import { SegmentedControl } from "./SegmentedControl";
import "../styles/compress.css";

const SIZE_PRESETS: Array<{ label: string; value: number | null }> = [
  { label: "原尺寸", value: null },
  { label: "3840", value: 3840 },
  { label: "2560", value: 2560 },
  { label: "1920", value: 1920 },
  { label: "1280", value: 1280 },
  { label: "800", value: 800 }
];

const PRESET_VALUES = new Set(
  SIZE_PRESETS.map(p => p.value).filter((v): v is number => v !== null)
);

/** 自定义最长边允许范围 */
const SIZE_MIN = 1;
const SIZE_MAX = 20000;

/** ICO 输出可选尺寸（与类型选择同款网格）；默认 64 */
const ICO_SIZES = [16, 32, 48, 64, 128, 256];

/** 不需要压缩质量参数的输出格式（GIF 固定调色板、ICO 为图标容器）；
 *  选中这些格式时隐藏「压缩质量」section，避免显示无效控件。 */
const NO_QUALITY_EXTS = new Set<string>([".gif", ".ico"]);

export function ParamsPanel(): React.JSX.Element {
  const params = useSettingsStore(s => s.params);
  const setParam = useSettingsStore(s => s.setParam);
  const running = useTaskStore(s => s.running);

  /** 当前 size 是否属于自定义值（非 null 且不在预设中） */
  const isCustomSize = params.size !== null && !PRESET_VALUES.has(params.size);
  // 自定义输入框草稿：仅在输入合法时提交到 store
  const [customDraft, setCustomDraft] = useState<string>(
    isCustomSize ? String(params.size) : ""
  );
  useEffect(() => {
    // 与 store 同步：自定义尺寸时显示当前值，否则（预设 / 保持原尺寸）清空草稿，
    // 避免从 ICO 切回普通格式时残留的 ICO 档位被误显示为"自定义"
    setCustomDraft(isCustomSize ? String(params.size) : "");
  }, [isCustomSize, params.size]);

  const commitCustomSize = (raw: string): void => {
    const v = Number(raw);
    if (Number.isInteger(v) && v >= SIZE_MIN && v <= SIZE_MAX) {
      setParam("size", v);
    } else if (isCustomSize) {
      // 非法输入还原为当前生效值
      setCustomDraft(String(params.size));
    }
  };

  const qualityHint =
    params.ext === ".png"
      ? "PNG 为无损格式：低于 100 时启用调色板量化，对截图 / 图标 / 插画最明显；照片类基本不减小。"
      : params.ext === ".tiff"
        ? "TIFF 使用 JPEG 压缩，值越低体积越小，兼容专业图像软件。"
        : "JPG / WebP 为有损压缩，值越低体积越小。";

  return (
    <aside className="compress-params">
      <div className="compress-params-scroll">
        {/* ---------- 优化模式：智能优化（默认）/ 高级设置 ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon compress-params-icon--purple">
              <Sparkles size={15} />
            </span>
            <span className="compress-params-label">优化模式</span>
          </div>
          <div className="compress-params-card">
            <div className="compress-mode-grid">
              <button
                type="button"
                className={params.mode === "smart" ? "active" : ""}
                disabled={running}
                onClick={() => setParam("mode", "smart")}
              >
                <span className="compress-mode-icon">
                  <Sparkles size={16} />
                </span>
                <span className="compress-mode-name">智能优化</span>
                <span className="compress-mode-desc">自动选择最佳格式与质量</span>
              </button>
              <button
                type="button"
                className={params.mode === "manual" ? "active" : ""}
                disabled={running}
                onClick={() => setParam("mode", "manual")}
              >
                <span className="compress-mode-icon">
                  <Settings size={16} />
                </span>
                <span className="compress-mode-name">高级设置</span>
                <span className="compress-mode-desc">手动调整全部参数</span>
              </button>
            </div>
            <div className="compress-params-hint">
              {params.mode === "smart"
                ? "无需选择参数，软件按图片类型自动决策。"
                : "切换到手动模式可自定义质量、尺寸与格式。"}
            </div>
          </div>
        </section>

        {/* 智能模式说明卡 */}
        {params.mode === "smart" && (
          <section className="compress-params-section">
            <div className="compress-params-card compress-smart-card">
              <div className="compress-smart-title">✨ 一键智能优化</div>
              <ul className="compress-smart-list">
                <li>照片类（JPG / TIFF / BMP）→ WebP，质量 80</li>
                <li>PNG → WebP，保留透明通道</li>
                <li>GIF 动图保持原格式，SVG 矢量直通保留原格式</li>
                <li>保持原图尺寸，绝不放大或糊图</li>
              </ul>
            </div>
          </section>
        )}

        {params.mode === "manual" && (
        <>
        {/* ---------- 压缩质量（无质量参数的格式隐藏：GIF / ICO） ---------- */}
        {!NO_QUALITY_EXTS.has(params.ext ?? "") && (
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon">
              <Gauge size={15} />
            </span>
            <span className="compress-params-label">压缩质量</span>
            <span className="compress-params-value">{params.quality}</span>
          </div>
          <div className="compress-params-card">
            <div className="compress-slider-row">
              <input
                type="range"
                min={1}
                max={100}
                value={params.quality}
                disabled={running}
                style={{
                  ["--fill" as string]: `${((params.quality - 1) / 99) * 100}%`
                }}
                onChange={e => setParam("quality", Number(e.target.value))}
              />
              <input
                className="compress-number-input"
                type="number"
                min={1}
                max={100}
                value={params.quality}
                disabled={running}
                onChange={e => {
                  const v = Number(e.target.value);
                  if (Number.isInteger(v) && v >= 1 && v <= 100) {
                    setParam("quality", v);
                  }
                }}
              />
            </div>
            <div className="compress-params-hint">{qualityHint}</div>
          </div>
        </section>
        )}

        {/* ---------- 最大边尺寸（非 ICO 时显示） ---------- */}
        {params.ext !== ".ico" && (
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon compress-params-icon--purple">
              <Maximize2 size={15} />
            </span>
            <span className="compress-params-label">最大边尺寸</span>
            <span className="compress-params-value">
              {params.size === null ? "保持原尺寸" : `${params.size} px`}
            </span>
          </div>
          <div className="compress-params-card">
            <div className="compress-size-grid">
              {SIZE_PRESETS.map(preset => (
                <button
                  key={preset.label}
                  type="button"
                  className={params.size === preset.value ? "active" : ""}
                  disabled={running}
                  onClick={() => setParam("size", preset.value)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className={`compress-custom-row${isCustomSize ? " active" : ""}`}>
              <span className="compress-custom-label">自定义</span>
              <input
                className="compress-number-input compress-custom-input"
                type="number"
                min={SIZE_MIN}
                max={SIZE_MAX}
                step={1}
                placeholder="如 1600"
                value={customDraft}
                disabled={running}
                onChange={e => {
                  const raw = e.target.value;
                  setCustomDraft(raw);
                  const v = Number(raw);
                  if (Number.isInteger(v) && v >= SIZE_MIN && v <= SIZE_MAX) {
                    setParam("size", v);
                  }
                }}
                onBlur={e => commitCustomSize(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    commitCustomSize((e.target as HTMLInputElement).value);
                  }
                }}
              />
              <span className="compress-custom-unit">px</span>
            </div>
            <div className="compress-params-hint">
              按最长边等比缩小，不会放大小图；自定义范围 {SIZE_MIN}-{SIZE_MAX}。
            </div>
          </div>
        </section>
        )}

        {/* ---------- ICO 尺寸（仅 ICO 输出时显示，与类型选择同款网格） ---------- */}
        {params.ext === ".ico" && (
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon compress-params-icon--purple">
              <Maximize2 size={15} />
            </span>
            <span className="compress-params-label">ICO 尺寸</span>
            <span className="compress-params-value">
              {params.size === null ? "64 px" : `${params.size} px`}
            </span>
          </div>
          <div className="compress-params-card">
            <div className="compress-size-grid">
              {ICO_SIZES.map(opt => (
                <button
                  key={opt}
                  type="button"
                  className={
                    params.size === opt || (params.size == null && opt === 64)
                      ? "active"
                      : ""
                  }
                  disabled={running}
                  onClick={() => setParam("size", opt)}
                >
                  {opt}
                </button>
              ))}
            </div>
            <div className="compress-params-hint">
              ICO 为 Windows 图标容器，可选 16/32/48/64/128/256；无质量参数。
            </div>
          </div>
        </section>
        )}

        {/* ---------- 输出格式 ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon">
              <FileImage size={15} />
            </span>
            <span className="compress-params-label">输出格式</span>
          </div>
          <div className="compress-params-card">
            {/* 与最大边尺寸同款 3 列网格，选中态/悬停交互完全一致 */}
            <div className="compress-size-grid">
              {(
                [
                  { label: "保持原格式", value: null },
                  { label: "JPG", value: ".jpg" },
                  { label: "PNG", value: ".png" },
                  { label: "WebP", value: ".webp" },
                  { label: "GIF", value: ".gif" },
                  { label: "TIFF", value: ".tiff" },
                  { label: "ICO", value: ".ico" }
                ] as const
              ).map(opt => (
                <button
                  key={opt.label}
                  type="button"
                  className={params.ext === opt.value ? "active" : ""}
                  disabled={running}
                  onClick={() => {
                    const nextExt = opt.value;
                    setParam("ext", nextExt);
                    if (nextExt === ".ico") {
                      // 进入 ICO：尺寸必须是 ICO 档位之一，否则归位默认 64
                      if (params.size == null || !ICO_SIZES.includes(params.size)) {
                        setParam("size", 64);
                      }
                    } else if (params.ext === ".ico") {
                      // 从 ICO 切走：ICO 尺寸（16/32/48/64/128/256）不在普通预设里，
                      // 会被误判为"自定义"显示在最大边尺寸里，故归位"保持原尺寸"
                      if (params.size != null && ICO_SIZES.includes(params.size)) {
                        setParam("size", null);
                      }
                    }
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {/* 输出灰度图：与「递归扫描子目录」同款开关行样式；仅高级模式显示 */}
            <div className="compress-switch-row">
              <div className="compress-switch-info">
                <div className="compress-switch-title">输出灰度图</div>
                <div className="compress-switch-desc">彩色图片转为黑白灰度输出</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={params.grayscale}
                className={`switch${params.grayscale ? " on" : ""}`}
                disabled={running}
                onClick={() => setParam("grayscale", !params.grayscale)}
              >
                <span className="knob" />
              </button>
            </div>
          </div>
        </section>
        </>
        )}

        {/* ---------- 开关组：递归扫描 + 保留目录结构（两种模式均可用） ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon compress-params-icon--green">
              <FolderTree size={15} />
            </span>
            <span className="compress-params-label">扫描与输出</span>
          </div>
          <div className="compress-params-card">
            <div className="compress-switch-row">
              <div className="compress-switch-info">
                <div className="compress-switch-title">递归扫描子目录</div>
                <div className="compress-switch-desc">扫描子文件夹中的图片</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={params.recursive}
                className={`switch${params.recursive ? " on" : ""}`}
                disabled={running}
                onClick={() => setParam("recursive", !params.recursive)}
              >
                <span className="knob" />
              </button>
            </div>
            <div className="compress-switch-row">
              <div className="compress-switch-info">
                <div className="compress-switch-title">保留目录结构</div>
                <div className="compress-switch-desc">输出时保留相对目录层级</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={params.preserveStructure}
                className={`switch${params.preserveStructure ? " on" : ""}`}
                disabled={running}
                onClick={() => setParam("preserveStructure", !params.preserveStructure)}
              >
                <span className="knob" />
              </button>
            </div>
          </div>
        </section>

        {/* ---------- 并发数 ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon compress-params-icon--orange">
              <Cpu size={15} />
            </span>
            <span className="compress-params-label">并发数</span>
            <span className="compress-params-value">{params.concurrency}</span>
          </div>
          <div className="compress-params-card">
            <SegmentedControl
              options={[1, 2, 3, 4].map(n => ({ label: String(n), value: n }))}
              value={params.concurrency}
              onChange={v => setParam("concurrency", v)}
              disabled={running}
            />
          </div>
        </section>

        {/* ---------- 输出目录 ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon">
              <FolderOutput size={15} />
            </span>
            <span className="compress-params-label">输出目录</span>
          </div>
          <div className="compress-params-card">
            <div className="compress-outdir-row">
              <div
                className="compress-outdir-input"
                title={params.outputDir ?? "源目录旁的 compressed 文件夹"}
              >
                {params.outputDir ?? "源目录旁 compressed"}
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={running}
                title="选择输出目录"
                onClick={() => {
                  void window.app.pickOutputDirectory().then(dir => {
                    if (dir) setParam("outputDir", dir);
                  });
                }}
              >
                <FolderOutput size={14} />
              </button>
              {params.outputDir !== null && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={running}
                  title="恢复默认输出目录"
                  onClick={() => setParam("outputDir", null)}
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
            <div className="compress-params-hint">
              输出永不覆盖原图，重名文件自动追加序号。
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
