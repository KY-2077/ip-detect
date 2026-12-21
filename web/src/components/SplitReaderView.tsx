import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Hand,
  Loader2,
  Maximize2,
  RefreshCw,
  SkipForward,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SiteResult } from '../types';

interface SplitReaderViewProps {
  results: SiteResult[];
  preferredImageMode: 'card' | 'full';
  onOpenLightbox: (siteId: string, mode: 'card' | 'full') => void;
  onRetry: (siteId: string) => Promise<void> | void;
  onManualVerify: (siteId: string) => Promise<void> | void;
}

function getFileExt(url?: string): string {
  if (!url) return 'jpg';
  const clean = url.split('?')[0];
  return clean.endsWith('.png') ? 'png' : 'jpg';
}

export function SplitReaderView({
  results,
  preferredImageMode,
  onOpenLightbox,
  onRetry,
  onManualVerify,
}: SplitReaderViewProps) {
  const [selectedId, setSelectedId] = useState<string>(results[0]?.siteId || '');
  const [imageMode, setImageMode] = useState<'full' | 'card'>(preferredImageMode);
  const [zoom, setZoom] = useState<number>(100);
  const [busySiteId, setBusySiteId] = useState<string | null>(null);

  useEffect(() => {
    setImageMode(preferredImageMode);
  }, [preferredImageMode]);

  const active = results.find((r) => r.siteId === selectedId) || results[0];
  if (!active) return null;

  const imgSrc = imageMode === 'full' ? active.fullImageUrl : active.cardImageUrl;
  const fileExt = getFileExt(imgSrc);
  const isWorking =
    active.status === 'queued' || active.status === 'running' || active.status === 'capturing';
  const isBusy = busySiteId === active.siteId;

  const runAction = async (fn: (id: string) => Promise<void> | void) => {
    if (busySiteId) return;
    setBusySiteId(active.siteId);
    try {
      await fn(active.siteId);
    } finally {
      setBusySiteId(null);
    }
  };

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

      {/* 右侧高清页面图画布 */}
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
              <button
                type="button"
                onClick={() => setZoom(100)}
                className="w-11 text-center font-mono text-[11px]"
                title="点击还原 100%"
              >
                {zoom}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(200, z + 15))}
                className="p-1 hover:text-slate-950"
                title="放大"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            {imgSrc && active.status === 'done' && (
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
                  download={`${active.siteId}_${imageMode}.${fileExt}`}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  title="下载截图"
                >
                  <Download className="h-3.5 w-3.5" />
                </a>
              </>
            )}

            <button
              type="button"
              disabled={isWorking || busySiteId !== null}
              onClick={() => void runAction(onRetry)}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40"
              title="重新采集"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100/70 p-4">
          {active.status === 'done' && imgSrc ? (
            <div className="flex justify-center">
              <img
                src={imgSrc}
                alt={`${active.siteName} 页面截图`}
                onClick={() => onOpenLightbox(active.siteId, imageMode)}
                style={{ width: `${zoom}%`, maxWidth: 'none' }}
                className="cursor-zoom-in rounded-xl border border-slate-200 bg-white shadow-sm"
              />
            </div>
          ) : active.status === 'challenge' ? (
            <div className="flex h-[55vh] flex-col items-center justify-center gap-3 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-1 ring-amber-200">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="max-w-sm">
                <div className="text-sm font-semibold text-slate-900">触发人机安全验证</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{active.errorMessage}</p>
              </div>
              <button
                type="button"
                disabled={busySiteId !== null}
                onClick={() => void runAction(onManualVerify)}
                className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-600 disabled:cursor-wait disabled:opacity-75"
              >
                {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hand className="h-3.5 w-3.5" />}
                {isBusy ? '正在拉起验证窗口，请完成后等待自动截图...' : '弹出浏览器窗口人工验证'}
              </button>
            </div>
          ) : (
            <div className="flex h-[55vh] flex-col items-center justify-center gap-3 text-center text-slate-500">
              <MiniStatusIcon status={active.status} />
              <div className="max-w-md text-xs leading-relaxed">
                {active.errorMessage || active.stageText || '等待采集完成...'}
              </div>
              {!isWorking && (
                <button
                  type="button"
                  disabled={busySiteId !== null}
                  onClick={() => void runAction(onRetry)}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                  重试采集
                </button>
              )}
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
