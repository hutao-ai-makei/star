const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

// 用临时目录代替 Electron userData，便于在纯 Node 下测试 store
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'star-store-test-'));
const originalLoad = Module._load;

Module._load = function loadWithElectronStub(request, parent, isMain) {
  if (request === 'electron') {
    return { app: { getPath: () => tempRoot } };
  }
  return originalLoad.call(this, request, parent, isMain);
};

try {
  const store = require('../src/main/store');
  const libraryFile = path.join(tempRoot, 'data', 'library.json');

  // 首次读取创建空库
  assert.deepStrictEqual(store.getAllGames(), [], '初始游戏库应为空');
  assert.ok(fs.existsSync(libraryFile), '应创建 library.json');

  // 添加游戏 + 安装目录推断
  const game = store.addGame({ name: 'Foo', exePath: 'C:\\Games\\Foo\\Binaries\\Win64\\Foo.exe' });
  assert.ok(game.id, '应生成 id');
  assert.strictEqual(game.installDir, 'C:\\Games\\Foo', '安装目录推断错误');
  assert.strictEqual(store.getAllGames().length, 1, '添加后应有 1 个游戏');

  // 更新：白名单外字段（id）不可被修改
  const updated = store.updateGame(game.id, { name: 'Bar', id: 'hacked-id' });
  assert.strictEqual(updated.name, 'Bar', 'name 应更新');
  assert.strictEqual(updated.id, game.id, 'id 不应被 updateGame 修改');

  // 修改 exe 且不传 installDir 时应重新推断
  const moved = store.updateGame(game.id, { exePath: 'D:\\Games\\Bar\\Bar.exe' });
  assert.strictEqual(moved.installDir, 'D:\\Games\\Bar', 'exe 改变后应重新推断安装目录');

  // 记录游玩时长
  const played = store.recordPlaytime(game.id, 12.9);
  assert.strictEqual(played.totalPlayTime, 12, '时长应取整累加');
  assert.ok(played.lastPlayedAt, '应记录最后游玩时间');
  assert.strictEqual(store.recordPlaytime(game.id, 8).totalPlayTime, 20, '时长应累加');

  // 设置白名单
  const settings = store.updateSettings({ windowWidth: 1000, evil: 'x' });
  assert.strictEqual(settings.windowWidth, 1000, '窗口宽度应保存');
  assert.strictEqual(settings.evil, undefined, '非白名单设置应被忽略');
  assert.strictEqual(store.getSettings().windowHeight, 600, '缺失设置应回落到默认值');

  // 损坏主文件：应从 .bak 恢复并隔离坏文件
  assert.ok(fs.existsSync(`${libraryFile}.bak`), '写入后应保留 .bak');
  fs.writeFileSync(libraryFile, '{ broken json', 'utf-8');

  const recovered = store.getAllGames();
  assert.strictEqual(recovered.length, 1, '应从 .bak 恢复游戏库');
  assert.strictEqual(recovered[0].name, 'Bar', '.bak 内容应为上一次成功写入的版本');

  const corruptFiles = fs.readdirSync(path.join(tempRoot, 'data'))
    .filter(name => name.includes('.corrupt-'));
  assert.strictEqual(corruptFiles.length, 1, '损坏文件应被重命名保留');

  // 排序与删除
  const second = store.addGame({ name: 'Baz', exePath: 'C:\\Games\\Baz\\Baz.exe' });
  store.reorderGames([second.id, game.id]);
  assert.deepStrictEqual(
    store.getAllGames().map(item => item.id),
    [second.id, game.id],
    '排序应按传入顺序生效'
  );

  const removed = store.removeGame(game.id);
  assert.strictEqual(removed.id, game.id, 'removeGame 应返回被删除的记录');
  assert.strictEqual(store.getAllGames().length, 1, '删除后应只剩 1 个游戏');

  // 删除后再添加，sortOrder 不能与现有条目冲突
  const third = store.addGame({ name: 'Qux', exePath: 'C:\\Games\\Qux\\Qux.exe' });
  const orders = store.getAllGames().map(item => item.sortOrder);
  assert.strictEqual(new Set(orders).size, orders.length, 'sortOrder 不应重复');
  assert.strictEqual(third.sortOrder, 1, '新增条目应取最大 sortOrder + 1');

  console.log('store: all assertions passed');
} finally {
  Module._load = originalLoad;
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
