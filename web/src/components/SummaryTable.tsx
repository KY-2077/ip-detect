import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Hand,
  Loader2,
  Maximize2,
  RefreshCw,
  SkipForward,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { SiteResult } from '../types';

interface SummaryTableProps {
  results: SiteResult[];
  onJumpToCard: (siteId: string) => void;
  onOpenLightbox: (siteId: string, mode: 'card' | 'full') => void;
  onRetry: (siteId: string) => Promise<void> | void;
  onManualVerify: (siteId: string) => Promise<void> | void;
}

/**
 * 实测结果汇总表（对标清爽高可读浅色表格风格）：
 * 一屏快速扫读全部 14 站状态、耗时与核心风控标签，并支持一键锚点跳转至下方截图。
 */
export function SummaryTable({
  results,
  onJumpToCard,
  onOpenLightbox,
  onRetry,
  onManualVerify,
}: SummaryTableProps) {
  const [collapsed, setCollapsed] = useState(false);
  /** 正在执行人工验证或重试的站点 ID（互斥防连点，提供清晰转圈反馈） */
  const [busySiteId, setBusySiteId] = useState<string | null>(null);

  const runAction = async (siteId: string, fn: (id: string) => Promise<void> | void) => {
    if (busySiteId) return;
    setBusySiteId(siteId);
    try {
      await fn(siteId);
    } finally {
      setBusySiteId(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
      {/* 表头工具条 */}
      <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-slate-900">检测结果汇总表</h2>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            共 {results.length} 站
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        >
          {collapsed ? (
            <>
              展开汇总表
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              收起汇总表
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-semibold tracking-wide text-slate-500">
                <th className="w-[180px] px-5 py-2.5">站点</th>
                <th className="w-[110px] px-3 py-2.5">状态</th>
                <th className="w-[80px] px-3 py-2.5">耗时</th>
                <th className="px-3 py-2.5">核心摘要</th>
                <th className="w-[195px] px-5 py-2.5 text-right">截图与操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {results.map((r) => {
                const isWorking =
                  r.status === 'queued' || r.status === 'running' || r.status === 'capturing';
                const chips: Array<{ text: string; tone: 'blue' | 'green' | 'amber' | 'rose' | 'gray' }> = [];

                if (r.summary?.scoreText) {
                  chips.push({
                    text: r.summary.scoreText,
                    tone:
                      r.summary.riskLevel === 'high'
                        ? 'rose'
                        : r.summary.riskLevel === 'medium'
                          ? 'amber'
                          : 'blue',
                  });
                }
                if (r.summary?.isp) {
                  chips.push({ text: r.summary.isp, tone: 'blue' });
                }
                for (const tag of r.summary?.tags || []) {
                  chips.push({ text: tag, tone: 'blue' });
                }

                return (
                  <tr
                    key={r.siteId}
                    className="group transition-colors hover:bg-slate-50/80"
                  >
                    {/* 站点名 */}
                    <td className="px-5 py-2.5">
                      <div className="font-semibold text-slate-900">{r.siteName}</div>
                      <div className="text-[11px] text-slate-400">{r.domain}</div>
                    </td>

                    {/* 状态 */}
                    <td className="px-3 py-2.5">
                      <StatusBadge status={r.status} stageText={r.stageText} />
                    </td>

                    {/* 耗时 */}
                    <td className="px-3 py-2.5 font-mono text-slate-500">
                      {r.durationMs !== undefined ? `${(r.durationMs / 1000).toFixed(1)}s` : '—'}
                    </td>

                    {/* 核心摘要胶囊 */}
                    <td className="px-3 py-2.5">
                      {r.status === 'done' ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {chips.length > 0 ? (
                            chips.map((c, idx) => (
                              <span
                                key={`${c.text}-${idx}`}
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${chipToneClass[c.tone]}`}
                              >
                                {c.text}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400">已生成高清截图</span>
                          )}
                        </div>
                      ) : r.status === 'challenge' ? (
                        <span className="text-amber-700">触发安全校验，需人工验证后截图</span>
                      ) : r.status === 'skipped' ? (
                        <span className="text-slate-400">仅支持本机出口模式，已跳过</span>
                      ) : r.status === 'error' ? (
                        <span className="line-clamp-1 text-rose-600" title={r.errorMessage}>
                          {r.errorMessage || '采集失败'}
                        </span>
                      ) : (
                        <span className="text-slate-400">{r.stageText || '等待采集...'}</span>
                      )}
                    </td>

                    {/* 快捷操作 */}
                    <td className="px-5 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {r.status === 'done' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onJumpToCard(r.siteId)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                              title="滚动定位到下方网页截图"
                            >
                              定位
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenLightbox(r.siteId, 'full')}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100"
                              title="全屏查看完整页面图"
                            >
                              <Maximize2 className="h-3 w-3" />
                              原图
                            </button>
                          </>
                        )}

                        {r.status === 'challenge' && (
                          <button
                            type="button"
                            disabled={busySiteId !== null}
                            onClick={() => void runAction(r.siteId, onManualVerify)}
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-600 disabled:cursor-wait disabled:opacity-60"
                          >
                            {busySiteId === r.siteId ? (
                              <>
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                                验证中...
                              </>
                            ) : (
                              <>
                                <Hand className="h-3 w-3 shrink-0" />
                                人工验证
                              </>
                            )}
                          </button>
                        )}

                        {!isWorking && r.status !== 'done' && (
                          <button
                            type="button"
                            disabled={busySiteId !== null}
                            onClick={() => void runAction(r.siteId, onRetry)}
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 shrink-0 ${busySiteId === r.siteId ? 'animate-spin' : ''}`}
                            />
                            重试
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const chipToneClass = {
  blue: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/15',
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
  rose: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/15',
  gray: 'bg-slate-100 text-slate-700',
};

function StatusBadge({
  status,
  stageText,
}: {
  status: SiteResult['status'];
  stageText?: string;
}) {
  if (status === 'done') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
        <CheckCircle2 className="h-3 w-3" />
        成功
      </span>
    );
  }
  if (status === 'challenge') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
        <AlertTriangle className="h-3 w-3" />
        需验证
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20">
        <XCircle className="h-3 w-3" />
        失败
      </span>
    );
  }
  if (status === 'skipped') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
        <SkipForward className="h-3 w-3" />
        已跳过
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
      <Loader2 className="h-3 w-3 animate-spin" />
      {stageText === '排队中...' ? '排队' : '采集中'}
    </span>
  );
}
