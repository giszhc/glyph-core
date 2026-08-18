/**
 * 任务完成结果面板（字域引擎版）：
 * - 顶部：✅ 转换完成；
 * - Hero 区：节省空间大数字 + 体积变化比例；
 * - 数据网格：字体数量 / 保留字符数 / 耗时 / 原始总大小 / 产物总大小 / 输出目录；
 * - 逐项列表：每个成功字体 原大小 → 新大小 + 节省百分比 + 字符数。
 */
import { useMemo } from "react";
import { ArrowRight, CheckCircle2, FolderOpen, X } from "lucide-react";
import type { TaskResult } from "../../../shared/ipc-types";
import { useFileStore } from "../stores/fileStore";
import { useTaskStore } from "../stores/taskStore";
import { formatBytes, formatDuration, formatPercent, formatSaving } from "../utils/format";
import { openFolder } from "../utils/openFolder";

export function ResultPanel(): React.JSX.Element | null {
  const showResult = useTaskStore(s => s.showResult);
  const summary = useTaskStore(s => s.summary);
  const results = useTaskStore(s => s.results);
  const closeResult = useTaskStore(s => s.closeResult);
  const items = useFileStore(s => s.items);

  const doneResults = useMemo(
    () =>
      (results ?? []).filter(
        (r): r is TaskResult & { output: string } =>
          r.status === "done" && Boolean(r.input) && Boolean(r.output)
      ),
    [results]
  );

  // 字符数：取首个结果（同一任务所有文件字符集一致）
  const charCount = doneResults.find(r => typeof r.charCount === "number")?.charCount;

  if (!showResult || !summary) return null;

  const failures = Object.entries(items).filter(
    ([, item]) => item.status === "failed" && item.error
  );
  const savedBytes = Math.max(0, summary.originalTotal - summary.compressedTotal);

  return (
    <div className="result-overlay" onClick={closeResult}>
      <div className="result-panel result-panel--v11" onClick={e => e.stopPropagation()}>
        <div className="result-header">
          <CheckCircle2 size={20} color="var(--success)" />
          <h2>字体处理完成</h2>
          <button type="button" className="compare-close" onClick={closeResult}>
            <X size={16} />
          </button>
        </div>

        {/* Hero：节省空间 + 体积比例 */}
        <div className="result-hero">
          <div className="result-hero-saved">
            <div className="k">共节省空间</div>
            <div className="v">{formatBytes(savedBytes)}</div>
          </div>
          <div className="result-hero-divider" />
          <div className="result-hero-metric">
            <div className="k">体积变化</div>
            <div className="v">{formatSaving(summary.originalTotal, summary.compressedTotal)}</div>
          </div>
          <div className="result-hero-metric">
            <div className="k">保留字符</div>
            <div className="v">
              {charCount === undefined ? "—" : charCount === 0 ? "完整字体" : charCount}
            </div>
          </div>
        </div>

        <div className="result-grid">
          <div className="result-item">
            <div className="k">处理字体</div>
            <div className="v">{summary.success} 个</div>
          </div>
          <div className="result-item">
            <div className="k">耗时</div>
            <div className="v">{formatDuration(summary.durationMs)}</div>
          </div>
          <div className="result-item">
            <div className="k">原始总大小</div>
            <div className="v">{formatBytes(summary.originalTotal)}</div>
          </div>
          <div className="result-item">
            <div className="k">产物总大小</div>
            <div className="v success">
              {formatBytes(summary.compressedTotal)}（{formatSaving(summary.originalTotal, summary.compressedTotal)}）
            </div>
          </div>
          <div className="result-item">
            <div className="k">失败 / 跳过 / 取消</div>
            <div className={`v${summary.failed > 0 ? " danger" : ""}`}>
              {summary.failed} / {summary.skipped} / {summary.canceled}
            </div>
          </div>
          <div className="result-item">
            <div className="k">输出目录</div>
            <div className="v" title={summary.outputDir} style={{ fontSize: 'var(--fs-100)' }}>
              {summary.outputDir}
            </div>
          </div>
        </div>

        {/* 逐项结果列表 */}
        {doneResults.length > 0 && (
          <div className="result-compare">
            <div className="result-compare-title">
              转换结果
              <span className="sub">{doneResults.length} 个字体</span>
            </div>
            <div className="result-compare-list">
              {doneResults.map(r => (
                <div key={r.output} className="result-compare-row" style={{ cursor: "default" }}>
                  <span className="name" title={r.input}>
                    {r.input.split(/[\\/]/).pop()}
                  </span>
                  <span className="sizes">
                    <span className="before">{formatBytes(r.originalSize)}</span>
                    <ArrowRight size={13} className="arrow" />
                    <span className="after">{formatBytes(r.compressedSize)}</span>
                    <span className="saving">
                      -{formatPercent(r.originalSize, r.compressedSize)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {failures.length > 0 && (
          <div className="result-errors">
            {failures.map(([path, item]) => (
              <div key={path} title={`${path}: ${item.error}`}>
                {path}：{item.error}
              </div>
            ))}
          </div>
        )}
        <div className="result-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void openFolder(summary.outputDir)}
          >
            <FolderOpen size={14} /> 打开输出目录
          </button>
          <button type="button" className="btn btn-primary" onClick={closeResult}>
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
