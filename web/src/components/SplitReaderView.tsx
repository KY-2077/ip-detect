import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Maximize2,
  RefreshCw,
  SkipForward,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useState } from 'react';
import type { SiteResult } from '../types';

interface SplitReaderViewProps {
  results: SiteResult[];
  onOpenLightbox: (siteId: string, mode: 'card' | 'full') => void;
  onRetry: (siteId: string) => void;
}

export function SplitReaderView({ results, onOpenLightbox, onRetry }: SplitReaderViewProps) {
  const [selectedId, setSelectedId] = useState<string>(results[0]?.siteId || '');
  const [imageMode, setImageMode] = useState<'full' | 'card'>('full');
  const [zoom, setZoom] = useState<number>(100);

  const active = results.find((r) => r.siteId === selectedId) || results[0];
  if (!active) return null;

  const imgSrc = imageMode === 'full' ? active.fullImageUrl : active.cardImageUrl;

  return (
    <div className="grid min-h-[72vh] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:grid-cols-[260px_1fr]">
      {/* 左侧站点导航栏 */}
      <aside className="border-b border-slate-200/80 bg-slate-50/70 p-3 lg:border-r lg:border-b-0">
        <div className="mb-2 px-2 text-[11px] font-semibold tracking-wide text-slate-500">
          站点列表 ({results.length})
        </div>
        <div className="space-y-1">
          {results.map((item) => {
            const isSelected = item.siteId === active.siteId;
            return (
              <button
                key={item.siteId}
                type="button"
                onClick={() => setSelectedId(item.siteId)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition ${
                  isSelected
                    ? 'bg-white font-semibold text-blue-700 shadow-xs ring-1 ring-slate-200'
                    : 'text-slate-700 hover:bg-slate-200/50'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{item.siteName}</div>
                  <div className="truncate text-[11px] font-normal text-slate-400">
                    {item.summary?.scoreText || item.stageText || item.domain}
                  </div>
                </div>
                <MiniStatusIcon status={item.status} />
              </button>
            );
          })}
        </div>
      </aside>

      {/* 右侧高清完整页面图画布 */}
      <div className="flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{active.siteName}</h3>
            <a
              href={active.targetUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
            >
              {active.domain}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setImageMode('full')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  imageMode === 'full' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                完整长图
              </button>
              <button
                type="button"
                onClick={() => setImageMode('card')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  imageMode === 'card' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                核心区域
              </button>
            </div>

            <div className="flex items-center rounded-lg border border-slate-200 bg-white px-1 py-0.5 text-xs text-slate-700">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(50, z - 15))}
                className="p-1 hover:text-slate-950"
                title="缩小"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-11 text-center font-mono text-[11px]">{zoom}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(200, z + 15))}
                className="p-1 hover:text-slate-950"
                title="放大"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            {imgSrc && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenLightbox(active.siteId, imageMode)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  title="全屏灯箱"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <a
                  href={imgSrc}
                  download={`${active.siteId}_${imageMode}.png`}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  title="下载 PNG 截图"
                >
                  <Download className="h-3.5 w-3.5" />
                </a>
              </>
            )}

            <button
              type="button"
              onClick={() => onRetry(active.siteId)}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              title="重新采集"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100/70 p-4">
          {active.status === 'done' && imgSrc ? (
            <div className="flex justify-center">
              <img
                src={imgSrc}
                alt={`${active.siteName} 完整页面图`}
                style={{ width: `${zoom}%`, maxWidth: 'none' }}
                className="rounded-xl border border-slate-200 bg-white shadow-sm"
              />
            </div>
          ) : (
            <div className="flex h-[55vh] flex-col items-center justify-center gap-3 text-slate-500">
              <MiniStatusIcon status={active.status} />
              <div className="text-sm">{active.stageText || active.errorMessage || '等待采集完成...'}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MiniStatusIcon({ status }: { status: SiteResult['status'] }) {
  if (status === 'done') return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />;
  if (status === 'challenge') return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />;
  if (status === 'error') return <XCircle className="h-4 w-4 shrink-0 text-rose-500" />;
  if (status === 'skipped') return <SkipForward className="h-4 w-4 shrink-0 text-slate-400" />;
  return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />;
}
