import type { Page } from 'playwright';
import type { DetectMode, SiteMeta, SiteSummary } from '../types.js';

/** 站点适配器标准接口（每个站点独立实现，互不耦合） */
export interface SiteAdapter {
  meta: SiteMeta;
  /** 根据模式和目标 IP 构造访问地址 */
  buildUrl: (mode: DetectMode, ip: string) => string;
  /** 可选：若站点不支持 URL 直达，可在页面加载后执行表单输入查询 */
  performSearch?: (page: Page, ip: string, mode: DetectMode) => Promise<void>;
  /** 等待页面核心结果渲染完成 */
  waitForReady: (page: Page) => Promise<void>;
  /** 截图前注入的去广告 / 隐藏 Cookie 横幅 CSS */
  cleanupCss?: string;
  /** 核心结果区 CSS 选择器（按优先级依次尝试，均未命中则降级为首屏截图） */
  clipSelectors?: string[];
  /** 可选：提取 1 行结构化风控摘要 */
  extractSummary?: (page: Page) => Promise<SiteSummary | null>;
}

/**
 * 通用去干扰 CSS（严格排除 html/body/main，避免类似 ipinfo.io 在 html 上带 show--consent 类名导致整页白屏）
 */
export const COMMON_CLEANUP_CSS = `
  #onetrust-banner-sdk,
  .cc-window,
  .cookie-banner,
  .cookie-consent,
  [id*="cookie-banner" i]:not(html):not(body):not(main),
  [class*="cookie-banner" i]:not(html):not(body):not(main),
  [class*="ad-banner" i]:not(html):not(body):not(main),
  [id*="google_ads" i]:not(html):not(body):not(main),
  ins.adsbygoogle {
    display: none !important;
  }
`;

/** 通用人机验证 / Cloudflare 盾检测（同时扫描所有子 iframe 与页面正文） */
export async function detectCommonChallenge(page: Page): Promise<boolean> {
  try {
    // 1. 直接检查 Playwright 所有 frame（包含 Shadow DOM / 嵌套 iframe 内的 Turnstile）
    const hasChallengeFrame = page.frames().some((frame) => {
      const url = frame.url().toLowerCase();
      return (
        url.includes('challenges.cloudflare.com') ||
        url.includes('turnstile') ||
        url.includes('hcaptcha.com') ||
        url.includes('recaptcha')
      );
    });
    if (hasChallengeFrame) return true;

    // 2. 扫描标题、DOM 标记与页面正文（放宽至前 8000 字符，避免漏掉页面中下部的验证提示）
    const info = await page.evaluate(() => {
      const title = (document.title || '').toLowerCase();
      const bodyText = (document.body?.innerText || '').slice(0, 8000).toLowerCase();
      const hasTurnstile = Boolean(
        document.querySelector(
          'iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], #challenge-running, #cf-challenge-running, .cf-turnstile',
        ),
      );
      return { title, bodyText, hasTurnstile };
    });

    if (info.hasTurnstile) return true;
    const challengeKeywords = [
      'just a moment',
      'verify you are human',
      "confirm you're human",
      'attention required',
      'checking your browser',
      'enable javascript and cookies to continue',
      'captcha',
      '正在进行安全验证',
      '请验证您是真人',
      '安全验证暂未完成',
      '请在验证框中完成',
      '防护恶意自动程序',
      'cloudflare 提供的性能和安全服务',
    ];
    return challengeKeywords.some(
      (kw) => info.title.includes(kw) || info.bodyText.includes(kw),
    );
  } catch {
    return false;
  }
}
