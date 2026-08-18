/**
 * 参数面板（字域引擎版）：
 * - 字符输入：多行文本框粘贴 + 「导入 .txt」读文件；
 * - 输出格式：sfnt(ttf) / woff / woff2；
 * - 扫描与输出：递归扫描 / 保留目录结构；
 * - 并发数 + 输出目录。
 * 会话级参数，默认值来自设置页；任务运行中禁用。
 */
import {
  BookOpen,
  Cpu,
  FileType2,
  FolderOutput,
  FolderTree,
  RotateCcw,
  TextCursorInput,
  Upload
} from "lucide-react";
import { useState } from "react";
import { useSettingsStore } from "../stores/settingsStore";
import { useTaskStore } from "../stores/taskStore";
import { useUiStore } from "../stores/uiStore";
import { SegmentedControl } from "./SegmentedControl";
import { DEFAULT_CHARS } from "../assets/defaultChars";
import "../styles/compress.css";

const FORMAT_OPTIONS: Array<{ label: string; value: "sfnt" | "woff" | "woff2" }> = [
  { label: "TTF", value: "sfnt" },
  { label: "WOFF", value: "woff" },
  { label: "WOFF2", value: "woff2" }
];

export function ParamsPanel(): React.JSX.Element {
  const params = useSettingsStore(s => s.params);
  const setParam = useSettingsStore(s => s.setParam);
  const running = useTaskStore(s => s.running);
  const [importing, setImporting] = useState(false);

  // 字符集实时统计：已输入字符数 → 去重后字形数（空白不计入字形）
  const inputChars = params.chars.replace(/\s+/g, "");
  const inputCount = inputChars.length;
  const uniqueCount = new Set(Array.from(inputChars)).size;

  const importCharsFile = async (): Promise<void> => {
    if (running || importing) return;
    const paths = await window.app.openTextFile();
    if (paths.length === 0) return;
    setImporting(true);
    try {
      const { content } = await window.app.readTextFile(paths[0]);
      // 追加导入内容（与已有文本合并，保留原有字符）
      setParam("chars", params.chars ? `${params.chars}\n${content}` : content);
    } catch (err) {
      useUiStore
        .getState()
        .toast("导入失败：" + (err instanceof Error ? err.message : String(err)), "error");
    } finally {
      setImporting(false);
    }
  };

  return (
    <aside className="compress-params">
      <div className="compress-params-scroll">
        {/* ---------- 字符集输入 ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon compress-params-icon--purple">
              <TextCursorInput size={15} />
            </span>
            <span className="compress-params-label">字符集</span>
            <span className="compress-params-optional">可选</span>
          </div>
          <div className="compress-params-card">
            <textarea
              className="compress-chars-input"
              placeholder={"（可选）粘贴需要保留的字符文本，例如：\n你好世界，字域引擎！\n留空则直接转换整个字体\n或点击下方按钮导入 .txt 文件"}
              value={params.chars}
              disabled={running}
              onChange={e => setParam("chars", e.target.value)}
              rows={6}
            />
            {inputCount > 0 ? (
              <div className="compress-chars-stat">
                已输入 <b>{inputCount}</b> 个字符 → 去重后 <b>{uniqueCount}</b> 个字形
              </div>
            ) : (
              <div className="compress-chars-stat compress-chars-stat--empty">
                未输入字符 · 留空将直接转换整个字体
              </div>
            )}
            <div className="compress-chars-actions">
              <button
                type="button"
                className="btn-primary-soft"
                disabled={running || importing}
                onClick={() => void importCharsFile()}
              >
                <Upload size={14} /> 导入 .txt
              </button>
              <button
                type="button"
                className="btn-warning-soft"
                disabled={running || params.chars === DEFAULT_CHARS}
                onClick={() => setParam("chars", DEFAULT_CHARS)}
              >
                <BookOpen size={14} /> 加载常用字符
              </button>
              {params.chars.length > 0 && (
                <button
                  type="button"
                  className="btn-danger-soft"
                  disabled={running}
                  onClick={() => setParam("chars", "")}
                >
                  <RotateCcw size={14} /> 清空
                </button>
              )}
            </div>
            <div className="compress-params-hint">
              可选：仅保留字符集中出现的字形；留空则直接转换整个字体。自动去除重复字符，支持粘贴任意文本或导入 UTF-8 编码的 .txt。
            </div>
          </div>
        </section>

        {/* ---------- 输出格式 ---------- */}
        <section className="compress-params-section">
          <div className="compress-params-header">
            <span className="compress-params-icon">
              <FileType2 size={15} />
            </span>
            <span className="compress-params-label">输出格式</span>
          </div>
          <div className="compress-params-card">
            <SegmentedControl
              options={FORMAT_OPTIONS}
              value={params.targetFormat}
              onChange={v => setParam("targetFormat", v)}
              disabled={running}
            />
            <div className="compress-params-hint">
              TTF 为矢量原格式；WOFF / WOFF2 为 Web 字体格式，体积更小。
            </div>
          </div>
        </section>

        {/* ---------- 扫描与输出 ---------- */}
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
                <div className="compress-switch-desc">扫描子文件夹中的字体</div>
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
                title={params.outputDir ?? "源目录旁的 subset 文件夹"}
              >
                {params.outputDir ?? "源目录旁 subset"}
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
              输出永不覆盖源字体，重名文件自动追加序号。
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
