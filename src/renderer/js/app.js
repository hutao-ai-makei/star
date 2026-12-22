// === State ===
let games = [];
let selectedGameId = null;

// 软件渲染下尽早降级毛玻璃（backdrop-filter 在 CPU 渲染下开销极大），
// 避免打开设置面板时卡顿。置于最前，确保 CSS 从一开始就应用降级样式。
if (window.electronAPI && window.electronAPI.isSoftwareRendering) {
  document.documentElement.classList.add('no-gpu');
  try {
    window.electronAPI.reportLog('warn', 'renderer', '已应用软件渲染降级（no-gpu），毛玻璃已关闭').catch(() => {});
  } catch (_) { /* ignore */ }
}

// 正在运行的游戏 id 集合（由主进程事件维护，切换游戏时按选中项渲染按钮）
const runningIds = new Set();
let launching = false;
let stopping = false;

// 渲染层兜底日志：异常上报到主进程统一落盘，同时保留控制台输出便于调试
window.addEventListener('error', (event) => {
  const err = event.error || event.message;
  console.error('[renderer] error:', err);
  try {
    window.electronAPI.reportLog('error', 'renderer', '未捕获异常', err).catch(() => {});
  } catch (_) { /* ignore */ }
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  console.error('[renderer] unhandledRejection:', reason);
  try {
    window.electronAPI.reportLog('error', 'renderer', '未处理的 Promise 拒绝', reason).catch(() => {});
  } catch (_) { /* ignore */ }
});

// === DOM refs ===
const gameListEl = document.getElementById('game-list');
const launchBtn = document.getElementById('launch-btn');
const launchIcon = document.getElementById('launch-icon');
const launchText = document.getElementById('launch-text');
const addGameBtn = document.getElementById('add-game-btn');
const emptyStateEl = document.getElementById('empty-state');
const statusTextEl = document.getElementById('status-text');

// === Init ===
async function init() {
  // 先绑定窗口控制，保证加载失败时窗口仍可关闭
  bindWindowControls();
  bindKeyboard();
  bindLaunchButton();
  bindAddButton();
  bindActionButtons();
  bindGameEvents();

  let loadFailed = false;
  try {
    await loadGames();
  } catch (err) {
    loadFailed = true;
    console.error('加载游戏库失败：', err);
    alert('加载游戏库失败：' + err.message);
  }

  syncLaunchBtn();
  if (loadFailed) statusTextEl.textContent = '加载失败';
}

async function loadGames() {
  games = await window.electronAPI.getGames();

  if (selectedGameId && !games.some(game => game.id === selectedGameId)) {
    selectedGameId = null;
  }
  if (!selectedGameId) {
    selectedGameId = games.length > 0 ? games[0].id : null;
  }

  renderAll();
}

async function refreshFromStore() {
  try {
    await loadGames();
  } catch (err) {
    console.error('刷新游戏库失败：', err);
  }
}

function renderAll() {
  if (games.length === 0) {
    gameListEl.innerHTML = '';
    launchBtn.style.display = 'none';
    emptyStateEl.style.display = '';
    statusTextEl.textContent = '未安装';
    // 统一走 renderDetail(null)，同时清理背景视频、媒体轮播与文字
    renderDetail(null).catch(err => console.error('重置详情失败：', err));
    return;
  }

  emptyStateEl.style.display = 'none';
  launchBtn.style.display = '';

  if (!selectedGameId || !games.find(game => game.id === selectedGameId)) {
    selectedGameId = games[0].id;
  }

  const selectedGame = games.find(game => game.id === selectedGameId);
  renderLibrary(gameListEl, games, selectedGameId, onGameSelect);
  renderDetail(selectedGame).catch(err => console.error('渲染详情失败：', err));
  syncLaunchBtn();
}

function onGameSelect(id) {
  selectedGameId = id;

  const selectedGame = games.find(game => game.id === id);
  renderLibrary(gameListEl, games, selectedGameId, onGameSelect);
  renderDetail(selectedGame).catch(err => console.error('渲染详情失败：', err));
  syncLaunchBtn();
}

/**
 * 根据选中游戏的运行状态同步启动按钮。
 */
function syncLaunchBtn() {
  const selectedGame = games.find(game => game.id === selectedGameId);
  const isRunning = !!selectedGame && runningIds.has(selectedGame.id);

  if (launching) {
    launchText.textContent = '启动中…';
  } else if (stopping) {
    launchText.textContent = '停止中…';
  } else {
    launchText.textContent = isRunning ? '停止' : '启动游戏';
  }

  launchIcon.textContent = isRunning ? '■' : '▶';
  launchBtn.classList.toggle('running', isRunning);
  launchBtn.disabled = !selectedGame || launching || stopping;
  statusTextEl.textContent = !selectedGame ? '未安装' : (isRunning ? '运行中' : '已安装');
}

function bindWindowControls() {
  document.getElementById('btn-minimize').onclick = () => window.electronAPI.minimizeWindow();
  document.getElementById('btn-maximize').onclick = () => window.electronAPI.maximizeWindow();
  document.getElementById('btn-close').onclick = () => window.electronAPI.closeWindow();
}

function bindKeyboard() {
  document.addEventListener('keydown', (e) => {
    if (!games.length) return;
    if (isSettingsPanelOpen() || isTypingTarget(document.activeElement)) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

    e.preventDefault();
    const idx = games.findIndex(game => game.id === selectedGameId);
    const next = e.key === 'ArrowDown'
      ? (idx + 1) % games.length
      : (idx - 1 + games.length) % games.length;
    onGameSelect(games[next].id);
  });
}

function bindLaunchButton() {
  launchBtn.addEventListener('click', async () => {
    if (!selectedGameId || launching || stopping) return;

    if (runningIds.has(selectedGameId)) {
      await stopSelectedGame(selectedGameId);
      return;
    }

    await doLaunch(selectedGameId);
  });
}

/**
 * 详情 / 打开目录 按钮
 */
function bindActionButtons() {
  const detailBtn = document.getElementById('detail-btn');
  const folderBtn = document.getElementById('folder-btn');

  if (detailBtn) {
    detailBtn.addEventListener('click', () => {
      openSettingsPanel(games, refreshFromStore);
    });
  }

  if (folderBtn) {
    folderBtn.addEventListener('click', async () => {
      const game = games.find(item => item.id === selectedGameId);
      if (!game || !game.exePath) return;

      const dir = game.installDir || game.exePath.split(/[\\/]/).slice(0, -1).join('\\');
      try {
        const result = await window.electronAPI.openPath(dir);
        if (!result || result.error) {
          alert('打开目录失败：' + ((result && result.error) || '未知错误'));
        }
      } catch (err) {
        alert('打开目录失败：' + err.message);
      }
    });
  }
}

/**
 * 启动游戏
 */
async function doLaunch(gameId) {
  launching = true;
  syncLaunchBtn();

  try {
    const result = await window.electronAPI.launchGame(gameId);
    if (result && result.success) {
      if (result.tracked === false) {
        // 已启动但无法跟踪运行状态（引导型启动器，如 HMCL 拉起的 Java 进程）。
        // 不加入 runningIds，否则按钮会永久停在"停止"且无法自动恢复。
        console.warn('游戏已启动，但无法自动跟踪运行状态');
      } else {
        runningIds.add(gameId);
      }
    } else {
      alert('启动失败：' + ((result && result.error) || '未知错误'));
    }
  } catch (err) {
    alert('启动失败：' + err.message);
  } finally {
    launching = false;
    syncLaunchBtn();
  }
}

/**
 * 停止游戏（成功后由 game-exited 事件复位按钮）
 */
async function stopSelectedGame(gameId) {
  stopping = true;
  syncLaunchBtn();

  try {
    const result = await window.electronAPI.stopGame(gameId);
    if (!result || !result.success) {
      stopping = false;
      alert('停止失败：' + ((result && result.error) || '未知错误'));
    } else {
      // 兜底：万一 game-exited 事件丢失，10 秒后恢复按钮，允许重试
      setTimeout(() => {
        if (runningIds.has(gameId)) {
          stopping = false;
          syncLaunchBtn();
        }
      }, 10000);
    }
  } catch (err) {
    stopping = false;
    alert('停止失败：' + err.message);
  } finally {
    if (!runningIds.has(gameId)) stopping = false;
    syncLaunchBtn();
  }
}

function bindAddButton() {
  addGameBtn.addEventListener('click', openAddGameDialog);

  const settingsBtn = document.getElementById('settings-btn');
  settingsBtn.addEventListener('click', () => {
    openSettingsPanel(games, refreshFromStore);
  });
}

function bindGameEvents() {
  window.electronAPI.onGameRunning(({ id }) => {
    runningIds.add(id);
    if (id === selectedGameId) stopping = false;
    syncLaunchBtn();
  });

  window.electronAPI.onGameExited(async ({ id }) => {
    runningIds.delete(id);
    if (id === selectedGameId) stopping = false;
    syncLaunchBtn();

    try {
      await loadGames();
    } catch (err) {
      console.error('游戏退出后刷新失败：', err);
    }
  });
}

// === Start ===
document.addEventListener('DOMContentLoaded', init);
