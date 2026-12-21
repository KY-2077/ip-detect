import type { Page } from 'playwright-core';
import type { SiteSummary } from '../types.js';
import { COMMON_CLEANUP_CSS, waitForContentReady, type SiteAdapter } from './base.js';

/** 辅助方法：尝试在页面常见 IP 输入框中填入目标 IP 并提交 */
async function tryFillAndSubmitIp(page: Page, ip: string): Promise<void> {
  if (!ip) return;
  const selector =
    'input[name="ip" i], input[id*="ip" i], input[placeholder*="IP" i], input[placeholder*="address" i], input[type="search"], input[type="text"]';
  await page.waitForSelector(selector, { timeout: 4500 }).catch(() => {});
  await page.waitForTimeout(600);
  const input = page.locator(selector).first();

  if (await input.isVisible({ timeout: 3000 }).catch(() => false)) {
    await input.click();
    await input.fill(ip);
    const submitBtn = page
      .locator(
        'button[type="submit"], button:has-text("Search"), button:has-text("Check"), button:has-text("Lookup"), button:has-text("查询"), button:has-text("检测")',
      )
      .first();
    if (await submitBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await submitBtn.click().catch(async () => {
        await input.press('Enter');
      });
    } else {
      await input.press('Enter');
    }
    await page
      .waitForFunction(
        (target) => (document.body?.innerText || '').includes(target),
        ip,
        { timeout: 8000 },
      )
      .catch(() => {});
    await page.waitForTimeout(1000);
  }
}

/** 7. ipleak.net（本机模式测 DNS/WebRTC 泄露；指定 IP 模式直达 ipleak.net/{ip} 查目标 IP 详情） */
export const ipleakAdapter: SiteAdapter = {
  meta: {
    id: 'ipleak',
    name: 'IPLeak.net',
    url: 'https://ipleak.net/',
    domain: 'ipleak.net',
    category: 'leak',
    description: '本机 DNS/WebRTC 泄露检测，同时支持指定 IP 归属与网络查询',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (mode, ip) =>
    mode === 'custom' && ip ? `https://ipleak.net/${encodeURIComponent(ip)}` : 'https://ipleak.net/',
  waitForReady: async (page: Page) => {
    await page.waitForLoadState('domcontentloaded');
    await page
      .waitForFunction(
        () =>
          /DNS Address\s*-\s*\d+/i.test(document.body?.innerText || '') ||
          (document.body?.innerText || '').trim().length > 260,
        undefined,
        { timeout: 6500 },
      )
      .catch(() => {});
    await page.waitForTimeout(1100);
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['#your_ip', '.container', 'main'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000));
      const dnsMatch = text.match(/DNS Address\s*-\s*(\d+)\s+server/i);
      const asnMatch = text.match(/\bAS\d+\b/);
      const tags: string[] = [];
      if (dnsMatch?.[1]) tags.push(`DNS 节点 ${dnsMatch[1]} 个`);
      if (tags.length === 0) tags.push('IPLeak 检测');
      return {
        riskLevel: 'unknown',
        isp: asnMatch?.[0],
        tags,
      };
    } catch {
      return null;
    }
  },
};

/** 8. ipqualityscore.com/free-ip-lookup-proxy-vpn-test */
export const ipQualityScoreAdapter: SiteAdapter = {
  meta: {
    id: 'ipqualityscore',
    name: 'IPQualityScore',
    url: 'https://www.ipqualityscore.com/free-ip-lookup-proxy-vpn-test',
    domain: 'ipqualityscore.com',
    category: 'risk',
    description: '国际权威欺诈评分（Fraud Score）、代理/VPN/机器人检测',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip
      ? `https://www.ipqualityscore.com/free-ip-lookup-proxy-vpn-test/lookup/${encodeURIComponent(ip)}`
      : 'https://www.ipqualityscore.com/free-ip-lookup-proxy-vpn-test',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: '.ip-lookup-report, .report-wrapper, main',
      minTextLen: 200,
      timeoutMs: 8000,
      settleMs: 900,
    });
    // 自动关闭底部 "We value your privacy" Cookie 横幅，避免遮挡分数区域
    const gotItBtn = page.locator('button:has-text("Got it")').first();
    if (await gotItBtn.isVisible({ timeout: 800 }).catch(() => false)) {
      await gotItBtn.click().catch(() => {});
      await page.waitForTimeout(250);
    }
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['.ip-lookup-report', '.report-wrapper', 'main', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 6000));
      const scoreMatch = text.match(/Fraud Score[^\d]{0,20}(\d{1,3})/i);
      const score = scoreMatch ? Number(scoreMatch[1]) : null;
      const ratedMatch = text.match(/rated as\s+(very high|high|medium|low|suspicious)\s+risk/i);
      const asnMatch = text.match(/\bAS\d+\b/);

      let riskLevel: SiteSummary['riskLevel'] = 'unknown';
      if (ratedMatch?.[1]) {
        const level = ratedMatch[1].toLowerCase();
        riskLevel = level.includes('high') ? 'high' : level === 'low' ? 'low' : 'medium';
      } else if (score !== null) {
        riskLevel = score <= 30 ? 'low' : score <= 74 ? 'medium' : 'high';
      }

      const tags: string[] = [];
      if (/\bPROXY\s+(?:Yes|True)\b/i.test(text)) tags.push('Proxy: Yes');
      if (/\bVPN\s+(?:Yes|True)\b/i.test(text)) tags.push('VPN: Yes');
      if (/\bTOR\s+(?:Yes|True)\b/i.test(text)) tags.push('Tor: Yes');
      if (tags.length === 0 && /\bPROXY\s+No\b/i.test(text)) tags.push('无代理标记');

      const scoreText =
        score !== null
          ? `Fraud Score: ${score}`
          : ratedMatch?.[1]
            ? `IPQS: ${ratedMatch[1]} risk`
            : undefined;

      return {
        riskLevel,
        scoreText,
        isp: asnMatch?.[0],
        tags: tags.slice(0, 3),
      };
    } catch {
      return null;
    }
  },
};

/** 9. ip2location.com */
export const ip2locationAdapter: SiteAdapter = {
  meta: {
    id: 'ip2location',
    name: 'IP2Location',
    url: 'https://www.ip2location.com/demo',
    domain: 'ip2location.com',
    category: 'geo',
    description: '使用类型（ISP/DCH）、代理类型与精确归属地数据库',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip
      ? `https://www.ip2location.com/demo/${encodeURIComponent(ip)}`
      : 'https://www.ip2location.com/demo',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: '#demo, table',
      minTextLen: 150,
      timeoutMs: 8000,
      settleMs: 750,
    });
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['#demo', 'table', 'main', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 4000));
      const usageMatch = text.match(/Usage Type\s+([^\n]+)/i);
      const proxyMatch = text.match(/Proxy Type\s+([^\n]+)/i);
      const tags: string[] = [];
      let riskLevel: SiteSummary['riskLevel'] = 'low';
      if (usageMatch?.[1]) {
        const u = usageMatch[1].trim();
        tags.push(u.slice(0, 24));
        if (/DCH|Data Center/i.test(u)) riskLevel = 'medium';
      }
      if (proxyMatch?.[1] && !/^-|None|N\/A/i.test(proxyMatch[1].trim())) {
        tags.push(`Proxy: ${proxyMatch[1].trim()}`);
        riskLevel = 'high';
      }
      return {
        riskLevel,
        tags: tags.length > 0 ? tags : ['IP2Location Demo'],
      };
    } catch {
      return null;
    }
  },
};

/** 10. bgp.he.net（免验证权威 BGP / ASN / 路由与 RBL 黑名单检测） */
export const bgpHeAdapter: SiteAdapter = {
  meta: {
    id: 'bgp-he',
    name: 'BGP.he.net',
    url: 'https://bgp.he.net/',
    domain: 'bgp.he.net',
    category: 'geo',
    description: 'Hurricane Electric 权威 BGP 路由、ASN 归属与 RBL 黑名单检测（免验证）',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://bgp.he.net/ip/${encodeURIComponent(ip)}` : 'https://bgp.he.net/',
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: '#ipinfo, table, #content',
      minTextLen: 120,
      timeoutMs: 8000,
      settleMs: 650,
    });
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['#content', 'main', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3500));
      const asnMatch = text.match(/\bAS\d+\b/);
      const isListed = /listed on\s+[1-9]/i.test(text);
      return {
        riskLevel: isListed ? 'high' : 'low',
        isp: asnMatch?.[0],
        tags: isListed ? ['命中 RBL 黑名单'] : ['BGP / RBL 正常'],
      };
    } catch {
      return null;
    }
  },
};

/** 11. ip-api.com（免验证清爽直出地理位置、ISP、ASN 与代理/托管属性） */
export const ipApiComAdapter: SiteAdapter = {
  meta: {
    id: 'ip-api-com',
    name: 'IP-API.com',
    url: 'https://ip-api.com/',
    domain: 'ip-api.com',
    category: 'geo',
    description: '高频稳定 IP 地理位置、ISP、ASN 与组织信息查询（免验证）',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://ip-api.com/#${encodeURIComponent(ip)}` : 'https://ip-api.com/',
  waitForReady: async (page: Page) => {
    await page.waitForLoadState('domcontentloaded');
    await page
      .waitForFunction(
        () => /"query"\s*:/.test(document.body?.innerText || ''),
        undefined,
        { timeout: 6500 },
      )
      .catch(() => {});
    await page.waitForTimeout(650);
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['#demo', 'main', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3500));
      const asnMatch = text.match(/\bAS\d+\b/);
      const ispMatch = text.match(/"isp"\s*:\s*"([^"]+)"/i);
      const hostingMatch = text.match(/"hosting"\s*:\s*(true|false)/i);
      const proxyMatch = text.match(/"proxy"\s*:\s*(true|false)/i);
      const tags: string[] = [];
      if (ispMatch?.[1]) tags.push(ispMatch[1].slice(0, 24));
      if (proxyMatch?.[1] === 'true') tags.push('Proxy: true');
      if (hostingMatch?.[1] === 'true') tags.push('Hosting: true');
      return {
        riskLevel:
          proxyMatch?.[1] === 'true'
            ? 'high'
            : hostingMatch?.[1] === 'true'
              ? 'medium'
              : 'unknown',
        isp: asnMatch?.[0],
        tags: tags.length > 0 ? tags.slice(0, 3) : ['地理与 ISP 画像'],
      };
    } catch {
      return null;
    }
  },
};

/** 12. ipfinal.com（全模式支持：本机访问首页；指定 IP 自动进入 /ip 页并提交查询） */
export const ipfinalAdapter: SiteAdapter = {
  meta: {
    id: 'ipfinal',
    name: 'IPFinal',
    url: 'https://ipfinal.com/',
    domain: 'ipfinal.com',
    category: 'comprehensive',
    description: '综合 IP 纯净度评分、原生/住宅识别与滥用源检测',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (mode) => (mode === 'custom' ? 'https://ipfinal.com/ip' : 'https://ipfinal.com/'),
  performSearch: async (page: Page, ip: string, mode) => {
    if (mode !== 'custom' || !ip) return;
    const selector = 'input[placeholder*="IP" i], input[placeholder*="1.1.1.1"], input[type="text"]';
    await page.waitForSelector(selector, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(600);
    const input = page.locator(selector).first();
    if (await input.isVisible({ timeout: 3000 }).catch(() => false)) {
      await input.click();
      await input.fill(ip);
      await input.press('Enter');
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
    await waitForContentReady(page, {
      selector: 'main, #app, .container',
      minTextLen: 120,
      timeoutMs: 7500,
      settleMs: 900,
    });
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['main', '#app', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3500));
      const asnMatch = text.match(/\bAS\d+\b/);
      const scoreMatch = text.match(/纯净度评分[\s\S]{0,40}?\b(\d{1,3})\b/);
      const score = scoreMatch ? Number(scoreMatch[1]) : null;
      const tags: string[] = [];
      if (text.includes('原生 IP')) tags.push('原生 IP');
      if (text.includes('住宅宽带') || text.includes('住宅 IP')) tags.push('住宅宽带');
      else if (text.includes('机房')) tags.push('机房 IP');
      return {
        riskLevel: score !== null ? (score >= 70 ? 'low' : score >= 45 ? 'medium' : 'high') : 'unknown',
        scoreText: score !== null ? `纯净度 ${score}/100` : undefined,
        isp: asnMatch?.[0],
        tags: tags.length > 0 ? tags : ['综合属性'],
      };
    } catch {
      return null;
    }
  },
};

/** 13. cleanip.io */
export const cleanipAdapter: SiteAdapter = {
  meta: {
    id: 'cleanip',
    name: 'CleanIP.io',
    url: 'https://cleanip.io/',
    domain: 'cleanip.io',
    category: 'risk',
    description: 'IP 清洁度与黑名单风险查询',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: () => 'https://cleanip.io/',
  performSearch: async (page: Page, ip: string, mode) => {
    if (mode === 'custom') await tryFillAndSubmitIp(page, ip);
  },
  waitForReady: async (page: Page) => {
    await waitForContentReady(page, {
      selector: 'main, #app, .container',
      minTextLen: 100,
      timeoutMs: 7500,
      settleMs: 900,
    });
  },
  cleanupCss: COMMON_CLEANUP_CSS,
  clipSelectors: ['main', '#app', '.container'],
  extractSummary: async (page: Page): Promise<SiteSummary | null> => {
    try {
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000));
      const cleanMatch = /Clean|Low Risk|干净|低风险/i.test(text);
      const riskMatch = /High Risk|Blacklisted|高危|黑名单/i.test(text);
      return {
        riskLevel: riskMatch ? 'high' : cleanMatch ? 'low' : 'unknown',
        tags: riskMatch ? ['风险提示'] : cleanMatch ? ['清洁'] : ['黑名单检测'],
      };
    } catch {
      return null;
    }
  },
};

/** 14. ipkk.com */
export const ipkkAdapter: SiteAdapter = {
  meta: {
    id: 'ipkk',
    name: 'IPKK.com',
    url: 'https://ipkk.com/',
    domain: 'ipkk.com',
    category: 'comprehensive',
    description: 'IP 归属、人机流量占比、ASN 滥用率与综合纯净度查询',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: () => 'https://ipkk.com/',
  performSearch: async (page: Page, ip: string, mode) => {
    if (mode === 'custom') await tryFillAndSubmitIp(page, ip);
  },
  waitForReady: async (page: Page) => {
    await page.waitForLoadState('domcontentloaded');
    await page
      .waitForFunction(
        () => /当前IP地址|纯净检测结果|ASN|IP\s*类型/i.test(document.body?.innerText || ''),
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
      const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 4500));
      const asnMatch = text.match(/\bAS\d+\b/);
      const abuseMatch = text.match(/ASN\s*滥用比例\s*(\d+(?:\.\d+)?)\s*%/i);
      const botMatch = text.match(/Bot\s*(\d+(?:\.\d+)?)\s*%/i);
      const abuseRate = abuseMatch ? Number(abuseMatch[1]) : null;
      const botRate = botMatch ? Number(botMatch[1]) : null;

      const tags: string[] = [];
      let isIdc = false;
      if (/家庭宽带|家宽|住宅\s*IP/i.test(text)) {
        tags.push('家庭宽带');
      } else if (/IDC|机房\s*IP|数据中心/i.test(text) && !/家庭宽带\/IDC机房IP/.test(text.match(/IP\s*类型[\s\S]{0,30}/)?.[0] || '')) {
        tags.push('IDC 机房');
        isIdc = true;
      } else if (/宽带\s*IP/i.test(text)) {
        tags.push('宽带 IP');
      }
      if (/原生\s*IP/i.test(text)) tags.push('原生 IP');
      else if (/广播\s*IP/i.test(text)) tags.push('广播 IP');
      if (botRate !== null) tags.push(`Bot ${botRate}%`);

      let riskLevel: SiteSummary['riskLevel'] = 'unknown';
      if (abuseRate !== null) {
        riskLevel = abuseRate <= 1 && !isIdc ? 'low' : abuseRate <= 8 ? 'medium' : 'high';
      } else if (botRate !== null) {
        riskLevel = botRate <= 35 && !isIdc ? 'low' : botRate <= 70 ? 'medium' : 'high';
      }

      return {
        riskLevel,
        scoreText: abuseRate !== null ? `滥用率 ${abuseRate}%` : undefined,
        isp: asnMatch?.[0],
        tags: tags.length > 0 ? tags.slice(0, 3) : ['归属与纯净度'],
      };
    } catch {
      return null;
    }
  },
};
