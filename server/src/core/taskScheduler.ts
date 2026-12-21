import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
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
  cancelled: boolean;
  abortSession?: () => Promise<void>;
  runnerPromise?: Promise<void>;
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

/** 是否有任何采集任务正在后台占用浏览器队列 */
function hasRunningQueueExcluding(excludeTaskId?: string): boolean {
  for (const [id, st] of activeTasks.entries()) {
    if (id !== excludeTaskId && st.task.status === 'running' && !st.cancelled) {
      return true;
    }
  }
  return false;
}

/** 手动中止正在运行的检测任务，立即释放采集浏览器锁并保存已完成部分 */
export async function cancelDetectTask(taskId: string): Promise<DetectTask | undefined> {
  const state = activeTasks.get(taskId);
  if (!state) {
    return getTaskById(taskId);
  }
  if (state.task.status !== 'running' || state.cancelled) {
    return state.task;
  }

  state.cancelled = true;
  state.task.cancelled = true;
  const now = new Date().toISOString();

  for (const r of state.task.results) {
    if (r.status === 'queued' || r.status === 'running' || r.status === 'capturing') {
      r.status = 'skipped';
      r.stageText = '已手动停止';
      r.errorMessage = '检测任务已手动停止，可点击重试单独采集该站点。';
      r.updatedAt = now;
      emitTaskEvent(taskId, 'site_update', { taskId, result: r });
    }
  }

  await state.abortSession?.().catch(() => {});
  await state.runnerPromise?.catch(() => {});

  return state.task;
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

  // 若仍有旧任务在后台运行，先优雅中止并等待其释放浏览器会话锁，防止抢锁与互相覆盖
  for (const [oldId, oldState] of Array.from(activeTasks.entries())) {
    if (oldState.task.status === 'running') {
      await cancelDetectTask(oldId);
    }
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

  // 仅在内存中保留最近活跃任务状态，防止长期运行累积内存引用
  for (const [id, st] of Array.from(activeTasks.entries())) {
    if (st.task.status === 'completed' && st.listeners.size === 0) {
      activeTasks.delete(id);
    }
  }

  const state: ActiveTaskState = {
    task,
    proxyConfig: params.proxy,
    settings: params.settings,
    listeners: new Set(),
    cancelled: false,
  };
  activeTasks.set(taskId, state);

  await saveTaskToHistory(task);

  // 后台异步执行采集，不阻塞 HTTP 响应
  state.runnerPromise = executeTaskQueue(taskId, adapters);

  return task;
}

/** 确保获取或恢复任务的内存状态，并注入前端最新传入的代理与引擎配置 */
async function ensureTaskState(
  taskId: string,
  override?: { proxy?: ProxyConfig; settings?: EngineSettings },
): Promise<ActiveTaskState> {
  let state = activeTasks.get(taskId);
  if (!state) {
    const historic = await getTaskById(taskId);
    if (!historic) throw new Error('任务不存在或已被清理');
    state = {
      task: historic,
      proxyConfig: override?.proxy,
      settings: override?.settings,
      listeners: new Set(),
      cancelled: false,
    };
    activeTasks.set(taskId, state);
  } else {
    if (override?.proxy && !state.proxyConfig) {
      state.proxyConfig = override.proxy;
    }
    if (override?.settings && !state.settings) {
      state.settings = override.settings;
    }
  }
  return state;
}

/** 单站点重试或弹出人工验证 */
export async function retrySiteInTask(
  taskId: string,
  siteId: string,
  headless = true,
  override?: { proxy?: ProxyConfig; settings?: EngineSettings },
): Promise<void> {
  const adapter = getAdapterById(siteId);
  if (!adapter) {
    throw new Error(`未找到站点适配器: ${siteId}`);
  }

  const state = await ensureTaskState(taskId, override);
  const effectiveProxy = override?.proxy ?? state.proxyConfig;
  const effectiveSettings = override?.settings ?? state.settings;
  const usePersistent = effectiveProxy?.mode !== 'custom';

  const targetResult = state.task.results.find((r) => r.siteId === siteId);
  if (targetResult && usePersistent && (state.task.status === 'running' || hasRunningQueueExcluding())) {
    targetResult.status = 'running';
    targetResult.stageText = '等待当前并发队列释放浏览器...';
    targetResult.updatedAt = new Date().toISOString();
    emitTaskEvent(taskId, 'site_update', { taskId, result: targetResult });
  }

  const resolvedProxy = await resolveProxy(effectiveProxy);
  const session = await createBrowserSession(
    resolvedProxy,
    headless,
    usePersistent,
    effectiveSettings?.browser,
  );
  try {
    await runSingleSite(state.task, adapter, session.context, !headless, effectiveSettings?.timeoutSec, () => false);
    recalcTaskProgress(state.task);
    await saveTaskToHistory(state.task);
    emitTaskEvent(taskId, 'task_update', state.task);
  } finally {
    await session.close();
    await resolvedProxy.cleanup();
  }
}

/** 批量重试任务中所有失败/已跳过的站点（复用单个浏览器会话并发执行，速度快 3~5 倍） */
export async function retryFailedSitesInTask(
  taskId: string,
  override?: { proxy?: ProxyConfig; settings?: EngineSettings },
): Promise<DetectTask> {
  const state = await ensureTaskState(taskId, override);
  if (state.task.status === 'running' && !state.cancelled) {
    throw new Error('当前任务正在采集中，请等待完成或先停止后再批量重试');
  }

  const retryTargets = state.task.results
    .filter((r) => r.status === 'error' || (r.status === 'skipped' && r.stageText === '已手动停止'))
    .map((r) => getAdapterById(r.siteId))
    .filter((a): a is SiteAdapter => Boolean(a));

  if (retryTargets.length === 0) {
    return state.task;
  }

  const effectiveProxy = override?.proxy ?? state.proxyConfig;
  const effectiveSettings = override?.settings ?? state.settings;
  const usePersistent = effectiveProxy?.mode !== 'custom';
  const now = new Date().toISOString();

  for (const adapter of retryTargets) {
    const r = state.task.results.find((item) => item.siteId === adapter.meta.id);
    if (r) {
      r.status = 'queued';
      r.stageText = '排队重试中...';
      r.errorMessage = undefined;
      r.updatedAt = now;
    }
  }

  state.cancelled = false;
  state.task.cancelled = false;
  state.task.status = 'running';
  recalcTaskProgress(state.task);
  emitTaskEvent(taskId, 'task_update', state.task);

  const resolvedProxy = await resolveProxy(effectiveProxy);
  const session = await createBrowserSession(
    resolvedProxy,
    true,
    usePersistent,
    effectiveSettings?.browser,
  );
  state.abortSession = () => session.close();

  try {
    const queue = [...retryTargets];
    const desiredConcurrency = Math.min(Math.max(effectiveSettings?.concurrency || appConfig.concurrency, 1), 6);
    const workerCount = Math.min(desiredConcurrency, queue.length);

    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0 && !state.cancelled) {
        const adapter = queue.shift();
        if (!adapter) break;
        await runSingleSite(
          state.task,
          adapter,
          session.context,
          false,
          effectiveSettings?.timeoutSec,
          () => state.cancelled,
        );
        recalcTaskProgress(state.task);
        if (!state.cancelled) {
          await saveTaskToHistory(state.task);
        }
      }
    });

    await Promise.all(workers);
  } finally {
    state.abortSession = undefined;
    await session.close();
    await resolvedProxy.cleanup();
    recalcTaskProgress(state.task);
    state.task.status = 'completed';
    state.task.finishedAt = new Date().toISOString();
    await saveTaskToHistory(state.task);
    emitTaskEvent(taskId, 'task_done', state.task);
  }

  return state.task;
}

/** 并发执行任务队列 */
async function executeTaskQueue(taskId: string, adapters: SiteAdapter[]): Promise<void> {
  const state = activeTasks.get(taskId);
  if (!state) return;

  const resolvedProxy = await resolveProxy(state.proxyConfig);
  const usePersistent = state.proxyConfig?.mode !== 'custom';
  let session: Awaited<ReturnType<typeof createBrowserSession>> | null = null;

  try {
    if (state.cancelled) return;
    session = await createBrowserSession(
      resolvedProxy,
      true,
      usePersistent,
      state.settings?.browser,
    );
    state.abortSession = () => (session ? session.close() : Promise.resolve());

    if (state.cancelled) return;

    const queue = [...adapters];
    const desiredConcurrency = Math.min(Math.max(state.settings?.concurrency || appConfig.concurrency, 1), 6);
    const workerCount = Math.min(desiredConcurrency, queue.length);

    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0 && !state.cancelled) {
        const adapter = queue.shift();
        if (!adapter || !session || state.cancelled) break;
        await runSingleSite(
          state.task,
          adapter,
          session.context,
          false,
          state.settings?.timeoutSec,
          () => state.cancelled,
        );
        recalcTaskProgress(state.task);
        if (!state.cancelled && activeTasks.get(taskId) === state) {
          await saveTaskToHistory(state.task);
        }
      }
    });

    await Promise.all(workers);
  } catch (err) {
    if (!state.cancelled) {
      const message = err instanceof Error ? err.message : '浏览器引擎启动失败';
      for (const r of state.task.results) {
        if (r.status === 'queued' || r.status === 'running') {
          r.status = 'error';
          r.errorMessage = message;
          r.stageText = '引擎异常';
          r.updatedAt = new Date().toISOString();
        }
      }
    }
  } finally {
    state.abortSession = undefined;
    if (session) await session.close();
    await resolvedProxy.cleanup();

    recalcTaskProgress(state.task);
    state.task.status = 'completed';
    state.task.finishedAt = new Date().toISOString();
    if (activeTasks.get(taskId) === state) {
      await saveTaskToHistory(state.task);
      emitTaskEvent(taskId, 'task_done', state.task);
    }
  }
}

/** 执行单个站点的访问、清理、高质量压缩双图截图与摘要提取 */
async function runSingleSite(
  task: DetectTask,
  adapter: SiteAdapter,
  context: BrowserContext,
  isManualVerification: boolean,
  timeoutSec?: number,
  isCancelled: () => boolean = () => false,
): Promise<void> {
  if (isCancelled()) return;

  const siteTimeoutMs = timeoutSec ? Math.min(Math.max(timeoutSec * 1000, 10000), 60000) : appConfig.siteTimeoutMs;
  const result = task.results.find((r) => r.siteId === adapter.meta.id);
  if (!result) return;

  const updateSite = (patch: Partial<SiteResult>) => {
    if (isCancelled() && result.stageText === '已手动停止') return;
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
      if (isCancelled()) return;
      await page.waitForTimeout(800);
      await page.goto(targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: siteTimeoutMs,
      });
    }

    if (isCancelled()) return;

    if (adapter.performSearch) {
      updateSite({ stageText: '正在输入 IP 并查询...' });
      await adapter.performSearch(page, task.targetIp, task.mode);
    }

    if (isCancelled()) return;

    updateSite({ stageText: '等待结果渲染...' });
    await adapter.waitForReady(page);

    if (isCancelled()) return;

    // 若为人工验证模式：先等待页面与验证框完整加载，再置顶窗口并持续等待用户完成验证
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
            await page.waitForTimeout(800);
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

    if (isCancelled()) return;

    // 注入去广告 / 隐藏 Cookie 横幅 CSS
    if (adapter.cleanupCss) {
      await page.addStyleTag({ content: adapter.cleanupCss }).catch(() => {});
    }

    updateSite({ status: 'capturing', stageText: '正在采集高清截图...' });

    const taskCaptureDir = path.join(capturesDir, task.id);
    await fs.mkdir(taskCaptureDir, { recursive: true });

    // 采用 1.5x Retina 高质量 JPEG (quality 88)：文字锐度几乎无损，体积与离线报告大小直降 80%+
    const cardFilename = `${adapter.meta.id}_card.jpg`;
    const fullFilename = `${adapter.meta.id}_full.jpg`;
    const cardPath = path.join(taskCaptureDir, cardFilename);
    const fullPath = path.join(taskCaptureDir, fullFilename);

    // 1. 采集完整页面长图（若超长页触发 Chromium 纹理上限，自动降级为首屏高清图）
    let fullFellBackToViewport = false;
    try {
      await page.screenshot({
        path: fullPath,
        fullPage: true,
        type: 'jpeg',
        quality: 88,
        animations: 'disabled',
        timeout: 15000,
      });
    } catch {
      fullFellBackToViewport = true;
      await page.screenshot({
        path: fullPath,
        fullPage: false,
        type: 'jpeg',
        quality: 88,
        animations: 'disabled',
        timeout: 12000,
      });
    }

    // 2. 采集核心结果区截图（短超时快速匹配裁剪选择器，未命中时智能复用或降级首屏）
    let clipped = false;
    if (adapter.clipSelectors && adapter.clipSelectors.length > 0) {
      for (const selector of adapter.clipSelectors) {
        const locator = page.locator(selector).first();
        const box = await locator.boundingBox({ timeout: 1000 }).catch(() => null);
        if (box && box.width >= 320 && box.height >= 160) {
          try {
            await page.screenshot({
              path: cardPath,
              type: 'jpeg',
              quality: 88,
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
      if (fullFellBackToViewport) {
        await fs.copyFile(fullPath, cardPath);
      } else {
        await page.screenshot({
          path: cardPath,
          fullPage: false,
          type: 'jpeg',
          quality: 88,
          animations: 'disabled',
          timeout: 12000,
        });
      }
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
    if (isCancelled()) return;

    const rawMsg = (err instanceof Error ? err.message : '页面加载或截图失败')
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
