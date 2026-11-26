const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');
const { inferInstallDir } = require('./path-utils');
const logger = require('./logger');

const DEFAULT_SETTINGS = Object.freeze({
  windowWidth: 900,
  windowHeight: 600,
  windowX: null,
  windowY: null,
  isMaximized: false,
});

// 渲染层允许修改的字段白名单（id / 计时 / sortOrder 不走 updateGame）
const UPDATABLE_GAME_FIELDS = new Set([
  'name',
  'enName',
  'exePath',
  'coverPath',
  'iconPath',
  'backgroundPath',
  'videoPath',
  'mediaDir',
  'installDir',
]);

const UPDATABLE_SETTING_FIELDS = new Set([
  'windowWidth',
  'windowHeight',
  'windowX',
  'windowY',
  'isMaximized',
]);

// 惰性获取 library 文件路径（避免在 app 未就绪时过早调用 app.getPath）
let _libraryFile = null;
function getLibraryFile() {
  if (!_libraryFile) {
    const dataDir = path.join(app.getPath('userData'), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    _libraryFile = path.join(dataDir, 'library.json');
  }
  return _libraryFile;
}

function createDefaultData() {
  return { games: [], settings: { ...DEFAULT_SETTINGS } };
}

function isValidGame(game) {
  return !!game
    && typeof game === 'object'
    && typeof game.id === 'string'
    && typeof game.name === 'string'
    && typeof game.exePath === 'string';
}

/**
 * 兼容旧版本/手工编辑的文件：剔除非法条目，补全缺失设置。
 */
function normalizeData(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const games = Array.isArray(data.games) ? data.games.filter(isValidGame) : [];
  const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
  return {
    ...data,
    games,
    settings: { ...DEFAULT_SETTINGS, ...settings },
  };
}

function quarantine(file) {
  try {
    fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    logger.error('store', '已隔离损坏的数据文件', file);
  } catch (err) {
    logger.error('store', '隔离损坏文件失败', file, err);
  }
}

/**
 * 读取数据：主文件损坏时尝试 .bak，再退化为空库。
 * 损坏文件会被重命名保留，便于人工恢复。
 */
function readData() {
  const file = getLibraryFile();

  for (const candidate of [file, `${file}.bak`]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
      return normalizeData(parsed);
    } catch (err) {
      logger.error('store', `读取数据文件失败：${candidate}`, err);
      if (candidate === file) quarantine(file);
    }
  }

  logger.warn('store', '数据文件缺失或不可用，重建空库', file);
  const fresh = createDefaultData();
  writeData(fresh);
  return fresh;
}

/**
 * 写入数据：先写临时文件，再原子替换；替换前保留上一版 .bak。
 */
function writeData(data) {
  const file = getLibraryFile();
  const tmp = `${file}.tmp`;
  const json = JSON.stringify(data, null, 2);

  fs.writeFileSync(tmp, json, 'utf-8');

  try {
    if (fs.existsSync(file)) {
      // 只有旧文件可解析时才覆盖 .bak，避免把损坏内容备份掉
      JSON.parse(fs.readFileSync(file, 'utf-8'));
      fs.copyFileSync(file, `${file}.bak`);
    }
  } catch (err) {
    logger.warn('store', '旧数据不可用，跳过备份', err);
  }
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    // 极端情况（杀软/索引器占用）下 rename 可能失败，退回覆盖写
    logger.warn('store', '原子替换失败，回退为覆盖写', err);
    fs.writeFileSync(file, json, 'utf-8');
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* ignore */ }
  }
}

// === Game CRUD ===

function getAllGames() {
  const data = readData();
  const games = [...data.games];
  // 按 sortOrder 排序，缺失/非法时回退到 addedAt
  return games.sort((a, b) => {
    const av = Number(a.sortOrder);
    const bv = Number(b.sortOrder);
    const ao = Number.isFinite(av) ? av : Infinity;
    const bo = Number.isFinite(bv) ? bv : Infinity;
    if (ao !== bo) return ao - bo;
    return (a.addedAt || '').localeCompare(b.addedAt || '');
  });
}

function getGameById(id) {
  const games = getAllGames();
  return games.find(g => g.id === id) || null;
}

function addGame({ name, exePath, coverPath }) {
  const data = readData();
  // 取现有最大 sortOrder +1；忽略非数字/NaN，避免污染排序
  const maxSortOrder = data.games.reduce((max, game) => {
    const order = Number(game.sortOrder);
    return Number.isFinite(order) ? Math.max(max, order) : max;
  }, -1);

  const newGame = {
    id: crypto.randomUUID(),
    name: name || path.basename(exePath || '', path.extname(exePath || '')),
    enName: '',
    exePath,
    coverPath: coverPath || '',
    iconPath: '',
    backgroundPath: '',
    videoPath: '',
    mediaDir: '',
    addedAt: new Date().toISOString(),
    lastPlayedAt: null,
    totalPlayTime: 0,
    sortOrder: maxSortOrder + 1,
    installDir: inferInstallDir(exePath),
  };
  data.games.push(newGame);
  writeData(data);
  logger.info('store', '新增游戏记录', { id: newGame.id, name: newGame.name, sortOrder: newGame.sortOrder });
  return newGame;
}

function updateGame(id, updates) {
  const data = readData();
  const index = data.games.findIndex(g => g.id === id);
  if (index === -1) return null;

  const clean = {};
  for (const [key, value] of Object.entries(updates || {})) {
    if (UPDATABLE_GAME_FIELDS.has(key)) clean[key] = value;
  }

  // exe 改变且未显式提供安装目录时，重新推断
  if (typeof clean.exePath === 'string' && clean.exePath && !clean.installDir) {
    clean.installDir = inferInstallDir(clean.exePath);
  }

  data.games[index] = { ...data.games[index], ...clean };
  writeData(data);
  return data.games[index];
}

function removeGame(id) {
  const data = readData();
  const index = data.games.findIndex(g => g.id === id);
  if (index === -1) return null;

  const [removed] = data.games.splice(index, 1);
  writeData(data);
  logger.info('store', '移除游戏记录', { id, name: removed.name });
  return removed;
}

function reorderGames(orderedIds) {
  if (!Array.isArray(orderedIds)) return;

  const data = readData();
  orderedIds.forEach((id, idx) => {
    const game = data.games.find(g => g.id === id);
    if (game) game.sortOrder = idx;
  });
  writeData(data);
  logger.info('store', '持久化游戏排序', { count: orderedIds.length });
}

/**
 * 记录一次游玩（由主进程在进程退出/应用退出时调用）。
 * @param {string} id
 * @param {number} seconds
 * @returns {object|null} 更新后的游戏记录
 */
function recordPlaytime(id, seconds) {
  const data = readData();
  const game = data.games.find(g => g.id === id);
  if (!game) return null;

  const safeSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  game.lastPlayedAt = new Date().toISOString();
  game.totalPlayTime = (Number(game.totalPlayTime) || 0) + safeSeconds;
  writeData(data);
  logger.info('store', '记录游玩时长', { id, seconds: safeSeconds, totalPlayTime: game.totalPlayTime });
  return game;
}

// === Settings ===

function getSettings() {
  const data = readData();
  return data.settings;
}

function updateSettings(updates) {
  const data = readData();
  const clean = {};

  for (const [key, value] of Object.entries(updates || {})) {
    if (!UPDATABLE_SETTING_FIELDS.has(key)) continue;

    if (key === 'isMaximized') {
      clean[key] = value === true;
    } else if (key === 'windowX' || key === 'windowY') {
      const num = Math.round(Number(value));
      clean[key] = value == null || !Number.isFinite(num) ? null : num;
    } else {
      const num = Math.round(Number(value));
      if (Number.isFinite(num) && num > 0) clean[key] = num;
    }
  }

  data.settings = { ...data.settings, ...clean };
  writeData(data);
  return data.settings;
}

module.exports = {
  getAllGames,
  getGameById,
  addGame,
  updateGame,
  removeGame,
  reorderGames,
  recordPlaytime,
  getSettings,
  updateSettings,
};
