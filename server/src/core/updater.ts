import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { appConfig } from '../config.js';
import { detectWindowsSystemProxy } from './proxyManager.js';

const GITHUB_OWNER = 'KY-2077';
const GITHUB_REPO = 'ip-detect';
const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

export type DesktopMode = 'setup' | 'portable' | 'dev' | 'web';

export interface UpdateSettings {
  autoCheckOnStartup: boolean;
  ignoredVersion: string | null;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  isIgnored: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt: string | null;
  assetName: string | null;
  assetSize: number | null;
  downloadUrl: string | null;
}

export interface UpdateDownloadState {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  version: string | null;
  assetName: string | null;
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  filePath: string | null;
  error: string | null;
}

const DEFAULT_SETTINGS: UpdateSettings = {
  autoCheckOnStartup: true,
  ignoredVersion: null,
};

let cachedAppVersion: string | null = null;
let downloadState: UpdateDownloadState = {
  status: 'idle',
  version: null,
  assetName: null,
  percent: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  filePath: null,
  error: null,
};

function getSettingsFilePath(): string {
  return path.join(appConfig.dataDir, 'update-settings.json');
}

export function getDesktopMode(): DesktopMode {
  const envMode = process.env.IP_DETECT_DESKTOP_MODE;
  if (envMode === 'setup' || envMode === 'portable' || envMode === 'dev') {
    return envMode;
  }
  if (process.versions.electron) {
    return process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'setup';
  }
  return 'web';
}

export function getAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion;
  if (process.env.IP_DETECT_APP_VERSION) {
    cachedAppVersion = normalizeVersion(process.env.IP_DETECT_APP_VERSION);
    return cachedAppVersion;
  }
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const candidates = [
      path.resolve(__dirname, '..', '..', '..', 'package.json'),
      path.resolve(__dirname, '..', '..', 'package.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { version?: string };
        if (pkg.version && pkg.version !== '0.1.0') {
          cachedAppVersion = normalizeVersion(pkg.version);
          return cachedAppVersion;
        }
      }
    }
  } catch {
    // 忽略读取失败，回退默认版本号
  }
  cachedAppVersion = '1.1.1';
  return cachedAppVersion;
}

export function normalizeVersion(ver: string): string {
  return ver.trim().replace(/^v/i, '');
}

/** 比较 semver 版本号：a > b 返回 1，a < b 返回 -1，相等返回 0 */
export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersion(b).split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export async function loadUpdateSettings(): Promise<UpdateSettings> {
  try {
    const raw = await fsp.readFile(getSettingsFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<UpdateSettings>;
    return {
      autoCheckOnStartup:
        typeof parsed.autoCheckOnStartup === 'boolean'
          ? parsed.autoCheckOnStartup
          : DEFAULT_SETTINGS.autoCheckOnStartup,
      ignoredVersion:
        typeof parsed.ignoredVersion === 'string' && parsed.ignoredVersion.trim()
          ? normalizeVersion(parsed.ignoredVersion)
          : null,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveUpdateSettings(patch: Partial<UpdateSettings>): Promise<UpdateSettings> {
  const current = await loadUpdateSettings();
  const next: UpdateSettings = {
    autoCheckOnStartup:
      typeof patch.autoCheckOnStartup === 'boolean'
        ? patch.autoCheckOnStartup
        : current.autoCheckOnStartup,
    ignoredVersion:
      patch.ignoredVersion === null
        ? null
        : typeof patch.ignoredVersion === 'string'
          ? normalizeVersion(patch.ignoredVersion) || null
          : current.ignoredVersion,
  };
  await fsp.mkdir(appConfig.dataDir, { recursive: true });
  await fsp.writeFile(getSettingsFilePath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export function getDownloadState(): UpdateDownloadState {
  return { ...downloadState };
}

async function resolveProxyCandidates(): Promise<Array<string | null>> {
  const candidates: Array<string | null> = [];
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    null;

  if (envProxy) {
    candidates.push(envProxy.startsWith('http') ? envProxy : `http://${envProxy}`);
  } else if (process.platform === 'win32') {
    const sysProxy = await detectWindowsSystemProxy().catch(() => null);
    if (sysProxy) {
      candidates.push(sysProxy);
    }
  }
  // 始终保留直连作为兜底
  candidates.push(null);
  return Array.from(new Set(candidates));
}

function openHttpsViaProxy(
  targetUrl: URL,
  proxyUrl: string,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const proxy = new URL(proxyUrl);
    const targetPort = Number(targetUrl.port) || 443;
    const connectReq = http.request({
      host: proxy.hostname,
      port: Number(proxy.port) || 80,
      method: 'CONNECT',
      path: `${targetUrl.hostname}:${targetPort}`,
      timeout: timeoutMs,
    });

    connectReq.on('timeout', () => {
      connectReq.destroy(new Error('代理连接超时'));
    });
    connectReq.on('error', reject);

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`代理 CONNECT 失败: HTTP ${res.statusCode}`));
        return;
      }

      const tlsSocket = tls.connect({
        socket,
        servername: targetUrl.hostname,
      });

      const req = https.request(
        {
          hostname: targetUrl.hostname,
          port: targetPort,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method: 'GET',
          headers,
          createConnection: () => tlsSocket,
          timeout: timeoutMs,
        },
        (incoming) => resolve(incoming),
      );
      req.on('timeout', () => req.destroy(new Error('请求超时')));
      req.on('error', reject);
      req.end();
    });

    connectReq.end();
  });
}

function openDirectRequest(
  targetUrl: URL,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = targetUrl.protocol === 'http:' ? http : https;
    const req = client.request(
      targetUrl,
      {
        method: 'GET',
        headers,
        timeout: timeoutMs,
      },
      (incoming) => resolve(incoming),
    );
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    req.end();
  });
}

async function requestWithRedirects(
  urlStr: string,
  headers: Record<string, string>,
  timeoutMs = 15000,
  maxRedirects = 6,
): Promise<http.IncomingMessage> {
  const proxyCandidates = await resolveProxyCandidates();
  let currentUrl = urlStr;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(currentUrl);
    let response: http.IncomingMessage | null = null;
    let lastErr: unknown = null;

    for (const proxyUrl of proxyCandidates) {
      try {
        response =
          proxyUrl && parsed.protocol === 'https:'
            ? await openHttpsViaProxy(parsed, proxyUrl, headers, timeoutMs)
            : await openDirectRequest(parsed, headers, timeoutMs);
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!response) {
      throw lastErr instanceof Error ? lastErr : new Error('网络请求失败');
    }

    const status = response.statusCode || 0;
    if (status >= 300 && status < 400 && response.headers.location) {
      response.resume();
      currentUrl = new URL(response.headers.location, currentUrl).toString();
      continue;
    }

    return response;
  }

  throw new Error('重定向次数过多');
}

async function fetchJson<T>(urlStr: string): Promise<T> {
  const res = await requestWithRedirects(urlStr, {
    'User-Agent': `IP-Detect/${getAppVersion()}`,
    Accept: 'application/vnd.github+json',
  });
  const status = res.statusCode || 0;
  const chunks: Buffer[] = [];
  for await (const chunk of res) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const body = Buffer.concat(chunks).toString('utf8');
  if (status < 200 || status >= 300) {
    throw new Error(`GitHub API 返回状态 ${status}`);
  }
  return JSON.parse(body) as T;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: Array<{
    name: string;
    size: number;
    browser_download_url: string;
  }>;
}

async function fetchReleaseViaWebFallback(
  desktopMode: DesktopMode,
): Promise<GitHubReleaseResponse> {
  const latestWebUrl = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
  const proxyCandidates = await resolveProxyCandidates();
  let finalTagUrl: string | null = null;

  const parsed = new URL(latestWebUrl);
  for (const proxyUrl of proxyCandidates) {
    try {
      const res =
        proxyUrl && parsed.protocol === 'https:'
          ? await openHttpsViaProxy(
              parsed,
              proxyUrl,
              { 'User-Agent': `IP-Detect/${getAppVersion()}` },
              15000,
            )
          : await openDirectRequest(
              parsed,
              { 'User-Agent': `IP-Detect/${getAppVersion()}` },
              15000,
            );
      res.resume();
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        finalTagUrl = new URL(res.headers.location, latestWebUrl).toString();
        break;
      }
      if (res.statusCode === 200) {
        finalTagUrl = latestWebUrl;
        break;
      }
    } catch {
      // 尝试下一个候选通道
    }
  }

  if (!finalTagUrl) {
    throw new Error('无法连接 GitHub Releases，请检查网络或代理设置');
  }

  const tagMatch = finalTagUrl.match(/\/releases\/tag\/([^/?#]+)/i);
  if (!tagMatch) {
    throw new Error('未能解析最新版本号');
  }

  const tagName = decodeURIComponent(tagMatch[1]);
  const cleanVer = normalizeVersion(tagName);
  const setupName = `IP-Detect-Setup-${cleanVer}-x64.exe`;
  const portableName = `IP-Detect-Portable-${cleanVer}-x64.exe`;
  const preferredName = desktopMode === 'portable' ? portableName : setupName;

  // 从 Release 页面提取更新说明（纯文本兜底）
  let releaseNotes = '';
  try {
    const pageRes = await requestWithRedirects(finalTagUrl, {
      'User-Agent': `IP-Detect/${getAppVersion()}`,
    });
    if ((pageRes.statusCode || 0) >= 200 && (pageRes.statusCode || 0) < 300) {
      const chunks: Buffer[] = [];
      for await (const chunk of pageRes) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const html = Buffer.concat(chunks).toString('utf8');
      const bodyMatch = html.match(/<div[^>]*data-test-selector="body-content"[^>]*>([\s\S]*?)<\/div>/i)
        || html.match(/<div[^>]*class="[^"]*markdown-body[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      if (bodyMatch) {
        releaseNotes = bodyMatch[1]
          .replace(/<li[^>]*>/gi, '• ')
          .replace(/<\/(li|p|div|h\d)>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
    } else {
      pageRes.resume();
    }
  } catch {
    // 忽略说明抓取失败
  }

  return {
    tag_name: tagName,
    body: releaseNotes,
    html_url: finalTagUrl,
    assets: [
      {
        name: preferredName,
        size: 0,
        browser_download_url: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${encodeURIComponent(tagName)}/${encodeURIComponent(preferredName)}`,
      },
    ],
  };
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = getAppVersion();
  const settings = await loadUpdateSettings();
  const desktopMode = getDesktopMode();

  let release: GitHubReleaseResponse;
  try {
    release = await fetchJson<GitHubReleaseResponse>(LATEST_RELEASE_API);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    // 当 api.github.com 因共享代理 IP 触发 403/429 限流时，无缝切换为网页跳转解析
    if (msg.includes('403') || msg.includes('429')) {
      release = await fetchReleaseViaWebFallback(desktopMode);
    } else {
      throw err;
    }
  }
  const latestVersion = normalizeVersion(release.tag_name || release.name || currentVersion);
  const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
  const isIgnored = Boolean(
    hasUpdate &&
      settings.ignoredVersion &&
      compareVersions(latestVersion, settings.ignoredVersion) <= 0,
  );

  const assets = release.assets || [];
  const preferredPattern =
    desktopMode === 'portable'
      ? /^IP-Detect-Portable-.*-x64\.exe$/i
      : /^IP-Detect-Setup-.*-x64\.exe$/i;

  const matchedAsset =
    assets.find((a) => preferredPattern.test(a.name)) ||
    assets.find((a) => /^IP-Detect-Setup-.*-x64\.exe$/i.test(a.name)) ||
    assets.find((a) => /\.exe$/i.test(a.name)) ||
    null;

  return {
    hasUpdate,
    isIgnored,
    currentVersion,
    latestVersion,
    releaseNotes: (release.body || '').trim() || '包含性能优化与稳定性修复。',
    releaseUrl: release.html_url || RELEASES_PAGE_URL,
    publishedAt: release.published_at || null,
    assetName: matchedAsset?.name || null,
    assetSize: matchedAsset?.size || null,
    downloadUrl: matchedAsset?.browser_download_url || null,
  };
}

function isAllowedReleaseDownloadUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:') return false;
    const prefix = `/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`.toLowerCase();
    return (
      u.hostname.toLowerCase() === 'github.com' &&
      u.pathname.toLowerCase().startsWith(prefix) &&
      u.pathname.toLowerCase().endsWith('.exe')
    );
  } catch {
    return false;
  }
}

export function startUpdateDownload(params: {
  version: string;
  assetName: string;
  downloadUrl: string;
  expectedSize?: number | null;
}): UpdateDownloadState {
  const safeName = path.basename(params.assetName || '');
  if (
    !isAllowedReleaseDownloadUrl(params.downloadUrl) ||
    !/^IP-Detect-(?:Setup|Portable)-[\w.-]+\.exe$/i.test(safeName)
  ) {
    throw new Error('非法的更新安装包下载地址，已被安全策略拦截');
  }

  if (downloadState.status === 'downloading') {
    return getDownloadState();
  }

  const updatesDir = path.join(os.tmpdir(), 'ip-detect-updates');
  const targetPath = path.join(updatesDir, safeName);
  const partPath = `${targetPath}.part`;

  // 若已完整下载过同文件，直接进入就绪状态
  if (
    params.expectedSize &&
    fs.existsSync(targetPath) &&
    fs.statSync(targetPath).size === params.expectedSize
  ) {
    downloadState = {
      status: 'ready',
      version: normalizeVersion(params.version),
      assetName: safeName,
      percent: 100,
      downloadedBytes: params.expectedSize,
      totalBytes: params.expectedSize,
      filePath: targetPath,
      error: null,
    };
    return getDownloadState();
  }

  downloadState = {
    status: 'downloading',
    version: normalizeVersion(params.version),
    assetName: safeName,
    percent: 0,
    downloadedBytes: 0,
    totalBytes: params.expectedSize || 0,
    filePath: null,
    error: null,
  };

  void (async () => {
    try {
      await fsp.mkdir(updatesDir, { recursive: true });
      const res = await requestWithRedirects(
        params.downloadUrl,
        { 'User-Agent': `IP-Detect/${getAppVersion()}` },
        60000,
      );
      const status = res.statusCode || 0;
      if (status < 200 || status >= 300) {
        res.resume();
        throw new Error(`下载失败：HTTP ${status}`);
      }

      const headerLen = Number(res.headers['content-length'] || 0);
      const totalBytes = headerLen > 0 ? headerLen : params.expectedSize || 0;
      downloadState.totalBytes = totalBytes;

      const writeStream = fs.createWriteStream(partPath);
      let downloaded = 0;

      await new Promise<void>((resolve, reject) => {
        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length;
          downloadState.downloadedBytes = downloaded;
          if (totalBytes > 0) {
            downloadState.percent = Math.min(99, Math.round((downloaded / totalBytes) * 100));
          }
        });
        res.on('error', reject);
        writeStream.on('error', reject);
        writeStream.on('finish', resolve);
        res.pipe(writeStream);
      });

      if (downloaded <= 0) {
        throw new Error('下载文件为空，请重试');
      }

      await fsp.rename(partPath, targetPath);
      downloadState = {
        status: 'ready',
        version: normalizeVersion(params.version),
        assetName: safeName,
        percent: 100,
        downloadedBytes: downloaded,
        totalBytes: totalBytes || downloaded,
        filePath: targetPath,
        error: null,
      };
    } catch (err) {
      await fsp.rm(partPath, { force: true }).catch(() => {});
      downloadState = {
        ...downloadState,
        status: 'error',
        error: err instanceof Error ? err.message : '下载更新失败，请检查网络连接',
      };
    }
  })();

  return getDownloadState();
}

export async function applyDownloadedUpdate(onShutdown?: () => Promise<void> | void): Promise<{
  ok: boolean;
  mode: DesktopMode;
  message: string;
}> {
  if (downloadState.status !== 'ready' || !downloadState.filePath || !fs.existsSync(downloadState.filePath)) {
    throw new Error('尚未准备好更新安装包，请先下载');
  }

  const mode = getDesktopMode();
  const installerPath = downloadState.filePath;

  if (mode === 'portable') {
    spawn('explorer.exe', [`/select,${installerPath}`], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    return {
      ok: true,
      mode,
      message: '已打开新版便携程序所在目录，关闭当前程序后直接替换运行即可。',
    };
  }

  if (mode !== 'setup') {
    spawn('explorer.exe', [`/select,${installerPath}`], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    return {
      ok: true,
      mode,
      message: '已打开安装包所在目录，请手动运行安装。',
    };
  }

  // Setup 安装版：写入延迟批处理，待当前进程完全退出释放锁后静默覆盖安装并自动重启新版
  const execPath = process.env.IP_DETECT_EXEC_PATH || process.execPath;
  const installDir = path.dirname(execPath);
  const scriptPath = path.join(os.tmpdir(), 'ip-detect-updates', 'apply-update.cmd');
  const scriptContent = [
    '@echo off',
    'chcp 65001 >nul',
    'ping 127.0.0.1 -n 3 >nul',
    `set "IP_DETECT_UPDATE_DIR=${installDir}"`,
    `"${installerPath}" /S`,
    `start "" "${execPath}"`,
    'del "%~f0"',
  ].join('\r\n');

  await fsp.writeFile(scriptPath, scriptContent, 'utf8');

  spawn('cmd.exe', ['/c', scriptPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref();

  setTimeout(() => {
    void Promise.resolve(onShutdown?.()).finally(() => {
      const quitHook = (globalThis as { __ipDetectQuitForUpdate?: () => void }).__ipDetectQuitForUpdate;
      if (quitHook) {
        quitHook();
      } else {
        process.exit(0);
      }
    });
  }, 150);

  return {
    ok: true,
    mode,
    message: '正在退出并自动覆盖安装新版，完成后将自动重启...',
  };
}
