const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const gameLauncher = require('./game-launcher');
const logger = require('./logger');

const MIN_WIDTH = 640;
const MIN_HEIGHT = 420;
const EXE_DIALOG_FILTERS = [{ name: '可执行文件', extensions: ['exe'] }];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 软件渲染标记：--disable-gpu 下 backdrop-filter 毛玻璃开销极大（打开设置面板会卡顿），
// 通过 additionalArguments 告知渲染层降级为纯色背景。
const isSoftwareRendering = process.argv.some((arg) => arg.startsWith('--disable-gpu'));

let mainWindow = null;

// 兜底日志：避免主进程异常完全静默（不改变默认的退出行为）
process.on('uncaughtException', (err) => {
  logger.error('app', 'uncaughtException（未捕获异常）', err);
});
process.on('unhandledRejection', (reason) => {
  logger.error('app', 'unhandledRejection（未处理的 Promise 拒绝）', reason);
});

// === 单实例锁：避免两个进程同时写 library.json ===
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  logger.info('app', '检测到已有实例在运行，本实例退出');
  app.quit();
} else {
  logger.info('app', `Star Launcher 启动，PID=${process.pid}`);
  if (isSoftwareRendering) {
    logger.warn('app', '检测到软件渲染（--disable-gpu），渲染层将降级毛玻璃效果以提升流畅度');
  }

  app.on('second-instance', () => {
    logger.info('app', '收到第二实例启动请求，聚焦已有窗口');
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady()
    .then(() => {
      logger.info('app', '应用就绪，开始创建窗口');
      logger.pruneOldLogs();
      return createWindow();
    })
    .catch((err) => {
      logger.error('app', '启动失败', err);
      dialog.showErrorBox('Star Launcher 启动失败', String((err && err.message) || err));
      app.quit();
    });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

// === 窗口状态 ===

function toNumberOrNull(value) {
  if (value == null) return null;
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num) : null;
}

/**
 * 计算初始窗口位置：限制最小尺寸，并在多显示器变化后把窗口拉回可见区域。
 */
function getInitialBounds(settings) {
  const maxWidth = 10000;
  const width = Math.min(Math.max(toNumberOrNull(settings.windowWidth) || 900, MIN_WIDTH), maxWidth);
  const height = Math.min(Math.max(toNumberOrNull(settings.windowHeight) || 600, MIN_HEIGHT), maxWidth);

  const x = toNumberOrNull(settings.windowX);
  const y = toNumberOrNull(settings.windowY);
  const displays = screen.getAllDisplays().map(display => display.workArea);

  const isVisible = x !== null && y !== null && displays.some(area => (
    x + width > area.x + 40
    && x < area.x + area.width - 40
    && y + height > area.y + 40
    && y < area.y + area.height - 40
  ));

  if (isVisible) return { width, height, x, y };

  const primary = screen.getPrimaryDisplay().workArea;
  const clampedWidth = Math.min(width, primary.width);
  const clampedHeight = Math.min(height, primary.height);
  return {
    width: clampedWidth,
    height: clampedHeight,
    x: primary.x + Math.round((primary.width - clampedWidth) / 2),
    y: primary.y + Math.round((primary.height - clampedHeight) / 2),
  };
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  try {
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized || mainWindow.isFullScreen()
      ? mainWindow.getNormalBounds()
      : mainWindow.getBounds();

    store.updateSettings({
      windowWidth: bounds.width,
      windowHeight: bounds.height,
      windowX: bounds.x,
      windowY: bounds.y,
      isMaximized,
    });
  } catch (err) {
    logger.error('window', '保存窗口状态失败', err);
  }
}

function createWindow() {
  let settings = {};
  try {
    settings = store.getSettings();
  } catch (err) {
    logger.error('window', '读取设置失败，使用默认值', err);
  }

  logger.info('window', '创建主窗口', {
    width: settings.windowWidth,
    height: settings.windowHeight,
  });

  mainWindow = new BrowserWindow({
    ...getInitialBounds(settings),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    icon: path.join(__dirname, '..', '..', 'resources', 'icon.png'),
    frame: false,
    show: false,
    backgroundColor: '#E8E0F0',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: isSoftwareRendering ? ['--star-software-rendering'] : [],
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    if (settings.isMaximized) mainWindow.maximize();
    mainWindow.show();
    logger.info('window', '窗口就绪并显示');
  });

  // 不允许新窗口/页面跳转（应用不使用任何远程内容）
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  // 加载失败时也显示窗口，避免出现"进程在跑但看不到窗口"
  mainWindow.webContents.on('did-fail-load', (_event, code, desc) => {
    logger.error('window', `界面加载失败（code=${code}）`, desc);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
    .catch((err) => logger.error('window', '加载界面失败', err));

  mainWindow.on('close', () => {
    logger.info('window', '窗口关闭，保存窗口状态');
    saveWindowState();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    logger.info('window', '窗口已销毁');
  });
}

// === 对话框辅助 ===

function showOpenDialog(options) {
  return mainWindow
    ? dialog.showOpenDialog(mainWindow, options)
    : dialog.showOpenDialog(options);
}

async function pickPath(options) {
  const result = await showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
}

// === IPC: 窗口控制 ===

ipcMain.handle('minimize-window', () => {
  if (mainWindow) mainWindow.minimize();
  return { ok: true };
});

ipcMain.handle('maximize-window', () => {
  if (!mainWindow) return { ok: false };
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
  return { ok: true };
});

ipcMain.handle('close-window', () => {
  if (mainWindow) mainWindow.close();
  return { ok: true };
});

// === IPC: 游戏库 ===

ipcMain.handle('get-games', () => store.getAllGames());

ipcMain.handle('add-game', (_event, exePath) => {
  if (typeof exePath !== 'string' || !path.isAbsolute(exePath)) {
    return { error: '路径无效' };
  }
  if (path.extname(exePath).toLowerCase() !== '.exe') {
    return { error: '请选择 .exe 可执行文件' };
  }
  if (!fs.existsSync(exePath)) {
    return { error: '文件不存在：' + exePath };
  }

  const duplicate = store.getAllGames().find(
    game => typeof game.exePath === 'string' && game.exePath.toLowerCase() === exePath.toLowerCase()
  );
  if (duplicate) {
    logger.warn('ipc', '重复添加游戏，已拒绝', { name: duplicate.name, exePath });
    return { error: '该游戏已添加', game: duplicate };
  }

  const name = path.basename(exePath, path.extname(exePath));
  const added = store.addGame({ name, exePath, coverPath: '' });
  logger.info('ipc', '添加游戏', { id: added.id, name: added.name, exePath });
  return added;
});

ipcMain.handle('update-game', (_event, id, updates) => {
  const updated = store.updateGame(id, updates);
  if (updated) logger.info('ipc', '更新游戏', { id, keys: Object.keys(updates || {}) });
  else logger.warn('ipc', '更新游戏失败（id 不存在）', id);
  return updated;
});

ipcMain.handle('remove-game', (_event, id) => {
  const removed = store.removeGame(id);
  if (!removed) {
    logger.warn('ipc', '删除游戏失败（id 不存在）', id);
    return { ok: false };
  }
  logger.info('ipc', '删除游戏', { id, name: removed.name });

  // 同步清理提取出来的图标（限制在 userData/icons 内）
  try {
    const iconDir = path.resolve(app.getPath('userData'), 'icons');
    const iconPath = path.resolve(iconDir, `${id}.png`);
    if (iconPath.startsWith(iconDir + path.sep)) {
      fs.rmSync(iconPath, { force: true });
    }
  } catch (err) {
    logger.warn('icons', '清理图标失败', err);
  }

  return { ok: true };
});

ipcMain.handle('reorder-games', (_event, orderedIds) => {
  store.reorderGames(orderedIds);
  logger.info('ipc', '重新排序游戏', { count: Array.isArray(orderedIds) ? orderedIds.length : 0 });
  return { ok: true };
});

// === IPC: 文件选择 ===

ipcMain.handle('select-exe-file', () => pickPath({
  title: '选择游戏可执行文件',
  filters: EXE_DIALOG_FILTERS,
  properties: ['openFile'],
}));

ipcMain.handle('select-cover-file', () => pickPath({
  title: '选择游戏图标',
  filters: [{ name: '图片文件', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] }],
  properties: ['openFile'],
}));

ipcMain.handle('select-background-file', () => pickPath({
  title: '选择游戏背景图片',
  filters: [{ name: '图片文件', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] }],
  properties: ['openFile'],
}));

ipcMain.handle('select-video-file', () => pickPath({
  title: '选择游戏背景视频',
  filters: [{ name: '视频文件', extensions: ['mp4', 'webm', 'mkv', 'avi', 'mov'] }],
  properties: ['openFile'],
}));

ipcMain.handle('select-folder', () => pickPath({
  title: '选择游戏文件夹',
  properties: ['openDirectory'],
}));

ipcMain.handle('select-media-dir', () => pickPath({
  title: '选择背景媒体文件夹（图片和视频）',
  properties: ['openDirectory'],
}));

// === IPC: 路径 / 扫描 ===

ipcMain.handle('open-path', async (_event, targetPath) => {
  if (typeof targetPath !== 'string' || !targetPath || !path.isAbsolute(targetPath)) {
    return { error: '路径无效' };
  }

  // shell.openPath 通过 resolve 返回错误字符串（不抛异常）
  const openError = await shell.openPath(targetPath);
  return openError ? { error: openError } : { ok: true };
});

ipcMain.handle('scan-media-dir', async (_event, dirPath) => {
  if (typeof dirPath !== 'string' || !dirPath) return { error: '路径无效' };

  const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.bmp', '.webp', '.gif']);
  const VID_EXTS = new Set(['.mp4', '.webm', '.mkv', '.avi', '.mov']);

  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    const files = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (IMG_EXTS.has(ext)) {
        files.push({ path: path.join(dirPath, entry.name), type: 'image' });
      } else if (VID_EXTS.has(ext)) {
        files.push({ path: path.join(dirPath, entry.name), type: 'video' });
      }
    }

    files.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'));
    return { files };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('scan-folder-exe', async (_event, folderPath) => {
  if (typeof folderPath !== 'string' || !path.isAbsolute(folderPath)) {
    return { error: '路径无效' };
  }

  const exes = [];

  try {
    const entries = await fs.promises.readdir(folderPath, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
        exes.push(path.join(folderPath, entry.name));
      }
    }

    // 分批扫描一层子目录，避免超大目录同时打开过多句柄
    const subDirs = entries.filter(entry => entry.isDirectory());
    for (let i = 0; i < subDirs.length; i += 8) {
      await Promise.all(subDirs.slice(i, i + 8).map(async (entry) => {
        const subDir = path.join(folderPath, entry.name);
        try {
          const subEntries = await fs.promises.readdir(subDir, { withFileTypes: true });
          for (const subEntry of subEntries) {
            if (subEntry.isFile() && subEntry.name.toLowerCase().endsWith('.exe')) {
              exes.push(path.join(subDir, subEntry.name));
            }
          }
        } catch (_) {
          // 跳过无法读取的子目录
        }
      }));
    }

    exes.sort((a, b) => a.localeCompare(b, 'zh-CN'));
    return { exes };
  } catch (err) {
    return { error: err.message };
  }
});

// === IPC: 图标 ===

ipcMain.handle('extract-exe-icon', async (_event, gameId, exePath) => {
  try {
    if (typeof gameId !== 'string' || !UUID_RE.test(gameId)) return null;
    if (typeof exePath !== 'string' || !fs.existsSync(exePath)) return null;

    const iconDir = path.join(app.getPath('userData'), 'icons');
    await fs.promises.mkdir(iconDir, { recursive: true });

    const image = await app.getFileIcon(exePath, { size: 'large' });
    if (!image || image.isEmpty()) return null;

    const pngPath = path.join(iconDir, `${gameId}.png`);
    await fs.promises.writeFile(pngPath, image.toPNG());
    return pngPath;
  } catch (err) {
    logger.error('icons', '提取图标失败', exePath, err);
    return null;
  }
});

// === IPC: 启动 / 停止 ===

ipcMain.handle('launch-game', (_event, id) => gameLauncher.launch(id, mainWindow));
ipcMain.handle('stop-game', (_event, id) => gameLauncher.stop(id));

// === IPC: 渲染层日志上报 ===

ipcMain.handle('renderer-log', (_event, level, module, message) => {
  const safeLevel = ['debug', 'info', 'warn', 'error'].includes(level) ? level : 'info';
  const safeModule = typeof module === 'string' && module ? module.slice(0, 64) : 'renderer';
  logger[safeLevel](safeModule, message);
  return { ok: true };
});

// === 生命周期 ===

app.on('before-quit', () => {
  // 退出前结算仍在运行的游戏时长（之后无法继续跟踪）
  logger.info('app', '应用即将退出，结算运行中的游戏');
  gameLauncher.finalizeAll();
});

app.on('window-all-closed', () => {
  logger.info('app', '所有窗口已关闭，退出应用');
  app.quit();
});
