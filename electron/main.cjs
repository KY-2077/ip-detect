const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let stopServerFn = null;
let isQuitting = false;

// 禁止同时打开多个主窗口实例
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function resolveDataDir() {
  // 1. 绿色便携版：直接保存在 exe 同级目录 data/
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'data');
  }
  // 2. 标准安装版：若安装目录可写（如 E:\Software\IP Detect），直接保存在安装目录 data/ 下；
  //    仅当装在 C:\Program Files 等系统受保护目录无写权限时，自动安全回退到 AppData
  if (app.isPackaged) {
    const installDataDir = path.join(path.dirname(process.execPath), 'data');
    try {
      fs.mkdirSync(installDataDir, { recursive: true });
      const probeFile = path.join(installDataDir, '.write-probe');
      fs.writeFileSync(probeFile, '1');
      fs.rmSync(probeFile, { force: true });
      return installDataDir;
    } catch {
      // 无写权限时回退到系统用户目录
    }
  }
  return path.join(app.getPath('userData'), 'data');
}

async function startEmbeddedBackend() {
  const userDataDir = resolveDataDir();
  const webDistDir = path.join(__dirname, 'app-web');

  process.env.DATA_DIR = userDataDir;
  process.env.WEB_DIST_DIR = webDistDir;
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '0';
  process.env.IP_DETECT_APP_VERSION = app.getVersion();
  process.env.IP_DETECT_DESKTOP_MODE = process.env.PORTABLE_EXECUTABLE_DIR
    ? 'portable'
    : app.isPackaged
      ? 'setup'
      : 'dev';
  process.env.IP_DETECT_EXEC_PATH = process.execPath;

  globalThis.__ipDetectQuitForUpdate = () => {
    isQuitting = true;
    app.exit(0);
  };

  const serverEntryUrl = pathToFileURL(path.join(__dirname, 'app-server', 'server.mjs')).href;
  const serverModule = await import(serverEntryUrl);
  stopServerFn = serverModule.stopServer;
  const { url } = await serverModule.startServer(0);
  return url;
}

function createMainWindow(appUrl) {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'IP Detect — 多源 IP 纯净度检测',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    backgroundColor: '#F8FAFC',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // 所有 target="_blank" 外部链接用系统默认浏览器打开，不弹窗内嵌
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(appUrl);
}

app.whenReady().then(async () => {
  try {
    const url = await startEmbeddedBackend();
    createMainWindow(url);
  } catch (err) {
    dialog.showErrorBox(
      'IP Detect 启动失败',
      err instanceof Error ? err.message : String(err),
    );
    app.exit(1);
  }
});

// 叉掉窗口即彻底退出，绝不缩进托盘占用后台资源
app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', (event) => {
  if (isQuitting) return;
  event.preventDefault();
  isQuitting = true;

  const cleanup = async () => {
    try {
      if (stopServerFn) {
        await Promise.race([
          stopServerFn(),
          new Promise((resolve) => setTimeout(resolve, 3500)),
        ]);
      }
    } finally {
      app.exit(0);
    }
  };

  void cleanup();
});
