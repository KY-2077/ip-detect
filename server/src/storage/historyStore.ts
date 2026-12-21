import fs from 'node:fs/promises';
import path from 'node:path';
import { appConfig, capturesDir, historyFilePath } from '../config.js';
import type { DetectTask } from '../types.js';

/** 保留最近 5 次检测结果与截图，既支持切换节点前后对比，又自动轮转清理防止堆积磁盘 */
const MAX_KEPT_TASKS = 5;

/** 串行写入队列，防止多并发采集 Worker 同时写 history.json 引发竞争或文件损坏 */
let writeChain: Promise<void> = Promise.resolve();

function enqueueHistoryWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeChain.then(fn, fn);
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function atomicWriteHistory(data: DetectTask[]): Promise<void> {
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${historyFilePath}.tmp`;
  await fs.writeFile(tmpPath, payload, 'utf-8');
  try {
    await fs.rename(tmpPath, historyFilePath);
  } catch {
    await fs.copyFile(tmpPath, historyFilePath);
    await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
}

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
  return enqueueHistoryWrite(async () => {
    await ensureDataDirs();
    const list = await loadHistory();
    const snapshot: DetectTask = JSON.parse(JSON.stringify(task));
    const next = [snapshot, ...list.filter((item) => item.id !== snapshot.id)].slice(
      0,
      MAX_KEPT_TASKS,
    );
    await atomicWriteHistory(next);
    await pruneOldCaptures(new Set(next.map((item) => item.id)));
  });
}

/** 删除指定任务及对应截图目录 */
export async function deleteTaskFromHistory(taskId: string): Promise<void> {
  return enqueueHistoryWrite(async () => {
    const list = await loadHistory();
    const next = list.filter((item) => item.id !== taskId);
    await atomicWriteHistory(next);
    await pruneOldCaptures(new Set(next.map((item) => item.id)));
  });
}

/** 一键清空全部本地缓存记录与截图文件 */
export async function clearAllHistory(): Promise<void> {
  return enqueueHistoryWrite(async () => {
    await ensureDataDirs();
    await atomicWriteHistory([]);
    await pruneOldCaptures(new Set());
  });
}
