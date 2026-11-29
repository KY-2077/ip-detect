import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as ProxyChain from 'proxy-chain';
import type { ProxyConfig } from '../types.js';

const execFileAsync = promisify(execFile);

export interface ResolvedPlaywrightProxy {
  /** 传给 Playwright 的 proxy 参数，undefined 表示直连 */
  playwrightProxy?: {
    server: string;
    username?: string;
    password?: string;
  };
  /** 用于界面显示的代理标签 */
  label: string;
  /** 任务结束后的清理函数（用于关闭 socks5 认证转发服务） */
  cleanup: () => Promise<void>;
}

/** 读取 Windows 当前启用的系统代理（如 127.0.0.1:7890） */
export async function detectWindowsSystemProxy(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execFileAsync(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      { timeout: 3000 },
    );
    const enabledMatch = stdout.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/i);
    if (!enabledMatch || Number.parseInt(enabledMatch[1], 16) !== 1) {
      return null;
    }
    const serverMatch = stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
    const rawServer = serverMatch?.[1]?.trim();
    if (!rawServer) return null;

    // 兼容 "http=127.0.0.1:7890;https=127.0.0.1:7890" 与 "127.0.0.1:7890" 两种格式
    if (rawServer.includes('=')) {
      const httpPart = rawServer
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.toLowerCase().startsWith('http='));
      const addr = httpPart ? httpPart.slice(5) : rawServer.split(';')[0].split('=')[1];
      return addr ? `http://${addr}` : null;
    }
    return rawServer.includes('://') ? rawServer : `http://${rawServer}`;
  } catch {
    return null;
  }
}

/**
 * 将前端传入的代理配置解析为 Playwright 可直接使用的代理对象。
 * - system 模式：显式探测 Windows 系统代理（如 Clash），避免 headless 浏览器偶发绕过或连接不稳定；
 * - custom 模式：针对 Chromium 不支持带账密 SOCKS5 的限制，自动通过 proxy-chain 建立本地匿名转发。
 */
export async function resolveProxy(config?: ProxyConfig): Promise<ResolvedPlaywrightProxy> {
  if (!config || config.mode === 'system' || !config.host || !config.port) {
    const sysProxy = await detectWindowsSystemProxy();
    if (sysProxy) {
      return {
        playwrightProxy: { server: sysProxy },
        label: `系统代理 (${sysProxy.replace(/^https?:\/\//, '')})`,
        cleanup: async () => {},
      };
    }
    return {
      playwrightProxy: undefined,
      label: '系统默认网络',
      cleanup: async () => {},
    };
  }

  const protocol = config.protocol === 'socks5' ? 'socks5' : 'http';
  const host = config.host.trim();
  const port = Number(config.port);
  const username = config.username?.trim() || undefined;
  const password = config.password?.trim() || undefined;
  const label = `${protocol.toUpperCase()}://${host}:${port}`;

  if (protocol === 'socks5' && username) {
    const authPart = `${encodeURIComponent(username)}:${encodeURIComponent(password || '')}@`;
    const upstreamUrl = `socks5://${authPart}${host}:${port}`;
    const localProxyUrl = await ProxyChain.anonymizeProxy(upstreamUrl);
    return {
      playwrightProxy: {
        server: localProxyUrl,
      },
      label,
      cleanup: async () => {
        try {
          await ProxyChain.closeAnonymizedProxy(localProxyUrl, true);
        } catch {
          // 忽略关闭时的偶发异常
        }
      },
    };
  }

  return {
    playwrightProxy: {
      server: `${protocol}://${host}:${port}`,
      username,
      password,
    },
    label,
    cleanup: async () => {},
  };
}
