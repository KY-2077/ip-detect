import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const electronDir = path.resolve(__dirname, '..');
const projectRoot = path.resolve(electronDir, '..');

async function main() {
  const appWebDir = path.join(electronDir, 'app-web');
  const appServerDir = path.join(electronDir, 'app-server');

  // 1. 复制已编译的前端静态文件 web/dist -> electron/app-web
  await fs.rm(appWebDir, { recursive: true, force: true });
  await fs.cp(path.join(projectRoot, 'web', 'dist'), appWebDir, { recursive: true });

  // 2. 使用 esbuild 将后端及 fastify / proxy-chain 等全部压缩打包成单个 ESM 文件
  await fs.rm(appServerDir, { recursive: true, force: true });
  await fs.mkdir(appServerDir, { recursive: true });

  await build({
    entryPoints: [path.join(projectRoot, 'server', 'src', 'index.ts')],
    outfile: path.join(appServerDir, 'server.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    minify: true,
    sourcemap: false,
    // playwright 含平台动态加载脚本，保留走外部 node_modules；其余全打入单文件
    external: ['playwright', 'playwright-core'],
    banner: {
      js: `import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);`,
    },
  });

  console.log('[Bundle] 已完成前端静态资源复制与后端单文件压缩打包。');
}

main().catch((err) => {
  console.error('[Bundle] 打包准备失败:', err);
  process.exit(1);
});
