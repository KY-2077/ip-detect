import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** 项目根目录（兼容 tsx 源码运行与编译后 dist 运行） */
const projectRoot = path.resolve(__dirname, '..', '..');

/** 服务配置（全部支持环境变量覆盖，方便后期 Electron 桌面端托管） */
export const appConfig = {
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 3876),
  dataDir: process.env.DATA_DIR || path.resolve(projectRoot, 'data'),
  webDistDir: process.env.WEB_DIST_DIR || path.resolve(projectRoot, 'web', 'dist'),
  /** 默认并发检测数 */
  concurrency: Number(process.env.CONCURRENCY || 3),
  /** 单站超时时间（毫秒） */
  siteTimeoutMs: Number(process.env.SITE_TIMEOUT_MS || 28000),
};

export const capturesDir = path.join(appConfig.dataDir, 'captures');
export const browserProfileDir = path.join(appConfig.dataDir, 'browser-profile');
export const historyFilePath = path.join(appConfig.dataDir, 'history.json');
