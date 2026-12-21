import {
  ArrowLeft,
  Check,
  Clock,
  Columns2,
  Copy,
  Crop,
  Download,
  FileText,
  Globe,
  History,
  LayoutGrid,
  Loader2,
  LocateFixed,
  Maximize,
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
  Square,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  cancelDetectTaskApi,
  checkForUpdatesApi,
  clearAllCache,
  createDetectTask,
  deleteHistoryItem,
  fetchHistory,
  fetchMyIp,
  fetchNetworkStatus,
  fetchSites,
  fetchUpdateInfo,
  getExportHtmlUrl,
  installUpdateApi,
  resetBrowserState,
  retryFailedSitesApi,
  retrySite,
  saveUpdateSettingsApi,
  shutdownBackendServer,
  startUpdateDownloadApi,
  triggerManualVerify,
} from './api';
import { HistoryDrawer } from './components/HistoryDrawer';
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
  IpProfile,
  NetworkStatus,
  ProxyConfig,
  SiteMeta,
  SiteResult,
  UpdateCheckResult,
  UpdateDownloadState,
  UpdateSettings,
} from './types';

const STORAGE_KEYS = {
  engineSettings: 'ip_detect_engine_settings_v1',
  proxyConfig: 'ip_detect_proxy_config_v1',
  selectedSites: 'ip_detect_selected_sites_v1',
  viewPrefs: 'ip_detect_view_prefs_v1',
};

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

function loadJsonFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function loadSavedSiteIds(): string[] | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.selectedSites);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((x) => typeof x === 'string') ? parsed : null;
  } catch {
    return null;
  }
}

function buildPlainTextSummary(task: DetectTask): string {
  const geo = [task.ipProfile?.country, task.ipProfile?.region, task.ipProfile?.city, task.ipProfile?.org]
    .filter(Boolean)
    .join(' · ');
  const lines: string[] = [
    `【IP Detect 多源纯净度报告】`,
    `目标 IP：${task.targetIp} (${task.mode === 'local' ? '本机出口' : '指定 IP'} / ${task.proxyLabel})`,
    ...(geo ? [`基础归属：${geo}`] : []),
    `检测时间：${new Date(task.createdAt).toLocaleString('zh-CN')}`,
    `----------------------------------------`,
  ];

  for (const r of task.results) {
    if (r.status === 'done') {
      const parts = [
        r.summary?.scoreText,
        r.summary?.isp,
        ...(r.summary?.tags || []),
      ].filter(Boolean);
      lines.push(`• ${r.siteName}: ${parts.length > 0 ? parts.join(' | ') : '已采集截图'}`);
    } else if (r.status === 'challenge') {
      lines.push(`• ${r.siteName}: 需人工验证`);
    } else if (r.status === 'skipped') {
      lines.push(`• ${r.siteName}: 已跳过 (${r.stageText || ''})`);
    } else {
      lines.push(`• ${r.siteName}: 失败`);
    }
  }
  return lines.join('\n');
}

export function App() {
  const initialViewPrefs = loadJsonFromStorage<{
    viewMode: 'grid' | 'split';
    preferredImageMode: 'card' | 'full';
  }>(STORAGE_KEYS.viewPrefs, { viewMode: 'grid', preferredImageMode: 'full' });

  const [sites, setSites] = useState<SiteMeta[]>([]);
  const [selectedSiteIds, setSelectedSiteIds] = useState<string[]>([]);
  const [mode, setMode] = useState<DetectMode>('local');
  const [ipInput, setIpInput] = useState('');
  const [proxyConfig, setProxyConfig] = useState<ProxyConfig>(() =>
    loadJsonFromStorage(STORAGE_KEYS.proxyConfig, DEFAULT_PROXY),
  );
  const [engineSettings, setEngineSettings] = useState<EngineSettings>(() =>
    loadJsonFromStorage(STORAGE_KEYS.engineSettings, DEFAULT_SETTINGS),
  );
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus | null>(null);
  const [previewExitIp, setPreviewExitIp] = useState<{
    profile: IpProfile;
    latencyMs: number;
  } | null>(null);

  /** 当前展示的任务（打开页面默认 null，进入干净桌面工作台） */
  const [activeTask, setActiveTask] = useState<DetectTask | null>(null);
  /** 本地硬盘保留的最近最多 5 次历史结果 */
  const [historyList, setHistoryList] = useState<DetectTask[]>([]);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);

  const [viewMode, setViewMode] = useState<'grid' | 'split'>(initialViewPrefs.viewMode);
  const [preferredImageMode, setPreferredImageMode] = useState<'card' | 'full'>(
    initialViewPrefs.preferredImageMode,
  );

  const [proxyModalOpen, setProxyModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    siteId: string | null;
    mode: 'card' | 'full';
  }>({ siteId: null, mode: 'full' });

  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [retryingFailed, setRetryingFailed] = useState(false);
  const [resolvingMyIp, setResolvingMyIp] = useState(false);
  const [previewingExit, setPreviewingExit] = useState(false);
  const [refreshingNet, setRefreshingNet] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [resettingBrowser, setResettingBrowser] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [serverStopped, setServerStopped] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('1.1.0');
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
  const sitesLoadedRef = useRef(false);

  // 持久化引擎设置、视图偏好、非密码代理参数与勾选站点
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.engineSettings, JSON.stringify(engineSettings));
    } catch {
      // 忽略隐私模式限制
    }
  }, [engineSettings]);

  useEffect(() => {
    try {
      // 遵循安全红线：代理密码仅保留在当前运行内存中，不明文写入 localStorage
      const safeProxy: ProxyConfig = { ...proxyConfig, password: '' };
      window.localStorage.setItem(STORAGE_KEYS.proxyConfig, JSON.stringify(safeProxy));
    } catch {
      // 忽略存储限制
    }
    setPreviewExitIp(null);
  }, [proxyConfig]);

  useEffect(() => {
    setPreviewExitIp(null);
  }, [engineSettings.exitIpStrategy]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.viewPrefs,
        JSON.stringify({ viewMode, preferredImageMode }),
      );
    } catch {
      // 忽略存储限制
    }
  }, [viewMode, preferredImageMode]);

  useEffect(() => {
    if (!sitesLoadedRef.current) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.selectedSites, JSON.stringify(selectedSiteIds));
    } catch {
      // 忽略存储限制
    }
  }, [selectedSiteIds]);

  const upsertHistoryState = (task: DetectTask) => {
    setHistoryList((prev) => [task, ...prev.filter((item) => item.id !== task.id)].slice(0, 5));
  };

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
    }, 1000);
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
        const [siteList, savedHistory, netStatus] = await Promise.all([
          fetchSites(),
          fetchHistory(),
          fetchNetworkStatus().catch(() => null),
        ]);
        setSites(siteList);
        const implementedIds = new Set(siteList.filter((s) => s.implemented).map((s) => s.id));
        const savedIds = loadSavedSiteIds()?.filter((id) => implementedIds.has(id));
        if (savedIds && savedIds.length > 0) {
          setSelectedSiteIds(savedIds);
        } else {
          setSelectedSiteIds(
            siteList.filter((s) => s.implemented && s.defaultEnabled).map((s) => s.id),
          );
        }
        sitesLoadedRef.current = true;
        setHistoryList(savedHistory);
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
      const netStatus = await fetchNetworkStatus(showSpinner);
      setNetworkStatus((prev) => {
        if (prev && prev.systemProxy !== netStatus.systemProxy) {
          setPreviewExitIp(null);
        }
        return netStatus;
      });
    } catch {
      // 忽略偶发轮询异常
    } finally {
      if (showSpinner) setRefreshingNet(false);
    }
  };

  /** 智能监测系统代理变化：切回前台立即刷新 + 前台每 8 秒轻量同步（最小化在后台时自动休眠零开销） */
  useEffect(() => {
    const onFocusOrVisible = () => {
      if (!document.hidden) {
        void refreshNetworkStatus(false);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshNetworkStatus(false);
      }
    }, 8000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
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
      upsertHistoryState(task);
    });

    es.addEventListener('task_done', (e) => {
      const task = JSON.parse((e as MessageEvent).data) as DetectTask;
      setActiveTask(task);
      upsertHistoryState(task);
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
      upsertHistoryState(task);
      connectTaskStream(task.id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '启动检测任务失败');
    } finally {
      setStarting(false);
    }
  };

  const handleCancelDetect = async () => {
    if (!activeTask || activeTask.status !== 'running') return;
    setCancelling(true);
    try {
      eventSourceRef.current?.close();
      const updated = await cancelDetectTaskApi(activeTask.id);
      setActiveTask(updated);
      upsertHistoryState(updated);
      setInfoBanner('已停止当前检测任务，未完成的站点可随时单独或批量重试。');
      setTimeout(() => setInfoBanner(null), 3500);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '停止任务失败');
    } finally {
      setCancelling(false);
    }
  };

  const handleRetryFailedSites = async () => {
    if (!activeTask) return;
    setRetryingFailed(true);
    setErrorBanner(null);
    try {
      connectTaskStream(activeTask.id);
      const updated = await retryFailedSitesApi(activeTask.id, {
        proxy: proxyConfig,
        settings: engineSettings,
      });
      setActiveTask(updated);
      upsertHistoryState(updated);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '批量重试失败');
    } finally {
      setRetryingFailed(false);
    }
  };

  const handlePreviewExitIp = async () => {
    setPreviewingExit(true);
    setErrorBanner(null);
    try {
      const res = await fetchMyIp({ proxy: proxyConfig, settings: engineSettings });
      setPreviewExitIp(res);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '探测当前出口 IP 失败');
    } finally {
      setPreviewingExit(false);
    }
  };

  const handleFillMyIp = async () => {
    setResolvingMyIp(true);
    setErrorBanner(null);
    try {
      const res = await fetchMyIp({ proxy: proxyConfig, settings: engineSettings });
      setIpInput(res.profile.ip);
      setMode('custom');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '获取当前出口 IP 失败');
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
      const updated = await retrySite(activeTask.id, siteId, {
        proxy: proxyConfig,
        settings: engineSettings,
      });
      setActiveTask(updated);
      upsertHistoryState(updated);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '单站重试失败');
    }
  };

  const handleManualVerify = async (siteId: string) => {
    if (!activeTask) return;
    try {
      const updated = await triggerManualVerify(activeTask.id, siteId, {
        proxy: proxyConfig,
        settings: engineSettings,
      });
      setActiveTask(updated);
      upsertHistoryState(updated);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '人工验证流程失败');
    }
  };

  const handleDeleteHistoryItem = async (taskId: string) => {
    try {
      await deleteHistoryItem(taskId);
      setHistoryList((prev) => {
        const next = prev.filter((item) => item.id !== taskId);
        if (activeTask?.id === taskId) {
          setActiveTask(next[0] || null);
        }
        return next;
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '删除历史记录失败');
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    setMoreMenuOpen(false);
    setHistoryDrawerOpen(false);
    try {
      await clearAllCache();
      setActiveTask(null);
      setHistoryList([]);
      setInfoBanner('已清空全部本地检测历史与截图缓存');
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
      setInfoBanner('已重置本地浏览器 Profile（通行 Cookie 与缓存已清空）');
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
        setTimeout(() => {
          window.close();
        }, 120);
      }
    } catch {
      setServerStopped(true);
      window.close();
    }
  };

  const handleCopyTargetIp = async () => {
    if (!activeTask) return;
    try {
      await navigator.clipboard.writeText(activeTask.targetIp);
      setCopiedIp(true);
      setTimeout(() => setCopiedIp(false), 1600);
    } catch {
      // 忽略剪贴板受限异常
    }
  };

  const handleCopyTextSummary = async () => {
    if (!activeTask) return;
    try {
      await navigator.clipboard.writeText(buildPlainTextSummary(activeTask));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // 忽略剪贴板受限异常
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
  const cachedLastTask = historyList[0] || null;
  const progressPct =
    activeTask && activeTask.totalSites > 0
      ? Math.round((activeTask.completedSites / activeTask.totalSites) * 100)
      : 0;

  const doneResults = activeTask?.results.filter((r) => r.status === 'done') ?? [];
  const doneCount = doneResults.length;
  const challengeCount = activeTask?.results.filter((r) => r.status === 'challenge').length ?? 0;
  const errorCount = activeTask?.results.filter((r) => r.status === 'error').length ?? 0;
  const retryableCount =
    activeTask?.results.filter(
      (r) => r.status === 'error' || (r.status === 'skipped' && r.stageText === '已手动停止'),
    ).length ?? 0;

  // 聚合多站综合画像速览
  const highRiskHits = doneResults.filter((r) => r.summary?.riskLevel === 'high').length;
  const lowRiskHits = doneResults.filter((r) => r.summary?.riskLevel === 'low').length;
  const residentialHits = doneResults.filter((r) =>
    (r.summary?.tags || []).some((t) => /住宅|家宽|家庭/.test(t)),
  ).length;
  const nativeHits = doneResults.filter((r) =>
    (r.summary?.tags || []).some((t) => /原生/.test(t)),
  ).length;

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
      {/* 极简 56px 顶栏 */}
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

          {/* 右侧：最近记录对比 + 检测设置 + 更多菜单 */}
          <div className="flex items-center gap-2">
            {historyList.length > 0 && (
              <button
                type="button"
                onClick={() => setHistoryDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
                title="查看与对比最近 5 次节点检测报告"
              >
                <History className="h-3.5 w-3.5 text-blue-600" />
                <span>最近记录</span>
                <span className="rounded-full bg-slate-100 px-1.5 py-0.2 font-mono text-[11px] font-semibold text-slate-600">
                  {historyList.length}
                </span>
              </button>
            )}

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
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                title="更多功能"
              >
                <MoreHorizontal className="h-4 w-4" />
                {updateCheckResult?.hasUpdate && !updateCheckResult.isIgnored && (
                  <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
                )}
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
                    disabled={clearingCache || historyList.length === 0 || activeTask?.status === 'running'}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空本地历史缓存
                  </button>

                  {desktopMode === 'web' && (
                    <>
                      <div className="my-1 h-px bg-slate-100" />
                      <button
                        type="button"
                        onClick={() => void handleShutdownServer()}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Power className="h-3.5 w-3.5 text-rose-500" />
                        停止后台服务
                      </button>
                    </>
                  )}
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
            {/* 1. 顶部精简 IP 画像、综合风控速览与操作栏 */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-2xl font-bold tracking-tight text-slate-950">
                      {activeTask.targetIp}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyTargetIp()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                      title="复制目标 IP 地址"
                    >
                      {copiedIp ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          <span className="text-emerald-700">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制 IP
                        </>
                      )}
                    </button>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {activeTask.mode === 'local' ? '本机出口模式' : '指定 IP 模式'}
                    </span>
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      {activeTask.proxyLabel}
                    </span>
                    {residentialHits > 0 && (
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                        住宅/家宽 ({residentialHits}站)
                      </span>
                    )}
                    {nativeHits > 0 && (
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                        原生 IP ({nativeHits}站)
                      </span>
                    )}
                    {highRiskHits > 0 ? (
                      <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/15">
                        高风险告警 ({highRiskHits}站)
                      </span>
                    ) : (
                      lowRiskHits >= 2 && (
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                          风控表现纯净 ({lowRiskHits}站低风险)
                        </span>
                      )
                    )}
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

                {/* 右侧 KPI 指标 + 复制摘要 + 导出 + 停止/批量重试/重新检测 */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500">完成</span>
                      <span className="font-mono font-bold text-slate-900">
                        {activeTask.completedSites}/{activeTask.totalSites}
                      </span>
                    </div>
                    <span className="h-3.5 w-px bg-slate-200" />
                    <div className="flex items-center gap-1" title="成功站点数">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="font-mono font-semibold text-emerald-700">{doneCount}</span>
                    </div>
                    {challengeCount > 0 && (
                      <div className="flex items-center gap-1" title="需人工验证站点数">
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        <span className="font-mono font-semibold text-amber-700">{challengeCount}</span>
                      </div>
                    )}
                    {errorCount > 0 && (
                      <div className="flex items-center gap-1" title="失败站点数">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        <span className="font-mono font-semibold text-rose-700">{errorCount}</span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyTextSummary()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-950"
                    title="一键复制纯文本多站风控摘要"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-700">已复制摘要</span>
                      </>
                    ) : (
                      <>
                        <FileText className="h-3.5 w-3.5 text-slate-500" />
                        复制摘要
                      </>
                    )}
                  </button>

                  <a
                    href={getExportHtmlUrl(activeTask.id)}
                    download
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-950"
                  >
                    <Download className="h-3.5 w-3.5 text-blue-600" />
                    导出报告
                  </a>

                  {activeTask.status !== 'running' && retryableCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRetryFailedSites()}
                      disabled={retryingFailed}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 shadow-xs transition hover:bg-amber-100 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${retryingFailed ? 'animate-spin' : ''}`} />
                      重试未完成 ({retryableCount})
                    </button>
                  )}

                  {activeTask.status === 'running' ? (
                    <button
                      type="button"
                      onClick={() => void handleCancelDetect()}
                      disabled={cancelling}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 shadow-xs transition hover:bg-rose-100 disabled:opacity-60"
                    >
                      {cancelling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Square className="h-3 w-3 fill-current" />
                      )}
                      停止检测 ({progressPct}%)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleStartDetect()}
                      disabled={starting}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      {starting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current" />
                      )}
                      重新检测
                    </button>
                  )}
                </div>
              </div>

              {activeTask.status === 'running' && (
                <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300"
                    style={{ width: `${Math.max(progressPct, 6)}%` }}
                  />
                </div>
              )}
            </section>

            {/* 2. 实测结果汇总表 */}
            <SummaryTable
              results={activeTask.results}
              onJumpToCard={handleJumpToCard}
              onOpenLightbox={(siteId, imgMode) => setLightboxState({ siteId, mode: imgMode })}
              onRetry={handleRetrySite}
              onManualVerify={handleManualVerify}
            />

            {/* 3. 截图区标题、全局「核心图/全页图」切换与视图切换 */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <h2 className="text-sm font-semibold text-slate-900">
                网页实拍截图 ({doneCount}/{activeTask.totalSites})
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreferredImageMode('card')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                      preferredImageMode === 'card'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title="所有卡片优先显示核心结果裁剪图"
                  >
                    <Crop className="h-3.5 w-3.5" />
                    核心区域
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreferredImageMode('full')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                      preferredImageMode === 'full'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title="所有卡片显示完整页面长图"
                  >
                    <Maximize className="h-3.5 w-3.5" />
                    完整长图
                  </button>
                </div>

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
            </div>

            {/* 4. 网页截图结果区 */}
            {viewMode === 'grid' ? (
              <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {activeTask.results.map((result) => (
                  <SiteCard
                    key={result.siteId}
                    result={result}
                    preferredImageMode={preferredImageMode}
                    onOpenLightbox={(siteId, imgMode) => setLightboxState({ siteId, mode: imgMode })}
                    onRetry={handleRetrySite}
                    onManualVerify={handleManualVerify}
                  />
                ))}
              </section>
            ) : (
              <SplitReaderView
                results={activeTask.results}
                preferredImageMode={preferredImageMode}
                onOpenLightbox={(siteId, imgMode) => setLightboxState({ siteId, mode: imgMode })}
                onRetry={handleRetrySite}
                onManualVerify={handleManualVerify}
              />
            )}
          </>
        ) : (
          /* ================= 全宽对齐「桌面工作台」首页 ================= */
          <section className="space-y-6 pt-5 pb-6">
            <h1 className="text-center text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              多源 IP 纯净度检测
            </h1>

            {/* 1. 顶部全宽一体化任务启动栏 */}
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

                {/* 中间输入区或本机出口实时预览区 */}
                {mode === 'custom' ? (
                  <div className="relative flex flex-1 items-center">
                    <input
                      type="text"
                      value={ipInput}
                      onChange={(e) => setIpInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleStartDetect()}
                      placeholder="输入 IPv4 或 IPv6 地址，例如 1.1.1.1 或 2606:4700:4700::1111"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pr-28 pl-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleFillMyIp()}
                      disabled={resolvingMyIp}
                      className="absolute right-1.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                      title="按当前代理与分流策略探测并填入出口 IP"
                    >
                      {resolvingMyIp ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <LocateFixed className="h-3 w-3" />
                      )}
                      填入当前出口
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
                      {previewExitIp ? (
                        <div className="flex min-w-0 items-center gap-1.5 truncate">
                          <span className="shrink-0 text-slate-500">当前出口预览：</span>
                          <strong className="font-mono font-bold text-slate-900">
                            {previewExitIp.profile.ip}
                          </strong>
                          <span className="truncate text-slate-600">
                            {[
                              previewExitIp.profile.country,
                              previewExitIp.profile.city,
                              previewExitIp.profile.asn,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                            {previewExitIp.latencyMs}ms
                          </span>
                        </div>
                      ) : (
                        <div className="flex min-w-0 items-center truncate">
                          <span className="shrink-0">检测策略：</span>
                          <strong className="ml-1.5 truncate font-medium text-slate-800">
                            {engineSettings.exitIpStrategy === 'claude_exit'
                              ? '分流 AI 出口优先 · '
                              : '通用标准出口 · '}
                            {proxyConfig.mode === 'custom'
                              ? `${proxyConfig.protocol.toUpperCase()}://${proxyConfig.host}:${proxyConfig.port}`
                              : networkStatus?.systemProxy
                                ? `系统代理 (${networkStatus.systemProxy.replace(/^https?:\/\//, '')})`
                                : '本机直连网络'}
                          </strong>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePreviewExitIp()}
                        disabled={previewingExit}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-60"
                        title="开测前快速确认当前代理节点的真实出口 IP"
                      >
                        {previewingExit ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <LocateFixed className="h-3 w-3" />
                        )}
                        {previewExitIp ? '重测出口' : '预览出口 IP'}
                      </button>

                      <button
                        type="button"
                        onClick={() => void refreshNetworkStatus(true)}
                        disabled={refreshingNet}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
                        title="立即同步系统代理开关状态"
                      >
                        <RefreshCw className={`h-3 w-3 ${refreshingNet ? 'animate-spin text-blue-600' : ''}`} />
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleStartDetect()}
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

            {/* 2. 中部全宽 7×2 对称 14 站可视化矩阵（两行完整描述对齐，不局促截断） */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-sm font-semibold text-slate-900">检测站点矩阵</h2>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                    已选 {selectedSiteIds.length} / {implementedSites.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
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
                      <div
                        className="mt-2 line-clamp-2 min-h-[32px] w-full text-[11px] leading-4 text-slate-500"
                        title={site.description}
                      >
                        {site.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. 底部 2 列对称状态栏（左：网络链路；右：最近历史缓存与节点对比） */}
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
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">本地检测历史缓存</span>
                      {historyList.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setHistoryDrawerOpen(true)}
                          className="text-[11px] font-medium text-blue-600 hover:underline"
                        >
                          全部 {historyList.length} 条对比
                        </button>
                      )}
                    </div>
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
                      <div className="mt-0.5 text-slate-400">暂无本地缓存，开始检测后将自动保留最近 5 份</div>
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

      {/* 弹窗、抽屉与灯箱 */}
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

      <HistoryDrawer
        open={historyDrawerOpen}
        items={historyList}
        activeTaskId={activeTask?.id}
        onSelect={(task) => setActiveTask(task)}
        onDelete={(taskId) => void handleDeleteHistoryItem(taskId)}
        onClearAll={() => void handleClearCache()}
        onClose={() => setHistoryDrawerOpen(false)}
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
