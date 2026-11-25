/**
 * Star Launcher 渲染层公共工具
 * 说明：渲染层使用 classic script + 全局函数，所有工具集中在此文件，
 * 其它脚本不要再重复定义，避免覆盖不一致。
 */

/**
 * HTML 文本上下文转义（用于 textContent 之外的 innerHTML 拼接）
 * 注意：属性上下文请使用 escapeAttr。
 * @param {*} value
 * @returns {string}
 */
function escapeHTML(value) {
  const div = document.createElement('div');
  div.textContent = value == null ? '' : String(value);
  return div.innerHTML;
}

/**
 * HTML 属性上下文转义（双引号 / 单引号都处理）
 * @param {*} value
 * @returns {string}
 */
function escapeAttr(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * 把本地绝对路径转成 file URL。
 * 处理反斜杠、空格、#、?、引号以及 UNC 路径，可直接用于 video.src
 * 或 CSS background-image。
 * @param {string} targetPath
 * @returns {string}
 */
function toFileUrl(targetPath) {
  const normalized = String(targetPath == null ? '' : targetPath).replace(/\\/g, '/');
  if (!normalized) return '';

  const encoded = encodeURI(normalized)
    .replace(/#/g, '%23')
    .replace(/\?/g, '%3F')
    .replace(/"/g, '%22');

  // UNC：\\server\share -> //server/share -> file://server/share
  return encoded.startsWith('//') ? `file:${encoded}` : `file:///${encoded}`;
}

/**
 * 生成可安全放进 CSS background-image 的 url()。
 * @param {string} targetPath
 * @returns {string}
 */
function cssFileUrl(targetPath) {
  return `url("${toFileUrl(targetPath)}")`;
}

/**
 * 当前焦点是否在可编辑控件中（避免全局快捷键抢输入）
 * @param {Element|null} target
 * @returns {boolean}
 */
function isTypingTarget(target) {
  return !!target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '');
}

/**
 * 设置面板是否处于打开状态
 * @returns {boolean}
 */
function isSettingsPanelOpen() {
  const panel = document.getElementById('settings-panel');
  return !!panel && panel.style.display !== 'none';
}

/**
 * 格式化游玩时长
 * @param {number} seconds
 * @returns {string}
 */
function formatPlayTime(seconds) {
  const total = Number(seconds);
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return `${h} 小时 ${m} 分钟`;
  if (m > 0) return `${m} 分钟`;
  return '不足 1 分钟';
}

/**
 * 格式化"上次游玩"为相对时间
 * @param {string|null} isoString
 * @returns {string}
 */
function formatLastPlayed(isoString) {
  if (!isoString) return '从未游玩';
  const then = new Date(isoString);
  if (Number.isNaN(then.getTime())) return '从未游玩';

  const diffMs = Date.now() - then.getTime();
  // 时钟漂移或未来时间：直接显示日期，避免出现"刚刚"这类误导文案
  if (diffMs < 0) return then.toLocaleDateString('zh-CN');

  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return then.toLocaleDateString('zh-CN');
}
