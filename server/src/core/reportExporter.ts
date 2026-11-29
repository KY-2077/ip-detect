import fs from 'node:fs/promises';
import path from 'node:path';
import { capturesDir } from '../config.js';
import type { DetectTask } from '../types.js';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function readImageAsDataUrl(filePath: string): Promise<string | null> {
  try {
    const buf = await fs.readFile(filePath);
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * 将检测任务与本地截图打包为单文件离线 HTML 报告（无外部依赖，任意设备双击可看）。
 */
export async function buildOfflineHtmlReport(task: DetectTask): Promise<string> {
  const cardsHtml = await Promise.all(
    task.results.map(async (r) => {
      const taskDir = path.join(capturesDir, task.id);
      const cardDataUrl =
        r.status === 'done' ? await readImageAsDataUrl(path.join(taskDir, `${r.siteId}_card.png`)) : null;
      const fullDataUrl =
        r.status === 'done' ? await readImageAsDataUrl(path.join(taskDir, `${r.siteId}_full.png`)) : null;

      const tagsHtml = [
        r.summary?.scoreText ? `<span class="tag score">${escapeHtml(r.summary.scoreText)}</span>` : '',
        r.summary?.isp ? `<span class="tag">${escapeHtml(r.summary.isp)}</span>` : '',
        ...(r.summary?.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`),
      ]
        .filter(Boolean)
        .join('');

      const bodyHtml = cardDataUrl
        ? `
          <div class="img-box">
            <img src="${cardDataUrl}" alt="${escapeHtml(r.siteName)} 核心截图" />
          </div>
          ${
            fullDataUrl
              ? `<details class="full-details">
                  <summary>展开完整页面长图</summary>
                  <img class="full-img" src="${fullDataUrl}" alt="${escapeHtml(r.siteName)} 完整长图" />
                </details>`
              : ''
          }
        `
        : `<div class="empty-box">${escapeHtml(r.errorMessage || r.stageText || '无截图')}</div>`;

      return `
        <article class="card">
          <div class="card-head">
            <div>
              <strong>${escapeHtml(r.siteName)}</strong>
              <span class="domain">${escapeHtml(r.domain)}</span>
            </div>
            <div class="meta">
              <span class="status status-${escapeHtml(r.status)}">${escapeHtml(r.stageText || r.status)}</span>
              ${r.durationMs ? `<span class="dur">${(r.durationMs / 1000).toFixed(1)}s</span>` : ''}
            </div>
          </div>
          ${tagsHtml ? `<div class="tags">${tagsHtml}</div>` : ''}
          ${bodyHtml}
        </article>
      `;
    }),
  );

  const doneCount = task.results.filter((r) => r.status === 'done').length;
  const createdStr = new Date(task.createdAt).toLocaleString('zh-CN');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>IP Detect 离线检测报告 — ${escapeHtml(task.targetIp)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #020617; color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .wrap { max-width: 1440px; margin: 0 auto; }
  .header { background: #0f172a; border: 1px solid #1e293b; border-radius: 16px; padding: 20px 24px; margin-bottom: 24px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; }
  .ip { font-size: 26px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #fff; }
  .sub { margin-top: 6px; font-size: 13px; color: #94a3b8; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(560px, 1fr)); gap: 20px; }
  .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; }
  .card-head { padding: 12px 16px; border-bottom: 1px solid #1e293b; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .domain { margin-left: 8px; font-size: 12px; color: #64748b; }
  .meta { display: flex; align-items: center; gap: 8px; font-size: 12px; }
  .dur { color: #94a3b8; }
  .status { padding: 2px 8px; border-radius: 999px; font-size: 11px; background: #1e293b; color: #cbd5e1; }
  .status-done { background: rgba(16,185,129,.15); color: #6ee7b7; }
  .status-challenge { background: rgba(245,158,11,.15); color: #fcd34d; }
  .status-error { background: rgba(244,63,94,.15); color: #fda4af; }
  .tags { padding: 8px 16px; border-bottom: 1px solid #1e293b; background: #020617; display: flex; flex-wrap: wrap; gap: 6px; }
  .tag { font-size: 11px; padding: 2px 8px; border-radius: 6px; background: #1e293b; color: #cbd5e1; }
  .tag.score { background: rgba(56,189,248,.15); color: #7dd3fc; font-weight: 600; }
  .img-box { background: #020617; padding: 8px; }
  .img-box img, .full-img { width: 100%; display: block; border-radius: 8px; }
  .full-details { border-top: 1px solid #1e293b; padding: 10px 16px; font-size: 12px; color: #38bdf8; }
  .full-details summary { cursor: pointer; user-select: none; }
  .full-img { margin-top: 10px; }
  .empty-box { padding: 48px 20px; text-align: center; font-size: 13px; color: #94a3b8; }
</style>
</head>
<body>
  <div class="wrap">
    <header class="header">
      <div>
        <div class="ip">${escapeHtml(task.targetIp)}</div>
        <div class="sub">
          检测时间：${escapeHtml(createdStr)} · 模式：${task.mode === 'local' ? '本机出口模式' : '指定 IP 模式'} · 链路：${escapeHtml(task.proxyLabel)} · 成功：${doneCount}/${task.totalSites}
        </div>
      </div>
      <div class="sub">由 IP Detect 生成 · 离线单文件报告</div>
    </header>
    <main class="grid">
      ${cardsHtml.join('\n')}
    </main>
  </div>
</body>
</html>`;
}
