import type { Page } from 'playwright-core';
import type { SiteSummary } from '../types.js';
import { COMMON_CLEANUP_CSS, waitForContentReady, type SiteAdapter } from './base.js';

/** 1. ip.net.coffee（统一按当前任务的 targetIp 进入 /ip/ 深度评分页查询，确保 14 站检测同一个 IP） */
export const ipNetCoffeeAdapter: SiteAdapter = {
  meta: {
    id: 'ip-net-coffee',
    name: 'IP.net.coffee',
    url: 'https://ip.net.coffee/ip/',
    domain: 'ip.net.coffee',
    category: 'comprehensive',
    description: '综合 IP 纯净度与深度风险评分',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: () => 'https://ip.net.coffee/ip/',
  performSearch: async (page: Page, ip: string) => {
    if (!ip) return;
    const alreadyShowing = await page
      .evaluate((target) => (document.body?.innerText || '').includes(target), ip)
      .catch(() => false);
    if (alreadyShowing) return;

    const input = page.locator('#ip-input, input[type="text"], input[placeholder*="IP" i]').first();
    if (await input.isVisible({ timeout: 6000 }).catch(() => false)) {
      await input.click();
      await input.fill(ip);
      const searchBtn = page.locator('#search-btn, button:has-text("查询"), button[type="submit"]').first();
      if (await searchBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await searchBtn.click();
      } else {
        await input.press('Enter');
      }
      // 等待页面正文中出现目标 IP 的查询结果
      await page
        .waitForFunction(
          (target) => (document.body?.innerText || '').includes(target),
          ip,
          { timeout: 10000 },
        )
        .catch(() => {});
      await page.waitForTimeout(1500);
    }
  },
  waitForReady: async (page: Page) => {
    await page.waitForLoadState('domcontentloaded');
    if (page.url().includes('/claude')) {
      await page
        .waitForFunction(
          () => /CLAUDE AI出口IP\s*(?:\d{1,3}\.){3}\d{1,3}/i.test(document.body?.innerText || ''),
          undefined,
          { timeout: 8000 },
        )
        .catch(() => {});
      await page.waitForTimeout(900);
    } else {
      await waitForContentReady(page, { selector: 'main, #app, .container', minTextLen: 120, settleMs: 900 });
    }
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['main', '.container', '#app'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => document.body?.innerText || '');
      const claudeIpMatch = text.match(/CLAUDE AI出口IP\s*([\d.:a-fA-F]+)/i);
      // 跳过刻度条 "0 高危 25 50 75 100 可信"，精准提取真实分数
      const stripped = text.replace(/0\s*高危[\s\S]{0,60}?100\s*可信/g, '');
      const trustMatch =
        stripped.match(/TRUST SCORE[^\d]*(\d{1,3})/i) ||
        stripped.match(/\b(\d{1,3})\s*(?:极度纯净|非常纯净|纯净|良好|可信|一般|中等|风险|高危)/);
      const score = trustMatch ? Number(trustMatch[1]) : null;
      let riskLevel: SiteSummary['riskLevel'] = 'unknown';
      if (score !== null) {
        riskLevel = score >= 80 ? 'low' : score >= 50 ? 'medium' : 'high';
      }
      const tags: string[] = [];
      if (text.includes('家庭住宅IP')) tags.push('家庭住宅 IP');
      else if (text.includes('机房')) tags.push('机房 IP');
      if (text.includes('原生 IP')) tags.push('原生 IP');
      if (claudeIpMatch) tags.push(`Claude出口 ${claudeIpMatch[1]}`);

      return {
        riskLevel,
        scoreText: score !== null ? `信任分 ${score}/100` : undefined,
        tags: tags.slice(0, 3),
      };
    } catch {
      return null;
    }
  },
};

/** 2. ipinfo.io（统一按目标 IP 查询，避免 Clash 分流导致测出不一致的出口） */
export const ipinfoAdapter: SiteAdapter = {
  meta: {
    id: 'ipinfo',
    name: 'IPinfo.io',
    url: 'https://ipinfo.io/',
    domain: 'ipinfo.io',
    category: 'geo',
    description: '归属地、ASN 与隐私/托管检测',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://ipinfo.io/${encodeURIComponent(ip)}` : 'https://ipinfo.io/',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: '#block-summary, main',
      minTextLen: 160,
      timeoutMs: 8000,
      settleMs: 800,
    });
    // 自动关闭底部隐私确认横幅，避免遮挡 IPinfo 结果区
    const understandBtn = page
      .locator('button:has-text("I understand"), button:has-text("Accept")')
      .first();
    if (await understandBtn.isVisible({ timeout: 800 }).catch(() => false)) {
      await understandBtn.click().catch(() => {});
      await page.waitForTimeout(250);
    }
  },
  cleanupCss: `${COMMON_CLEANUP_CSS}
    header, nav { position: static !important; }
  `,
  clipSelectors: ['main', '#block-summary', 'section'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3500));
      const tags: string[] = [];
      let riskLevel: SiteSummary['riskLevel'] = 'unknown';
      if (/\bVPN Detected\b|\bProxy Detected\b|\bTor Detected\b/i.test(text)) {
        tags.push('代理/VPN 标记');
        riskLevel = 'high';
      } else if (/\bVPN Not Detected\b/i.test(text)) {
        tags.push('无 VPN 标记');
        riskLevel = 'low';
      }
      // 精准读取 AS Type 字段，避免正文里其他地方的 hosting 词误判
      const asTypeMatch = text.match(/AS Type\s+([^\n]+)/i);
      if (asTypeMatch?.[1]) {
        const asType = asTypeMatch[1].trim();
        tags.push(`AS: ${asType}`);
        if (/hosting|datacenter|cloud/i.test(asType) && riskLevel !== 'high') {
          riskLevel = 'medium';
        } else if (/isp|education|business/i.test(asType) && riskLevel === 'unknown') {
          riskLevel = 'low';
        }
      }
      const asnMatch = text.match(/\bAS\d+\b/);
      return {
        riskLevel,
        isp: asnMatch ? asnMatch[0] : undefined,
        tags: tags.length > 0 ? tags : ['归属地/ASN'],
      };
    } catch {
      return null;
    }
  },
};

/** 3. ping0.cc/ip */
export const ping0Adapter: SiteAdapter = {
  meta: {
    id: 'ping0',
    name: 'Ping0.cc',
    url: 'https://ping0.cc/ip',
    domain: 'ping0.cc',
    category: 'risk',
    description: '风控值、原生/广播与家宽检测',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://ping0.cc/ip/${encodeURIComponent(ip)}` : 'https://ping0.cc/ip',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: '.content, table, #main',
      minTextLen: 100,
      timeoutMs: 7500,
      settleMs: 850,
    });
    // ping0.cc 偶发返回 39 字节空白拦截页：检测到空白时自动刷新重试一次
    const textLen = await page.evaluate(() => (document.body?.innerText || '').trim().length).catch(() => 0);
    if (textLen < 40) {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      await waitForContentReady(page, {
        selector: '.content, table, #main',
        minTextLen: 100,
        timeoutMs: 7500,
        settleMs: 1000,
      });
    }
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['.content', 'main', '.container', 'table'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 4500));
      // 优先锚定「风控值 / 风险」字段后的百分比，避免误抓顶部赞助商广告中的 100% 字样
      const targetedMatch =
        text.match(/(?:风控值|风险值|风险程度|风控)[\s\S]{0,40}?(\d{1,3})\s*%/i) ||
        text.replace(/^[\s\S]*?查询结果/i, '').match(/(\d{1,3})\s*%/);
      const rawScore = targetedMatch ? Number(targetedMatch[1]) : null;
      const score = rawScore !== null && rawScore <= 100 ? rawScore : null;
      let riskLevel: SiteSummary['riskLevel'] = 'unknown';
      if (score !== null) {
        riskLevel = score <= 25 ? 'low' : score <= 60 ? 'medium' : 'high';
      }
      const tags: string[] = [];
      if (text.includes('原生 IP') || text.includes('原生IP')) tags.push('原生 IP');
      else if (text.includes('广播 IP') || text.includes('广播IP')) tags.push('广播 IP');
      if (text.includes('家庭宽带') || text.includes('住宅')) tags.push('住宅/家宽');
      else if (text.includes('机房') || text.includes('IDC')) tags.push('机房 IDC');
      const asnMatch = text.match(/\bAS\d+\b/);
      return {
        riskLevel,
        scoreText: score !== null ? `风险值 ${score}%` : undefined,
        isp: asnMatch?.[0],
        tags: tags.slice(0, 3),
      };
    } catch {
      return null;
    }
  },
};

/** 4. scamalytics.com/ip */
export const scamalyticsAdapter: SiteAdapter = {
  meta: {
    id: 'scamalytics',
    name: 'Scamalytics',
    url: 'https://scamalytics.com/ip',
    domain: 'scamalytics.com',
    category: 'risk',
    description: '国际欺诈分与黑名单风险评分',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://scamalytics.com/ip/${encodeURIComponent(ip)}` : 'https://scamalytics.com/ip',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: '.score, .panel_title, table',
      minTextLen: 150,
      timeoutMs: 8000,
      settleMs: 700,
    });
  },
  cleanupCss: `${COMMON_CLEANUP_CSS}
    .ad, [class*="advert" i]:not(html):not(body) { display: none !important; }
  `,
  clipSelectors: ['.panel_body', '#main', 'main', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000));
      const scoreMatch =
        text.match(/Fraud Score:\s*(\d{1,3})/i) || text.match(/\b(\d{1,3})\s*\/\s*100\b/);
      const score = scoreMatch ? Number(scoreMatch[1]) : null;
      let riskLevel: SiteSummary['riskLevel'] = 'unknown';
      if (score !== null) {
        riskLevel = score <= 25 ? 'low' : score <= 65 ? 'medium' : 'high';
      }
      const tags: string[] = [];
      if (/Low Risk/i.test(text)) tags.push('Low Risk');
      else if (/Medium Risk/i.test(text)) tags.push('Medium Risk');
      else if (/High Risk|Very High Risk/i.test(text)) tags.push('High Risk');
      return {
        riskLevel,
        scoreText: score !== null ? `Fraud Score: ${score}/100` : undefined,
        tags,
      };
    } catch {
      return null;
    }
  },
};

/** 5. ippure.com */
export const ippureAdapter: SiteAdapter = {
  meta: {
    id: 'ippure',
    name: 'IPPure',
    url: 'https://ippure.com/',
    domain: 'ippure.com',
    category: 'risk',
    description: '纯净度系数、住宅/机房属性',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: () => 'https://ippure.com/',
  performSearch: async (page: Page, ip: string) => {
    // 统一按当前任务 targetIp 查询，避免规则分流导致与其他站点测出不同 IP
    if (!ip) return;
    await page
      .waitForSelector('input[type="text"], input[type="search"], input[placeholder*="IP" i], input', {
        timeout: 5000,
      })
      .catch(() => {});
    // 等待首页自动识别当前出口 IP 完成后再判断是否需要重查，避免刚填完被前端覆盖
    await page
      .waitForFunction(
        () => /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(document.body?.innerText || ''),
        undefined,
        { timeout: 5000 },
      )
      .catch(() => {});
    await page.waitForTimeout(500);

    const alreadyShowing = await page
      .evaluate((target) => (document.body?.innerText || '').includes(target), ip)
      .catch(() => false);
    if (alreadyShowing) return;

    const input = page
      .locator('input[type="text"], input[type="search"], input[placeholder*="IP" i], input')
      .first();
    if (await input.isVisible({ timeout: 3500 }).catch(() => false)) {
      await input.click();
      await input.fill(ip);
      const searchBtn = page
        .locator('button:has-text("Search"), button:has-text("查询"), button[type="submit"]')
        .first();
      if (await searchBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await searchBtn.click();
      } else {
        await input.press('Enter');
      }
      await page
        .waitForFunction(
          (target) => (document.body?.innerText || '').includes(target),
          ip,
          { timeout: 9000 },
        )
        .catch(() => {});
      await page.waitForTimeout(1000);
    }
  },
  waitForReady: async (page: Page) => {
    await page.waitForLoadState('domcontentloaded');
    await page
      .waitForFunction(
        () => /IPPure系数|ASN|归属|Residential|Hosting/i.test(document.body?.innerText || ''),
        undefined,
        { timeout: 7500 },
      )
      .catch(() => {});
    await page.waitForTimeout(900);
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['main', '#app', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000));
      // 精准提取 IPPure 系数（0~100，越低越纯净），避免误抓人机流量比百分比
      const scoreMatch = text.match(/IPPure系数[^\d]*(\d{1,3})\s*%/i);
      const score = scoreMatch ? Number(scoreMatch[1]) : null;
      const tags: string[] = [];
      if (/住宅IP|住宅|Residential/i.test(text)) tags.push('住宅 IP');
      else if (/机房IP|机房|Data\s*Center|Hosting/i.test(text)) tags.push('机房 IP');
      if (/原生IP|原生|Native/i.test(text)) tags.push('原生 IP');
      return {
        riskLevel: score !== null ? (score <= 25 ? 'low' : score <= 60 ? 'medium' : 'high') : 'unknown',
        scoreText: score !== null ? `IPPure 系数 ${score}%` : undefined,
        tags: tags.slice(0, 3),
      };
    } catch {
      return null;
    }
  },
};

/** 6. ip.sb（免验证、原生支持本机出口与任意指定 IP 直达查询） */
export const ipSbAdapter: SiteAdapter = {
  meta: {
    id: 'ip-sb',
    name: 'IP.SB',
    url: 'https://ip.sb/',
    domain: 'ip.sb',
    category: 'geo',
    description: '极速归属地、ASN 与运营商查询',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://ip.sb/ip/${encodeURIComponent(ip)}` : 'https://ip.sb/',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: 'table, main, .container',
      minTextLen: 60,
      timeoutMs: 6500,
      settleMs: 650,
    });
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['main', '.container', 'table'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000));
      const asnMatch = text.match(/\bAS\d+\b/);
      const orgMatch = text.match(/(?:ISP|组织|Organization)\s+([^\n]+)/i);
      return {
        riskLevel: 'unknown',
        isp: asnMatch?.[0],
        tags: orgMatch?.[1] ? [orgMatch[1].trim().slice(0, 26)] : ['GeoIP / ASN'],
      };
    } catch {
      return null;
    }
  },
};
