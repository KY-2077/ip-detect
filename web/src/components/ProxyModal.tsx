import { CheckCircle2, Globe, Loader2, ShieldAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { testProxyConnection } from '../api';
import type { IpProfile, ProxyConfig } from '../types';

interface ProxyModalProps {
  open: boolean;
  value: ProxyConfig;
  onChange: (next: ProxyConfig) => void;
  onClose: () => void;
}

export function ProxyModal({ open, value, onChange, onClose }: ProxyModalProps) {
  const [draft, setDraft] = useState<ProxyConfig>(value);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    profile?: IpProfile;
    latencyMs?: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(value);
      setTestResult(null);
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testProxyConnection(draft);
      setTestResult({
        ok: true,
        message: `连通成功 (${res.latencyMs}ms)`,
        profile: res.profile,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '代理测试失败',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    onChange(draft);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-4.5 w-4.5 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">网络与代理设置</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, mode: 'system' }))}
              className={`rounded-xl border p-3.5 text-left transition ${
                draft.mode === 'system'
                  ? 'border-blue-600 bg-blue-50/60 text-slate-900 ring-1 ring-blue-600/20'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              <div className="text-xs font-semibold">本机默认 / 系统代理</div>
              <div className="mt-1 text-[11px] text-slate-500">自动继承 Windows 当前网络或 Clash 规则</div>
            </button>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, mode: 'custom' }))}
              className={`rounded-xl border p-3.5 text-left transition ${
                draft.mode === 'custom'
                  ? 'border-blue-600 bg-blue-50/60 text-slate-900 ring-1 ring-blue-600/20'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              <div className="text-xs font-semibold">手动自定义代理</div>
              <div className="mt-1 text-[11px] text-slate-500">指定 HTTP / SOCKS5 节点专门验收纯净度</div>
            </button>
          </div>

          {draft.mode === 'custom' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">协议类型</label>
                  <select
                    value={draft.protocol}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        protocol: e.target.value as 'http' | 'socks5',
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="http">HTTP / HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">代理主机</label>
                  <input
                    type="text"
                    placeholder="127.0.0.1"
                    value={draft.host}
                    onChange={(e) => setDraft((prev) => ({ ...prev, host: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">端口</label>
                  <input
                    type="number"
                    placeholder="7890"
                    value={draft.port || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, port: Number(e.target.value) || 0 }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">用户名（可选）</label>
                  <input
                    type="text"
                    placeholder="无认证可留空"
                    value={draft.username || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, username: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">密码（可选）</label>
                  <input
                    type="password"
                    placeholder="无认证可留空"
                    value={draft.password || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, password: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                带账密的 SOCKS5 代理会自动通过本地转发桥接兼容 Chrome，且使用独立临时会话避免串味。
              </p>
            </div>
          )}

          {testResult && (
            <div
              className={`rounded-xl border p-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                )}
                <span>{testResult.message}</span>
              </div>
              {testResult.profile && (
                <div className="mt-1.5 text-slate-700">
                  出口 IP：<span className="font-mono font-semibold text-slate-950">{testResult.profile.ip}</span>
                  {testResult.profile.country && ` · ${testResult.profile.country}`}
                  {testResult.profile.city && ` ${testResult.profile.city}`}
                  {testResult.profile.org && ` · ${testResult.profile.org}`}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 rounded-b-2xl">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || (draft.mode === 'custom' && (!draft.host || !draft.port))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            测试连通性
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
            >
              保存配置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
