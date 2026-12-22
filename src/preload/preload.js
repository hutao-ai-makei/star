const { contextBridge, ipcRenderer } = require('electron');

// 主进程通过 additionalArguments 注入的运行时标志
const isSoftwareRendering = process.argv.includes('--star-software-rendering');

contextBridge.exposeInMainWorld('electronAPI', {
  // 运行时信息
  isSoftwareRendering,

  // 游戏库操作
  getGames: () => ipcRenderer.invoke('get-games'),
  addGame: (exePath) => ipcRenderer.invoke('add-game', exePath),
  updateGame: (id, updates) => ipcRenderer.invoke('update-game', id, updates),
  removeGame: (id) => ipcRenderer.invoke('remove-game', id),
  reorderGames: (orderedIds) => ipcRenderer.invoke('reorder-games', orderedIds),

  // 游戏启动 / 停止
  launchGame: (id) => ipcRenderer.invoke('launch-game', id),
  stopGame: (id) => ipcRenderer.invoke('stop-game', id),

  // 文件对话框
  selectExeFile: () => ipcRenderer.invoke('select-exe-file'),
  selectCoverFile: () => ipcRenderer.invoke('select-cover-file'),
  selectBackgroundFile: () => ipcRenderer.invoke('select-background-file'),
  selectVideoFile: () => ipcRenderer.invoke('select-video-file'),
  selectMediaDir: () => ipcRenderer.invoke('select-media-dir'),
  scanMediaDir: (dirPath) => ipcRenderer.invoke('scan-media-dir', dirPath),
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  scanFolderExe: (folderPath) => ipcRenderer.invoke('scan-folder-exe', folderPath),

  // 图标提取
  extractExeIcon: (gameId, exePath) => ipcRenderer.invoke('extract-exe-icon', gameId, exePath),

  // 窗口控制
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  maximizeWindow: () => ipcRenderer.invoke('maximize-window'),
  closeWindow: () => ipcRenderer.invoke('close-window'),

  // 在资源管理器中打开路径
  openPath: (targetPath) => ipcRenderer.invoke('open-path', targetPath),

  // 渲染层日志上报（异常 / 关键信息统一落盘到主进程日志）
  reportLog: (level, module, message) => ipcRenderer.invoke('renderer-log', level, module, message),

  // 事件监听（均返回 unsubscribe 函数，避免重复注册导致监听器累积）
  onGameExited: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('game-exited', listener);
    return () => ipcRenderer.removeListener('game-exited', listener);
  },
  onGameRunning: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('game-running', listener);
    return () => ipcRenderer.removeListener('game-running', listener);
  }
});
