import {
  ArrowLeft,
  Check,
  Clock,
  Columns2,
  Download,
  Globe,
  History,
  LayoutGrid,
  Loader2,
  LocateFixed,
  MoreHorizontal,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  checkForUpdatesApi,
  clearAllCache,
  createDetectTask,
  fetchHistory,
  fetchMyIp,
  fetchNetworkStatus,
  fetchSites,
  fetchUpdateInfo,
  getExportHtmlUrl,
  installUpdateApi,
  resetBrowserState,
  retrySite,
  saveUpdateSettingsApi,
  shutdownBackendServer,
  startUpdateDownloadApi,
  triggerManualVerify,
} from './api';
import { ImageLightbox } from './components/ImageLightbox';
import { ProxyModal } from './components/ProxyModal';
import { SettingsModal } from './components/SettingsModal';
import { SiteCard } from './components/SiteCard';
import { SplitReaderView } from './components/SplitReaderView';
import { SummaryTable } from './components/SummaryTable';
import { UpdateModal } from './components/UpdateModal';
import type {
  DesktopMode,
  DetectMode,
  DetectTask,
  EngineSettings,
  NetworkStatus,
  ProxyConfig,
  SiteMeta,
  SiteResult,
  UpdateCheckResult,
  UpdateDownloadState,
  UpdateSettings,
} from './types';

const DEFAULT_PROXY: ProxyConfig = {
  mode: 'system',
  protocol: 'http',
  host: '127.0.0.1',
  port: 7890,
  username: '',
  password: '',
};

const DEFAULT_SETTINGS: EngineSettings = {
  browser: 'auto',
  concurrency: 3,
  timeoutSec: 28,
  exitIpStrategy: 'standard',
};

export function App() {
  const [sites, setSites] = useState<SiteMeta[]>([]);
  const [selectedSiteIds, setSelectedSiteIds] = useState<string[]>([]);
  const [mode, setMode] = useState<DetectMode>('local');
  const [ipInput, setIpInput] = useState('');
  const [proxyConfig, setProxyConfig] = useState<ProxyConfig>(DEFAULT_PROXY);
  const [engineSettings, setEngineSettings] = useState<EngineSettings>(DEFAULT_SETTINGS);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus | null>(null);

  /** 当前展示的任务（打开页面默认 null，进入干净桌面工作台） */
  const [activeTask, setActiveTask] = useState<DetectTask | null>(null);
  /** 本地硬盘保留的最新 1 次缓存结果 */
  const [cachedLastTask, setCachedLastTask] = useState<DetectTask | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'split'>('grid');

  const [proxyModalOpen, setProxyModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    siteId: string | null;
    mode: 'card' | 'full';
  }>({ siteId: null, mode: 'full' });

  const [starting, setStarting] = useState(false);
  const [resolvingMyIp, setResolvingMyIp] = useState(false);
  const [refreshingNet, setRefreshingNet] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [resettingBrowser, setResettingBrowser] = useState(false);
  const [serverStopped, setServerStopped] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('1.0.2');
  const [desktopMode, setDesktopMode] = useState<DesktopMode>('web');
  const [updateSettings, setUpdateSettings] = useState<UpdateSettings>({
    autoCheckOnStartup: true,
    ignoredVersion: null,
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [updateCheckResult, setUpdateCheckResult] = useState<UpdateCheckResult | null>(null);
  const [updateDownloadState, setUpdateDownloadState] = useState<UpdateDownloadState>({
    status: 'idle',
    version: null,
    assetName: null,
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    filePath: null,
    error: null,
  });
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [installUpdateMessage, setInstallUpdateMessage] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const info = await fetchUpdateInfo();
          if (cancelled) return;
          setAppVersion(info.currentVersion);
          setDesktopMode(info.desktopMode);
          setUpdateSettings(info.settings);
          setUpdateDownloadState(info.download);

          if (info.settings.autoCheckOnStartup) {
            const result = await checkForUpdatesApi();
            if (cancelled) return;
            setUpdateCheckResult(result);
            if (result.hasUpdate && !result.isIgnored) {
              setUpdateModalOpen(true);
            }
          }
        } catch {
          // 启动静默检查失败不打扰用户正常使用
        }
      })();
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (updateDownloadState.status !== 'downloading') return;
    const timer = window.setInterval(() => {
      void fetchUpdateInfo()
        .then((info) => {
          setUpdateDownloadState(info.download);
        })
        .catch(() => {});
    }, 500);
    return () => window.clearInterval(timer);
  }, [updateDownloadState.status]);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateCheckError(null);
    setInstallUpdateMessage(null);
    try {
      const [info, result] = await Promise.all([fetchUpdateInfo(), checkForUpdatesApi()]);
      setAppVersion(info.currentVersion);
      setDesktopMode(info.desktopMode);
      setUpdateSettings(info.settings);
      setUpdateDownloadState(info.download);
      setUpdateCheckResult(result);
    } catch (err) {
      setUpdateCheckError(err instanceof Error ? err.message : '检查更新失败，请检查网络连接');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenUpdateModal = () => {
    setMoreMenuOpen(false);
    setUpdateModalOpen(true);
    void handleCheckUpdates();
  };

  const handleStartUpdateDownload = async () => {
    if (!updateCheckResult?.downloadUrl || !updateCheckResult.assetName) return;
    setInstallUpdateMessage(null);
    try {
      const res = await startUpdateDownloadApi({
        version: updateCheckResult.latestVersion,
        assetName: updateCheckResult.assetName,
        downloadUrl: updateCheckResult.downloadUrl,
        expectedSize: updateCheckResult.assetSize,
      });
      setUpdateDownloadState(res.download);
    } catch (err) {
      setUpdateDownloadState((prev) => ({
        ...prev,
        status: 'error',
        error: err instanceof Error ? err.message : '启动下载失败',
      }));
    }
  };

  const handleInstallUpdate = async () => {
    setInstallingUpdate(true);
    try {
      const res = await installUpdateApi();
      setInstallUpdateMessage(res.message);
    } catch (err) {
      setUpdateDownloadState((prev) => ({
        ...prev,
        status: 'error',
        error: err instanceof Error ? err.message : '启动安装失败',
      }));
    } finally {
      setInstallingUpdate(false);
    }
  };

  const handleIgnoreUpdateVersion = async (version: string) => {
    try {
      const res = await saveUpdateSettingsApi({ ignoredVersion: version });
      setUpdateSettings(res.settings);
      setUpdateCheckResult((prev) => (prev ? { ...prev, isIgnored: true } : prev));
      setUpdateModalOpen(false);
      setInfoBanner(`已忽略 v${version} 的启动提醒，后续可在右上角菜单手动检查更新。`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '保存设置失败');
    }
  };

  const handleToggleAutoCheck = async (enabled: boolean) => {
    try {
      const res = await saveUpdateSettingsApi({ autoCheckOnStartup: enabled });
      setUpdateSettings(res.settings);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '保存设置失败');
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const [siteList, historyList, netStatus] = await Promise.all([
          fetchSites(),
          fetchHistory(),
          fetchNetworkStatus().catch(() => null),
        ]);
        setSites(siteList);
        setSelectedSiteIds(siteList.filter((s) => s.implemented && s.defaultEnabled).map((s) => s.id));
        setCachedLastTask(historyList[0] || null);
        setNetworkStatus(netStatus);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : '无法连接本地后端服务');
      }
    })();
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const refreshNetworkStatus = async (showSpinner = false) => {
    if (showSpinner) setRefreshingNet(true);
    try {
      const netStatus = await fetchNetworkStatus();
      setNetworkStatus(netStatus);
    } catch {
      // 忽略偶发轮询异常
    } finally {
      if (showSpinner) setRefreshingNet(false);
    }
  };

  /** 实时监测系统代理变化：切回窗口立即刷新 + 每 4 秒静默同步本地代理开关状态 */
  useEffect(() => {
    const onFocus = () => {
      void refreshNetworkStatus(false);
    };
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      void refreshNetworkStatus(false);
    }, 4000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, []);

  /** 点击页面其他空白处或按 Esc 自动收起「⋯」更多菜单 */
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  const connectTaskStream = (taskId: string) => {
    eventSourceRef.current?.close();
    const es = new EventSource(`/api/tasks/${encodeURIComponent(taskId)}/stream`);
    eventSourceRef.current = es;

    es.addEventListener('snapshot', (e) => {
      const task = JSON.parse((e as MessageEvent).data) as DetectTask;
      setActiveTask(task);
    });

    es.addEventListener('site_update', (e) => {
      const payload = JSON.parse((e as MessageEvent).data) as {
        taskId: string;
        result: SiteResult;
      };
      setActiveTask((prev) => {
        if (!prev || prev.id !== payload.taskId) return prev;
        const nextResults = prev.results.map((r) =>
          r.siteId === payload.result.siteId ? payload.result : r,
        );
        const terminal = new Set(['done', 'challenge', 'skipped', 'error']);
        return {
          ...prev,
          results: nextResults,
          completedSites: nextResults.filter((r) => terminal.has(r.status)).length,
        };
      });
    });

    es.addEventListener('task_update', (e) => {
      const task = JSON.parse((e as MessageEvent).data) as DetectTask;
      setActiveTask(task);
      setCachedLastTask(task);
    });

    es.addEventListener('task_done', (e) => {
      const task = JSON.parse((e as MessageEvent).data) as DetectTask;
      setActiveTask(task);
      setCachedLastTask(task);
      es.close();
    });

    es.onerror = () => {
      es.close();
    };
  };

  const handleStartDetect = async () => {
    setErrorBanner(null);
    if (selectedSiteIds.length === 0) {
      setErrorBanner('请至少勾选一个检测站点');
      return;
    }
    if (mode === 'custom' && !ipInput.trim()) {
      setErrorBanner('请输入要检测的 IPv4 或 IPv6 地址');
      return;
    }

    setStarting(true);
    try {
      const task = await createDetectTask({
        mode,
        ip: mode === 'custom' ? ipInput.trim() : undefined,
        siteIds: selectedSiteIds,
        proxy: proxyConfig,
        settings: engineSettings,
      });
      setActiveTask(task);
      setCachedLastTask(task);
      connectTaskStream(task.id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '启动检测任务失败');
    } finally {
      setStarting(false);
    }
  };

  const handleFillMyIp = async () => {
    setResolvingMyIp(true);
    setErrorBanner(null);
    try {
      const res = await fetchMyIp();
      setIpInput(res.profile.ip);
      setMode('custom');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '获取本机 IP 失败');
    } finally {
      setResolvingMyIp(false);
    }
  };

  const toggleSite = (siteId: string) => {
    setSelectedSiteIds((prev) =>
      prev.includes(siteId) ? prev.filter((id) => id !== siteId) : [...prev, siteId],
    );
  };

  const applyPreset = (preset: 'all' | 'fast6' | 'risk' | 'cn') => {
    if (preset === 'all') {
      setSelectedSiteIds(implementedSites.map((s) => s.id));
    } else if (preset === 'fast6') {
      const fastIds = new Set(['ip-net-coffee', 'ipinfo', 'ping0', 'scamalytics', 'ippure', 'ip-sb']);
      setSelectedSiteIds(implementedSites.filter((s) => fastIds.has(s.id)).map((s) => s.id));
    } else if (preset === 'cn') {
      const cnFriendlyIds = new Set(['ip-net-coffee', 'ping0', 'ippure', 'ip-sb', 'ipfinal', 'cleanip', 'ipkk']);
      setSelectedSiteIds(implementedSites.filter((s) => cnFriendlyIds.has(s.id)).map((s) => s.id));
    } else {
      setSelectedSiteIds(
        implementedSites.filter((s) => s.category === 'risk' || s.id === 'ip-net-coffee').map((s) => s.id),
      );
    }
  };

  const handleRetrySite = async (siteId: string) => {
    if (!activeTask) return;
    try {
      const updated = await retrySite(activeTask.id, siteId);
      setActiveTask(updated);
      setCachedLastTask(updated);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '单站重试失败');
    }
  };

  const handleManualVerify = async (siteId: string) => {
    if (!activeTask) return;
    try {
      const updated = await triggerManualVerify(activeTask.id, siteId);
      setActiveTask(updated);
      setCachedLastTask(updated);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '人工验证流程失败');
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    setMoreMenuOpen(false);
    try {
      await clearAllCache();
      setActiveTask(null);
      setCachedLastTask(null);
      setInfoBanner('已清空本地截图缓存');
      setTimeout(() => setInfoBanner(null), 3000);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '清空缓存失败');
    } finally {
      setClearingCache(false);
    }
  };

  const handleResetBrowser = async () => {
    setResettingBrowser(true);
    setMoreMenuOpen(false);
    try {
      await resetBrowserState();
      setInfoBanner('已重置本地 Chrome Profile（Cookie 与缓存已清空）');
      setTimeout(() => setInfoBanner(null), 3000);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '重置浏览器状态失败');
    } finally {
      setResettingBrowser(false);
    }
  };

  const handleShutdownServer = async () => {
    setMoreMenuOpen(false);
    try {
      const res = await shutdownBackendServer();
      if (res.isDesktop) {
        setInfoBanner('当前为桌面端模式，直接点击右上角「×」关闭窗口即可彻底退出');
      } else {
        setServerStopped(true);
        // --app 独立窗口可直接关闭；若普通浏览器标签页拦截 close()，则保留已停止提示页
        setTimeout(() => {
          window.close();
        }, 120);
      }
    } catch {
      setServerStopped(true);
      window.close();
    }
  };

  /** 点击汇总表某一行，平滑滚动定位到对应网页截图并闪烁高亮 */
  const handleJumpToCard = (siteId: string) => {
    setViewMode('grid');
    setTimeout(() => {
      const el = document.getElementById(`site-card-${siteId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.remove('card-highlight-flash');
        void el.offsetWidth;
        el.classList.add('card-highlight-flash');
      }
    }, 60);
  };

  const implementedSites = sites.filter((s) => s.implemented);
  const progressPct =
    activeTask && activeTask.totalSites > 0
      ? Math.round((activeTask.completedSites / activeTask.totalSites) * 100)
      : 0;

  const doneCount = activeTask?.results.filter((r) => r.status === 'done').length ?? 0;
  const challengeCount = activeTask?.results.filter((r) => r.status === 'challenge').length ?? 0;
  const errorCount = activeTask?.results.filter((r) => r.status === 'error').length ?? 0;

  if (serverStopped) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 text-slate-900">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Power className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900">后台服务已安全停止</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            本地服务与所有采集浏览器进程已彻底关闭并释放资源。如浏览器未自动关闭标签页，直接点击右上角「×」关闭即可。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* 极简 56px 顶栏（对标 Vercel / Stripe，克制干净） */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* 左侧品牌 + 返回首页 */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTask(null)}
              className="flex items-center gap-2.5 text-left transition hover:opacity-85"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
                <ShieldCheck className="h-4.5 w-4.5" />
              </div>
              <span className="text-[15px] font-bold tracking-tight text-slate-900">IP Detect</span>
            </button>

            {activeTask && (
              <>
                <span className="text-slate-300">/</span>
                <button
                  type="button"
                  onClick={() => setActiveTask(null)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  新建检测
                </button>
              </>
            )}
          </div>

          {/* 右侧：检测设置（与左下角代理设置完全不重复）+ 更多维护菜单 */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600" />
              检测设置
            </button>

            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setMoreMenuOpen((o) => !o)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                title="更多设置"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {moreMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={handleOpenUpdateModal}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
                  >
                    <span className="flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                      检查更新
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      v{appVersion}
                      {updateCheckResult?.hasUpdate && !updateCheckResult.isIgnored && (
                        <span className="h-2 w-2 rounded-full bg-blue-600" />
                      )}
                    </span>
                  </button>
                  <div className="my-1 h-px bg-slate-100" />
                  <button
                    type="button"
                    onClick={handleResetBrowser}
                    disabled={resettingBrowser || activeTask?.status === 'running'}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 text-slate-500 ${resettingBrowser ? 'animate-spin' : ''}`} />
                    重置浏览器 Cookie
                  </button>
                  <button
                    type="button"
                    onClick={handleClearCache}
                    disabled={clearingCache || !cachedLastTask || activeTask?.status === 'running'}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空本地截图缓存
                  </button>
                  <div className="my-1 h-px bg-slate-100" />
                  <button
                    type="button"
                    onClick={() => void handleShutdownServer()}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Power className="h-3.5 w-3.5 text-rose-500" />
                    停止后台服务
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 主内容容器 */}
      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-6 sm:px-6">
        {errorBanner && (
          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner(null)} className="text-rose-500 hover:text-rose-800">
              关闭
            </button>
          </div>
        )}

        {infoBanner && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700">
            <span>{infoBanner}</span>
            <button type="button" onClick={() => setInfoBanner(null)} className="text-emerald-600 hover:text-emerald-900">
              关闭
            </button>
          </div>
        )}

        {activeTask ? (
          /* ================= 检测结果页 ================= */
          <>
            {/* 1. 顶部精简 IP 画像与 KPI 统计卡（取代原缺陷胶囊条） */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-2xl font-bold tracking-tight text-slate-950">
                      {activeTask.targetIp}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {activeTask.mode === 'local' ? '本机出口模式' : '指定 IP 模式'}
                    </span>
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      {activeTask.proxyLabel}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {activeTask.ipProfile?.country && <span>{activeTask.ipProfile.country}</span>}
                    {activeTask.ipProfile?.region && <span>· {activeTask.ipProfile.region}</span>}
                    {activeTask.ipProfile?.city && <span>· {activeTask.ipProfile.city}</span>}
                    {activeTask.ipProfile?.org && (
                      <span className="font-mono text-slate-700">· {activeTask.ipProfile.org}</span>
                    )}
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      · <Clock className="h-3 w-3" />
                      {new Date(activeTask.createdAt).toLocaleString('zh-CN')}
                    </span>
                  </div>
                </div>

                {/* 右侧 KPI 指标 + 导出 + 重新检测 */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500">完成</span>
                      <span className="font-mono font-bold text-slate-900">
                        {activeTask.completedSites}/{activeTask.totalSites}
                      </span>
                    </div>
                    <span className="h-3.5 w-px bg-slate-200" />
                    <div className="flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="font-mono font-semibold text-emerald-700">{doneCount}</span>
                    </div>
                    {challengeCount > 0 && (
                      <div className="flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        <span className="font-mono font-semibold text-amber-700">{challengeCount}</span>
                      </div>
                    )}
                    {errorCount > 0 && (
                      <div className="flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        <span className="font-mono font-semibold text-rose-700">{errorCount}</span>
                      </div>
                    )}
                  </div>

                  <a
                    href={getExportHtmlUrl(activeTask.id)}
                    download
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-950"
                  >
                    <Download className="h-3.5 w-3.5 text-blue-600" />
                    导出报告
                  </a>

                  <button
                    type="button"
                    onClick={handleStartDetect}
                    disabled={starting || activeTask.status === 'running'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    {activeTask.status === 'running' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    {activeTask.status === 'running' ? `采集中 ${progressPct}%` : '重新检测'}
                  </button>
                </div>
              </div>

              {/* 采集进行中显示极细进度条 */}
              {activeTask.status === 'running' && (
                <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300"
                    style={{ width: `${Math.max(progressPct, 6)}%` }}
                  />
                </div>
              )}
            </section>

            {/* 2. 图三同款「实测结果汇总表」（清晰扫读 14 站结论，点击直达对应截图） */}
            <SummaryTable
              results={activeTask.results}
              onJumpToCard={handleJumpToCard}
              onOpenLightbox={(siteId, imgMode) => setLightboxState({ siteId, mode: imgMode })}
              onRetry={handleRetrySite}
              onManualVerify={handleManualVerify}
            />

            {/* 3. 截图区标题与视图切换 */}
            <div className="flex items-center justify-between pt-1">
              <h2 className="text-sm font-semibold text-slate-900">
                网页实拍截图 ({doneCount}/{activeTask.totalSites})
              </h2>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                    viewMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  对称网格
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                    viewMode === 'split'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  分栏精读
                </button>
              </div>
            </div>

            {/* 4. 网页截图结果区 */}
            {viewMode === 'grid' ? (
              <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {activeTask.results.map((result) => (
                  <SiteCard
                    key={result.siteId}
                    result={result}
                    onOpenLightbox={(siteId, imgMode) => setLightboxState({ siteId, mode: imgMode })}
                    onRetry={handleRetrySite}
                    onManualVerify={handleManualVerify}
                  />
                ))}
              </section>
            ) : (
              <SplitReaderView
                results={activeTask.results}
                onOpenLightbox={(siteId, imgMode) => setLightboxState({ siteId, mode: imgMode })}
                onRetry={handleRetrySite}
              />
            )}
          </>
        ) : (
          /* ================= 全宽对齐「桌面工作台」首页（保留大标题，主体适度下移） ================= */
          <section className="space-y-6 pt-5 pb-6">
            <h1 className="text-center text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              多源 IP 纯净度检测
            </h1>

            {/* 1. 顶部全宽一体化任务启动栏（大小不变） */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="flex shrink-0 items-center gap-3">
                  <h2 className="text-base font-bold tracking-tight text-slate-950">新建检测</h2>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setMode('local')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                        mode === 'local'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5 text-blue-600" />
                      本机出口 IP
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('custom')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                        mode === 'custom'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Search className="h-3.5 w-3.5 text-blue-600" />
                      指定 IP
                    </button>
                  </div>
                </div>

                {/* 中间输入区或本机出口链路提示 */}
                {mode === 'custom' ? (
                  <div className="relative flex flex-1 items-center">
                    <input
                      type="text"
                      value={ipInput}
                      onChange={(e) => setIpInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleStartDetect()}
                      placeholder="输入 IPv4 或 IPv6 地址，例如 1.1.1.1"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pr-24 pl-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleFillMyIp}
                      disabled={resolvingMyIp}
                      className="absolute right-1.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    >
                      {resolvingMyIp ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <LocateFixed className="h-3 w-3" />
                      )}
                      填入本机
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-2 text-xs text-slate-500">
                    <div className="flex min-w-0 items-center">
                      <span
                        className={`mr-2 h-2 w-2 shrink-0 rounded-full ${
                          proxyConfig.mode === 'custom' || networkStatus?.systemProxy
                            ? 'bg-emerald-500'
                            : 'bg-slate-400'
                        }`}
                      />
                      <span className="shrink-0">当前网络环境：</span>
                      <strong className="ml-1.5 truncate font-medium text-slate-800">
                        {proxyConfig.mode === 'custom'
                          ? `自定义代理 (${proxyConfig.protocol.toUpperCase()}://${proxyConfig.host}:${proxyConfig.port})`
                          : networkStatus?.systemProxy
                            ? `已接管系统代理 (${networkStatus.systemProxy.replace(/^https?:\/\//, '')})`
                            : '本机直连网络（未开启系统代理）'}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshNetworkStatus(true)}
                      disabled={refreshingNet}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
                      title="立即刷新当前系统代理状态"
                    >
                      <RefreshCw className={`h-3 w-3 ${refreshingNet ? 'animate-spin text-blue-600' : ''}`} />
                      刷新
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleStartDetect}
                  disabled={starting}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-600 disabled:opacity-60"
                >
                  {starting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                  开始检测 ({selectedSiteIds.length})
                </button>
              </div>
            </div>

            {/* 2. 中部全宽 7×2 对称 14 站可视化矩阵（含分类微标与简短能力说明） */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-sm font-semibold text-slate-900">检测站点矩阵</h2>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                    已选 {selectedSiteIds.length} / {implementedSites.length}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => applyPreset('all')}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    全部 14 站
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('fast6')}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    核心 6 站
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('risk')}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    风控纯净度
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('cn')}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    title="适合无代理直连环境常用站点"
                  >
                    直连友好
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSiteIds(
                        selectedSiteIds.length === implementedSites.length
                          ? []
                          : implementedSites.map((s) => s.id),
                      )
                    }
                    className="rounded-lg px-2 py-1 font-medium text-slate-400 transition hover:text-slate-700"
                  >
                    {selectedSiteIds.length === implementedSites.length ? '清空' : '全选'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
                {implementedSites.map((site) => {
                  const checked = selectedSiteIds.includes(site.id);
                  const catLabel =
                    site.category === 'risk'
                      ? '风控'
                      : site.category === 'geo'
                        ? '归属'
                        : site.category === 'leak'
                          ? '泄露'
                          : '综合';
                  return (
                    <button
                      key={site.id}
                      type="button"
                      onClick={() => toggleSite(site.id)}
                      className={`group flex flex-col items-start rounded-xl border p-3.5 text-left transition ${
                        checked
                          ? 'border-blue-500/45 bg-blue-50/35 shadow-[0_1px_2px_rgba(37,99,235,0.05)]'
                          : 'border-slate-200/80 bg-slate-50/40 opacity-65 hover:opacity-100'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                            checked
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          {catLabel}
                        </span>
                      </div>
                      <div className="mt-2.5 w-full truncate text-[13px] font-semibold text-slate-900">
                        {site.name}
                      </div>
                      <div className="mt-0.5 w-full truncate text-[11px] text-slate-400">
                        {site.domain}
                      </div>
                      <div className="mt-2 line-clamp-1 w-full text-[11px] text-slate-500" title={site.description}>
                        {site.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. 底部 2 列对称状态栏（左：网络链路；右：上次检测缓存） */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-5 py-4 text-xs shadow-xs">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                    <Settings2 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">代理与网络链路</div>
                    <div className="mt-0.5 truncate text-slate-500">
                      {proxyConfig.mode === 'custom'
                        ? `自定义：${proxyConfig.protocol.toUpperCase()}://${proxyConfig.host}:${proxyConfig.port}`
                        : networkStatus?.systemProxy
                          ? `已自动接管系统代理 (${networkStatus.systemProxy.replace(/^https?:\/\//, '')})`
                          : '当前为本机直连网络（未检测到系统代理）'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setProxyModalOpen(true)}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
                >
                  配置代理
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-5 py-4 text-xs shadow-xs">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                    <History className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">最近一次检测缓存</div>
                    {cachedLastTask ? (
                      <div className="mt-0.5 truncate text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">{cachedLastTask.targetIp}</span>
                        <span className="ml-1.5">
                          ({cachedLastTask.results.filter((r) => r.status === 'done').length}/
                          {cachedLastTask.totalSites} 站 ·{' '}
                          {new Date(cachedLastTask.createdAt).toLocaleString('zh-CN')})
                        </span>
                      </div>
                    ) : (
                      <div className="mt-0.5 text-slate-400">暂无本地缓存，开始检测后将自动保留最新 1 份</div>
                    )}
                  </div>
                </div>
                {cachedLastTask ? (
                  <button
                    type="button"
                    onClick={() => setActiveTask(cachedLastTask)}
                    className="shrink-0 rounded-lg bg-blue-50 px-3.5 py-1.5 font-semibold text-blue-700 transition hover:bg-blue-100"
                  >
                    查看报告
                  </button>
                ) : (
                  <span className="shrink-0 rounded-lg bg-slate-100 px-3 py-1.5 font-medium text-slate-400">
                    待检测
                  </span>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* 弹窗与灯箱 */}
      <ProxyModal
        open={proxyModalOpen}
        value={proxyConfig}
        onChange={setProxyConfig}
        onClose={() => setProxyModalOpen(false)}
      />

      <SettingsModal
        open={settingsModalOpen}
        value={engineSettings}
        networkStatus={networkStatus}
        onChange={setEngineSettings}
        onClose={() => setSettingsModalOpen(false)}
      />

      <ImageLightbox
        results={activeTask?.results || []}
        activeSiteId={lightboxState.siteId}
        initialMode={lightboxState.mode}
        onClose={() => setLightboxState((s) => ({ ...s, siteId: null }))}
        onSelectSite={(siteId) => setLightboxState((s) => ({ ...s, siteId }))}
      />

      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        currentVersion={appVersion}
        desktopMode={desktopMode}
        settings={updateSettings}
        checking={checkingUpdate}
        checkError={updateCheckError}
        checkResult={updateCheckResult}
        downloadState={updateDownloadState}
        installing={installingUpdate}
        installMessage={installUpdateMessage}
        onCheckNow={() => void handleCheckUpdates()}
        onStartDownload={() => void handleStartUpdateDownload()}
        onInstallNow={() => void handleInstallUpdate()}
        onIgnoreVersion={(ver) => void handleIgnoreUpdateVersion(ver)}
        onToggleAutoCheck={(enabled) => void handleToggleAutoCheck(enabled)}
      />
    </div>
  );
}
