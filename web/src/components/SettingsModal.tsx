import { CheckCircle2, Cpu, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BrowserPreference, EngineSettings, NetworkStatus } from '../types';

interface SettingsModalProps {
  open: boolean;
  value: EngineSettings;
  networkStatus: NetworkStatus | null;
  onChange: (next: EngineSettings) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  value,
  networkStatus,
  onChange,
  onClose,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<EngineSettings>(value);

  useEffect(() => {
    if (open) {
      setDraft(value);
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const availableIds = new Set(networkStatus?.availableBrowsers.map((b) => b.id) || []);

  const handleSave = () => {
    onChange(draft);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4.5 w-4.5 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">检测与引擎设置</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          {/* 本机浏览器识别状态 */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Cpu className="h-4 w-4 text-blue-600" />
              本机已识别的浏览器引擎
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {networkStatus && networkStatus.availableBrowsers.length > 0 ? (
                networkStatus.availableBrowsers.map((b) => (
                  <span
                    key={b.id}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    {b.name}
                  </span>
                ))
              ) : (
                <span className="text-rose-600">
                  未检测到 Chrome / Edge / Playwright Chromium，请先安装 Chrome 或 Edge
                </span>
              )}
            </div>
          </div>

          {/* 优先浏览器选择 */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">优先使用的浏览器内核</label>
            <select
              value={draft.browser}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, browser: e.target.value as BrowserPreference }))
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="auto">
                自动兼容（优先 Chrome → Edge → 内置 Chromium）
              </option>
              <option value="chrome">
                Google Chrome {availableIds.has('chrome') ? '(已安装)' : '(未检测到，将自动回退)'}
              </option>
              <option value="msedge">
                Microsoft Edge {availableIds.has('msedge') ? '(已安装)' : '(未检测到，将自动回退)'}
              </option>
              <option value="chromium">
                Playwright 内置 Chromium {availableIds.has('chromium') ? '(已安装)' : '(未安装)'}
              </option>
            </select>
          </div>

          {/* 本机出口 IP 探测策略 */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">「本机出口 IP」识别策略</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, exitIpStrategy: 'standard' }))}
                className={`rounded-xl border p-3 text-left transition ${
                  draft.exitIpStrategy === 'standard'
                    ? 'border-blue-600 bg-blue-50/60 text-slate-900 ring-1 ring-blue-600/20'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                <div className="font-semibold">通用标准模式（推荐）</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  自动探测直连或系统代理出口 IP，速度最快
                </div>
              </button>
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, exitIpStrategy: 'claude_exit' }))}
                className={`rounded-xl border p-3 text-left transition ${
                  draft.exitIpStrategy === 'claude_exit'
                    ? 'border-blue-600 bg-blue-50/60 text-slate-900 ring-1 ring-blue-600/20'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                <div className="font-semibold">分流 AI 出口优先</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  适合规则分流环境，优先读取 AI 专用出口 IP
                </div>
              </button>
            </div>
          </div>

          {/* 并发数与单站超时 */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">
                并发检测数 ({draft.concurrency} 个标签页)
              </label>
              <input
                type="range"
                min={1}
                max={6}
                value={draft.concurrency}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, concurrency: Number(e.target.value) }))
                }
                className="w-full accent-blue-600"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">
                单站加载超时 ({draft.timeoutSec} 秒)
              </label>
              <input
                type="range"
                min={12}
                max={45}
                step={2}
                value={draft.timeoutSec}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, timeoutSec: Number(e.target.value) }))
                }
                className="w-full accent-blue-600"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
}
