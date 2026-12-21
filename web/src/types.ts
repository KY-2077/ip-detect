export type DetectMode = 'custom' | 'local';

export type BrowserPreference = 'auto' | 'chrome' | 'msedge' | 'chromium';
export type ExitIpStrategy = 'standard' | 'claude_exit';

export interface EngineSettings {
  browser: BrowserPreference;
  concurrency: number;
  timeoutSec: number;
  exitIpStrategy: ExitIpStrategy;
}

export interface NetworkStatus {
  systemProxy: string | null;
  availableBrowsers: Array<{ id: Exclude<BrowserPreference, 'auto'>; name: string }>;
  recommendedBrowser: string;
}

export interface ProxyConfig {
  mode: 'system' | 'custom';
  protocol: 'http' | 'socks5';
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export type SiteCategory = 'risk' | 'geo' | 'leak' | 'comprehensive';

export interface SiteMeta {
  id: string;
  name: string;
  url: string;
  domain: string;
  category: SiteCategory;
  description: string;
  supportsCustomIp: boolean;
  implemented: boolean;
  defaultEnabled: boolean;
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'unknown';

export interface SiteSummary {
  riskLevel: RiskLevel;
  scoreText?: string;
  ipType?: string;
  location?: string;
  isp?: string;
  tags?: string[];
  note?: string;
}

export type SiteTaskStatus =
  | 'queued'
  | 'running'
  | 'capturing'
  | 'done'
  | 'challenge'
  | 'skipped'
  | 'error';

export interface SiteResult {
  siteId: string;
  siteName: string;
  domain: string;
  targetUrl: string;
  status: SiteTaskStatus;
  stageText?: string;
  durationMs?: number;
  cardImageUrl?: string;
  fullImageUrl?: string;
  summary?: SiteSummary;
  errorMessage?: string;
  updatedAt: string;
}

export interface IpProfile {
  ip: string;
  country?: string;
  region?: string;
  city?: string;
  org?: string;
  asn?: string;
  source?: string;
}

export interface DetectTask {
  id: string;
  mode: DetectMode;
  targetIp: string;
  ipProfile?: IpProfile;
  proxyMode: 'system' | 'custom';
  proxyLabel: string;
  createdAt: string;
  finishedAt?: string;
  status: 'running' | 'completed';
  cancelled?: boolean;
  totalSites: number;
  completedSites: number;
  results: SiteResult[];
}

export type DesktopMode = 'setup' | 'portable' | 'dev' | 'web';

export interface UpdateSettings {
  autoCheckOnStartup: boolean;
  ignoredVersion: string | null;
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

export interface UpdateInfoResponse {
  currentVersion: string;
  desktopMode: DesktopMode;
  settings: UpdateSettings;
  download: UpdateDownloadState;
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
