import fs from 'node:fs';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { appConfig, capturesDir } from './config.js';
import { forceCloseAllBrowserSessions } from './core/browserManager.js';
import { registerApiRoutes } from './routes/api.js';
import { ensureDataDirs, loadHistory, pruneOldCaptures } from './storage/historyStore.js';

let serverInstance: FastifyInstance | null = null;

export async function startServer(customPort?: number): Promise<{ port: number; url: string }> {
  await ensureDataDirs();
  const kept = await loadHistory();
  await pruneOldCaptures(new Set(kept.map((item) => item.id)));

  const app = Fastify({ logger: false });
  serverInstance = app;

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      try {
        const { hostname } = new URL(origin);
        if (hostname === '127.0.0.1' || hostname === 'localhost') {
          cb(null, true);
          return;
        }
      } catch {
        // 非法 Origin 直接拒绝
      }
      cb(new Error('Not allowed by local CORS policy'), false);
    },
  });

  await app.register(fastifyStatic, {
    root: capturesDir,
    prefix: '/captures/',
    decorateReply: false,
  });

  await registerApiRoutes(app, stopServer);

  if (fs.existsSync(appConfig.webDistDir)) {
    await app.register(fastifyStatic, {
      root: appConfig.webDistDir,
      prefix: '/',
      decorateReply: false,
    });
  }

  const listenPort = customPort !== undefined ? customPort : appConfig.port;
  await app.listen({ host: appConfig.host, port: listenPort });

  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : listenPort;
  const url = `http://${appConfig.host}:${actualPort}`;
  console.log(`[IP Detect Server] 服务已启动: ${url}`);
  return { port: actualPort, url };
}

export async function stopServer(): Promise<void> {
  await forceCloseAllBrowserSessions();
  if (serverInstance) {
    await serverInstance.close().catch(() => {});
    serverInstance = null;
  }
}

// 作为独立脚本直接运行时自动启动（例如 npm start 或 Electron 子进程）
const isDirectEntry = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() || '');
if (isDirectEntry || process.env.AUTO_START === '1') {
  startServer().catch((err) => {
    console.error('[IP Detect Server] 启动失败:', err);
    process.exit(1);
  });
}

process.on('SIGINT', () => {
  void stopServer().finally(() => process.exit(0));
});
process.on('SIGTERM', () => {
  void stopServer().finally(() => process.exit(0));
});
