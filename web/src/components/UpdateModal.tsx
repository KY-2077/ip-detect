import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import type {
  DesktopMode,
  UpdateCheckResult,
  UpdateDownloadState,
  UpdateSettings,
} from '../types';

interface UpdateModalProps {
  open: boolean;
  onClose: () => void;
  currentVersion: string;
  desktopMode: DesktopMode;
  settings: UpdateSettings;
  checking: boolean;
  checkError: string | null;
  checkResult: UpdateCheckResult | null;
  downloadState: UpdateDownloadState;
  installing: boolean;
  installMessage: string | null;
  onCheckNow: () => void;
  onStartDownload: () => void;
  onInstallNow: () => void;
  onIgnoreVersion: (version: string) => void;
  onToggleAutoCheck: (enabled: boolean) => void;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function UpdateModal({
  open,
  onClose,
  currentVersion,
  desktopMode,
  settings,
  checking,
  checkError,
  checkResult,
  downloadState,
  installing,
  installMessage,
  onCheckNow,
  onStartDownload,
  onInstallNow,
  onIgnoreVersion,
  onToggleAutoCheck,
}: UpdateModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasUpdate = Boolean(checkResult?.hasUpdate);
  const isDownloading = downloadState.status === 'downloading';
  const isReady =
    downloadState.status === 'ready' &&
    (!checkResult || downloadState.version === checkResult.latestVersion);
  const canDirectDownload = Boolean(checkResult?.downloadUrl && checkResult?.assetName);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">软件更新</h3>
              <p className="text-xs text-slate-500">当前版本：v{currentVersion}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            title="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体内容 */}
        <div className="space-y-4 px-5 py-4">
          {checking && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              <span>正在联网检查 GitHub Release 最新版本...</span>
            </div>
          )}

          {!checking && checkError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div className="flex-1 space-y-1">
                  <div className="font-semibold">检查更新失败</div>
                  <div className="text-rose-600/90">{checkError}</div>
                </div>
              </div>
            </div>
          )}

          {!checking && !checkError && checkResult && !hasUpdate && (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-4 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold">当前已是最新版本（v{currentVersion}）</div>
                <div className="mt-0.5 text-emerald-700/80">
                  无需更新，您可以放心继续使用。
                </div>
              </div>
            </div>
          )}

          {!checking && !checkError && checkResult && hasUpdate && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-blue-950">
                    <span>发现新版本 v{checkResult.latestVersion}</span>
                    {checkResult.isIgnored && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        已忽略自动提醒
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-blue-700">
                    当前 v{checkResult.currentVersion} → 最新 v{checkResult.latestVersion}
                    {checkResult.assetSize ? ` · ${formatBytes(checkResult.assetSize)}` : ''}
                  </div>
                </div>
                <a
                  href={checkResult.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-700 transition hover:bg-blue-50"
                >
                  Release
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {/* 更新日志 */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="mb-1.5 text-xs font-semibold text-slate-700">更新说明</div>
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-600">
                  {checkResult.releaseNotes}
                </div>
              </div>

              {/* 下载进度 / 错误 / 安装提示 */}
              {isDownloading && (
                <div className="space-y-1.5 rounded-xl border border-blue-100 bg-blue-50/40 p-3">
                  <div className="flex items-center justify-between text-xs text-slate-700">
                    <span className="font-medium">正在下载安装包...</span>
                    <span className="tabular-nums text-blue-700">
                      {downloadState.percent}%
                      {downloadState.totalBytes > 0
                        ? ` (${formatBytes(downloadState.downloadedBytes)} / ${formatBytes(downloadState.totalBytes)})`
                        : ''}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all duration-300"
                      style={{ width: `${Math.max(4, downloadState.percent)}%` }}
                    />
                  </div>
                </div>
              )}

              {downloadState.status === 'error' && downloadState.error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {downloadState.error}
                </div>
              )}

              {installMessage && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  {installMessage}
                </div>
              )}
            </div>
          )}

          {/* 启动时自动检查开关 */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-slate-800">启动时自动检查更新</div>
              <div className="text-[11px] text-slate-500">
                开启后每次打开软件会在后台静默检查是否有新版本
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoCheckOnStartup}
              onClick={() => onToggleAutoCheck(!settings.autoCheckOnStartup)}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.autoCheckOnStartup ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                  settings.autoCheckOnStartup ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* 底部操作区 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCheckNow}
              disabled={checking || isDownloading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              重新检查
            </button>

            {hasUpdate && checkResult && !isDownloading && !isReady && (
              <button
                type="button"
                onClick={() => onIgnoreVersion(checkResult.latestVersion)}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800"
              >
                忽略此版本
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {hasUpdate && checkResult && canDirectDownload && !isReady && (
              <button
                type="button"
                onClick={onStartDownload}
                disabled={isDownloading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-60"
              >
                {isDownloading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    下载中 {downloadState.percent}%
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {desktopMode === 'setup' ? '立即下载并更新' : '下载新版安装包'}
                  </>
                )}
              </button>
            )}

            {hasUpdate && isReady && (
              <button
                type="button"
                onClick={onInstallNow}
                disabled={installing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
              >
                {installing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : desktopMode === 'setup' ? (
                  <Download className="h-3.5 w-3.5" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5" />
                )}
                {desktopMode === 'setup' ? '立即安装并重启' : '打开安装包目录'}
              </button>
            )}

            {hasUpdate && checkResult && !canDirectDownload && (
              <a
                href={checkResult.releaseUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700"
              >
                前往下载新版
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
