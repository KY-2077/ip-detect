import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { detectCommonChallenge, type SiteAdapter } from '../adapters/base.js';
import { getAdapterById } from '../adapters/index.js';
import { appConfig, capturesDir } from '../config.js';
import { ensureDataDirs, loadHistory, saveTaskToHistory } from '../storage/historyStore.js';
import type { DetectMode, DetectTask, EngineSettings, ProxyConfig, SiteResult } from '../types.js';
import { createBrowserSession } from './browserManager.js';
import { resolveIpProfile } from './ipResolver.js';
import { resolveProxy } from './proxyManager.js';

type TaskListener = (eventName: string, payload: unknown) => void;

interface ActiveTaskState {
  task: DetectTask;
  proxyConfig?: ProxyConfig;
  settings?: EngineSettings;
  listeners: Set<TaskListener>;
}

const activeTasks = new Map<string, ActiveTaskState>();

/** 广播事件给当前订阅该任务的所有 SSE 客户端 */
function emitTaskEvent(taskId: string, eventName: string, payload: unknown): void {
  const state = activeTasks.get(taskId);
  if (!state) return;
  for (const listener of state.listeners) {
    try {
      listener(eventName, payload);
    } catch {
      // 忽略已断开的监听者
    }
  }
}

/** 订阅任务 SSE 实时流 */
export function subscribeTask(taskId: string, listener: TaskListener): () => void {
  const state = activeTasks.get(taskId);
  if (!state) {
    return () => {};
  }
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

/** 获取内存或历史记录中的任务详情 */
export async function getTaskById(taskId: string): Promise<DetectTask | undefined> {
  const active = activeTasks.get(taskId);
  if (active) return active.task;
  const history = await loadHistory();
  return history.find((item) => item.id === taskId);
}

/** 创建并异步启动多站点并发检测任务 */
export async function startDetectTask(params: {
  mode: DetectMode;
  ip?: string;
  siteIds: string[];
  proxy?: ProxyConfig;
  settings?: EngineSettings;
}): Promise<DetectTask> {
  await ensureDataDirs();

  const adapters = params.siteIds
    .map((id) => getAdapterById(id))
    .filter((a): a is SiteAdapter => Boolean(a));

  if (adapters.length === 0) {
    throw new Error('请至少选择一个已启用的检测站点');
  }

  // 解析目标 IP 与基础画像
  const { profile } = await resolveIpProfile({
    ip: params.mode === 'custom' ? params.ip : undefined,
    proxy: params.proxy,
    exitIpStrategy: params.settings?.exitIpStrategy,
    browser: params.settings?.browser,
  });

  const taskId = `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}_${crypto.randomBytes(3).toString('hex')}`;
  const proxyPreview = await resolveProxy(params.proxy);
  const proxyLabel = proxyPreview.label;
  await proxyPreview.cleanup();

  const now = new Date().toISOString();
  const initialResults: SiteResult[] = adapters.map((adapter) => ({
    siteId: adapter.meta.id,
    siteName: adapter.meta.name,
    domain: adapter.meta.domain,
    targetUrl: adapter.buildUrl(params.mode, profile.ip),
    status: 'queued',
    stageText: '排队中...',
    updatedAt: now,
  }));

  const task: DetectTask = {
    id: taskId,
    mode: params.mode,
    targetIp: profile.ip,
    ipProfile: profile,
    proxyMode: params.proxy?.mode === 'custom' ? 'custom' : 'system',
    proxyLabel,
    createdAt: now,
    status: 'running',
    totalSites: adapters.length,
    completedSites: 0,
    results: initialResults,
  };

  // 仅在内存中保留当前最新任务，防止长时间运行积累内存引用
  activeTasks.clear();
  activeTasks.set(taskId, {
    task,
    proxyConfig: params.proxy,
    settings: params.settings,
    listeners: new Set(),
  });

  await saveTaskToHistory(task);

  // 后台异步执行采集，不阻塞 HTTP 响应
  void executeTaskQueue(taskId, adapters);

  return task;
}

/** 单站点重试 */
export async function retrySiteInTask(taskId: string, siteId: string, headless = true): Promise<void> {
  const adapter = getAdapterById(siteId);
  if (!adapter) {
    throw new Error(`未找到站点适配器: ${siteId}`);
  }

  let state = activeTasks.get(taskId);
  if (!state) {
    const historic = await getTaskById(taskId);
    if (!historic) throw new Error('任务不存在');
    state = { task: historic, listeners: new Set() };
    activeTasks.set(taskId, state);
  }

  const resolvedProxy = await resolveProxy(state.proxyConfig);
  const usePersistent = state.proxyConfig?.mode !== 'custom';
  const session = await createBrowserSession(
    resolvedProxy,
    headless,
    usePersistent,
    state.settings?.browser,
  );
  try {
    await runSingleSite(state.task, adapter, session.context, !headless, state.settings?.timeoutSec);
    recalcTaskProgress(state.task);
    await saveTaskToHistory(state.task);
    emitTaskEvent(taskId, 'task_update', state.task);
  } finally {
    await session.close();
    await resolvedProxy.cleanup();
  }
}

/** 并发执行任务队列 */
async function executeTaskQueue(taskId: string, adapters: SiteAdapter[]): Promise<void> {
  const state = activeTasks.get(taskId);
  if (!state) return;

  const resolvedProxy = await resolveProxy(state.proxyConfig);
  const usePersistent = state.proxyConfig?.mode !== 'custom';
  let session: Awaited<ReturnType<typeof createBrowserSession>> | null = null;

  try {
    session = await createBrowserSession(
      resolvedProxy,
      true,
      usePersistent,
      state.settings?.browser,
    );
    const queue = [...adapters];
    const desiredConcurrency = Math.min(Math.max(state.settings?.concurrency || appConfig.concurrency, 1), 6);
    const workerCount = Math.min(desiredConcurrency, queue.length);

    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const adapter = queue.shift();
        if (!adapter || !session) break;
        await runSingleSite(state.task, adapter, session.context, false, state.settings?.timeoutSec);
        recalcTaskProgress(state.task);
        await saveTaskToHistory(state.task);
      }
    });

    await Promise.all(workers);
  } catch (err) {
    const message = err instanceof Error ? err.message : '浏览器引擎启动失败';
    for (const r of state.task.results) {
      if (r.status === 'queued' || r.status === 'running') {
        r.status = 'error';
        r.errorMessage = message;
        r.stageText = '引擎异常';
        r.updatedAt = new Date().toISOString();
      }
    }
  } finally {
    if (session) await session.close();
    await resolvedProxy.cleanup();

    recalcTaskProgress(state.task);
    state.task.status = 'completed';
    state.task.finishedAt = new Date().toISOString();
    await saveTaskToHistory(state.task);
    emitTaskEvent(taskId, 'task_done', state.task);
  }
}

/** 执行单个站点的访问、清理、双图截图与摘要提取 */
async function runSingleSite(
  task: DetectTask,
  adapter: SiteAdapter,
  context: BrowserContext,
  isManualVerification: boolean,
  timeoutSec?: number,
): Promise<void> {
  const siteTimeoutMs = timeoutSec ? Math.min(Math.max(timeoutSec * 1000, 10000), 60000) : appConfig.siteTimeoutMs;
  const result = task.results.find((r) => r.siteId === adapter.meta.id);
  if (!result) return;

  const updateSite = (patch: Partial<SiteResult>) => {
    Object.assign(result, patch, { updatedAt: new Date().toISOString() });
    emitTaskEvent(task.id, 'site_update', { taskId: task.id, result });
  };

  // 指定 IP 模式下，自动跳过仅支持检测当前本机出口的站点
  if (task.mode === 'custom' && !adapter.meta.supportsCustomIp) {
    updateSite({
      status: 'skipped',
      stageText: '仅支持本机出口模式',
      errorMessage: '该站点主要用于检测当前本机出口与网络链路，请切换「本机出口检测」模式运行。',
    });
    return;
  }

  const startedAt = Date.now();
  const targetUrl = adapter.buildUrl(task.mode, task.targetIp);
  updateSite({
    targetUrl,
    status: 'running',
    stageText: isManualVerification ? '请在弹出窗口中完成验证...' : '正在访问页面...',
    errorMessage: undefined,
  });

  let page: Page | null = null;
  try {
    page = await context.newPage();
    page.setDefaultTimeout(siteTimeoutMs);

    // 访问页面（遇偶发连接关闭自动重试一次）
    try {
      await page.goto(targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: siteTimeoutMs,
      });
    } catch (navErr) {
      await page.waitForTimeout(1000);
      await page.goto(targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: siteTimeoutMs,
      });
    }

    if (adapter.performSearch) {
      updateSite({ stageText: '正在输入 IP 并查询...' });
      await adapter.performSearch(page, task.targetIp, task.mode);
    }

    updateSite({ stageText: '等待结果渲染...' });
    await adapter.waitForReady(page);

    // 若为人工验证模式：先等待页面与验证框完整加载，再置顶窗口并持续等待用户完成验证（连续两次确认无拦截才放行）
    if (isManualVerification) {
      await page.bringToFront().catch(() => {});
      let clearStreak = 0;
      for (let i = 0; i < 60; i++) {
        if (page.isClosed()) {
          throw new Error('验证窗口已提前关闭，请重试并在验证通过后再等待自动截图');
        }
        const stillBlocked = await detectCommonChallenge(page);
        if (!stillBlocked) {
          clearStreak++;
          if (clearStreak >= 2) {
            await page.waitForTimeout(1000);
            break;
          }
        } else {
          clearStreak = 0;
        }
        await page.waitForTimeout(1000);
      }
    }

    // 检测是否触发 Cloudflare / 人机验证
    const isChallenge = await detectCommonChallenge(page);
    if (isChallenge) {
      updateSite({
        status: 'challenge',
        stageText: '触发人机验证',
        durationMs: Date.now() - startedAt,
        errorMessage: '目标站点触发了安全校验/人机验证，请点击「人工验证」按钮在弹出窗口中手动通过后自动截图。',
      });
      return;
    }

    // 通用空白页兜底校验：防止站点偶发返回空白 HTML 却误判为「成功」
    const pageMetrics = await page
      .evaluate(() => ({
        textLen: (document.body?.innerText || '').trim().length,
        htmlLen: document.documentElement?.outerHTML.length || 0,
      }))
      .catch(() => ({ textLen: 100, htmlLen: 1000 }));
    if (pageMetrics.textLen < 15 && pageMetrics.htmlLen < 500) {
      updateSite({ stageText: '页面返回空白，正在自动重试...' });
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      await adapter.waitForReady(page);
      const retryChallenge = await detectCommonChallenge(page);
      if (retryChallenge) {
        updateSite({
          status: 'challenge',
          stageText: '触发人机验证',
          durationMs: Date.now() - startedAt,
          errorMessage: '目标站点触发了安全校验/人机验证，请点击「人工验证」按钮在弹出窗口中手动通过后自动截图。',
        });
        return;
      }
      const retryMetrics = await page
        .evaluate(() => ({
          textLen: (document.body?.innerText || '').trim().length,
          htmlLen: document.documentElement?.outerHTML.length || 0,
        }))
        .catch(() => ({ textLen: 0, htmlLen: 0 }));
      if (retryMetrics.textLen < 15 && retryMetrics.htmlLen < 500) {
        throw new Error('目标站点返回空白页面（可能临时限流或反爬拦截），请点击重试');
      }
    }

    // 注入去广告 / 隐藏 Cookie 横幅 CSS
    if (adapter.cleanupCss) {
      await page.addStyleTag({ content: adapter.cleanupCss }).catch(() => {});
    }

    updateSite({ status: 'capturing', stageText: '正在采集高清截图...' });

    const taskCaptureDir = path.join(capturesDir, task.id);
    await fs.mkdir(taskCaptureDir, { recursive: true });

    const cardFilename = `${adapter.meta.id}_card.png`;
    const fullFilename = `${adapter.meta.id}_full.png`;
    const cardPath = path.join(taskCaptureDir, cardFilename);
    const fullPath = path.join(taskCaptureDir, fullFilename);

    // 1. 采集完整页面长图（若超长页触发 Chromium 纹理上限，自动降级为首屏高清图）
    try {
      await page.screenshot({
        path: fullPath,
        fullPage: true,
        type: 'png',
        animations: 'disabled',
        timeout: 15000,
      });
    } catch {
      await page.screenshot({
        path: fullPath,
        fullPage: false,
        type: 'png',
        animations: 'disabled',
        timeout: 12000,
      });
    }

    // 2. 采集核心结果区截图（短超时快速匹配裁剪选择器，任何异常自动降级首屏）
    let clipped = false;
    if (adapter.clipSelectors && adapter.clipSelectors.length > 0) {
      for (const selector of adapter.clipSelectors) {
        const locator = page.locator(selector).first();
        const box = await locator.boundingBox({ timeout: 1200 }).catch(() => null);
        if (box && box.width >= 320 && box.height >= 160) {
          try {
            await page.screenshot({
              path: cardPath,
              type: 'png',
              animations: 'disabled',
              timeout: 12000,
              clip: {
                x: Math.max(0, box.x),
                y: Math.max(0, box.y),
                width: Math.min(box.width, 1360),
                height: Math.min(box.height, 2200),
              },
            });
            clipped = true;
            break;
          } catch {
            // 裁剪区域越界或为空时继续尝试或降级首屏
          }
        }
      }
    }
    if (!clipped) {
      await page.screenshot({
        path: cardPath,
        fullPage: false,
        type: 'png',
        animations: 'disabled',
        timeout: 12000,
      });
    }

    // 3. 提取结构化摘要
    const summary = adapter.extractSummary ? await adapter.extractSummary(page) : null;
    const cacheBust = Date.now();

    updateSite({
      status: 'done',
      stageText: '检测完成',
      durationMs: Date.now() - startedAt,
      cardImageUrl: `/captures/${task.id}/${cardFilename}?t=${cacheBust}`,
      fullImageUrl: `/captures/${task.id}/${fullFilename}?t=${cacheBust}`,
      summary: summary || undefined,
    });
  } catch (err) {
    const rawMsg = (err instanceof Error ? err.message : '页面加载或截图失败')
      // 清除 Playwright 日志中的 ANSI 控制符
      .replace(/\u001b\[[0-9;]*m/g, '')
      .split('\n')[0]
      .trim();

    let friendlyMsg = rawMsg.length > 160 ? `${rawMsg.slice(0, 160)}...` : rawMsg;
    const codeMatch = rawMsg.match(/ERR_[A-Z0-9_]+/);
    const errCode = codeMatch ? codeMatch[0] : 'CONNECTION_ERROR';
    if (/ERR_CONNECTION_CLOSED|ERR_CONNECTION_RESET|ERR_SSL/i.test(rawMsg)) {
      friendlyMsg = `连接被重置 (${adapter.meta.domain}, ${errCode})：当前出口节点或代理线路可能被目标站点阻断，请在代理软件中切换其他节点后重试。`;
    } else if (/ERR_CONNECTION_TIMED_OUT|Timeout/i.test(rawMsg)) {
      friendlyMsg = `访问超时 (${adapter.meta.domain})：当前网络或代理节点未能及时连通该站点，请检查代理节点或网络状态后重试。`;
    }

    updateSite({
      status: 'error',
      stageText: '采集失败',
      durationMs: Date.now() - startedAt,
      errorMessage: friendlyMsg,
    });
  } finally {
    if (page) {
      await page.close().catch(() => {});
    }
  }
}

function recalcTaskProgress(task: DetectTask): void {
  const terminalStatuses = new Set(['done', 'challenge', 'skipped', 'error']);
  task.completedSites = task.results.filter((r) => terminalStatuses.has(r.status)).length;
}
