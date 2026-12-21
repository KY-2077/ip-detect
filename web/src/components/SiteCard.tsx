import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hand,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RefreshCw,
  SkipForward,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SiteResult } from '../types';

interface SiteCardProps {
  result: SiteResult;
  preferredImageMode: 'card' | 'full';
  onOpenLightbox: (siteId: string, mode: 'card' | 'full') => void;
  onRetry: (siteId: string) => void;
  onManualVerify: (siteId: string) => void;
}

const riskBadgeStyle = {
  low: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
  medium: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
  high: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
  unknown: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/15',
};

export function SiteCard({
  result,
  preferredImageMode,
  onOpenLightbox,
  onRetry,
  onManualVerify,
}: SiteCardProps) {
  const [imageMode, setImageMode] = useState<'card' | 'full'>(preferredImageMode);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setImageMode(preferredImageMode);
  }, [preferredImageMode]);

  const imgSrc = imageMode === 'full' ? result.fullImageUrl : result.cardImageUrl;
  const isWorking =
    result.status === 'queued' || result.status === 'running' || result.status === 'capturing';

  const handleRetry = async () => {
    setBusy(true);
    try {
      await onRetry(result.siteId);
    } finally {
      setBusy(false);
    }
  };

  const handleManual = async () => {
    setBusy(true);
    try {
      await onManualVerify(result.siteId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      id={`site-card-${result.siteId}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs transition duration-200 hover:border-slate-300 hover:shadow-md"
    >
      {/* 卡片顶栏 */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <StatusDot status={result.status} />
          <div className="flex min-w-0 items-baseline gap-2">
            <h3 className="truncate text-sm font-semibold text-slate-900">{result.siteName}</h3>
            <span className="hidden truncate text-xs text-slate-400 sm:inline">{result.domain}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {result.durationMs !== undefined && result.status === 'done' && (
            <span className="mr-1.5 inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
              <Clock className="h-3 w-3" />
              {(result.durationMs / 1000).toFixed(1)}s
            </span>
          )}

          {result.status === 'done' && (
            <>
              <button
                type="button"
                onClick={() => setImageMode((m) => (m === 'card' ? 'full' : 'card'))}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                title="切换完整页面图 / 核心区域图"
              >
                {imageMode === 'full' ? '全页图' : '核心图'}
              </button>
              <button
                type="button"
                onClick={() => onOpenLightbox(result.siteId, imageMode)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
                title="全屏高清查看"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            disabled={isWorking || busy}
            onClick={handleRetry}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
            title="重新采集该站点"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          </button>

          <a
            href={result.targetUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
            title="在新标签页打开原网址"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* 1 行柔和摘要标签 */}
      {result.summary && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2">
          {result.summary.scoreText && (
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                riskBadgeStyle[result.summary.riskLevel]
              }`}
            >
              {result.summary.scoreText}
            </span>
          )}
          {result.summary.isp && (
            <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-medium text-blue-700 ring-1 ring-inset ring-blue-600/15">
              {result.summary.isp}
            </span>
          )}
          {result.summary.tags?.map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* 截图展示区域（与白底网页截图浑然一体） */}
      <div className="relative h-[460px] w-full overflow-hidden bg-slate-50">
        {result.status === 'done' && imgSrc ? (
          <div
            onClick={() => onOpenLightbox(result.siteId, imageMode)}
            className="h-full w-full cursor-zoom-in overflow-y-auto bg-white"
          >
            <img
              src={imgSrc}
              alt={`${result.siteName} 检测截图`}
              className="block w-full"
              loading="lazy"
            />
            <div className="pointer-events-none absolute right-3 bottom-3 rounded-lg bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-sm backdrop-blur-xs transition group-hover:opacity-100">
              滚轮上下浏览 · 点击全屏看图
            </div>
          </div>
        ) : isWorking ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-600">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-800">{result.stageText || '采集中...'}</div>
              <div className="mt-1 max-w-xs truncate text-xs text-slate-400">{result.targetUrl}</div>
            </div>
          </div>
        ) : result.status === 'challenge' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-1 ring-amber-200">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="max-w-xs">
              <div className="text-sm font-semibold text-slate-900">触发人机安全验证</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{result.errorMessage}</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleManual}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-600 disabled:cursor-wait disabled:opacity-75"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Hand className="h-3.5 w-3.5" />
              )}
              {busy ? '正在拉起验证窗口，请完成后等待自动截图...' : '弹出浏览器窗口人工验证'}
            </button>
          </div>
        ) : result.status === 'skipped' ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <SkipForward className="h-7 w-7 text-slate-400" />
            <div className="text-sm font-medium text-slate-700">已自动跳过</div>
            <p className="max-w-xs text-xs leading-relaxed text-slate-500">{result.errorMessage}</p>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 p-6 text-center">
            <XCircle className="h-8 w-8 text-rose-500" />
            <div className="text-sm font-semibold text-slate-900">采集失败</div>
            <p className="max-w-sm text-xs leading-relaxed text-slate-500">{result.errorMessage}</p>
            <button
              type="button"
              disabled={busy}
              onClick={handleRetry}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试采集
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function StatusDot({ status }: { status: SiteResult['status'] }) {
  if (status === 'done') return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />;
  if (status === 'challenge') return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />;
  if (status === 'error') return <XCircle className="h-4 w-4 shrink-0 text-rose-500" />;
  if (status === 'skipped') return <SkipForward className="h-4 w-4 shrink-0 text-slate-400" />;
  if (status === 'capturing') return <ImageIcon className="h-4 w-4 shrink-0 animate-pulse text-blue-600" />;
  return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />;
}
