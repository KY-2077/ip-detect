import fs from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';
import { browserProfileDir } from '../config.js';
import type { BrowserPreference } from '../types.js';
import type { ResolvedPlaywrightProxy } from './proxyManager.js';

const COMMON_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--disable-quic',
  '--no-sandbox',
  '--disable-dev-shm-usage',
];

const CHROME_WIN_PATHS = () => [
  `${process.env.ProgramFiles || ''}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || ''}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LocalAppData || ''}\\Google\\Chrome\\Application\\chrome.exe`,
];

const EDGE_WIN_PATHS = () => [
  `${process.env['ProgramFiles(x86)'] || ''}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles || ''}\\Microsoft\\Edge\\Application\\msedge.exe`,
];

let cachedBrowsers: {
  list: Array<{ id: Exclude<BrowserPreference, 'auto'>; name: string }>;
  expiresAt: number;
} | null = null;

/** 探测本机可用的 Chromium 系浏览器（兼容 Chrome / Edge / Playwright Chromium），带 60s 缓存 */
export function detectAvailableBrowsers(forceRefresh = false): Array<{
  id: Exclude<BrowserPreference, 'auto'>;
  name: string;
}> {
  const now = Date.now();
  if (!forceRefresh && cachedBrowsers && now < cachedBrowsers.expiresAt) {
    return cachedBrowsers.list;
  }

  const found: Array<{ id: Exclude<BrowserPreference, 'auto'>; name: string }> = [];

  if (process.platform === 'win32') {
    if (CHROME_WIN_PATHS().some((p) => p && existsSync(p))) {
      found.push({ id: 'chrome', name: 'Google Chrome' });
    }
    if (EDGE_WIN_PATHS().some((p) => p && existsSync(p))) {
      found.push({ id: 'msedge', name: 'Microsoft Edge' });
    }
  } else {
    found.push({ id: 'chrome', name: 'Google Chrome' });
    found.push({ id: 'msedge', name: 'Microsoft Edge' });
  }

  try {
    const execPath = chromium.executablePath();
    if (execPath && existsSync(execPath)) {
      found.push({ id: 'chromium', name: 'Playwright Chromium' });
    }
  } catch {
    // 未安装 Playwright 内置浏览器时忽略
  }

  cachedBrowsers = { list: found, expiresAt: now + 60000 };
  return found;
}

/** 根据用户偏好构建浏览器尝试顺序 */
function getLaunchOrder(preference: BrowserPreference = 'auto'): Array<'chrome' | 'msedge' | 'chromium'> {
  if (preference === 'chrome') return ['chrome', 'msedge', 'chromium'];
  if (preference === 'msedge') return ['msedge', 'chrome', 'chromium'];
  if (preference === 'chromium') return ['chromium', 'chrome', 'msedge'];
  return ['chrome', 'msedge', 'chromium'];
}

/** 优先从本地浏览器安装目录零开销读取版本号（0ms，免拉起临时无头进程），失败再回退进程探测 */
function readLocalBrowserVersionFast(channel: 'chrome' | 'msedge' | 'chromium'): string | null {
  if (process.platform !== 'win32' || channel === 'chromium') return null;
  const candidates = channel === 'chrome' ? CHROME_WIN_PATHS() : EDGE_WIN_PATHS();
  for (const exePath of candidates) {
    if (!exePath || !existsSync(exePath)) continue;
    try {
      const appDir = path.dirname(exePath);
      const verDirs = readdirSync(appDir).filter((name) => /^\d+\.\d+\.\d+\.\d+$/.test(name));
      if (verDirs.length > 0) {
        verDirs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        return verDirs[0];
      }
    } catch {
      // 忽略目录读取异常
    }
  }
  return null;
}

/** 动态探测与当前选定内核一致的真实 User-Agent，避免版本号失配 */
const cachedUaByChannel = new Map<string, string>();
async function getMatchingUserAgent(channel: 'chrome' | 'msedge' | 'chromium'): Promise<string | undefined> {
  if (cachedUaByChannel.has(channel)) return cachedUaByChannel.get(channel);

  const fastVer = readLocalBrowserVersionFast(channel);
  if (fastVer) {
    const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fastVer} Safari/537.36`;
    cachedUaByChannel.set(channel, ua);
    return ua;
  }

  try {
    const tmp = await chromium.launch({
      headless: true,
      ...(channel === 'chromium' ? {} : { channel }),
      args: ['--no-sandbox'],
    });
    const ver = tmp.version();
    await tmp.close();
    if (ver) {
      const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${ver} Safari/537.36`;
      cachedUaByChannel.set(channel, ua);
      return ua;
    }
  } catch {
    // 忽略探测失败
  }
  return undefined;
}

/** 全局活跃浏览器会话追踪：确保软件退出时 100% 强制销毁所有由本工具拉起的浏览器进程 */
const activeSessionClosers = new Set<() => Promise<void>>();

export async function forceCloseAllBrowserSessions(): Promise<void> {
  const closers = Array.from(activeSessionClosers);
  activeSessionClosers.clear();
  await Promise.allSettled(closers.map((fn) => fn()));
}

/** 持久化 Profile 并发互斥锁 */
let profileLock: Promise<void> = Promise.resolve();

async function acquireProfileLock(): Promise<() => void> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = profileLock;
  profileLock = prev.then(() => next);
  await prev;
  return release;
}

/** 清理持久化浏览器目录（重置 Cookie 与本地缓存） */
export async function resetBrowserProfile(): Promise<void> {
  const release = await acquireProfileLock();
  try {
    await fs.rm(browserProfileDir, { recursive: true, force: true });
  } finally {
    release();
  }
}

async function launchPersistentChromium(options: {
  headless: boolean;
  proxy?: { server: string; username?: string; password?: string };
  preference?: BrowserPreference;
}): Promise<BrowserContext> {
  await fs.mkdir(browserProfileDir, { recursive: true });
  const order = getLaunchOrder(options.preference);
  let lastErr: unknown = null;

  for (const ch of order) {
    try {
      const matchedUa = options.headless ? await getMatchingUserAgent(ch) : undefined;
      return await chromium.launchPersistentContext(browserProfileDir, {
        headless: options.headless,
        ...(ch === 'chromium' ? {} : { channel: ch }),
        args: COMMON_ARGS,
        proxy: options.proxy,
        viewport: { width: 1360, height: 900 },
        deviceScaleFactor: 1.5,
        ...(matchedUa ? { userAgent: matchedUa } : {}),
        locale: 'zh-CN',
        ignoreHTTPSErrors: true,
      });
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `未检测到可用的 Chromium 内核浏览器（Chrome / Edge / Playwright Chromium）。请安装 Google Chrome 或 Microsoft Edge 后重试。(${lastErr instanceof Error ? lastErr.message : ''})`,
  );
}

async function launchEphemeralChromium(options: {
  headless: boolean;
  proxy?: { server: string; username?: string; password?: string };
  preference?: BrowserPreference;
}): Promise<{ browser: Browser; channel: 'chrome' | 'msedge' | 'chromium' }> {
  const order = getLaunchOrder(options.preference);
  let lastErr: unknown = null;

  for (const ch of order) {
    try {
      const browser = await chromium.launch({
        headless: options.headless,
        ...(ch === 'chromium' ? {} : { channel: ch }),
        args: COMMON_ARGS,
        proxy: options.proxy,
      });
      return { browser, channel: ch };
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `未检测到可用的 Chromium 内核浏览器（Chrome / Edge / Playwright Chromium）。(${lastErr instanceof Error ? lastErr.message : ''})`,
  );
}

export interface ManagedBrowserSession {
  context: BrowserContext;
  close: () => Promise<void>;
}

/**
 * 创建浏览器会话：自动兼容 Chrome / Edge / Playwright Chromium。
 */
export async function createBrowserSession(
  resolvedProxy: ResolvedPlaywrightProxy,
  headless = true,
  usePersistentProfile = true,
  preference: BrowserPreference = 'auto',
): Promise<ManagedBrowserSession> {
  if (usePersistentProfile) {
    const release = await acquireProfileLock();
    try {
      const context = await launchPersistentChromium({
        headless,
        proxy: resolvedProxy.playwrightProxy,
        preference,
      });
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      });
      const closeFn = async () => {
        activeSessionClosers.delete(closeFn);
        try {
          await context.close().catch(() => {});
        } finally {
          release();
        }
      };
      activeSessionClosers.add(closeFn);
      return {
        context,
        close: closeFn,
      };
    } catch (err) {
      release();
      throw err;
    }
  }

  const { browser, channel } = await launchEphemeralChromium({
    headless,
    proxy: resolvedProxy.playwrightProxy,
    preference,
  });
  const matchedUa = headless ? await getMatchingUserAgent(channel) : undefined;
  const context = await browser.newContext({
    viewport: { width: 1360, height: 900 },
    deviceScaleFactor: 1.5,
    ...(matchedUa ? { userAgent: matchedUa } : {}),
    locale: 'zh-CN',
    ignoreHTTPSErrors: true,
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });
  const closeFn = async () => {
    activeSessionClosers.delete(closeFn);
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  };
  activeSessionClosers.add(closeFn);
  return {
    context,
    close: closeFn,
  };
}
