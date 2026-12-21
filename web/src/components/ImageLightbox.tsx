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

function getFileExt(url?: string): string {
  if (!url) return 'jpg';
  const clean = url.split('?')[0];
  return clean.endsWith('.png') ? 'png' : 'jpg';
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
  const fileExt = getFileExt(imgSrc);

  const handleCopyImage = async () => {
    if (!imgSrc) return;
    try {
      const res = await fetch(imgSrc);
      const blob = await res.blob();
      // Clipboard API 仅稳定支持 image/png，若原图为 jpeg 则通过离屏 Canvas 转为 PNG 写入剪贴板
      let pngBlob = blob;
      if (blob.type !== 'image/png') {
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(bitmap, 0, 0);
        const converted = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/png'),
        );
        if (converted) pngBlob = converted;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 部分受限环境剪贴板不可用时静默忽略
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 backdrop-blur-md">
      {/* 顶部工具条 */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3"
      >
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
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(50, z - 20))}
              className="p-1 hover:text-white"
              title="缩小"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(100)}
              className="w-12 text-center font-mono hover:text-white"
              title="点击还原 100%"
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(240, z + 20))}
              className="p-1 hover:text-white"
              title="放大"
            >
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
              download={`${current.siteId}_${mode}.${fileExt}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              下载原图
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
            title="关闭 (Esc 或点击空白处)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 主看图区域：点击图片外深色空白背景可直接退出，Ctrl+滚轮或双击图片可快捷缩放 */}
      <div
        onClick={onClose}
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            setZoom((z) => (e.deltaY < 0 ? Math.min(240, z + 15) : Math.max(50, z - 15)));
          }
        }}
        className="relative flex-1 cursor-zoom-out overflow-auto p-6"
      >
        {currentIdx > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectSite(readyResults[currentIdx - 1].siteId);
            }}
            className="fixed top-1/2 left-4 z-10 -translate-y-1/2 rounded-full border border-slate-700 bg-slate-900/90 p-2.5 text-slate-200 shadow-lg hover:bg-slate-800"
            title="上一个站点 (←)"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {currentIdx < readyResults.length - 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectSite(readyResults[currentIdx + 1].siteId);
            }}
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
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setZoom((z) => (z === 100 ? 150 : 100));
              }}
              style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '1280px' : 'none' }}
              className="cursor-default rounded-xl border border-slate-800 shadow-2xl select-none"
              title="双击切换 100% / 150%，点击四周空白退出"
            />
          </div>
        )}
      </div>
    </div>
  );
}
