import type { Page } from 'playwright-core';
import type { SiteSummary } from '../types.js';
import { COMMON_CLEANUP_CSS, waitForContentReady, type SiteAdapter } from './base.js';

/** 辅助方法：仅当页面尚未显示目标 IP 时，自动在常见 IP 输入框中填入并提交查询 */
async function tryFillAndSubmitIp(page: Page, ip: string): Promise<void> {
  if (!ip) return;
  const selector =
    'input[name="ip" i], input[id*="ip" i], input[placeholder*="IP" i], input[placeholder*="address" i], input[type="search"], input[type="text"]';
  await page.waitForSelector(selector, { timeout: 4500 }).catch(() => {});
  // 等待站点自动探测完成（若已渲染 IP 且等于目标 IP，直接跳过重查节省时间）
  await page
    .waitForFunction(
      () => /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(document.body?.innerText || ''),
      undefined,
      { timeout: 4500 },
    )
    .catch(() => {});
  await page.waitForTimeout(500);

  const alreadyShowing = await page
    .evaluate((target) => (document.body?.innerText || '').includes(target), ip)
    .catch(() => false);
  if (alreadyShowing) return;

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
        { timeout: 9000 },
      )
      .catch(() => {});
    await page.waitForTimeout(1200);
  }
}

/** 7. ipleak.net（统一按当前任务 targetIp 直达 ipleak.net/{ip} 查询，确保 14 站 IP 一致） */
export const ipleakAdapter: SiteAdapter = {
  meta: {
    id: 'ipleak',
    name: 'IPLeak.net',
    url: 'https://ipleak.net/',
    domain: 'ipleak.net',
    category: 'leak',
    description: 'IP 归属、DNS 与泄露检测',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: (_mode, ip) =>
    ip ? `https://ipleak.net/${encodeURIComponent(ip)}` : 'https://ipleak.net/',
  waitForReady: async (page: Page) => {
    await page.waitForLoadState('domcontentloaded');
    await page
      .waitForFunction(
        () =>
          /DNS Address\s*-\s*\d+/i.test(document.body?.innerText || '') ||
          /Your IP Address[\s\S]{0,80}(?:\d{1,3}\.){3}\d{1,3}/i.test(document.body?.innerText || '') ||
          /IP Address Details[\s\S]{0,160}\bAS\d+\b/i.test(document.body?.innerText || ''),
        undefined,
        { timeout: 9000 },
      )
      .catch(() => {});
    await page.waitForTimeout(1200);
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
    description: '欺诈评分与代理/VPN/机器人检测',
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
    description: '使用类型（ISP/机房）与归属地',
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
    description: 'BGP 路由、ASN 与 RBL 黑名单',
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
    description: '地理位置、ISP、ASN 与代理标记',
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
        { timeout: 7500 },
      )
      .catch(() => {});
    // 滚动到实际查询结果区（避免首屏只截取顶部宣传 Hero 横幅）
    await page
      .evaluate(() => {
        const el = document.querySelector('#demo') || document.querySelector('pre');
        el?.scrollIntoView({ behavior: 'instant', block: 'start' });
      })
      .catch(() => {});
    await page.waitForTimeout(700);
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

/** 12. ipfinal.com（统一进入 /ip 页并按 targetIp 查询，确保 14 站 IP 一致） */
export const ipfinalAdapter: SiteAdapter = {
  meta: {
    id: 'ipfinal',
    name: 'IPFinal',
    url: 'https://ipfinal.com/ip',
    domain: 'ipfinal.com',
    category: 'comprehensive',
    description: '纯净度评分、原生与住宅识别',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: () => 'https://ipfinal.com/ip',
  performSearch: async (page: Page, ip: string) => {
    if (!ip) return;
    const selector = 'input[placeholder*="IP" i], input[placeholder*="1.1.1.1"], input[type="text"]';
    await page.waitForSelector(selector, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(600);
    const alreadyShowing = await page
      .evaluate((target) => (document.body?.innerText || '').includes(target), ip)
      .catch(() => false);
    if (alreadyShowing) return;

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
      await page.waitForTimeout(1200);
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
      // 严格匹配「纯净度评分」紧邻的 0~100 分值或「X / 100」，避免误抓步骤编号或图标数字
      const scoreMatch =
        text.match(/纯净度评分\s*[:：]?\s*(\d{1,3})\s*(?:\/\s*100|分)/i) ||
        text.match(/(\d{1,3})\s*\/\s*100\s*(?:极度纯净|非常纯净|纯净|良好|一般|风险|高危)?/);
      const rawScore = scoreMatch ? Number(scoreMatch[1]) : null;
      const score = rawScore !== null && rawScore <= 100 ? rawScore : null;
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
  performSearch: async (page: Page, ip: string) => {
    await tryFillAndSubmitIp(page, ip);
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
    description: '人机流量比、ASN 滥用与纯净度',
    supportsCustomIp: true,
    implemented: true,
    defaultEnabled: true,
  },
  buildUrl: () => 'https://ipkk.com/',
  performSearch: async (page: Page, ip: string) => {
    await tryFillAndSubmitIp(page, ip);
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
