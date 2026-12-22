# Star Launcher

第三方游戏启动器 —— 极简玻璃拟态风格。用于管理本机已安装的游戏：添加游戏、抓取 exe 图标、设置封面/背景视频、一键启动并记录游玩时长。

> **当前版本：v1.2.4**（2026-11-26，Windows x64） · 构建产物见 `dist/`
> 这是一个本地游戏库管理器，不包含游戏下载 / 自动更新功能，也不联网。

## 功能特性

- **游戏库管理**：选择文件夹自动扫描 `.exe`（顶层 + 一层子目录），多 exe 时弹窗选择；支持重命名、删除、拖拽排序
- **图标与封面**：从 exe 提取图标；支持自定义图标、16:9 封面图、背景视频、媒体目录轮播
- **游戏启动**：直接启动 `.exe`（失败时回退 ShellExecute），按 PID 与 Java 代理进程（`javaw` / `java`）监控退出，累计游玩时长；兼容 HMCL 等“引导进程秒退”的启动器
- **停止游戏**：按本次跟踪到的 PID 结束游戏进程树（PID 缺失时才回退镜像名）
- **沉浸式 UI**：无边框窗口、玻璃拟态、Hero 封面区、右侧滑出设置面板
- **键盘可用**：↑/↓ 切换游戏，←/→ 切换背景媒体，Esc 关闭设置/弹窗
- **数据安全**：原子写入、`.bak` 备份、损坏文件自动隔离恢复
- **运行日志**：统一日志（时间 / 级别 / 模块 / 说明），控制台 + 按天文件滚动，保留 7 天；覆盖启动、窗口生命周期、数据读写、游戏启动停止、异常与退出

## 版本进度

| 版本 | 日期 | 状态 | 内容 |
| --- | --- | --- | --- |
| **v1.2.4** | 2026-11-26 | ✅ 已构建 | 代码审查问题修复、启动 PID 跟踪、打包链路修复 |
| v1.2.3 | 2026-08 | 历史版本 | 玻璃拟态 UI；后续移除了内置更新系统 |

## 更新日志

### 未发布改动（2026-12）

- **运行日志**：新增 `src/main/logger.js`，覆盖启动、窗口生命周期、数据读写、游戏启动 / 停止、异常与退出；渲染层异常上报落盘；日志写入失败不影响主流程
- **HMCL 等引导型启动器**：进程跟踪纳入 `javaw.exe` / `java.exe`，修复“实际已启动却提示启动失败”的误报；极端情况下启动动作成功但无法跟踪时不再误报失败（该次不记录时长）
- **软件渲染降级**：检测到 `--disable-gpu` 时自动关闭毛玻璃（`no-gpu`），修复打开设置面板卡顿
- **测试**：新增 `test/game-launcher.test.js`（5 个场景，含 HMCL 引导进程秒退）

### v1.2.4（2026-11-26）

修复（代码审查 P0–P3）：

- **持久化**：原子写入、`.bak` 备份、损坏 JSON 隔离与恢复；增加单实例锁
- **启动 / 停止**：修正假的“停止”按钮、重复启动、退出事件丢失；按本次启动的 PID 跟踪，避免同名进程误判
- **路径与安全**：`file://` 空格/`#`/`?` 编码、HTML 属性转义、图标路径校验、导航拦截、CSP 收紧
- **体验**：窗口位置/最大化恢复、空库与媒体轮播清理、键盘焦点守卫、设置面板焦点归还
- **打包**：修复产物名含空格时 zip 静默失败的问题，统一为无空格 artifactName

工程：

- 新增 `test/path-utils.test.js`、`test/store.test.js` 与 GitHub Actions CI
- 补充 `LICENSE`，README 与当前功能对齐

### v1.2.3

- 玻璃拟态 UI；移除内置更新系统，保留游戏库与启动能力（历史版本）

## 技术栈

- Electron 22（Chromium 108 / Node 16）
- 原生 JavaScript（无前端框架、无打包器）
- CSS 玻璃拟态 + 设计令牌
- electron-builder（Windows portable exe / zip）

## 项目结构

```
src/
├── main/                  # 主进程
│   ├── index.js           # 入口、窗口、IPC handlers、单实例
│   ├── store.js           # 数据持久化（JSON，原子写 + 备份）
│   ├── path-utils.js      # 安装目录推断（可单测）
│   ├── logger.js          # 运行日志（控制台 + 按天文件滚动）
│   └── game-launcher.js   # 游戏启动 / 停止 / 进程监控 / 时长统计
├── preload/
│   └── preload.js         # contextBridge 暴露面（sandbox）
└── renderer/              # 渲染层
    ├── index.html
    ├── css/               # style.css（布局/令牌） + glass.css（Hero 玻璃质感）
    └── js/                # util / library / detail / add-game / settings / app
test/
├── path-utils.test.js      # 安装目录推断
├── store.test.js           # 持久化：增删改、时长、损坏恢复、排序
└── game-launcher.test.js   # 启动进程跟踪判定（5 场景，含 HMCL 引导进程秒退）
```

## 快速开始

```bash
npm install
npm start
```

> 部分 Windows 环境（尤其是升级过 Electron 缓存或使用漫游配置时）可能报
> `Unable to move the cache: 拒绝访问 (0x5)` / `GPU process isn't usable`。
> 这是 Electron 22 的缓存迁移问题，可改用软件渲染启动：
>
> ```bash
> npm start -- --disable-gpu
> ```

## 测试

```bash
npm test
```

当前测试覆盖安装目录推断（10 例）、store 的增删改 / 游玩时长 / 损坏恢复 / 排序，以及启动进程跟踪判定（5 场景，含 HMCL 引导进程秒退）；使用 Node 内置 `assert`，不需要额外依赖。

## 打包

```bash
npm run build
```

产物输出到 `dist/`（Windows x64）：

| 文件 | 类型 | 大小 |
| --- | --- | --- |
| `Star-Launcher-1.2.4-x64.exe` | portable 单文件，双击即用 | 60.71 MB |
| `Star-Launcher-1.2.4-x64.zip` | 解包版 | 90.76 MB |

SHA256：

```text
302AA6327411D5EFA3CA7E9D2EA40C9CA88AD5B2FBCC3886566F227D2AC19C36  Star-Launcher-1.2.4-x64.exe
BAEFE40488D28F4E44CF1883AAEFE065510A35D9AC30732AFA439F5E6D853161  Star-Launcher-1.2.4-x64.zip
```

> 产物名刻意不含空格：当前构建环境的 `7za` 包装脚本会按空格拆分参数，含空格的 zip 文件名会导致构建静默失败。
> `dist/` 中同时保留 v1.2.3 旧产物及其快捷方式，未删除。

## 数据与路径

- 游戏库 / 窗口设置：`%APPDATA%\star-launcher\data\library.json`
- 提取的图标：`%APPDATA%\star-launcher\icons\<gameId>.png`
- 运行日志：`%APPDATA%\star-launcher\logs\star-launcher-YYYY-MM-DD.log`（按天滚动，保留 7 天）
- 写入采用临时文件 + 原子替换；每次写入前保留上一版 `library.json.bak`；损坏文件会被重命名为 `library.json.corrupt-<时间戳>` 并通过 `.bak` 恢复。

## 已知限制

- **仅支持 Windows**：进程检测、启动、停止依赖 `tasklist` / `taskkill`。
- **仅支持 `.exe`**：`.bat` / `.lnk` 无法可靠监控进程，添加与启动时会被拒绝。
- **进程跟踪基于本次启动的 PID 与 Java 代理进程**：启动前会快照跟踪名单（exe 名 + `javaw.exe` / `java.exe`），只跟踪本次新出现的进程；如果程序把工作交给启动前已存在的同名实例（例如单实例 Notepad），会被判定为“启动后立即退出”。无法跟踪到进程时会按启动成功处理（不误报失败），但该次运行不记录时长。
- **关闭启动器会停止计时**：退出前会把已游玩时长写入记录；启动器关闭后游戏继续运行时，剩余时长不再统计（当前没有托盘常驻）。
- **重启后不识别已运行的游戏**：运行状态只保存在内存中；启动器重启后需要重新启动游戏才能继续跟踪（重启前请先在界面里点"停止"或等待游戏退出）。
- **软件渲染下自动关闭毛玻璃**：使用 `--disable-gpu` 时自动降级 `backdrop-filter`（`no-gpu`）以消除设置面板卡顿，视觉上会略失去玻璃模糊效果。
- **无自动更新**：启动器自身没有更新通道，也没有代码签名，Windows 可能提示 SmartScreen。
- **Electron 22 已停止维护**：升级到受支持版本需要单独回归（沙箱、backdrop-filter 性能、打包配置），未包含在本次修复中。
- **安装目录为启发式推断**：`Binaries/Win64`、`Binaries/Win32` 等布局会自动上溯；其它布局请在设置面板中手动指定。

## License

MIT，详见 [LICENSE](LICENSE)。
