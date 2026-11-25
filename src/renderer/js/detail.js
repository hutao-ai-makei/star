/**
 * 渲染右侧封面 + 游戏信息
 * @param {Object} game - 游戏对象
 */
async function renderDetail(game) {
  const nameEl = document.getElementById('game-name');
  const enEl = document.getElementById('game-name-en');
  const lastEl = document.getElementById('meta-last');
  const hoursEl = document.getElementById('meta-hours');

  if (!game) {
    nameEl.textContent = '';
    enEl.textContent = '';
    lastEl.textContent = '从未游玩';
    hoursEl.textContent = '尚未游玩';
    try {
      await setBackground(null);
    } catch (err) {
      console.error('重置背景失败：', err);
    }
    return;
  }

  nameEl.textContent = game.name;
  enEl.textContent = game.enName || '';   // 数据中暂无英文名，留空则自动隐藏
  lastEl.textContent = formatLastPlayed(game.lastPlayedAt);
  hoursEl.textContent = formatPlayTime(game.totalPlayTime) || '尚未游玩';

  // 右侧主背景：mediaDir > videoPath > backgroundPath > 默认渐变
  try {
    await setBackground(game);
  } catch (err) {
    console.error('设置背景失败：', err);
    const area = document.getElementById('cover-area');
    area.style.backgroundImage = '';
    area.style.background = 'linear-gradient(135deg, #2D1B69 0%, #1a3a5c 40%, #0d2137 100%)';
  }
}

// === 媒体轮播状态 ===
let mediaFiles = [];       // [{path, type}, ...]
let mediaIndex = 0;
let bgVersion = 0;        // 防止快速切换时的竞态条件

/**
 * 设置右侧背景
 * 优先级：媒体目录（可轮播）> 单视频 > 单图片 > 默认渐变
 * @param {Object|null} game
 */
async function setBackground(game) {
  const version = ++bgVersion;
  const area = document.getElementById('cover-area');

  // 每次切换游戏都重置轮播状态，避免上一个游戏的媒体残留
  mediaFiles = [];
  mediaIndex = 0;

  removeBgVideo();

  area.style.backgroundImage = '';
  area.style.background = '';
  area.style.backgroundSize = '';
  area.style.backgroundRepeat = '';
  area.style.backgroundPosition = '';

  showArrows(false);
  renderMediaDots();

  if (!game) {
    area.style.background = 'linear-gradient(135deg, #2D1B69 0%, #1a3a5c 40%, #0d2137 100%)';
    return;
  }

  // 1. 媒体目录优先
  if (game.mediaDir) {
    const result = await window.electronAPI.scanMediaDir(game.mediaDir);
    if (version !== bgVersion) return;
    if (result && result.files && result.files.length > 0) {
      mediaFiles = result.files;
      mediaIndex = 0;
      showMediaFile(mediaFiles[0]);
      if (mediaFiles.length > 1) {
        showArrows(true);
        renderMediaDots();
      }
      return;
    }
    mediaFiles = [];
  }

  // 2. 单视频
  if (game.videoPath) {
    insertBgVideo(game.videoPath);
    return;
  }

  // 3. 单图片
  if (game.backgroundPath) {
    area.style.backgroundImage = cssFileUrl(game.backgroundPath);
    return;
  }

  // 4. 默认渐变
  area.style.background = 'linear-gradient(135deg, #2D1B69 0%, #1a3a5c 40%, #0d2137 100%)';
}

/**
 * 显示单个媒体文件（图片或视频）
 */
function showMediaFile(file) {
  const area = document.getElementById('cover-area');
  removeBgVideo();

  area.style.backgroundImage = '';
  area.style.background = '';
  area.style.backgroundSize = '';
  area.style.backgroundRepeat = '';
  area.style.backgroundPosition = '';

  if (file.type === 'video') {
    insertBgVideo(file.path);
  } else {
    area.style.backgroundImage = cssFileUrl(file.path);
  }
  renderMediaDots();
}

/** 渲染媒体指示点（数量不变时只更新 active，避免每次切换都重建 DOM） */
function renderMediaDots() {
  const dotsEl = document.getElementById('media-dots');
  if (!dotsEl) return;

  if (!mediaFiles.length || mediaFiles.length < 2) {
    if (dotsEl.childElementCount) dotsEl.innerHTML = '';
    return;
  }

  if (dotsEl.childElementCount !== mediaFiles.length) {
    dotsEl.innerHTML = '';
    mediaFiles.forEach((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'dot';
      dot.setAttribute('aria-label', `第 ${i + 1} 张背景`);
      dot.addEventListener('click', () => { mediaIndex = i; showMediaFile(mediaFiles[i]); });
      dotsEl.appendChild(dot);
    });
  }

  Array.from(dotsEl.children).forEach((dot, i) => {
    dot.classList.toggle('active', i === mediaIndex);
  });
}

function prevMedia() {
  if (!mediaFiles.length) return;
  mediaIndex = (mediaIndex - 1 + mediaFiles.length) % mediaFiles.length;
  showMediaFile(mediaFiles[mediaIndex]);
}

function nextMedia() {
  if (!mediaFiles.length) return;
  mediaIndex = (mediaIndex + 1) % mediaFiles.length;
  showMediaFile(mediaFiles[mediaIndex]);
}

function insertBgVideo(videoPath) {
  const area = document.getElementById('cover-area');
  const video = document.createElement('video');
  video.className = 'bg-video';
  video.src = toFileUrl(videoPath);
  video.autoplay = true;
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = `
    position: absolute; inset: 0; z-index: 1;
    width: 100%; height: 100%;
    object-fit: cover;
    pointer-events: none;
  `;
  video.addEventListener('error', () => video.remove());
  area.insertBefore(video, area.firstChild);
}

function removeBgVideo() {
  const area = document.getElementById('cover-area');
  const video = area.querySelector('.bg-video');
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}

function showArrows(visible) {
  const left = document.getElementById('media-arrow-left');
  const right = document.getElementById('media-arrow-right');
  const display = visible ? '' : 'none';
  if (left) left.style.display = display;
  if (right) right.style.display = display;
}

// === 箭头点击事件 ===
function bindMediaArrows() {
  const left = document.getElementById('media-arrow-left');
  const right = document.getElementById('media-arrow-right');
  if (left) left.addEventListener('click', (e) => { e.stopPropagation(); prevMedia(); });
  if (right) right.addEventListener('click', (e) => { e.stopPropagation(); nextMedia(); });
}

document.addEventListener('DOMContentLoaded', bindMediaArrows);

document.addEventListener('keydown', (e) => {
  if (!mediaFiles.length) return;
  if (isSettingsPanelOpen() || isTypingTarget(document.activeElement)) return;
  if (e.key === 'ArrowLeft') prevMedia();
  else if (e.key === 'ArrowRight') nextMedia();
});
