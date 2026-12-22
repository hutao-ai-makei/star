/**
 * game-launcher 启动进程跟踪逻辑的单元测试。
 *
 * 通过 Module._load 拦截 electron / child_process，用可控的 tasklist 输出
 * 模拟不同进程场景，验证 waitForTrackedProcess 的判定逻辑：
 *   1. spawn 的 pid 存活 → 直接命中（不依赖镜像名）
 *   2. HMCL 引导进程秒退 + javaw 出现 → 跟踪到 javaw（核心修复场景）
 *   3. javaw 已在启动前快照中 → 不误认
 *   4. 无可跟踪进程 → 返回 null
 *   5. listProcesses 对 tasklist 输出的解析（大小写不敏感、精确匹配镜像名）
 *
 * 运行：node test/game-launcher.test.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { promisify } = require('util');

// 加速轮询（默认 1000ms → 1ms），避免测试等待
process.env.STAR_POLL_INTERVAL_MS = '1';

// === 可控的 tasklist mock ===
const state = {
  // 镜像名 -> 存活 pid 列表（listProcesses 据此返回）
  nameToPids: {},
  // 存活 pid 集合（isPidRunning 据此判断）
  alivePids: new Set(),
  // 若设置，execFile 直接返回该原始 stdout（用于测 listProcesses 的解析）
  rawOverride: null,
};

function buildTasklistOutput(args) {
  if (state.rawOverride !== null) return state.rawOverride;

  const nameFilter = args.find(a => typeof a === 'string' && a.startsWith('IMAGENAME eq '));
  const pidFilter = args.find(a => typeof a === 'string' && a.startsWith('PID eq '));

  if (nameFilter) {
    const name = nameFilter.slice('IMAGENAME eq '.length);
    const pids = (state.nameToPids[name] || []).filter(pid => state.alivePids.has(pid));
    return pids.map(pid => `"${name}","${pid}","Console","1","100 K"`).join('\r\n');
  }
  if (pidFilter) {
    const pid = Number(pidFilter.slice('PID eq '.length));
    return state.alivePids.has(pid) ? `"prog.exe","${pid}","Console","1","100 K"` : '';
  }
  return '';
}

function mockExecFile(cmd, args, options, callback) {
  process.nextTick(() => callback(null, buildTasklistOutput(args), ''));
}
// child_process.execFile 的 promisify 会走自定义实现，resolve { stdout, stderr }
mockExecFile[promisify.custom] = (cmd, args, options) =>
  Promise.resolve({ stdout: buildTasklistOutput(args), stderr: '' });

// === 拦截 require ===
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'star-launcher-test-'));
const originalLoad = Module._load;
Module._load = function loadWithStubs(request, parent, isMain) {
  if (request === 'electron') {
    return { shell: { openPath: async () => '' }, app: { getPath: () => tempRoot } };
  }
  if (request === 'child_process') {
    return { spawn: () => ({ on: () => {}, unref: () => {}, pid: 999 }), execFile: mockExecFile };
  }
  return originalLoad.call(this, request, parent, isMain);
};

async function run() {
  try {
    const { _test } = require('../src/main/game-launcher');
    const { waitForTrackedProcess, listProcesses } = _test;

    // 场景 1：spawn 的 pid 存活 → 直接命中（不依赖镜像名）
    state.rawOverride = null;
    state.nameToPids = {};
    state.alivePids = new Set([999]);
    let r = await waitForTrackedProcess(['HMCL.exe', 'javaw.exe', 'java.exe'], 999, new Set());
    assert.deepStrictEqual(r, { name: 'HMCL.exe', pid: 999 }, 'spawn pid 存活时应直接命中');

    // 场景 2：HMCL 引导进程秒退 + javaw 出现 → 跟踪到 javaw（核心修复场景）
    state.nameToPids = { 'javaw.exe': [1001], 'java.exe': [] };
    state.alivePids = new Set([1001]); // 999 不在 → spawn 已退出
    r = await waitForTrackedProcess(['HMCL.exe', 'javaw.exe', 'java.exe'], 999, new Set());
    assert.deepStrictEqual(r, { name: 'javaw.exe', pid: 1001 }, 'wrapper 秒退时应跟踪到 javaw');

    // 场景 3：javaw 已在启动前快照（用户之前开着的）→ 不误认，返回 null
    state.nameToPids = { 'javaw.exe': [1001], 'java.exe': [] };
    state.alivePids = new Set([1001]);
    r = await waitForTrackedProcess(['HMCL.exe', 'javaw.exe', 'java.exe'], 999, new Set([1001]));
    assert.strictEqual(r, null, 'baseline 中已有的 javaw 不应被误认');

    // 场景 4：无可跟踪进程 → null（即"启动动作成功但无法跟踪"的兜底触发条件）
    state.nameToPids = {};
    state.alivePids = new Set();
    r = await waitForTrackedProcess(['HMCL.exe', 'javaw.exe', 'java.exe'], 999, new Set());
    assert.strictEqual(r, null, '无可跟踪进程时应返回 null');

    // 场景 5：listProcesses 对 tasklist 输出的解析（大小写不敏感、精确匹配镜像名、过滤无关进程）
    state.rawOverride = [
      '"Javaw.exe","2001","Console","1","100 K"',
      '"javaw.exe","2002","Console","1","100 K"',
      '"notepad.exe","2003","Console","1","100 K"',
    ].join('\r\n');
    const procs = await listProcesses('javaw.exe');
    assert.deepStrictEqual(
      procs,
      [{ name: 'Javaw.exe', pid: 2001 }, { name: 'javaw.exe', pid: 2002 }],
      'listProcesses 应大小写不敏感匹配且排除无关进程'
    );

    console.log('game-launcher: all assertions passed');
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('game-launcher.test.js 失败：', err);
  process.exit(1);
});
