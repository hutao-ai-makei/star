/**
 * 设置面板：游戏列表、编辑表单与侧栏宽度调整
 */

let settingsGames = [];
let expandedGameId = null;
let onSettingsClose = null; // 关闭回调，由 app.js 注册
let dragSrcGameId = null;   // 正在拖拽的游戏 ID
let lastFocusedEl = null;   // 打开面板前的焦点，关闭后归还

let sidebarWidth = 200;
const SIDEBAR_MIN = 140;
const SIDEBAR_MAX = 320;

// === DOM 缓存 ===
let panelEl, overlayEl, closeBtnEl, gameListPanelEl;
let sidebarEl, resizerEl;

/**
 * 打开设置面板
 * @param {Array} games - 当前游戏列表
 * @param {Function} onClose - 关闭回调
 */
function openSettingsPanel(games, onClose) {
  settingsGames = [...games];
  onSettingsClose = onClose;
  expandedGameId = null;
  lastFocusedEl = document.activeElement;

  ensurePanelDOM();
  overlayEl.style.display = '';
  panelEl.style.display = '';
  // 下一帧再加 .open，确保滑入过渡生效
  requestAnimationFrame(() => panelEl.classList.add('open'));

  loadSettingsState();
  applySidebarWidth();
  renderSettingsGames();

  // 键盘用户进入面板后直接落在关闭按钮上
  if (closeBtnEl) closeBtnEl.focus();
}

function closeSettingsPanel() {
  if (panelEl) panelEl.classList.remove('open');
  if (onSettingsClose) onSettingsClose();
  setTimeout(() => {
    // 300ms 内重新打开时不要把它再隐藏掉
    if (panelEl && panelEl.classList.contains('open')) return;
    if (overlayEl) overlayEl.style.display = 'none';
    if (panelEl) panelEl.style.display = 'none';

    // 焦点归还到打开面板前的元素
    if (lastFocusedEl && lastFocusedEl.isConnected) lastFocusedEl.focus();
    lastFocusedEl = null;
  }, 300);
}

function loadSettingsState() {
  try {
    const saved = JSON.parse(localStorage.getItem('star-settings-state') || '{}');
    if (typeof saved.sidebarWidth === 'number') {
      sidebarWidth = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, saved.sidebarWidth));
    }
  } catch (_) { /* 忽略损坏的本地状态 */ }
}

function saveSettingsState() {
  try {
    localStorage.setItem('star-settings-state', JSON.stringify({ sidebarWidth }));
  } catch (_) { /* 忽略写入失败 */ }
}

function applySidebarWidth() {
  if (sidebarEl) {
    sidebarEl.style.width = `${sidebarWidth}px`;
  }
}

function initResizer() {
  if (!resizerEl || !sidebarEl || !panelEl) return;

  let isResizing = false;

  resizerEl.addEventListener('mousedown', (e) => {
    isResizing = true;
    resizerEl.classList.add('resizing');
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const rect = panelEl.getBoundingClientRect();
    const newWidth = e.clientX - rect.left;
    sidebarWidth = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, newWidth));
    sidebarEl.style.width = `${sidebarWidth}px`;
  });

  document.addEventListener('mouseup', () => {
    if (!isResizing) return;
    isResizing = false;
    resizerEl.classList.remove('resizing');
    saveSettingsState();
  });
}

function ensurePanelDOM() {
  if (panelEl) return;
  panelEl = document.getElementById('settings-panel');
  overlayEl = document.getElementById('settings-overlay');
  closeBtnEl = document.getElementById('settings-close-btn');
  gameListPanelEl = document.getElementById('settings-game-list');
  sidebarEl = document.getElementById('settings-sidebar');
  resizerEl = document.getElementById('settings-resizer');

  overlayEl.addEventListener('click', closeSettingsPanel);
  closeBtnEl.addEventListener('click', closeSettingsPanel);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panelEl.style.display !== 'none') closeSettingsPanel();
  });

  initResizer();
}

// === 渲染游戏列表 ===
function renderSettingsGames() {
  if (!gameListPanelEl) return;
  if (!settingsGames.length) {
    gameListPanelEl.innerHTML =
      '<div style="text-align:center;padding:32px;color:var(--text-light);">还没有游戏，请先在主界面添加</div>';
    return;
  }

  gameListPanelEl.innerHTML = '';
  settingsGames.forEach(game => {
    const item = document.createElement('div');
    item.className = 'settings-game-item' + (game.id === expandedGameId ? ' expanded' : '');
    item.dataset.gameId = game.id;

    // 封面缩略图
    const cover = document.createElement('div');
    cover.className = 'settings-game-cover';
    if (game.coverPath) {
      cover.style.backgroundImage = cssFileUrl(game.coverPath);
    } else if (game.iconPath) {
      cover.style.backgroundImage = cssFileUrl(game.iconPath);
    } else {
      cover.textContent = '🎮';
      cover.style.display = 'flex';
      cover.style.alignItems = 'center';
      cover.style.justifyContent = 'center';
      cover.style.fontSize = '20px';
    }

    // 游戏信息
    const info = document.createElement('div');
    info.className = 'settings-game-info';
    info.innerHTML = `
      <div class="settings-game-name">${escapeHTML(game.name)}</div>
      <div class="settings-game-meta">${formatPlayTime(game.totalPlayTime) || '尚未游玩'} · ${formatLastPlayed(game.lastPlayedAt)}</div>
    `;

    // 拖拽手柄
    const dragHandle = document.createElement('div');
    dragHandle.className = 'settings-drag-handle';
    dragHandle.innerHTML = '⋮⋮';
    dragHandle.title = '拖拽排序';

    // 操作按钮
    const actions = document.createElement('div');
    actions.className = 'settings-game-actions';
    actions.innerHTML = `
      <button class="s-quick-btn" data-act="cover" title="更换封面图（16:9）" aria-label="更换 ${escapeAttr(game.name)} 封面">🖼</button>
      <button class="s-quick-btn" data-act="icon" title="重新提取 exe 图标" aria-label="重新提取 ${escapeAttr(game.name)} 图标">⟳</button>
      <span class="settings-expand-hint">编辑 ▸</span>
    `;

    item.appendChild(dragHandle);
    item.appendChild(cover);
    item.appendChild(info);
    item.appendChild(actions);

    // 拖拽事件
    item.draggable = true;
    item.addEventListener('dragstart', handleDragStart);
    item.addEventListener('dragover', handleDragOver);
    item.addEventListener('drop', handleDrop);
    item.addEventListener('dragend', handleDragEnd);

    // 快捷按钮：更换封面 / 重新提取 exe 图标
    actions.querySelector('[data-act="cover"]').addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const p = await window.electronAPI.selectBackgroundFile();
        if (!p) return;
        await window.electronAPI.updateGame(game.id, { backgroundPath: p });
        const idx = settingsGames.findIndex(g => g.id === game.id);
        if (idx !== -1) settingsGames[idx].backgroundPath = p;
        renderSettingsGames();
      } catch (err) {
        alert('更换封面失败：' + err.message);
      }
    });
    actions.querySelector('[data-act="icon"]').addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const iconPath = await window.electronAPI.extractExeIcon(game.id, game.exePath);
        if (!iconPath) {
          alert('图标提取失败');
          return;
        }
        await window.electronAPI.updateGame(game.id, { iconPath });
        const idx = settingsGames.findIndex(g => g.id === game.id);
        if (idx !== -1) settingsGames[idx].iconPath = iconPath;
        renderSettingsGames();
      } catch (err) {
        alert('图标提取失败：' + err.message);
      }
    });

    // 点击展开/折叠
    item.addEventListener('click', (e) => {
      if (e.target.closest('.settings-delete-btn') || e.target.closest('.settings-browse-btn') || e.target.closest('.settings-scan-btn') || e.target.closest('.settings-drag-handle') || e.target.closest('.s-quick-btn')) return;
      if (expandedGameId === game.id) {
        expandedGameId = null;
      } else {
        expandedGameId = game.id;
      }
      renderSettingsGames();
    });

    // 编辑区域（展开时显示）
    const editArea = document.createElement('div');
    editArea.className = 'settings-edit-area';
    if (game.id === expandedGameId) {
      editArea.innerHTML = buildEditFormHTML(game);
    }

    const wrapper = document.createElement('div');
    wrapper.appendChild(item);
    wrapper.appendChild(editArea);
    gameListPanelEl.appendChild(wrapper);
  });

  // 绑定编辑区域事件
  if (expandedGameId) {
    bindEditEvents(expandedGameId);
  }
}

// === 拖拽排序事件处理 ===

function handleDragStart(e) {
  const item = e.target.closest('.settings-game-item');
  if (!item) return;
  dragSrcGameId = settingsGames.find(g => g.id === item.dataset.gameId)?.id;
  if (!dragSrcGameId) return;

  item.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragSrcGameId);
  // 设置拖拽图像为半透明
  setTimeout(() => { if (item.classList.contains('dragging')) item.style.opacity = '0.4'; }, 0);
}

function handleDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';

  const item = e.target.closest('.settings-game-item');
  if (!item) return;
  const gameId = item.dataset.gameId;
  if (!gameId || gameId === dragSrcGameId) return;

  // 清除之前的指示器
  document.querySelectorAll('.settings-game-item').forEach(el => el.classList.remove('drop-above', 'drop-below'));

  // 根据鼠标位置决定插入上方还是下方
  const rect = item.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  if (e.clientY < midY) {
    item.classList.add('drop-above');
  } else {
    item.classList.add('drop-below');
  }
}

async function handleDrop(e) {
  e.preventDefault();
  const item = e.target.closest('.settings-game-item');
  if (!item) return;
  const targetId = item.dataset.gameId;
  if (!targetId || targetId === dragSrcGameId) return;

  const games = [...settingsGames];
  const srcIdx = games.findIndex(g => g.id === dragSrcGameId);
  let targetIdx = games.findIndex(g => g.id === targetId);
  if (srcIdx === -1 || targetIdx === -1) return;

  // 移除源项
  const [moved] = games.splice(srcIdx, 1);
  // 移除后调整目标索引
  if (srcIdx < targetIdx) targetIdx--;

  // 根据鼠标位置决定插入上方还是下方
  const rect = item.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const insertIdx = e.clientY < midY ? targetIdx : targetIdx + 1;

  games.splice(insertIdx, 0, moved);

  // 更新本地状态和服务器
  settingsGames = games;
  const orderedIds = games.map(g => g.id);

  try {
    await window.electronAPI.reorderGames(orderedIds);
  } catch (err) {
    alert('保存排序失败：' + err.message);
  }

  renderSettingsGames();
}

function handleDragEnd(e) {
  const item = e.target.closest('.settings-game-item');
  if (item) {
    item.classList.remove('dragging');
    item.style.opacity = '';
  }
  // 清除所有指示器
  document.querySelectorAll('.settings-game-item').forEach(el => {
    el.classList.remove('drop-above', 'drop-below');
  });
  dragSrcGameId = null;
}

// === 编辑表单（名称、exe、安装目录、封面/背景/视频/媒体目录） ===
function formatAddedAt(isoString) {
  const date = new Date(isoString);
  return Number.isNaN(date.getTime()) ? '未知' : date.toLocaleDateString('zh-CN');
}

function buildEditFormHTML(game) {
  return `
    <div class="settings-edit-form">
      <div class="settings-field">
        <label>游戏名称</label>
        <input type="text" id="edit-name-${game.id}" value="${escapeAttr(game.name)}" class="settings-input">
      </div>
      <div class="settings-field">
        <label>可执行文件路径</label>
        <div class="settings-path-row">
          <input type="text" id="edit-exe-${game.id}" value="${escapeAttr(game.exePath)}" class="settings-input" readonly>
          <button class="settings-browse-btn" data-target="exe-${game.id}">浏览</button>
          <button class="settings-scan-btn" data-target="exe-${game.id}">扫描文件夹</button>
        </div>
      </div>
      <div class="settings-field">
        <label>安装目录（用于"打开目录"按钮）</label>
        <div class="settings-path-row">
          <input type="text" id="edit-install-dir-${game.id}" value="${escapeAttr(game.installDir || '')}" class="settings-input" readonly placeholder="未设置">
          <button class="settings-browse-btn" data-target="install-dir-${game.id}">浏览</button>
        </div>
      </div>
      <div class="settings-field">
        <label>自定义图标（可选，留空则用 exe 图标）</label>
        <div class="settings-path-row">
          <input type="text" id="edit-cover-${game.id}" value="${escapeAttr(game.coverPath || '')}" class="settings-input" readonly placeholder="未设置">
          <button class="settings-browse-btn" data-target="cover-${game.id}" data-game-id="${game.id}">浏览</button>
          <button class="settings-icon-btn" data-game-id="${game.id}" data-exe-path="${escapeAttr(game.exePath)}">提取图标</button>
        </div>
      </div>
      <div class="settings-field">
        <label>封面图（16:9）</label>
        <div class="settings-path-row">
          <input type="text" id="edit-bg-${game.id}" value="${escapeAttr(game.backgroundPath || '')}" class="settings-input" readonly placeholder="未设置">
          <button class="settings-browse-btn" data-target="bg-${game.id}">浏览</button>
        </div>
      </div>
      <div class="settings-field">
        <label>背景视频</label>
        <div class="settings-path-row">
          <input type="text" id="edit-video-${game.id}" value="${escapeAttr(game.videoPath || '')}" class="settings-input" readonly placeholder="未设置（可播放 MP4/WebM）">
          <button class="settings-browse-btn" data-target="video-${game.id}">浏览</button>
        </div>
      </div>
      <div class="settings-field">
        <label>媒体目录（可循环切换）</label>
        <div class="settings-path-row">
          <input type="text" id="edit-media-${game.id}" value="${escapeAttr(game.mediaDir || '')}" class="settings-input" readonly placeholder="设置后，该目录下的图片/视频可左右箭头切换">
          <button class="settings-browse-btn" data-target="media-${game.id}">浏览</button>
        </div>
      </div>
      <div class="settings-field">
        <label>游戏信息</label>
        <div class="settings-stats">
          <span>添加于 ${formatAddedAt(game.addedAt)}</span>
          <span>总游玩时长 ${formatPlayTime(game.totalPlayTime) || '无'}</span>
          <span>上次游玩 ${formatLastPlayed(game.lastPlayedAt)}</span>
        </div>
      </div>
      <div class="settings-edit-actions">
        <button class="settings-save-btn" data-game-id="${game.id}">保存修改</button>
        <button class="settings-delete-btn" data-game-id="${game.id}">删除游戏</button>
      </div>
    </div>
  `;
}

function bindEditEvents(gameId) {
  // 浏览按钮
  document.querySelectorAll(`.settings-browse-btn`).forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const field = btn.dataset.target;

      try {
        if (field.startsWith('exe-')) {
          const path = await window.electronAPI.selectExeFile();
          if (path) {
            document.getElementById(`edit-exe-${gameId}`).value = path;
            // 清空安装目录，让主进程按新 exe 重新推断
            const installDirEl = document.getElementById(`edit-install-dir-${gameId}`);
            if (installDirEl) installDirEl.value = '';
          }
        } else if (field.startsWith('install-dir-')) {
          const path = await window.electronAPI.selectFolder();
          if (path) document.getElementById(`edit-install-dir-${gameId}`).value = path;
        } else if (field.startsWith('cover-')) {
          const path = await window.electronAPI.selectCoverFile();
          if (path) document.getElementById(`edit-cover-${gameId}`).value = path;
        } else if (field.startsWith('bg-')) {
          const path = await window.electronAPI.selectBackgroundFile();
          if (path) document.getElementById(`edit-bg-${gameId}`).value = path;
        } else if (field.startsWith('video-')) {
          const path = await window.electronAPI.selectVideoFile();
          if (path) document.getElementById(`edit-video-${gameId}`).value = path;
        } else if (field.startsWith('media-')) {
          const path = await window.electronAPI.selectMediaDir();
          if (path) document.getElementById(`edit-media-${gameId}`).value = path;
        }
      } catch (err) {
        alert('选择路径失败：' + err.message);
      }
    });
  });

  // 提取图标按钮
  document.querySelectorAll(`.settings-icon-btn[data-game-id="${gameId}"]`).forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.gameId;
      const exePath = btn.dataset.exePath;
      btn.textContent = '提取中...';
      btn.disabled = true;

      try {
        const iconPath = await window.electronAPI.extractExeIcon(id, exePath);
        btn.textContent = iconPath ? '✓ 已提取' : '提取失败';
        if (iconPath) {
          await window.electronAPI.updateGame(id, { iconPath });
          const idx = settingsGames.findIndex(g => g.id === id);
          if (idx !== -1) settingsGames[idx].iconPath = iconPath;
          renderSettingsGames();
        }
      } catch (err) {
        btn.textContent = '提取失败';
        console.error('提取图标失败：', err);
      } finally {
        btn.disabled = false;
        // 成功提取会触发重新渲染，此时旧按钮已脱离文档，无需再改文案
        if (btn.isConnected) {
          setTimeout(() => { btn.textContent = '提取图标'; }, 2000);
        }
      }
    });
  });

  // 扫描文件夹按钮 → 选择文件夹 → 扫描 exe → 自动填充
  document.querySelectorAll(`.settings-scan-btn`).forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();

      try {
        const folderPath = await window.electronAPI.selectFolder();
        if (!folderPath) return;

        const result = await window.electronAPI.scanFolderExe(folderPath);
        if (result.error) {
          alert('扫描失败：' + result.error);
          return;
        }

        const exes = result.exes || [];
        if (exes.length === 0) {
          alert('未在文件夹中找到 .exe 文件');
          return;
        }

        let exePath;
        if (exes.length === 1) {
          exePath = exes[0];
        } else {
          exePath = await showExePickerDialog(exes);
          if (!exePath) return;
        }

        document.getElementById(`edit-exe-${gameId}`).value = exePath;
        const installDirEl = document.getElementById(`edit-install-dir-${gameId}`);
        if (installDirEl) installDirEl.value = '';
      } catch (err) {
        alert('扫描失败：' + err.message);
      }
    });
  });

  // 保存按钮
  const saveBtn = document.querySelector(`.settings-save-btn[data-game-id="${gameId}"]`);
  if (saveBtn) {
    saveBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await saveGameEdit(gameId);
    });
  }

  // 删除按钮
  document.querySelectorAll(`.settings-delete-btn[data-game-id="${gameId}"]`).forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteGame(gameId);
    });
  });
}

// === 保存 ===
async function saveGameEdit(gameId) {
  const nameEl = document.getElementById(`edit-name-${gameId}`);
  const exeEl = document.getElementById(`edit-exe-${gameId}`);
  const installDirEl = document.getElementById(`edit-install-dir-${gameId}`);
  const coverEl = document.getElementById(`edit-cover-${gameId}`);
  const bgEl = document.getElementById(`edit-bg-${gameId}`);
  const videoEl = document.getElementById(`edit-video-${gameId}`);
  const mediaEl = document.getElementById(`edit-media-${gameId}`);

  const updates = {};
  if (nameEl) updates.name = nameEl.value.trim() || '未命名游戏';
  if (exeEl) updates.exePath = exeEl.value.trim();
  if (installDirEl) updates.installDir = installDirEl.value.trim();
  if (coverEl) updates.coverPath = coverEl.value.trim();
  if (bgEl) updates.backgroundPath = bgEl.value.trim();
  if (videoEl) updates.videoPath = videoEl.value.trim();
  if (mediaEl) updates.mediaDir = mediaEl.value.trim();

  let savedGame = null;
  try {
    savedGame = await window.electronAPI.updateGame(gameId, updates);
  } catch (err) {
    alert('保存失败：' + err.message);
    return;
  }

  const idx = settingsGames.findIndex(g => g.id === gameId);
  if (idx !== -1) {
    // 优先用主进程返回值（可能补全了 installDir 等推断字段）
    settingsGames[idx] = savedGame || { ...settingsGames[idx], ...updates };
  }

  expandedGameId = null;
  renderSettingsGames();
}

// === 删除 ===
async function deleteGame(gameId) {
  const game = settingsGames.find(g => g.id === gameId);
  if (!game) return;

  const confirmed = confirm(`确认删除游戏「${game.name}」？\n\n这将移除该游戏的所有数据（不会删除游戏文件本身）。`);
  if (!confirmed) return;

  try {
    await window.electronAPI.removeGame(gameId);
  } catch (err) {
    alert('删除失败：' + err.message);
    return;
  }

  settingsGames = settingsGames.filter(g => g.id !== gameId);
  expandedGameId = null;
  renderSettingsGames();

  if (!settingsGames.length) {
    setTimeout(() => closeSettingsPanel(), 400);
  }
}
