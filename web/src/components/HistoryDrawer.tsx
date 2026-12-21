import { Clock, History, Trash2, X } from 'lucide-react';
import { useEffect } from 'react';
import type { DetectTask } from '../types';

interface HistoryDrawerProps {
  open: boolean;
  items: DetectTask[];
  activeTaskId?: string;
  onSelect: (task: DetectTask) => void;
  onDelete: (taskId: string) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export function HistoryDrawer({
  open,
  items,
  activeTaskId,
  onSelect,
  onDelete,
  onClearAll,
  onClose,
}: HistoryDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <History className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">最近检测对比 ({items.length}/5)</h2>
              <p className="text-[11px] text-slate-500">自动轮转保留最近 5 次节点检测报告</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            title="关闭 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50/50 p-4">
          {items.length === 0 ? (
            <div className="py-20 text-center text-xs text-slate-400">暂无本地检测历史记录</div>
          ) : (
            items.map((item) => {
              const isCurrent = item.id === activeTaskId;
              const doneCount = item.results.filter((r) => r.status === 'done').length;
              const locationText = [item.ipProfile?.country, item.ipProfile?.city, item.ipProfile?.asn]
                .filter(Boolean)
                .join(' · ');
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                  className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-3.5 transition ${
                    isCurrent
                      ? 'border-blue-500/60 bg-blue-50/50 ring-1 ring-blue-500/15'
                      : 'border-slate-200/90 bg-white hover:border-blue-300 hover:shadow-xs'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {item.targetIp}
                      </span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {item.mode === 'local' ? '本机出口' : '指定 IP'}
                      </span>
                      {isCurrent && (
                        <span className="rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          当前查看
                        </span>
                      )}
                    </div>
                    {locationText && (
                      <div className="mt-1 truncate text-[11px] text-slate-600">{locationText}</div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-medium text-emerald-700">
                        成功 {doneCount}/{item.totalSites}
                      </span>
                      <span>·</span>
                      <span className="truncate">{item.proxyLabel}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" />
                      {new Date(item.createdAt).toLocaleString('zh-CN')}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(item.id);
                    }}
                    className="rounded-lg p-1.5 text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                    title="删除该条记录与截图"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-100 bg-white px-5 py-3">
            <span className="text-[11px] text-slate-400">超出 5 条时将自动清理最旧截图</span>
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空全部
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
