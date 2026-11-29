import fs from 'node:fs/promises';
import path from 'node:path';
import { appConfig, capturesDir, historyFilePath } from '../config.js';
import type { DetectTask } from '../types.js';

/** 仅保留最新 1 次检测结果与截图，旧数据自动轮转清理 */
const MAX_KEPT_TASKS = 1;

/** 确保数据目录存在 */
export async function ensureDataDirs(): Promise<void> {
  await fs.mkdir(appConfig.dataDir, { recursive: true });
  await fs.mkdir(capturesDir, { recursive: true });
}

/** 读取本地保留的最新任务列表（最多 MAX_KEPT_TASKS 条） */
export async function loadHistory(): Promise<DetectTask[]> {
  try {
    const raw = await fs.readFile(historyFilePath, 'utf-8');
    const parsed = JSON.parse(raw) as DetectTask[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_KEPT_TASKS) : [];
  } catch {
    return [];
  }
}

/**
 * 清理硬盘上除保留任务 ID 外的所有旧截图目录，防止长期使用堆积磁盘空间。
 */
export async function pruneOldCaptures(keepIds: Set<string>): Promise<void> {
  try {
    const entries = await fs.readdir(capturesDir, { withFileTypes: true });
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && !keepIds.has(entry.name))
        .map((entry) =>
          fs.rm(path.join(capturesDir, entry.name), { recursive: true, force: true }).catch(() => {}),
        ),
    );
  } catch {
    // 目录不存在时忽略
  }
}

/** 保存最新任务，并自动轮转删除硬盘上的旧记录与旧截图目录 */
export async function saveTaskToHistory(task: DetectTask): Promise<void> {
  await ensureDataDirs();
  const list = await loadHistory();
  const next = [task, ...list.filter((item) => item.id !== task.id)].slice(0, MAX_KEPT_TASKS);
  await fs.writeFile(historyFilePath, JSON.stringify(next, null, 2), 'utf-8');
  await pruneOldCaptures(new Set(next.map((item) => item.id)));
}

/** 删除指定任务及对应截图目录 */
export async function deleteTaskFromHistory(taskId: string): Promise<void> {
  const list = await loadHistory();
  const next = list.filter((item) => item.id !== taskId);
  await fs.writeFile(historyFilePath, JSON.stringify(next, null, 2), 'utf-8');
  await pruneOldCaptures(new Set(next.map((item) => item.id)));
}

/** 一键清空全部本地缓存记录与截图文件 */
export async function clearAllHistory(): Promise<void> {
  await ensureDataDirs();
  await fs.writeFile(historyFilePath, '[]', 'utf-8');
  await pruneOldCaptures(new Set());
}
