import type { Page } from 'playwright-core';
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

/**
 * 智能等待页面核心结果就绪：一旦选择器出现且正文达到最小有效字符数，仅留短暂稳定期即可截图，
 * 避免固定死等 3~4.5 秒拖慢整轮检测速度。
 */
export async function waitForContentReady(
  page: Page,
  options: {
    selector?: string;
    minTextLen?: number;
    timeoutMs?: number;
    settleMs?: number;
  } = {},
): Promise<void> {
  const { selector, minTextLen = 80, timeoutMs = 7000, settleMs = 650 } = options;
  await page.waitForLoadState('domcontentloaded');
  if (selector) {
    await page.waitForSelector(selector, { timeout: timeoutMs }).catch(() => {});
  }
  if (minTextLen > 0) {
    await page
      .waitForFunction(
        (minLen) => (document.body?.innerText || '').trim().length >= minLen,
        minTextLen,
        { timeout: Math.min(timeoutMs, 5000) },
      )
      .catch(() => {});
  }
  await page.waitForTimeout(settleMs);
}

/** 通用人机验证 / Cloudflare 盾检测（区分全屏/可见拦截与后台备用验证脚本，避免误杀已正常加载的页面） */
export async function detectCommonChallenge(page: Page): Promise<boolean> {
  try {
    const info = await page.evaluate(() => {
      const title = (document.title || '').toLowerCase();
      const rawText = document.body?.innerText || '';
      const bodyLen = rawText.trim().length;
      const bodyText = rawText.slice(0, 5000).toLowerCase();

      // 仅检查真正可见（宽高 > 20px 且未隐藏）的验证组件
      const widgetEls = Array.from(
        document.querySelectorAll(
          'iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], #challenge-running, #cf-challenge-running, .cf-turnstile',
        ),
      );
      const hasVisibleWidget = widgetEls.some((el) => {
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 20 &&
          rect.height > 20
        );
      });

      return { title, bodyLen, bodyText, hasVisibleWidget };
    });

    const titleKeywords = ['just a moment', 'attention required', 'verify you are human', '正在进行安全验证'];
    if (titleKeywords.some((kw) => info.title.includes(kw))) {
      return true;
    }

    const strictBlockingKeywords = [
      'verify you are human',
      "confirm you're human",
      'checking your browser',
      'enable javascript and cookies to continue',
      '正在进行安全验证',
      '请验证您是真人',
      '安全验证暂未完成',
      '请在验证框中完成',
      '防护恶意自动程序',
      'cloudflare 提供的性能和安全服务',
    ];
    if (strictBlockingKeywords.some((kw) => info.bodyText.includes(kw))) {
      return true;
    }

    // 仅当页面正文内容较少（说明主体未加载出来）且存在可见验证框时，才判定为被拦截
    if (info.hasVisibleWidget && info.bodyLen < 1000) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}
