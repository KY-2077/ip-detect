import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SiteResult } from '../types';

interface ImageLightboxProps {
  results: SiteResult[];
  activeSiteId: string | null;
  initialMode: 'card' | 'full';
  onClose: () => void;
  onSelectSite: (siteId: string) => void;
}

export function ImageLightbox({
  results,
  activeSiteId,
  initialMode,
  onClose,
  onSelectSite,
}: ImageLightboxProps) {
  const [mode, setMode] = useState<'card' | 'full'>(initialMode);
  const [zoom, setZoom] = useState(100);
  const [copied, setCopied] = useState(false);

  const readyResults = results.filter((r) => r.status === 'done' && (r.cardImageUrl || r.fullImageUrl));
  const currentIdx = readyResults.findIndex((r) => r.siteId === activeSiteId);
  const current = currentIdx >= 0 ? readyResults[currentIdx] : null;

  useEffect(() => {
    setMode(initialMode);
    setZoom(100);
  }, [activeSiteId, initialMode]);

  useEffect(() => {
    if (!activeSiteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && currentIdx > 0) {
        onSelectSite(readyResults[currentIdx - 1].siteId);
      }
      if (e.key === 'ArrowRight' && currentIdx < readyResults.length - 1) {
        onSelectSite(readyResults[currentIdx + 1].siteId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSiteId, currentIdx, readyResults, onClose, onSelectSite]);

  if (!activeSiteId || !current) return null;

  const imgSrc = mode === 'full' ? current.fullImageUrl : current.cardImageUrl;

  const handleCopyImage = async () => {
    if (!imgSrc) return;
    try {
      const res = await fetch(imgSrc);
      const blob = await res.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 部分非 HTTPS 环境剪贴板受限时静默忽略
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 backdrop-blur-md">
      {/* 顶部工具条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-white">{current.siteName}</span>
          <span className="text-xs text-slate-400">
            ({currentIdx + 1} / {readyResults.length})
          </span>
          <a
            href={current.targetUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-sky-400 hover:underline"
          >
            打开原网页
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('card')}
              className={`rounded-md px-2.5 py-1 transition ${
                mode === 'card' ? 'bg-sky-500 font-semibold text-slate-950' : 'text-slate-300'
              }`}
            >
              核心结果图
            </button>
            <button
              type="button"
              onClick={() => setMode('full')}
              className={`rounded-md px-2.5 py-1 transition ${
                mode === 'full' ? 'bg-sky-500 font-semibold text-slate-950' : 'text-slate-300'
              }`}
            >
              完整页面长图
            </button>
          </div>

          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-900 px-1 py-0.5 text-xs text-slate-300">
            <button type="button" onClick={() => setZoom((z) => Math.max(50, z - 20))} className="p-1">
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="w-11 text-center font-mono">{zoom}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(220, z + 20))} className="p-1">
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyImage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? '已复制' : '复制图片'}
          </button>

          {imgSrc && (
            <a
              href={imgSrc}
              download={`${current.siteId}_${mode}.png`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              下载 PNG
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
            title="关闭 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 主看图区域 */}
      <div className="relative flex-1 overflow-auto p-6">
        {currentIdx > 0 && (
          <button
            type="button"
            onClick={() => onSelectSite(readyResults[currentIdx - 1].siteId)}
            className="fixed top-1/2 left-4 z-10 -translate-y-1/2 rounded-full border border-slate-700 bg-slate-900/90 p-2.5 text-slate-200 shadow-lg hover:bg-slate-800"
            title="上一个站点 (←)"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {currentIdx < readyResults.length - 1 && (
          <button
            type="button"
            onClick={() => onSelectSite(readyResults[currentIdx + 1].siteId)}
            className="fixed top-1/2 right-4 z-10 -translate-y-1/2 rounded-full border border-slate-700 bg-slate-900/90 p-2.5 text-slate-200 shadow-lg hover:bg-slate-800"
            title="下一个站点 (→)"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}

        {imgSrc && (
          <div className="flex justify-center">
            <img
              src={imgSrc}
              alt={`${current.siteName} 高清截图`}
              style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '1280px' : 'none' }}
              className="rounded-xl border border-slate-800 shadow-2xl"
            />
          </div>
        )}
      </div>
    </div>
  );
}
