import type { BrowserPreference, ExitIpStrategy, IpProfile, ProxyConfig } from '../types.js';
import { createBrowserSession } from './browserManager.js';
import { resolveProxy } from './proxyManager.js';

/** 校验合法的 IPv4 或 IPv6 字符串 */
export function isValidIp(value: string): boolean {
  const trimmed = value.trim();
  const ipv4Regex =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  if (ipv4Regex.test(trimmed)) return true;

  const ipv6Regex = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/;
  return trimmed.includes(':') && ipv6Regex.test(trimmed);
}

/**
 * 解析目标 IP 或当前本机出口 IP：
 * - 指定 IP 模式：直接查归属地与 ASN；
 * - 自定义代理模式：通过代理会话请求获取真实代理出口 IP；
 * - 通用本机出口模式（默认 standard）：国内外多源极速探测，无代理直连电脑也能 1 秒内拿到真实公网 IP；
 * - 分流识别模式（claude_exit）：优先提取 ip.net.coffee/claude/ 的分流出口 IP，失败自动回退通用探测。
 */
export async function resolveIpProfile(options: {
  ip?: string;
  proxy?: ProxyConfig;
  exitIpStrategy?: ExitIpStrategy;
  browser?: BrowserPreference;
}): Promise<{ profile: IpProfile; latencyMs: number }> {
  const started = Date.now();
  const targetIp = options.ip?.trim();

  if (targetIp) {
    const profile = await fetchProfileDirectly(targetIp);
    return { profile, latencyMs: Date.now() - started };
  }

  // 自定义代理模式：通过代理会话请求
  if (options.proxy && options.proxy.mode === 'custom' && options.proxy.host && options.proxy.port) {
    const resolvedProxy = await resolveProxy(options.proxy);
    const session = await createBrowserSession(resolvedProxy, true, false, options.browser);
    try {
      const resp = await session.context.request.get('https://ipinfo.io/json', { timeout: 15000 });
      if (resp.ok()) {
        const data = (await resp.json()) as Record<string, string>;
        if (data.ip) {
          return {
            profile: {
              ip: data.ip,
              country: data.country,
              region: data.region,
              city: data.city,
              org: data.org,
              asn: data.org?.split(' ')[0],
              source: '自定义代理出口',
            },
            latencyMs: Date.now() - started,
          };
        }
      }
      throw new Error('通过自定义代理获取出口 IP 失败，请检查代理配置');
    } finally {
      await session.close();
      await resolvedProxy.cleanup();
    }
  }

  // 分流识别模式：优先探测 AI/Claude 分流出口
  if (options.exitIpStrategy === 'claude_exit') {
    const claudeExitIp = await detectClaudeExitIp(options.browser);
    if (claudeExitIp) {
      const profile = await fetchProfileDirectly(claudeExitIp);
      return {
        profile: {
          ...profile,
          source: '分流 AI 出口',
        },
        latencyMs: Date.now() - started,
      };
    }
  }

  // 通用本机出口模式：国内外多源快速探测（兼顾无代理直连与系统代理）
  const profile = await fetchLocalExitFast();
  return { profile, latencyMs: Date.now() - started };
}

/** 国内外多源并发探测本机真实出口 IP，无代理直连电脑也能秒出结果 */
async function fetchLocalExitFast(): Promise<IpProfile> {
  // 先尝试走系统代理的浏览器上下文快速查询 ip.sb/ipinfo，失败则并发请求国内直连源
  try {
    const resolvedProxy = await resolveProxy({ mode: 'system' });
    if (resolvedProxy.playwrightProxy) {
      const session = await createBrowserSession(resolvedProxy, true, false, 'auto');
      try {
        for (const url of ['https://ipinfo.io/json', 'https://api.ip.sb/geoip']) {
          const resp = await session.context.request.get(url, { timeout: 6000 }).catch(() => null);
          if (resp && resp.ok()) {
            const data = (await resp.json()) as Record<string, unknown>;
            const ip = typeof data.ip === 'string' ? data.ip : undefined;
            if (ip && isValidIp(ip)) {
              return {
                ip,
                country: typeof data.country === 'string' ? data.country : undefined,
                region: typeof data.region === 'string' ? data.region : undefined,
                city: typeof data.city === 'string' ? data.city : undefined,
                org: typeof data.org === 'string' ? data.org : typeof data.organization === 'string' ? data.organization : undefined,
                asn: typeof data.asn === 'number' ? `AS${data.asn}` : typeof data.org === 'string' ? data.org.split(' ')[0] : undefined,
                source: '系统代理出口',
              };
            }
          }
        }
      } finally {
        await session.close();
        await resolvedProxy.cleanup();
      }
    }
  } catch {
    // 忽略并进入直连兜底
  }

  // 直连快速多源探测（含国内源 myip.ipip.net 与国际源）
  const directIp = await Promise.any([
    fetchIpFromJson('https://ipinfo.io/json'),
    fetchIpFromJson('https://api.ipify.org?format=json'),
    fetchIpFromText('https://myip.ipip.net/s'),
    fetchIpFromText('https://4.ipw.cn'),
  ]).catch(() => null);

  if (directIp && isValidIp(directIp)) {
    const profile = await fetchProfileDirectly(directIp);
    return { ...profile, source: '本机直连出口' };
  }

  throw new Error('无法获取当前本机出口 IP，请检查网络连接');
}

async function fetchIpFromJson(url: string): Promise<string> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!resp.ok) throw new Error('bad status');
  const data = (await resp.json()) as { ip?: string };
  if (data.ip && isValidIp(data.ip)) return data.ip.trim();
  throw new Error('no ip');
}

async function fetchIpFromText(url: string): Promise<string> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!resp.ok) throw new Error('bad status');
  const text = (await resp.text()).trim();
  const m = text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
  if (m && isValidIp(m[0])) return m[0];
  throw new Error('no ip');
}

async function detectClaudeExitIp(browserPref: BrowserPreference = 'auto'): Promise<string | null> {
  const resolvedProxy = await resolveProxy({ mode: 'system' });
  const session = await createBrowserSession(resolvedProxy, true, true, browserPref);
  try {
    const page = await session.context.newPage();
    await page.goto('https://ip.net.coffee/claude/', {
      waitUntil: 'domcontentloaded',
      timeout: 12000,
    });
    await page
      .waitForFunction(
        () => /CLAUDE AI出口IP\s*(?:\d{1,3}\.){3}\d{1,3}/i.test(document.body?.innerText || ''),
        undefined,
        { timeout: 8000 },
      )
      .catch(() => {});

    const text = await page.evaluate(() => document.body?.innerText || '');
    const match = text.match(/CLAUDE AI出口IP\s*((?:\d{1,3}\.){3}\d{1,3}|[0-9a-fA-F:]{6,})/i);
    await page.close().catch(() => {});
    if (match?.[1] && isValidIp(match[1])) {
      return match[1].trim();
    }
    return null;
  } catch {
    return null;
  } finally {
    await session.close();
    await resolvedProxy.cleanup();
  }
}

async function fetchProfileDirectly(targetIp: string): Promise<IpProfile> {
  try {
    const resp = await fetch(`https://ipinfo.io/${encodeURIComponent(targetIp)}/json`, {
      signal: AbortSignal.timeout(5000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, string>;
      if (data.ip) {
        return {
          ip: data.ip,
          country: data.country,
          region: data.region,
          city: data.city,
          org: data.org,
          asn: data.org?.split(' ')[0],
          source: 'ipinfo.io',
        };
      }
    }
  } catch {
    // 尝试下一源
  }

  try {
    const resp = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(targetIp)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        ip?: string;
        location?: { country?: string; state?: string; city?: string };
        asn?: { asn?: number; org?: string };
      };
      if (data.ip) {
        return {
          ip: data.ip,
          country: data.location?.country,
          region: data.location?.state,
          city: data.location?.city,
          org: data.asn?.org,
          asn: data.asn?.asn ? `AS${data.asn.asn}` : undefined,
          source: 'ipapi.is',
        };
      }
    }
  } catch {
    // 兜底返回纯 IP
  }

  return { ip: targetIp, source: 'manual' };
}
