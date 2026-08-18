/**
 * 设置页（按设计图美化）：分组卡片 + 行（左图标 / 标题描述 / 控件）。
 * 每次修改立即持久化到主进程 settings.json。
 */
import {
  Cpu,
  FileType2,
  FolderTree,
  Gift,
  Layers,
  Palette,
  Rocket,
  RotateCcw
} from "lucide-react";
import { useSettingsStore } from "../stores/settingsStore";
import { useUiStore } from "../stores/uiStore";
import { SegmentedControl } from "../components/SegmentedControl";
import "../styles/settings.css";

const FORMAT_OPTIONS: Array<{ label: string; value: "sfnt" | "woff" | "woff2" }> = [
  { label: "TTF", value: "sfnt" },
  { label: "WOFF", value: "woff" },
  { label: "WOFF2", value: "woff2" }
];

export function SettingsPage(): React.JSX.Element {
  const settings = useSettingsStore(s => s.settings);
  const updateSettings = useSettingsStore(s => s.updateSettings);
  const resetSettings = useSettingsStore(s => s.resetSettings);
  const toast = useUiStore(s => s.toast);

  if (!settings) return <div className="page" />;

  const patch = (p: Parameters<typeof updateSettings>[0]) => {
    void updateSettings(p).catch((err: unknown) => {
      toast(err instanceof Error ? err.message : "保存设置失败", "error");
    });
  };

  return (
    <div className="page">
      <header className="settings-header">
        <h1>设置</h1>
        <p className="subtitle">自定义字域引擎的行为与外观</p>
      </header>

      {/* 默认字体处理参数 */}
      <section className="settings-group">
        <h2 className="settings-group-title">
          <span className="group-icon"><Gift size={16} /></span>
          默认字体处理参数
        </h2>
        <div className="settings-card">
          {/* 默认输出格式：Segmented */}
          <div className="settings-row">
            <span className="row-icon"><FileType2 size={18} /></span>
            <div className="info">
              <div className="title">默认输出格式</div>
              <div className="desc">新会话参数面板的初始输出格式</div>
            </div>
            <div className="control">
              <SegmentedControl
                options={FORMAT_OPTIONS}
                value={settings.targetFormat}
                onChange={v => patch({ targetFormat: v })}
                minWidth={200}
              />
            </div>
          </div>

          {/* 默认递归子目录：Toggle */}
          <div className="settings-row">
            <span className="row-icon"><FolderTree size={18} /></span>
            <div className="info">
              <div className="title">默认递归子目录</div>
              <div className="desc">添加文件夹时是否扫描子目录</div>
            </div>
            <div className="control">
              <button
                type="button"
                role="switch"
                aria-checked={settings.recursive}
                className={`switch${settings.recursive ? " on" : ""}`}
                onClick={() => patch({ recursive: !settings.recursive })}
              >
                <span className="knob" />
              </button>
            </div>
          </div>

          {/* 默认保留目录结构：Toggle */}
          <div className="settings-row">
            <span className="row-icon"><Layers size={18} /></span>
            <div className="info">
              <div className="title">默认保留目录结构</div>
              <div className="desc">输出时保留相对目录层级</div>
            </div>
            <div className="control">
              <button
                type="button"
                role="switch"
                aria-checked={settings.preserveStructure}
                className={`switch${settings.preserveStructure ? " on" : ""}`}
                onClick={() => patch({ preserveStructure: !settings.preserveStructure })}
              >
                <span className="knob" />
              </button>
            </div>
          </div>

          {/* 默认并发数：Segmented */}
          <div className="settings-row">
            <span className="row-icon"><Cpu size={18} /></span>
            <div className="info">
              <div className="title">默认并发数</div>
              <div className="desc">同时处理的字体数量（1~4）</div>
            </div>
            <div className="control">
              <SegmentedControl
                options={[1, 2, 3, 4].map(n => ({ label: String(n), value: n }))}
                value={settings.concurrency}
                onChange={v => patch({ concurrency: v })}
                minWidth={160}
              />
            </div>
          </div>

          {/* 完成后打开输出目录：Toggle */}
          <div className="settings-row">
            <span className="row-icon"><Rocket size={18} /></span>
            <div className="info">
              <div className="title">完成后打开输出目录</div>
              <div className="desc">任务成功结束后自动打开资源管理器</div>
            </div>
            <div className="control">
              <button
                type="button"
                role="switch"
                aria-checked={settings.openAfterFinish}
                className={`switch${settings.openAfterFinish ? " on" : ""}`}
                onClick={() => patch({ openAfterFinish: !settings.openAfterFinish })}
              >
                <span className="knob" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 外观 */}
      <section className="settings-group">
        <h2 className="settings-group-title">
          <span className="group-icon"><Palette size={16} /></span>
          外观
        </h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="info">
              <div className="title">主题</div>
              <div className="desc">跟随系统或固定亮 / 暗色</div>
            </div>
            <div className="control">
              <SegmentedControl
                options={[
                  { label: "跟随系统", value: "system" },
                  { label: "浅色", value: "light" },
                  { label: "深色", value: "dark" }
                ]}
                value={settings.theme}
                onChange={v => patch({ theme: v })}
                minWidth={260}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 恢复默认 */}
      <section className="settings-group settings-group--danger">
        <h2 className="settings-group-title">
          <span className="group-icon"><RotateCcw size={16} /></span>
          恢复默认设置
        </h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="info">
              <div className="title">恢复默认设置</div>
              <div className="desc">将所有设置恢复为默认值</div>
            </div>
            <div className="control">
              <button
                type="button"
                className="btn-danger-soft"
                onClick={() => {
                  void resetSettings().then(() => toast("已恢复默认设置", "success"));
                }}
              >
                <RotateCcw size={14} />
                恢复默认设置
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}