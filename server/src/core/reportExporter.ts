import fs from 'node:fs/promises';
import path from 'node:path';
import { capturesDir } from '../config.js';
import type { DetectTask, SiteResult } from '../types.js';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 兼容读取新版高压缩 .jpg 与旧版历史 .png 截图 */
async function resolveCaptureDataUrl(
  taskDir: string,
  siteId: string,
  kind: 'card' | 'full',
): Promise<string | null> {
  const candidates: Array<{ ext: string; mime: string }> = [
    { ext: 'jpg', mime: 'image/jpeg' },
    { ext: 'png', mime: 'image/png' },
  ];
  for (const { ext, mime } of candidates) {
    try {
      const buf = await fs.readFile(path.join(taskDir, `${siteId}_${kind}.${ext}`));
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      // 继续尝试候选扩展名
    }
  }
  return null;
}

function renderStatusLabel(status: SiteResult['status'], stageText?: string): string {
  if (status === 'done') return '成功';
  if (status === 'challenge') return '需验证';
  if (status === 'error') return '失败';
  if (status === 'skipped') return stageText || '已跳过';
  return stageText || '采集中';
}

/**
 * 将检测任务与本地截图打包为单文件离线 HTML 报告（与主界面一致的清爽浅色风格，内含汇总表与截图视图切换）。
 */
export async function buildOfflineHtmlReport(task: DetectTask): Promise<string> {
  const taskDir = path.join(capturesDir, task.id);

  const enriched = await Promise.all(
    task.results.map(async (r) => {
      if (r.status !== 'done') {
        return { r, cardDataUrl: null, fullDataUrl: null };
      }
      const [cardDataUrl, fullDataUrl] = await Promise.all([
        resolveCaptureDataUrl(taskDir, r.siteId, 'card'),
        resolveCaptureDataUrl(taskDir, r.siteId, 'full'),
      ]);
      return {
        r,
        cardDataUrl,
        // 若两张图完全相同则不重复内嵌第二份 Base64，大幅缩减离线文件体积
        fullDataUrl: fullDataUrl && fullDataUrl !== cardDataUrl ? fullDataUrl : null,
      };
    }),
  );

  const summaryRowsHtml = enriched
    .map(({ r }) => {
      const scoreTone =
        r.summary?.riskLevel === 'high'
          ? 'tag-rose'
          : r.summary?.riskLevel === 'medium'
            ? 'tag-amber'
            : r.summary?.riskLevel === 'low'
              ? 'tag-emerald'
              : 'tag-blue';

      const chips = [
        r.summary?.scoreText
          ? `<span class="tag ${scoreTone}">${escapeHtml(r.summary.scoreText)}</span>`
          : '',
        r.summary?.isp ? `<span class="tag tag-blue mono">${escapeHtml(r.summary.isp)}</span>` : '',
        ...(r.summary?.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`),
      ]
        .filter(Boolean)
        .join('');

      const summaryCell =
        r.status === 'done'
          ? chips || '<span class="muted">已生成高清截图</span>'
          : `<span class="muted">${escapeHtml(r.errorMessage || r.stageText || '未完成')}</span>`;

      return `
        <tr>
          <td>
            <div class="site-name">${escapeHtml(r.siteName)}</div>
            <div class="site-domain">${escapeHtml(r.domain)}</div>
          </td>
          <td><span class="badge badge-${escapeHtml(r.status)}">${escapeHtml(renderStatusLabel(r.status, r.stageText))}</span></td>
          <td class="mono muted">${r.durationMs ? `${(r.durationMs / 1000).toFixed(1)}s` : '—'}</td>
          <td><div class="chips">${summaryCell}</div></td>
          <td style="text-align:right">
            <a class="jump-btn" href="#card-${escapeHtml(r.siteId)}">定位 ↓</a>
          </td>
        </tr>
      `;
    })
    .join('');

  const cardsHtml = enriched
    .map(({ r, cardDataUrl, fullDataUrl }) => {
      const scoreTone =
        r.summary?.riskLevel === 'high'
          ? 'tag-rose'
          : r.summary?.riskLevel === 'medium'
            ? 'tag-amber'
            : r.summary?.riskLevel === 'low'
              ? 'tag-emerald'
              : 'tag-blue';

      const tagsHtml = [
        r.summary?.scoreText
          ? `<span class="tag ${scoreTone}">${escapeHtml(r.summary.scoreText)}</span>`
          : '',
        r.summary?.isp ? `<span class="tag tag-blue mono">${escapeHtml(r.summary.isp)}</span>` : '',
        ...(r.summary?.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`),
      ]
        .filter(Boolean)
        .join('');

      const primaryImg = fullDataUrl || cardDataUrl;
      const bodyHtml = primaryImg
        ? `
          <div class="img-scroll">
            <img id="img-${escapeHtml(r.siteId)}" src="${primaryImg}" alt="${escapeHtml(r.siteName)} 检测截图" />
          </div>
          ${
            fullDataUrl && cardDataUrl
              ? `<div class="card-foot">
                   <button type="button" class="toggle-btn" onclick="var img=document.getElementById('img-${escapeHtml(r.siteId)}');var isFull=this.dataset.mode!=='card';img.src=isFull?'${cardDataUrl}':'${fullDataUrl}';this.dataset.mode=isFull?'card':'full';this.textContent=isFull?'切换为完整页面长图':'切换为核心区域图';">切换为核心区域图</button>
                 </div>`
              : ''
          }
        `
        : `<div class="empty-box">${escapeHtml(r.errorMessage || r.stageText || '无截图')}</div>`;

      return `
        <article class="card" id="card-${escapeHtml(r.siteId)}">
          <div class="card-head">
            <div>
              <strong class="card-title">${escapeHtml(r.siteName)}</strong>
              <a class="domain" href="${escapeHtml(r.targetUrl)}" target="_blank" rel="noreferrer">${escapeHtml(r.domain)} ↗</a>
            </div>
            <div class="meta">
              ${r.durationMs ? `<span class="dur mono">${(r.durationMs / 1000).toFixed(1)}s</span>` : ''}
              <span class="badge badge-${escapeHtml(r.status)}">${escapeHtml(renderStatusLabel(r.status, r.stageText))}</span>
            </div>
          </div>
          ${tagsHtml ? `<div class="tags-bar">${tagsHtml}</div>` : ''}
          ${bodyHtml}
        </article>
      `;
    })
    .join('\n');

  const doneCount = task.results.filter((r) => r.status === 'done').length;
  const challengeCount = task.results.filter((r) => r.status === 'challenge').length;
  const errorCount = task.results.filter((r) => r.status === 'error').length;
  const createdStr = new Date(task.createdAt).toLocaleString('zh-CN');
  const geoParts = [task.ipProfile?.country, task.ipProfile?.region, task.ipProfile?.city, task.ipProfile?.org]
    .filter(Boolean)
    .join(' · ');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>IP Detect 离线检测报告 — ${escapeHtml(task.targetIp)}</title>
<style>
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body { margin: 0; padding: 24px 16px 48px; background: #F8FAFC; color: #0F172A; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .wrap { max-width: 1400px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .muted { color: #64748B; }
  .panel { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; box-shadow: 0 1px 2px rgba(15,23,42,0.03); }
  .header { padding: 20px 24px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; }
  .ip-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .ip { font-size: 26px; font-weight: 700; color: #020617; }
  .pill { font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 6px; background: #F1F5F9; color: #475569; }
  .pill-blue { background: #EFF6FF; color: #1D4ED8; }
  .sub { margin-top: 6px; font-size: 12px; color: #64748B; }
  .kpis { display: flex; align-items: center; gap: 12px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; padding: 8px 14px; font-size: 12px; }
  .table-head { padding: 12px 20px; border-bottom: 1px solid #E2E8F0; font-size: 14px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }
  th { background: #F8FAFC; color: #64748B; font-weight: 600; padding: 10px 16px; border-bottom: 1px solid #E2E8F0; }
  td { padding: 10px 16px; border-bottom: 1px solid #F1F5F9; vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: #F8FAFC; }
  .site-name { font-weight: 600; color: #0F172A; }
  .site-domain { font-size: 11px; color: #94A3B8; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .tag { font-size: 11px; font-weight: 500; padding: 2px 8px; border-radius: 6px; background: #F1F5F9; color: #334155; }
  .tag-blue { background: #EFF6FF; color: #1D4ED8; }
  .tag-emerald { background: #ECFDF5; color: #047857; font-weight: 600; }
  .tag-amber { background: #FFFBEB; color: #B45309; font-weight: 600; }
  .tag-rose { background: #FFF1F2; color: #BE123C; font-weight: 600; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #F1F5F9; color: #475569; }
  .badge-done { background: #ECFDF5; color: #047857; }
  .badge-challenge { background: #FFFBEB; color: #B45309; }
  .badge-error { background: #FFF1F2; color: #BE123C; }
  .jump-btn { display: inline-block; text-decoration: none; font-size: 11px; font-weight: 500; color: #334155; border: 1px solid #E2E8F0; border-radius: 6px; padding: 3px 8px; background: #FFF; }
  .jump-btn:hover { background: #EFF6FF; color: #1D4ED8; border-color: #93C5FD; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(520px, 1fr)); gap: 20px; }
  .card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 1px 2px rgba(15,23,42,0.03); }
  .card-head { padding: 12px 16px; border-bottom: 1px solid #F1F5F9; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .card-title { font-size: 14px; color: #0F172A; }
  .domain { margin-left: 8px; font-size: 12px; color: #64748B; text-decoration: none; }
  .domain:hover { color: #2563EB; text-decoration: underline; }
  .meta { display: flex; align-items: center; gap: 8px; font-size: 12px; }
  .dur { color: #94A3B8; font-size: 11px; }
  .tags-bar { padding: 8px 16px; border-bottom: 1px solid #F1F5F9; background: #F8FAFC; display: flex; flex-wrap: wrap; gap: 6px; }
  .img-scroll { max-height: 520px; overflow-y: auto; background: #FFFFFF; }
  .img-scroll img { width: 100%; display: block; }
  .card-foot { padding: 8px 16px; border-top: 1px solid #F1F5F9; background: #F8FAFC; text-align: right; }
  .toggle-btn { cursor: pointer; font-size: 11px; font-weight: 500; padding: 4px 10px; border-radius: 6px; border: 1px solid #CBD5E1; background: #FFFFFF; color: #334155; }
  .toggle-btn:hover { border-color: #3B82F6; color: #1D4ED8; background: #EFF6FF; }
  .empty-box { padding: 56px 20px; text-align: center; font-size: 12px; color: #64748B; background: #F8FAFC; }
</style>
</head>
<body>
  <div class="wrap">
    <header class="panel header">
      <div>
        <div class="ip-row">
          <span class="ip mono">${escapeHtml(task.targetIp)}</span>
          <span class="pill">${task.mode === 'local' ? '本机出口模式' : '指定 IP 模式'}</span>
          <span class="pill pill-blue">${escapeHtml(task.proxyLabel)}</span>
        </div>
        <div class="sub">
          ${geoParts ? `${escapeHtml(geoParts)} · ` : ''}检测时间：${escapeHtml(createdStr)} · 由 IP Detect 生成（离线单文件报告）
        </div>
      </div>
      <div class="kpis">
        <span>完成 <strong class="mono">${task.completedSites}/${task.totalSites}</strong></span>
        <span style="color:#047857">● 成功 <strong class="mono">${doneCount}</strong></span>
        ${challengeCount > 0 ? `<span style="color:#B45309">● 需验证 <strong class="mono">${challengeCount}</strong></span>` : ''}
        ${errorCount > 0 ? `<span style="color:#BE123C">● 失败 <strong class="mono">${errorCount}</strong></span>` : ''}
      </div>
    </header>

    <section class="panel">
      <div class="table-head">
        <span>检测结果汇总表（共 ${task.results.length} 站）</span>
        <span class="muted" style="font-size:12px;font-weight:400">点击右侧「定位」直达下方实拍截图</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:180px">站点</th>
              <th style="width:100px">状态</th>
              <th style="width:80px">耗时</th>
              <th>核心摘要</th>
              <th style="width:90px;text-align:right">跳转</th>
            </tr>
          </thead>
          <tbody>
            ${summaryRowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    <main class="grid">
      ${cardsHtml}
    </main>
  </div>
</body>
</html>`;
}
