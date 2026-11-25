const path = require('path').win32;

/**
 * 从可执行文件路径推断游戏安装根目录。
 *
 * Windows 专用，使用 path.win32 保证在其它平台跑单测时行为一致。
 * 常见布局：
 *   C:\Games\Foo\Binaries\Win64\Foo.exe  -> C:\Games\Foo
 *   C:\Games\Foo\Binaries\Foo.exe        -> C:\Games\Foo
 *   C:\Games\Foo\Foo.exe                 -> C:\Games\Foo
 *
 * 注意：这是启发式推断，设置面板里仍允许用户手动覆盖。
 *
 * @param {string} exePath
 * @returns {string}
 */
function inferInstallDir(exePath) {
  if (!exePath || typeof exePath !== 'string') return '';

  const normalized = exePath.replace(/\\/g, '/');
  const lower = normalized.toLowerCase();
  const exeDir = path.dirname(normalized);

  if (
    lower.includes('/binaries/win64/') ||
    lower.includes('/binaries/win32/') ||
    lower.includes('/binaries/x64/')
  ) {
    return path.resolve(exeDir, '..', '..');
  }
  if (lower.includes('/binaries/')) {
    return path.resolve(exeDir, '..');
  }

  return path.dirname(exePath);
}

module.exports = { inferInstallDir };
