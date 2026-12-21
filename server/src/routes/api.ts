import type { FastifyInstance } from 'fastify';
import { getAllSitesMeta } from '../adapters/index.js';
import { detectAvailableBrowsers, resetBrowserProfile } from '../core/browserManager.js';
import { isValidIp, resolveIpProfile } from '../core/ipResolver.js';
import { detectWindowsSystemProxy } from '../core/proxyManager.js';
import { buildOfflineHtmlReport } from '../core/reportExporter.js';
import {
  applyDownloadedUpdate,
  checkForUpdates,
  getAppVersion,
  getDesktopMode,
  getDownloadState,
  loadUpdateSettings,
  saveUpdateSettings,
  startUpdateDownload,
} from '../core/updater.js';
import {
  cancelDetectTask,
  getTaskById,
  retryFailedSitesInTask,
  retrySiteInTask,
  startDetectTask,
  subscribeTask,
} from '../core/taskScheduler.js';
import {
  clearAllHistory,
  deleteTaskFromHistory,
  loadHistory,
} from '../storage/historyStore.js';
import type { DetectMode, EngineSettings, ProxyConfig } from '../types.js';

export async function registerApiRoutes(
  app: FastifyInstance,
  onShutdown?: () => Promise<void> | void,
): Promise<void> {
  /** 获取全部 14 个站点元数据 */
  app.get('/api/sites', async () => {
    return { sites: getAllSitesMeta() };
  });

  /** 探测当前系统网络代理与可用浏览器引擎 */
  app.get<{ Querystring: { refresh?: string } }>('/api/network-status', async (req) => {
    const force = req.query?.refresh === '1';
    const [systemProxy, availableBrowsers] = await Promise.all([
      detectWindowsSystemProxy(force),
      Promise.resolve(detectAvailableBrowsers(force)),
    ]);
    return {
      systemProxy,
      availableBrowsers,
      recommendedBrowser: availableBrowsers[0]?.name || '未检测到可用浏览器',
    };
  });

  /** 快速获取当前出口 IP（支持传入当前代理与分流识别策略） */
  app.get('/api/my-ip', async (_req, reply) => {
    try {
      const result = await resolveIpProfile({});
      return result;
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : '获取本机出口 IP 失败',
      });
    }
  });

  app.post<{ Body: { proxy?: ProxyConfig; settings?: EngineSettings } }>(
    '/api/my-ip',
    async (req, reply) => {
      try {
        const result = await resolveIpProfile({
          proxy: req.body?.proxy,
          exitIpStrategy: req.body?.settings?.exitIpStrategy,
          browser: req.body?.settings?.browser,
        });
        return result;
      } catch (err) {
        return reply.code(500).send({
          error: err instanceof Error ? err.message : '获取当前出口 IP 失败',
        });
      }
    },
  );

  /** 测试自定义代理连通性并返回代理出口 IP 与延迟 */
  app.post<{ Body: { proxy?: ProxyConfig } }>('/api/proxy/test', async (req, reply) => {
    try {
      const result = await resolveIpProfile({ proxy: req.body?.proxy });
      return { ok: true, ...result };
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        error: err instanceof Error ? err.message : '代理连接失败',
      });
    }
  });

  /** 发起多源 IP 检测任务 */
  app.post<{
    Body: {
      mode: DetectMode;
      ip?: string;
      siteIds: string[];
      proxy?: ProxyConfig;
      settings?: EngineSettings;
    };
  }>('/api/tasks', async (req, reply) => {
    const { mode, ip, siteIds, proxy, settings } = req.body || {};
    if (mode !== 'custom' && mode !== 'local') {
      return reply.code(400).send({ error: '无效的检测模式' });
    }
    if (mode === 'custom' && (!ip || !isValidIp(ip))) {
      return reply.code(400).send({ error: '请输入合法的 IPv4 或 IPv6 地址' });
    }
    if (!Array.isArray(siteIds) || siteIds.length === 0) {
      return reply.code(400).send({ error: '请至少选择一个检测站点' });
    }

    try {
      const task = await startDetectTask({ mode, ip, siteIds, proxy, settings });
      return { task };
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : '创建检测任务失败',
      });
    }
  });

  /** 获取任务快照 */
  app.get<{ Params: { taskId: string } }>('/api/tasks/:taskId', async (req, reply) => {
    const task = await getTaskById(req.params.taskId);
    if (!task) {
      return reply.code(404).send({ error: '任务不存在' });
    }
    return { task };
  });

  /** SSE 实时推送任务与各站点进度 */
  app.get<{ Params: { taskId: string } }>('/api/tasks/:taskId/stream', async (req, reply) => {
    const { taskId } = req.params;
    const task = await getTaskById(taskId);
    if (!task) {
      return reply.code(404).send({ error: '任务不存在' });
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const sendEvent = (event: string, data: unknown) => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    // 连接建立后立刻下发当前完整快照
    sendEvent('snapshot', task);

    if (task.status === 'completed') {
      sendEvent('task_done', task);
      reply.raw.end();
      return reply;
    }

    const unsubscribe = subscribeTask(taskId, (eventName, payload) => {
      sendEvent(eventName, payload);
      if (eventName === 'task_done') {
        unsubscribe();
        reply.raw.end();
      }
    });

    req.raw.on('close', () => {
      unsubscribe();
    });

    return reply;
  });

  /** 手动中止正在运行的检测任务 */
  app.post<{ Params: { taskId: string } }>('/api/tasks/:taskId/cancel', async (req, reply) => {
    const task = await cancelDetectTask(req.params.taskId);
    if (!task) {
      return reply.code(404).send({ error: '任务不存在' });
    }
    return { task };
  });

  /** 批量并发重试任务中所有失败或已停止的站点 */
  app.post<{
    Params: { taskId: string };
    Body: { proxy?: ProxyConfig; settings?: EngineSettings };
  }>('/api/tasks/:taskId/retry-failed', async (req, reply) => {
    try {
      const task = await retryFailedSitesInTask(req.params.taskId, {
        proxy: req.body?.proxy,
        settings: req.body?.settings,
      });
      return { task };
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : '批量重试失败',
      });
    }
  });

  /** 单个站点重试（headless，支持附带代理与引擎设置） */
  app.post<{
    Params: { taskId: string; siteId: string };
    Body: { proxy?: ProxyConfig; settings?: EngineSettings };
  }>('/api/tasks/:taskId/sites/:siteId/retry', async (req, reply) => {
    try {
      await retrySiteInTask(req.params.taskId, req.params.siteId, true, {
        proxy: req.body?.proxy,
        settings: req.body?.settings,
      });
      const task = await getTaskById(req.params.taskId);
      return { task };
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : '重试失败',
      });
    }
  });

  /** 单个站点弹出可见窗口进行人工验证并自动重截 */
  app.post<{
    Params: { taskId: string; siteId: string };
    Body: { proxy?: ProxyConfig; settings?: EngineSettings };
  }>('/api/tasks/:taskId/sites/:siteId/manual', async (req, reply) => {
    try {
      await retrySiteInTask(req.params.taskId, req.params.siteId, false, {
        proxy: req.body?.proxy,
        settings: req.body?.settings,
      });
      const task = await getTaskById(req.params.taskId);
      return { task };
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : '人工验证流程失败',
      });
    }
  });

  /** 一键导出单文件离线 HTML 报告 */
  app.get<{ Params: { taskId: string } }>(
    '/api/tasks/:taskId/export/html',
    async (req, reply) => {
      const task = await getTaskById(req.params.taskId);
      if (!task) {
        return reply.code(404).send({ error: '任务不存在' });
      }
      const html = await buildOfflineHtmlReport(task);
      const safeIp = task.targetIp.replace(/[^0-9a-zA-Z._-]/g, '_');
      reply.header('Content-Type', 'text/html; charset=utf-8');
      reply.header(
        'Content-Disposition',
        `attachment; filename="ip-detect-${safeIp}.html"`,
      );
      return reply.send(html);
    },
  );

  /** 重置持久化浏览器 Profile（清空 Cookie 与浏览器缓存） */
  app.post('/api/browser/reset', async () => {
    await resetBrowserProfile();
    return { ok: true };
  });

  /** 获取本地保留的最新记录 */
  app.get('/api/history', async () => {
    const history = await loadHistory();
    return { history };
  });

  /** 一键清空全部本地缓存截图与记录 */
  app.delete('/api/history', async () => {
    await clearAllHistory();
    return { ok: true };
  });

  /** 删除指定历史任务 */
  app.delete<{ Params: { taskId: string } }>('/api/history/:taskId', async (req) => {
    await deleteTaskFromHistory(req.params.taskId);
    return { ok: true };
  });

  /** 手动关闭本地 Web 后台服务（释放所有采集浏览器进程与端口） */
  app.post('/api/server/shutdown', async () => {
    const isDesktop = Boolean(process.versions.electron);
    if (!isDesktop && onShutdown) {
      setTimeout(() => {
        void Promise.resolve(onShutdown()).finally(() => process.exit(0));
      }, 150);
    }
    return { ok: true, isDesktop };
  });

  /** 获取应用当前版本、运行模式、更新偏好与下载状态 */
  app.get('/api/update/info', async () => {
    const settings = await loadUpdateSettings();
    return {
      currentVersion: getAppVersion(),
      desktopMode: getDesktopMode(),
      settings,
      download: getDownloadState(),
    };
  });

  /** 保存更新偏好（如启动自动检查开关、忽略特定版本） */
  app.post<{ Body: { autoCheckOnStartup?: boolean; ignoredVersion?: string | null } }>(
    '/api/update/settings',
    async (req) => {
      const settings = await saveUpdateSettings(req.body || {});
      return { ok: true, settings };
    },
  );

  /** 联网检查 GitHub Release 最新版本 */
  app.post('/api/update/check', async (_req, reply) => {
    try {
      const result = await checkForUpdates();
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : '检查更新失败，请稍后重试',
      });
    }
  });

  /** 开始在后台下载新版安装包 */
  app.post<{
    Body: {
      version: string;
      assetName: string;
      downloadUrl: string;
      expectedSize?: number | null;
    };
  }>('/api/update/download', async (req, reply) => {
    const { version, assetName, downloadUrl, expectedSize } = req.body || {};
    if (!version || !assetName || !downloadUrl) {
      return reply.code(400).send({ error: '缺少下载参数' });
    }
    try {
      const state = startUpdateDownload({ version, assetName, downloadUrl, expectedSize });
      return { ok: true, download: state };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : '启动更新下载失败',
      });
    }
  });

  /** 执行已下载的更新安装包（安装版自动退出并静默覆盖重启） */
  app.post('/api/update/install', async (_req, reply) => {
    try {
      const result = await applyDownloadedUpdate(onShutdown);
      return result;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : '启动安装失败',
      });
    }
  });
}
