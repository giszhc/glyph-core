/**
 * 更新弹窗：
 * - update：检测到新版本，显示版本号与更新说明，提供「立即更新 / 跳过」。
 * - installing：下载安装中，显示进度。
 * - error：下载/检查失败。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import { Download, ExternalLink, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useUiStore } from "../stores/uiStore";
import { formatBytes } from "../utils/format";

export function UpdateModal(): React.JSX.Element | null {
  const phase = useUiStore(s => s.updateModal);
  const event = useUiStore(s => s.updateEvent);
  const error = useUiStore(s => s.updateError);
  const closeUpdateModal = useUiStore(s => s.closeUpdateModal);
  const toast = useUiStore(s => s.toast);

  // 下载网速（bytes/s）：滑动窗口（最近 3 秒）取首末差值，下载慢也不会因单次 0 增量而闪烁
  const [speed, setSpeed] = useState(0);
  const samples = useRef<{ time: number; bytes: number }[]>([]);

  useEffect(() => {
    if (phase !== "installing") {
      samples.current = [];
      setSpeed(0);
      return;
    }
    const timer = window.setInterval(() => {
      const ev = useUiStore.getState().updateEvent;
      if (!ev || ev.phase !== "downloading") return;
      const now = Date.now();
      const received = ev.received;
      samples.current.push({ time: now, bytes: received });
      // 仅保留最近 3 秒样本
      const WINDOW = 3000;
      samples.current = samples.current.filter(s => now - s.time <= WINDOW);
      if (samples.current.length >= 2) {
        const first = samples.current[0];
        const last = samples.current[samples.current.length - 1];
        const dt = (last.time - first.time) / 1000;
        const db = last.bytes - first.bytes;
        if (dt > 0 && db >= 0) setSpeed(db / dt);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [phase]);

  // macOS 不支持静默安装：按钮文案与提示语区分对待（点按后主进程打开浏览器下载对应芯片的 DMG）
  const isMac = window.app.platform === "darwin";

  // release notes Markdown → HTML（release body 由 publish-to-github-release.mjs 生成，可信）
  const notesHtml = useMemo(() => {
    const n = event && event.phase === "available" ? event.notes : "";
    if (!n) return "";
    return marked.parse(n, { breaks: true, gfm: true }) as string;
  }, [event]);

  // 「立即更新」按钮点击后到弹窗切换为 installing 之间有异步间隙，期间禁用按钮防重复点击
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    // 弹窗切换到 installing/hidden/error 时重置 starting
    if (phase !== "update") setStarting(false);
  }, [phase]);

  if (phase === "hidden") return null;

  const startInstall = () => {
    setStarting(true);
    void window.app
      .installUpdate()
      .catch((err: unknown) => {
        useUiStore
          .getState()
          .toast(err instanceof Error ? err.message : "下载更新失败", "error");
        useUiStore.getState().closeUpdateModal();
      })
      .finally(() => setStarting(false));
  };

  // 当前下载直链（主进程下载开始前推送，用于「在浏览器中下载」）
  const downloadUrl = event && event.phase === "downloading" ? event.downloadUrl : undefined;

  /** 切换到系统浏览器下载并关闭弹窗 */
  const openInBrowser = () => {
    if (downloadUrl) void window.app.openExternal(downloadUrl);
    toast("已切换到浏览器下载，下载完成后打开安装包即可完成更新", "info");
    closeUpdateModal();
  };

  return (
    <div className="modal-overlay">
      <div className="modal">
        {phase === "update" && (
          <>
            <h2>
              <Sparkles size={16} color="var(--accent)" /> 发现新版本
            </h2>
            <div className="update-info">
              <div className="update-versions">
                <span className="update-ver-old">当前 v{event && event.phase === "available" ? event.currentVersion : ""}</span>
                <span className="update-arrow">→</span>
                <span className="update-ver-new">
                  v{event && event.phase === "available" ? event.latestVersion : ""}
                </span>
              </div>
              {notesHtml && (
                <div className="update-notes" dangerouslySetInnerHTML={{ __html: notesHtml }} />
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={closeUpdateModal} disabled={starting}>
                跳过
              </button>
              <button type="button" className="btn btn-primary" onClick={startInstall} disabled={starting}>
                {starting ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                {starting ? "准备中…" : isMac ? "下载安装包" : "立即更新"}
              </button>
            </div>
          </>
        )}

        {phase === "installing" && (
          <>
            <h2>
              <Loader2 size={16} className="spin" /> 正在下载更新
            </h2>
            {event && event.phase === "downloading" && event.total > 0 && (
              <div className="install-progress">
                <div className="install-phase">
                  <span>
                    {formatBytes(event.received)} / {formatBytes(event.total)}
                  </span>
                  <span>{event.percent}%</span>
                </div>
                <div className="update-speed">
                  {speed > 0 ? `${formatBytes(speed)}/s` : "计算中…"}
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${event.percent}%` }} />
                </div>
              </div>
            )}
            {!(event && event.phase === "downloading") && (
              <p>正在连接服务器…</p>
            )}
            <p className="update-hint">下载完成后将自动安装并重启应用</p>
            {!isMac && downloadUrl && (
              <button type="button" className="update-browser-download" onClick={openInBrowser}>
                下载较慢？<b>在浏览器中下载</b>
                <ExternalLink size={12} />
              </button>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  // 取消 = 关闭弹窗 + 中止主进程下载（否则 downloading 事件会把弹窗重新打开）
                  toast("已取消本次更新", "info");
                  void window.app.cancelUpdateDownload();
                  closeUpdateModal();
                }}
              >
                取消
              </button>
            </div>
          </>
        )}

        {phase === "error" && (
          <>
            <h2>
              <Download size={16} color="var(--accent)" /> {isMac ? "请手动完成更新" : "更新失败"}
            </h2>
            <p>{error ?? "未知错误"}</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={closeUpdateModal}>
                关闭
              </button>
              {!isMac && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    // 重试：installUpdate 内部会重新 check，available 事件会重置错误态
                    void window.app
                      .installUpdate()
                      .catch((err: unknown) => {
                        useUiStore
                          .getState()
                          .toast(err instanceof Error ? err.message : "下载更新失败", "error");
                        useUiStore.getState().closeUpdateModal();
                      });
                  }}
                >
                  <RefreshCw size={14} /> 重试
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
