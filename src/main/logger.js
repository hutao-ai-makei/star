/**
 * Star Launcher 主进程运行日志模块
 *
 * 职责：统一记录「时间 + 级别 + 模块 + 说明」，同时输出到控制台与日志文件。
 *   - 控制台：保留原有可观测性（与既有 console.* 行为一致）
 *   - 文件：写入 userData/logs/star-launcher-YYYY-MM-DD.log，按天滚动
 *
 * 设计要点：
 *   1. 惰性初始化目录 —— logger 会在 app ready 之前被 store / game-launcher 引用，
 *      因此日志目录在每次写日志时才解析，避免过早调用 app.getPath。
 *   2. 日志写入自身永不抛错 —— 任何写失败都会被吞掉，绝不影响主流程。
 *   3. 同步追加 —— 主进程日志量小，appendFileSync 保证顺序与完整性，开销可忽略。
 *   4. 自动清理 —— 保留最近 7 天，避免日志无限增长。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const LABELS = { 0: 'DEBUG', 1: 'INFO ', 2: 'WARN ', 3: 'ERROR' };
const LOG_RETENTION_DAYS = 7;

// 环境变量 STAR_LOG_LEVEL=debug 可临时调低级别，默认 info
const DEFAULT_LEVEL = String(process.env.STAR_LOG_LEVEL || 'info').toLowerCase();
const minLevel = Object.prototype.hasOwnProperty.call(LEVELS, DEFAULT_LEVEL)
  ? LEVELS[DEFAULT_LEVEL]
  : LEVELS.info;

function pad(value) {
  return String(value).padStart(2, '0');
}

function timestamp(d) {
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.` +
    `${String(d.getMilliseconds()).padStart(3, '0')}`
  );
}

/**
 * 解析日志目录：app 就绪后写入 userData/logs；就绪前回退系统临时目录。
 * 每次现算（不缓存），确保 app ready 后能自动切换到正式目录。
 */
function resolveLogDir() {
  let dir;
  try {
    // 惰性 require，避免模块顶层触发 electron 副作用
    // eslint-disable-next-line global-require
    const { app } = require('electron');
    dir = path.join(app.getPath('userData'), 'logs');
  } catch (_) {
    dir = path.join(os.tmpdir(), 'star-launcher', 'logs');
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (_) {
    /* 目录创建失败时下面 appendFileSync 会再次尝试并吞错 */
  }
  return dir;
}

function logFileName(d = new Date()) {
  return `star-launcher-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.log`;
}

function logFilePath() {
  return path.join(resolveLogDir(), logFileName());
}

/** 清理超过保留期的旧日志文件（失败静默，不影响主流程）。 */
function pruneOldLogs() {
  try {
    const dir = resolveLogDir();
    const cutoff = Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const name of fs.readdirSync(dir)) {
      if (!/^star-launcher-\d{4}-\d{2}-\d{2}\.log$/.test(name)) continue;
      const filePath = path.join(dir, name);
      try {
        if (fs.statSync(filePath).mtimeMs < cutoff) {
          fs.rmSync(filePath, { force: true });
        }
      } catch (_) {
        /* ignore */
      }
    }
  } catch (_) {
    /* ignore */
  }
}

/** 把附加参数格式化为可读文本（Error 取 stack 首行，对象走 JSON）。 */
function formatValue(value) {
  if (value instanceof Error) {
    return (value.stack || value.message || String(value)).split('\n')[0];
  }
  if (typeof value === 'string') return value;
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch (_) {
    return String(value);
  }
}

function emit(level, module, message, args) {
  if (level < minLevel) return;

  const line = `${timestamp(new Date())} [${LABELS[level]}] [${module}] ` +
    `${String(message == null ? '' : message)}` +
    `${args && args.length ? ' ' + args.map(formatValue).join(' ') : ''}`;

  // 控制台输出（与既有 console.* 的可观测性保持一致）
  const consoleFn = level >= LEVELS.error
    ? console.error
    : level >= LEVELS.warn
      ? console.warn
      : console.log;
  consoleFn(line);

  // 文件输出：日志自身抛错一律忽略，绝不干扰主流程
  try {
    fs.appendFileSync(logFilePath(), `${line}\n`, 'utf-8');
  } catch (_) {
    /* 忽略写入失败 */
  }
}

module.exports = {
  debug: (module, message, ...args) => emit(LEVELS.debug, module, message, args),
  info: (module, message, ...args) => emit(LEVELS.info, module, message, args),
  warn: (module, message, ...args) => emit(LEVELS.warn, module, message, args),
  error: (module, message, ...args) => emit(LEVELS.error, module, message, args),
  pruneOldLogs,
};
