import { Clock, History, Trash2, X } from 'lucide-react';
import type { DetectTask } from '../types';

interface HistoryDrawerProps {
  open: boolean;
  items: DetectTask[];
  activeTaskId?: string;
  onSelect: (task: DetectTask) => void;
  onDelete: (taskId: string) => void;
  onClose: () => void;
}

export function HistoryDrawer({
  open,
  items,
  activeTaskId,
  onSelect,
  onDelete,
  onClose,
}: HistoryDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">历史检测记录 ({items.length})</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {items.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500">暂无历史检测记录</div>
          ) : (
            items.map((item) => {
              const isCurrent = item.id === activeTaskId;
              const doneCount = item.results.filter((r) => r.status === 'done').length;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                  className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-3.5 transition ${
                    isCurrent
                      ? 'border-sky-500/50 bg-sky-500/10'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-100">
                        {item.targetIp}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {item.mode === 'local' ? '本机出口' : '指定 IP'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>
                        成功 {doneCount}/{item.totalSites}
                      </span>
                      <span>·</span>
                      <span className="truncate">{item.proxyLabel}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500">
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
                    className="rounded-lg p-1.5 text-slate-500 opacity-0 transition hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                    title="删除记录与截图"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
