const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const fs = require('fs');
const { shell } = require('electron');
const { getGameById, recordPlaytime } = require('./store');
const logger = require('./logger');

const execFileAsync = promisify(execFile);

const START_POLL_INTERVAL_MS = 1000;
const START_POLL_ATTEMPTS = 10;
const RUNNING_POLL_INTERVAL_MS = 5000;
const TASKLIST_TIMEOUT_MS = 3000;
const TASKKILL_TIMEOUT_MS = 5000;
const MIN_SESSION_MS = 2000;

// gameId -> { exeName, pid, startTime, pending, exitTimer }
const runningGames = new Map();

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getExeName(exePath) {
  return path.basename(exePath);
}

function sendToWindow(win, channel, payload) {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
}

/**
 * 查询指定进程名的所有进程（用于启动前快照与交接检测）。
 * 使用 execFile（参数数组、不经 shell），异步执行，避免阻塞主进程。
 * @param {string} exeName
 * @returns {Promise<Array<{name:string,pid:number}>>}
 */
async function listProcesses(exeName) {
  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', timeout: TASKLIST_TIMEOUT_MS, windowsHide: true }
    );

    const result = String(stdout || '');
    if (!result.trim()) return [];

    const lower = exeName.toLowerCase();
    const processes = [];
    for (const line of result.split(/\r?\n/)) {
      const match = line.match(/^"([^"]+)","(\d+)"/);
      if (match && match[1].toLowerCase() === lower) {
        processes.push({ name: match[1], pid: Number(match[2]) });
      }
    }

    return processes;
  } catch (_) {
    return [];
  }
}

/**
 * 指定 pid 是否仍在运行。
 * @param {number|null} pid
 * @returns {Promise<boolean>}
 */
async function isPidRunning(pid) {
  if (!pid) return false;

  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', timeout: TASKLIST_TIMEOUT_MS, windowsHide: true }
    );

    return String(stdout || '').split(/\r?\n/).some((line) => {
      const match = line.match(/^"([^"]+)","(\d+)"/);
      return match && Number(match[2]) === pid;
    });
  } catch (_) {
    return false;
  }
}

/**
 * 等待本次启动对应的进程出现。
 * - 优先认 spawn 得到的 pid；
 * - 其次认启动前快照里不存在的新 pid（兼容 launcher 交接）；
 * - 启动前就已存在的同名进程不会被误认。
 * @param {string} exeName
 * @param {number|null} spawnedPid
 * @param {Set<number>} baselinePids
 * @returns {Promise<{name:string,pid:number}|null>}
 */
async function waitForTrackedProcess(exeName, spawnedPid, baselinePids) {
  for (let attempt = 0; attempt < START_POLL_ATTEMPTS; attempt++) {
    await sleep(START_POLL_INTERVAL_MS);

    const processes = await listProcesses(exeName);
    if (spawnedPid) {
      const spawned = processes.find((proc) => proc.pid === spawnedPid);
      if (spawned) return spawned;
    }

    const fresh = processes.find((proc) => !baselinePids.has(proc.pid));
    if (fresh) return fresh;
  }

  return null;
}

/**
 * 以独立进程启动 exe（不经过 shell，路径中的 & 等字符不会被解释）。
 * @param {string} exePath
 * @param {string} cwd
 * @returns {Promise<number|null>} pid
 */
function spawnDetached(exePath, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(exePath, [], {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });

    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve(child.pid ?? null);
    });
  });
}

function finalizeSession(id, entry, mainWindow) {
  const durationMs = Date.now() - entry.startTime;
  const durationSec = Math.floor(durationMs / 1000);
  let totalPlayTime = null;

  // 统计写入只对 >=2s 的会话生效；但 game-exited 必须始终发送，
  // 否则闪退 / 快速退出 / 运行中被删除时，界面会永远停在"运行中"。
  if (durationMs >= MIN_SESSION_MS) {
    try {
      const updated = recordPlaytime(id, durationSec);
      totalPlayTime = updated ? updated.totalPlayTime : null;
    } catch (err) {
      logger.error('launcher', '记录游玩时长失败', id, err);
    }
  }

  logger.info('launcher', '游戏会话结束', { id, durationMs, totalPlayTime });
  sendToWindow(mainWindow, 'game-exited', { id, durationMs, totalPlayTime });
}

/**
 * 轮询等待游戏退出，退出后记录时长并通知渲染层。
 */
function watchExit(id, mainWindow) {
  const entry = runningGames.get(id);
  if (!entry) return;

  let busy = false;
  entry.exitTimer = setInterval(async () => {
    if (busy || !runningGames.has(id)) return;
    busy = true;
    try {
      // 按 pid 判断，不再按镜像名（避免把同名但无关的进程当成游戏）
      if (await isPidRunning(entry.pid)) return;

      clearInterval(entry.exitTimer);
      runningGames.delete(id);
      finalizeSession(id, entry, mainWindow);
    } finally {
      busy = false;
    }
  }, RUNNING_POLL_INTERVAL_MS);
}

async function launchInternal(id, mainWindow) {
  const game = getGameById(id);
  if (!game) {
    logger.warn('launcher', '启动失败：游戏不存在', id);
    return { success: false, error: '游戏不存在' };
  }
  if (runningGames.has(id)) {
    logger.warn('launcher', '启动被拒绝：游戏已在运行中', id);
    return { success: false, error: '游戏已在运行中' };
  }

  const exePath = game.exePath || '';
  if (path.extname(exePath).toLowerCase() !== '.exe') {
    logger.warn('launcher', '启动被拒绝：非 .exe 文件', exePath);
    return { success: false, error: '只支持启动 .exe 可执行文件' };
  }
  if (!fs.existsSync(exePath)) {
    logger.warn('launcher', '启动失败：可执行文件不存在', exePath);
    return { success: false, error: '找不到可执行文件：' + exePath };
  }

  const exeName = getExeName(exePath);
  const cwd = path.dirname(exePath);
  const startTime = Date.now();

  // 先占位，阻止双击/并发启动（必须在任何 await 之前）
  const entry = { exeName, pid: null, startTime, pending: true, exitTimer: null };
  runningGames.set(id, entry);

  logger.info('launcher', '开始启动游戏', { id, name: game.name, exePath });

  try {
    // 启动前快照：同名进程（例如用户已经开着的 Notepad）不能算作本次启动
    const baselinePids = new Set((await listProcesses(exeName)).map(proc => proc.pid));

    try {
      entry.pid = await spawnDetached(exePath, cwd);
      logger.info('launcher', '进程已启动（CreateProcess）', { id, pid: entry.pid });
    } catch (spawnErr) {
      // 直接 CreateProcess 失败（常见于需要 UAC 提权或外壳启动的游戏）时退回 ShellExecute
      logger.warn('launcher', 'CreateProcess 失败，回退 ShellExecute', id, spawnErr);
      const openError = await shell.openPath(exePath);
      if (openError) {
        runningGames.delete(id);
        logger.error('launcher', 'ShellExecute 启动失败', id, openError);
        return { success: false, error: '启动失败：' + openError };
      }
      logger.info('launcher', '已通过 ShellExecute 启动', id);
    }

    const proc = await waitForTrackedProcess(exeName, entry.pid, baselinePids);
    if (!proc) {
      runningGames.delete(id);
      logger.warn('launcher', '游戏启动后立即退出（未能跟踪到进程）', id);
      return { success: false, error: '游戏启动后立即退出（可能需要通过游戏平台启动）' };
    }

    entry.pending = false;
    // 以实际跟踪到的 pid 为准（兼容启动器把工作交给子进程的情况）
    entry.pid = proc.pid;

    logger.info('launcher', '已跟踪到游戏进程', { id, pid: proc.pid, name: proc.name });
    sendToWindow(mainWindow, 'game-running', { id, startTime });
    watchExit(id, mainWindow);

    return { success: true, id };
  } catch (err) {
    runningGames.delete(id);
    logger.error('launcher', '启动过程发生异常', id, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * 启动游戏（IPC 入口，保证不抛出、不挂起）。
 * @param {string} id
 * @param {import('electron').BrowserWindow|null} mainWindow
 */
async function launch(id, mainWindow) {
  try {
    return await launchInternal(id, mainWindow);
  } catch (err) {
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * 停止游戏：优先按 pid 杀进程树，退化为按镜像名。
 * 退出检测与计时由 watchExit 统一处理，这里不重复记录。
 * @param {string} id
 */
async function stop(id) {
  const entry = runningGames.get(id);
  if (!entry) {
    logger.warn('launcher', '停止失败：游戏未在运行', id);
    return { success: false, error: '游戏未在运行' };
  }
  if (entry.pending) {
    logger.warn('launcher', '停止被拒绝：游戏仍在启动中', id);
    return { success: false, error: '游戏正在启动，请稍候' };
  }

  const args = entry.pid
    ? ['/PID', String(entry.pid), '/T', '/F']
    : ['/IM', entry.exeName, '/F'];

  logger.info('launcher', '停止游戏', { id, pid: entry.pid, exeName: entry.exeName });

  try {
    await execFileAsync('taskkill', args, { timeout: TASKKILL_TIMEOUT_MS, windowsHide: true });
    return { success: true };
  } catch (err) {
    const detail = err && (err.stderr || err.message) ? String(err.stderr || err.message).trim() : '未知错误';
    logger.warn('launcher', '停止游戏失败', id, detail);
    return { success: false, error: '停止失败：' + detail };
  }
}

/**
 * 应用退出前结算仍在运行的游戏，避免丢失已游玩时长。
 * 说明：启动器退出后无法继续跟踪游戏，剩余时长不会被记录。
 */
function finalizeAll() {
  const activeCount = runningGames.size;
  if (activeCount > 0) {
    logger.info('launcher', `应用退出，结算 ${activeCount} 个运行中的游戏会话`);
  }
  for (const [id, entry] of runningGames.entries()) {
    if (entry.exitTimer) clearInterval(entry.exitTimer);
    entry.exitTimer = null;
    finalizeSession(id, entry, null);
  }
  runningGames.clear();
}

module.exports = { launch, stop, finalizeAll };
