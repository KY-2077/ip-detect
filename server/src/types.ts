/** 检测模式：指定 IP 或检测本机出口 IP */
export type DetectMode = 'custom' | 'local';

/** 代理配置 */
export interface ProxyConfig {
  mode: 'system' | 'custom';
  protocol?: 'http' | 'socks5';
  host?: string;
  port?: number;
  username?: string;
  password?: string;
}

/** 浏览器引擎与检测策略配置（面向开源多环境兼容） */
export type BrowserPreference = 'auto' | 'chrome' | 'msedge' | 'chromium';
export type ExitIpStrategy = 'standard' | 'claude_exit';

export interface EngineSettings {
  browser: BrowserPreference;
  concurrency: number;
  timeoutSec: number;
  exitIpStrategy: ExitIpStrategy;
}

/** 本机网络与浏览器环境实时探测状态 */
export interface NetworkStatus {
  systemProxy: string | null;
  availableBrowsers: Array<{ id: Exclude<BrowserPreference, 'auto'>; name: string }>;
  recommendedBrowser: string;
}

/** 站点分类 */
export type SiteCategory = 'risk' | 'geo' | 'leak' | 'comprehensive';

/** 站点静态元数据 */
export interface SiteMeta {
  id: string;
  name: string;
  url: string;
  domain: string;
  category: SiteCategory;
  description: string;
  supportsCustomIp: boolean;
  /** 当前阶段是否已实现完整适配器 */
  implemented: boolean;
  /** 默认是否勾选 */
  defaultEnabled: boolean;
}

/** 单站风险等级 */
export type RiskLevel = 'low' | 'medium' | 'high' | 'unknown';

/** 单站提取的结构化摘要 */
export interface SiteSummary {
  riskLevel: RiskLevel;
  scoreText?: string;
  ipType?: string;
  location?: string;
  isp?: string;
  tags?: string[];
  note?: string;
}

/** 单站执行状态 */
export type SiteTaskStatus =
  | 'queued'
  | 'running'
  | 'capturing'
  | 'done'
  | 'challenge'
  | 'skipped'
  | 'error';

/** 单个站点的检测结果 */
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

/** 目标 IP 基础画像 */
export interface IpProfile {
  ip: string;
  country?: string;
  region?: string;
  city?: string;
  org?: string;
  asn?: string;
  source?: string;
}

/** 一次完整检测任务 */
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
