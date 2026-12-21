import type {
  DetectMode,
  DetectTask,
  EngineSettings,
  IpProfile,
  NetworkStatus,
  ProxyConfig,
  SiteMeta,
  UpdateCheckResult,
  UpdateDownloadState,
  UpdateInfoResponse,
  UpdateSettings,
} from './types';

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

export async function fetchSites(): Promise<SiteMeta[]> {
  const data = await parseJson<{ sites: SiteMeta[] }>(await fetch('/api/sites'));
  return data.sites;
}

export async function fetchNetworkStatus(forceRefresh = false): Promise<NetworkStatus> {
  const url = forceRefresh ? '/api/network-status?refresh=1' : '/api/network-status';
  return parseJson<NetworkStatus>(await fetch(url));
}

export async function fetchMyIp(payload?: {
  proxy?: ProxyConfig;
  settings?: EngineSettings;
}): Promise<{ profile: IpProfile; latencyMs: number }> {
  const res = await fetch('/api/my-ip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  return parseJson<{ profile: IpProfile; latencyMs: number }>(res);
}

export async function testProxyConnection(
  proxy: ProxyConfig,
): Promise<{ ok: boolean; profile: IpProfile; latencyMs: number }> {
  const res = await fetch('/api/proxy/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ proxy }),
  });
  return parseJson(res);
}

export async function createDetectTask(payload: {
  mode: DetectMode;
  ip?: string;
  siteIds: string[];
  proxy?: ProxyConfig;
  settings?: EngineSettings;
}): Promise<DetectTask> {
  const res = await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ task: DetectTask }>(res);
  return data.task;
}

export async function cancelDetectTaskApi(taskId: string): Promise<DetectTask> {
  const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, {
    method: 'POST',
  });
  const data = await parseJson<{ task: DetectTask }>(res);
  return data.task;
}

export async function retryFailedSitesApi(
  taskId: string,
  payload?: { proxy?: ProxyConfig; settings?: EngineSettings },
): Promise<DetectTask> {
  const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/retry-failed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const data = await parseJson<{ task: DetectTask }>(res);
  return data.task;
}

export async function retrySite(
  taskId: string,
  siteId: string,
  payload?: { proxy?: ProxyConfig; settings?: EngineSettings },
): Promise<DetectTask> {
  const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/sites/${encodeURIComponent(siteId)}/retry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const data = await parseJson<{ task: DetectTask }>(res);
  return data.task;
}

export async function triggerManualVerify(
  taskId: string,
  siteId: string,
  payload?: { proxy?: ProxyConfig; settings?: EngineSettings },
): Promise<DetectTask> {
  const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/sites/${encodeURIComponent(siteId)}/manual`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const data = await parseJson<{ task: DetectTask }>(res);
  return data.task;
}

export async function fetchHistory(): Promise<DetectTask[]> {
  const data = await parseJson<{ history: DetectTask[] }>(await fetch('/api/history'));
  return data.history;
}

export async function deleteHistoryItem(taskId: string): Promise<void> {
  await parseJson(await fetch(`/api/history/${encodeURIComponent(taskId)}`, { method: 'DELETE' }));
}

export async function clearAllCache(): Promise<void> {
  await parseJson(await fetch('/api/history', { method: 'DELETE' }));
}

export async function resetBrowserState(): Promise<void> {
  await parseJson(await fetch('/api/browser/reset', { method: 'POST' }));
}

export function getExportHtmlUrl(taskId: string): string {
  return `/api/tasks/${encodeURIComponent(taskId)}/export/html`;
}

export async function shutdownBackendServer(): Promise<{ ok: boolean; isDesktop: boolean }> {
  return parseJson(await fetch('/api/server/shutdown', { method: 'POST' }));
}

export async function fetchUpdateInfo(): Promise<UpdateInfoResponse> {
  return parseJson(await fetch('/api/update/info'));
}

export async function saveUpdateSettingsApi(
  patch: Partial<UpdateSettings>,
): Promise<{ ok: boolean; settings: UpdateSettings }> {
  return parseJson(
    await fetch('/api/update/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  );
}

export async function checkForUpdatesApi(): Promise<UpdateCheckResult> {
  return parseJson(await fetch('/api/update/check', { method: 'POST' }));
}

export async function startUpdateDownloadApi(payload: {
  version: string;
  assetName: string;
  downloadUrl: string;
  expectedSize?: number | null;
}): Promise<{ ok: boolean; download: UpdateDownloadState }> {
  return parseJson(
    await fetch('/api/update/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
}

export async function installUpdateApi(): Promise<{
  ok: boolean;
  mode: string;
  message: string;
}> {
  return parseJson(await fetch('/api/update/install', { method: 'POST' }));
}
