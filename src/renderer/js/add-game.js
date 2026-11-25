/**
 * 添加游戏流程：选择文件夹 → 自动扫描 exe → 添加游戏 → 提取图标
 */
async function openAddGameDialog() {
  try {
    // 1. 选择游戏文件夹
    const folderPath = await window.electronAPI.selectFolder();
    if (!folderPath) return;

    // 2. 扫描文件夹中的 exe 文件
    const result = await window.electronAPI.scanFolderExe(folderPath);
    if (result.error) {
      alert('扫描文件夹失败：' + result.error);
      return;
    }

    const exes = result.exes || [];
    let exePath;

    if (exes.length === 0) {
      alert('未在文件夹中找到 .exe 文件，请手动选择');
      exePath = await window.electronAPI.selectExeFile();
      if (!exePath) return;
    } else if (exes.length === 1) {
      exePath = exes[0];
    } else {
      exePath = await showExePickerDialog(exes);
      if (!exePath) return;
    }

    // 3. 添加游戏（主进程负责去重与校验）
    const added = await window.electronAPI.addGame(exePath);
    if (!added) return;

    if (added.error) {
      alert(added.error);
      if (added.game && added.game.id) {
        selectedGameId = added.game.id;
        await refreshFromStore();
      }
      return;
    }

    // 用文件夹名作为游戏名（exe 名经常带版本号/后缀）
    const folderName = folderPath.split(/[\\/]/).filter(Boolean).pop();
    if (folderName && folderName !== added.name) {
      await window.electronAPI.updateGame(added.id, { name: folderName });
    }

    // 图标提取失败不阻塞添加流程
    try {
      const iconPath = await window.electronAPI.extractExeIcon(added.id, exePath);
      if (iconPath) {
        await window.electronAPI.updateGame(added.id, { iconPath });
      }
    } catch (err) {
      console.error('提取图标失败：', err);
    }

    selectedGameId = added.id;
    await refreshFromStore();
  } catch (err) {
    alert('添加游戏失败：' + err.message);
  }
}

/**
 * 多 exe 选择弹窗（支持 Esc 关闭、键盘选择）
 * @param {string[]} exePaths
 * @returns {Promise<string|null>} 选中的 exe 路径
 */
function showExePickerDialog(exePaths) {
  return new Promise((resolve) => {
    let settled = false;

    const overlay = document.createElement('div');
    overlay.style.cssText = `
      position: fixed; inset: 0; z-index: 100;
      background: rgba(0,0,0,0.4); backdrop-filter: blur(6px);
      display: flex; align-items: center; justify-content: center;
    `;

    const items = exePaths.map((exe) => {
      const fileName = exe.split(/[\\/]/).pop();
      return `
        <div class="exe-pick-item" role="button" tabindex="0" data-path="${escapeAttr(exe)}" style="
          padding: 10px 14px; border-radius: 8px; cursor: pointer;
          margin-bottom: 6px; transition: background 0.15s;
          color: var(--text); font-size: 13px;
        ">
          ${escapeHTML(fileName)}
          <div style="font-size:11px;color:var(--text-light);margin-top:2px;">${escapeHTML(exe)}</div>
        </div>`;
    }).join('');

    const dialog = document.createElement('div');
    dialog.style.cssText = `
      background: rgba(255,255,255,0.85); backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(255,255,255,0.5); border-radius: 14px;
      padding: 20px; width: 420px; max-height: 360px; overflow-y: auto;
      box-shadow: 0 12px 48px rgba(0,0,0,0.3);
    `;
    dialog.innerHTML = `
      <div style="font-weight:700;font-size:15px;margin-bottom:12px;color:var(--text);">
        找到 ${exePaths.length} 个可执行文件，请选择启动程序
      </div>
      ${items}
      <button id="exe-pick-cancel" type="button" style="
        margin-top: 8px; padding: 8px 16px; border: 1px solid rgba(0,0,0,0.1);
        border-radius: 8px; background: transparent; color: var(--text-light);
        font-size: 13px; cursor: pointer; width: 100%;
      ">取消</button>
    `;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') close(null);
    };

    const close = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      resolve(value);
    };

    document.addEventListener('keydown', onKeyDown);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    dialog.querySelectorAll('.exe-pick-item').forEach(item => {
      item.addEventListener('mouseenter', () => { item.style.background = 'rgba(102,126,234,0.12)'; });
      item.addEventListener('mouseleave', () => { item.style.background = ''; });
      item.addEventListener('click', () => close(item.dataset.path));
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          close(item.dataset.path);
        }
      });
    });

    dialog.querySelector('#exe-pick-cancel').addEventListener('click', () => close(null));
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(null);
    });

    const firstItem = dialog.querySelector('.exe-pick-item');
    if (firstItem) firstItem.focus();
  });
}
