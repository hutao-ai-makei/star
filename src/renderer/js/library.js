/**
 * 渲染左侧图标栏
 * @param {HTMLElement} containerEl - #game-list 元素
 * @param {Array} games - 游戏列表
 * @param {string} selectedId - 当前选中的游戏 ID
 * @param {Function} onSelect - 选中回调 (id) => void
 */
function renderLibrary(containerEl, games, selectedId, onSelect) {
  containerEl.innerHTML = '';

  games.forEach(game => {
    const el = document.createElement('div');
    el.className = 'game-icon' + (game.id === selectedId ? ' selected' : '');
    el.title = game.name;
    // 可聚焦、可键盘激活，配合 glass.css 的 .game-icon:focus-visible
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', game.name || '游戏');
    if (game.id === selectedId) {
      el.setAttribute('aria-current', 'true');
    }

    // 图标优先使用 exe 提取的 iconPath；其次自定义 coverPath；最后兜底 emoji
    if (game.iconPath) {
      el.style.backgroundImage = cssFileUrl(game.iconPath);
    } else if (game.coverPath) {
      el.style.backgroundImage = cssFileUrl(game.coverPath);
    } else {
      el.textContent = '🎮';
    }

    el.addEventListener('click', () => onSelect(game.id));
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(game.id);
      }
    });

    containerEl.appendChild(el);
  });
}
