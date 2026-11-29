# ext-unkernel 页面整体架构、布局与菜单重构设计方案

- **文档状态**：已完成实施与自动化验证（待浏览器端人工核验）
- **目标对象**：`ext-unkernel`（GoDesk / Extension Host 纯 Web 前端 Linux 插件）
- **关联文档**：[规格说明书](specs/ext-unkernel.md) · [可行性评估](feasibility-assessment.md) · [术语表](../GLOSSARY.md)

---

## 1. 设计背景与核心目标

### 1.1 现状痛点梳理

基于对当前实现（[App.tsx](../src/App.tsx)、[TopBar.tsx](../src/components/TopBar.tsx)、[BootSplash.tsx](../src/components/BootSplash.tsx)、[SettingsDialog.tsx](../src/components/SettingsDialog.tsx)、[FileBrowserDialog.tsx](../src/components/FileBrowserDialog.tsx)）的审阅，现有 UI 存在四个结构性问题：

1. **顶部栏过载且易折行**：品牌标识、镜像下拉框、4 个生命周期按钮（启动/关机/强停/刷盘）、5 个工具弹窗按钮以及状态徽章全部平铺在 `.topbar` 一行中，在 GoDesk 常规窗口宽度下极易折行，且“+ 新终端”按钮与下方 `TerminalTabs` 的 `+` 按钮功能重复。
2. **工具入口全部阻塞主区**：文件浏览与文本编辑、端口预览、存储管理均采用居中遮罩弹窗（`ModalFrame`），用户无法一边观察终端日志或运行服务，一边浏览目录、调试端口或执行刷盘。
3. **设置弹窗信息墙过长**：[SettingsDialog.tsx](../src/components/SettingsDialog.tsx) 将语言、自定义镜像与源导入、内存与持久化、终端字号与渲染器、Wisp 与 `fetchRoutes`、环境诊断、关于共 7 块内容纵向单列平铺，查找与定位成本高。
4. **空闲态与顶栏信息重复**：在 `idle` / `stopped` 状态下，顶栏展示大量禁用态按钮，同时镜像选择与“启动”按钮在顶栏和 `BootSplash` 卡片中双份出现；另外 `preflight` 仅在点击启动时触发，打开页面无法第一时间感知浏览器 JSPI 就绪度。

### 1.2 约束红线与设计目标

本次重构严格遵守仓库架构边界：

- **纯前端无后端**：仅保留 `entry.web`（`web/index.html`），零 Go/Lua 后端、零 Host API 调用，不修改 GoDesk 核心。
- **相对路径与按需加载**：所有静态资源保持 `./` 相对路径；页面挂载阶段**禁止**自动下载 `unkernel.wasm.gz` 或 `.erofs` 镜像（仅允许零网络请求的同步/本地 `runPreflight()` / `checkSupport()` 特征探测）。
- **零额外 UI 库依赖**：继续保持 `react` + `@wterm/dom` + `unkernel` 极简依赖栈，不引入 Lucide / Tailwind / 组件库等外部包，内置自研轻量线性 SVG 图标，确保前端包维持轻量（目标 < 300 KiB gzip）。
- **保持运行时契约稳定**：不破坏 `src/runtime/*` 对外接口与现有 90+ 项 Vitest 单元测试；保留 V2 预留的 `DisplaySlot` 与 `NoopDisplayAdapter` 挂载点；完整支持 `zh-CN` / `en` 双语切换。

---

## 2. 整体工作台骨架与空间规划

### 2.1 三种核心视口线框

#### A. 运行态 + 左侧分屏侧栏展开（桌面常规窗口 ≥ 760px）

```text
+---------------------------------------------------------------------------------+
| [>_] Unkernel Linux   (●) 运行中  [Alpine Linux]           [刷盘]  [电源 ▾]     | 40px 极简顶栏
+----+--------------------+-------------------------------------------------------+
|    | 文件浏览        ×  | [Console] [Shell 2 ×] [+]           [复制][粘贴][查找] | 34px 终端标签栏
| 📁 |--------------------|-------------------------------------------------------|
|    | / > home > user    |                                                       |
| 🌐 | [↑][+📁][↑传][👁][↻]|  root@alpine:~# ./server                              |
|    |--------------------|  listening on 127.0.0.1:8000                          |
| 💾 | ▸ docs/            |                                                       |
|    | · app.py    1.4KiB |  (支持拖拽上传至 ~/Downloads、Ctrl+Shift+F 搜索、     |
|    | · config.sh  420 B |   Alt+T/W/1..9 标签切换、V2 DisplaySlot 预留)         |
| -- |                    |                                                       |
| ⚙ |                    |                                                       |
+----+--------------------+-------------------------------------------------------+
| 单核 Worker | 内存: 自动 | 网络: Wisp ↓1.2K ↑840B | 盘: 持久化 | ⚠ 运行中 | 中文 | 26px 交互状态栏
+---------------------------------------------------------------------------------+
  48px    340px (260~560)                     flex: 1 (min 320px)
```

#### B. 空闲态（Idle / Stopped）互动式启动台

```text
+---------------------------------------------------------------------------------+
| [>_] Unkernel Linux   (○) 未启动                                   [▶ 启动]     | 40px 极简顶栏
+----+----------------------------------------------------------------------------+
|    |                                                                            |
| 📁 |                 在浏览器中运行独立 Linux 沙箱                              |
|    |                 WebAssembly 内核与本地持久化 · [✓ JSPI 环境就绪]           |
| 🌐 |                                                                            |
|    |   +--------------------+  +--------------------+  +--------------------+   |
| 💾 |   | ✓ Alpine Linux     |  |   Base Shell       |  |   + 添加远程镜像   |   |
|    |   | 内置 · ~4 MiB 分页 |  |   BusyBox · 0 MiB  |  |   配置 .erofs URL  |   |
| -- |   +--------------------+  +--------------------+  +--------------------+   |
| ⚙ |                                                                            |
|    |   [内存: 自动]   [数据盘: 持久化]   [网络: 离线]                           |
|    |                                                                            |
|    |               [ ▶ 启动 Alpine Linux ]    [ 高级设置 ]                      |
+----+----------------------------------------------------------------------------+
| 单核 Worker | 内存: 自动 | 网络: 离线 | 数据盘: 持久化       | 就绪   | 中文    |
+---------------------------------------------------------------------------------+
```

#### C. 窄窗口响应式模式（容器宽度 < 760px）

```text
+---------------------------------------------------+
| [>_] (●) 运行中 [Alpine]       [刷盘] [电源 ▾]    | 40px（<520px 隐藏品牌文字）
+----+----------------------------------------------+
|    |====[ 浮层侧栏 (覆盖于终端之上，带半透明遮罩) ]|
| 📁 | 文件浏览                              [×]    |
| 🌐 | / > home > user                              |
| 💾 | ▸ docs/                                      |
| -- | · app.py                              1.4KiB |
| ⚙ |                                              |
+----+----------------------------------------------+
| 单核 | 内存: 自动 | 离线 | 持久化       | 中文    |
+---------------------------------------------------+
```

### 2.2 空间几何与层级规范

| 区域 | 尺寸与约束 | 行为说明 |
| --- | --- | --- |
| **TopBar** | 固定高度 `40px`，`flex-wrap: nowrap` | 永不折行，严格区分未启动态与运行态操作项，移除重复入口。 |
| **ActivityBar** | 固定宽度 `48px`，纵向 `flex-direction: column` | 左侧永久常驻图标导轨；上部放工具面板（文件/端口/存储），底部放全局设置。 |
| **SidePanel** | 默认宽 `340px`，拖拽范围 `260px`–`560px` | 宽屏（`>= 760px`）下与主工作区左右并排分屏，且动态限制最大宽度保证主工作区至少保留 `320px`；窄屏（`< 760px`）自动切换为紧贴 ActivityBar 右侧的滑出浮层抽屉。 |
| **Workspace** | `flex: 1 1 auto; min-width: 0; min-height: 0` | 上方按需挂载上下文横幅（`snapshotMode` / `temporaryMode` / `snapshot.notice`），主体渲染 `BootSplash`（含启动台与进度）或 `TerminalView` + `DisplaySlot`。 |
| **StatusBar** | 固定高度 `26px` | 底部交互式状态条，点击各项直达对应设置分类或存储面板。 |

---

## 3. 顶部栏与电源菜单设计

### 3.1 左侧上下文信息区

- **品牌标识**：`22×22` 终端标记 + `Unkernel Linux` 名称；容器宽度 `< 520px` 时自动隐藏 `.brand-name` 仅留图标，保障单行不挤压。
- **状态徽章**：保留圆点动画语义（`running` 翠青常亮、`booting/preflight/stopping` 琥珀脉冲、`error/unsupported` 绯红），去除了 `font-variant: small-caps` 的旧样式，改用清晰常规字重。
- **上下文发行版胶囊**：
  - 在 `idle` / `stopped` 状态下**隐藏**（避免与启动台的发行版卡片重复）。
  - 在 `preflight` / `booting` / `running` / `stopping` / `error` 状态下显示当前选定发行版的只读胶囊（例如 `Alpine Linux` 或自定义镜像名，带远程标记提示），悬停可查看镜像源路径。

### 3.2 右侧生命周期操作与 `PowerMenu`

严格依据 `snapshot.status` 渲染对应操作，**不在顶栏堆砌无效的禁用按钮**：

| 状态 | 右侧主操作区内容 |
| --- | --- |
| `idle` / `stopped` | 单一主按钮：`启动` / `重新启动` |
| `error` / `unsupported` | 单一主按钮：`重试启动` / `重新检测` |
| `preflight` / `booting` | 次要危险按钮：`取消启动`（以及辅助图标按钮触发强制中止） |
| `running` | 紧凑图标按钮：`刷盘 (Sync)`（同步中显示旋转微标）+ **`电源 ▾` 下拉菜单** |
| `stopping` | 状态提示胶囊 `正在关机…` + 显式危险按钮：`强制停止` |

**`电源 ▾`（`PowerMenu.tsx`）菜单结构与交互**：

1. **安全关机（Poweroff）**：默认推荐项，副标题简短说明“优雅关闭内核并刷盘”，调用 `onPoweroff()`。
2. **重启实例（Restart）**：安全关机后自动按当前配置重启，调用 `onRestart()`。
3. **分隔线**（视觉隔离破坏性操作）。
4. **强制停止（Force Stop）**：红色警示样式，副标题说明“立即终止 Worker（未刷盘改动可能丢失）”，调用 `onForceStop()`。
- **菜单尾部提示**：小号提示行“关闭 GoDesk 窗口将直接终止 Linux 实例，重要修改请先刷盘或安全关机”。
- **无障碍与键盘支持**：按钮声明 `aria-haspopup="menu"`、`aria-expanded`、`aria-controls`；支持 `Escape` 关闭、点击外部关闭、上下方向键切换菜单项。

---

## 4. 左侧图标导航条与可分屏侧栏

### 4.1 左侧图标导航条（`ActivityBar.tsx`）

宽度固定 `48px`，背景与 TopBar 一致，右边框 `1px solid var(--border)`：

- **上部面板切换组**（`role="tablist"` 或带 `aria-pressed` 的切换按钮组；再次点击当前激活项即收起侧栏）：
  1. **文件（`files`）**：Folder 图标 — 浏览 Guest 目录、上传/下载/管理文件、查看与编辑文本。
  2. **端口（`ports`）**：Globe / Network 图标 — 访问 Guest `127.0.0.1:<port>` HTTP 服务与预览 HTML。
  3. **存储（`storage`）**：HardDrive 图标 — 查看 IndexedDB 配额、申请持久化、手动刷盘及 `.kwsparse.gz` 导入导出/重置。
- **底部全局操作组**（`margin-top: auto`）：
  4. **设置（`settings`）**：Settings 图标 — 打开双栏居中 `SettingsDialog` 弹窗（不占用侧栏槽位）。

> **未运行状态下的工具可发现性**：当 VM 未处于 `running` 时，点击侧栏的「文件」或「端口」图标**不置灰锁死**，而是在侧栏内部显示简洁清晰的引导空态（说明当前实例未运行，附带一键「启动实例」按钮），避免用户困惑为何图标无法点击。

### 4.2 侧栏分屏容器（`SidePanel.tsx`）

- **统一头部（`36px`）**：左侧显示面板标题（如 `文件浏览` / `端口预览` / `存储与数据盘`），右侧预留上下文操作位 + `收起 (×)` 按钮。
- **无级拖拽调宽**：分屏模式下右侧边缘内置 `4px` 命中热区（`cursor: col-resize`，悬停高亮 2px 强调线），支持指针拖拽（`PointerEvent`）调整宽度，区间 `260px`–`560px`（且不超过 `workspaceWidth - 320px`），结果持久化至 `localStorage`（`ext-unkernel:v1:sidePanelWidth`）。
- **窄屏降级**：通过 `ResizeObserver` 监听工作区容器宽度，当 `< 760px` 时自动切换为浮动抽屉模式（`position: absolute; left: 48px; top: 0; bottom: 0` + 半透明遮罩），点击遮罩或按 `Escape` 可关闭抽屉。

### 4.3 三个侧栏内容面板重构

#### 1) 文件管理与双模文本编辑器（`FileBrowserPanel.tsx` + `TextEditorPanel.tsx`）

现有 5 列表格弹窗在 340px 侧栏中会过于拥挤，因此重构为专为窄侧栏优化的 Explorer 形态：

- **紧凑导航头**：
  - 上排：面包屑路径条（可点击每一级跳转）+ 右侧「手动输入路径」切换图标；点击路径切换后展开 `pathInput` 表单。
  - 下排紧凑工具栏：`上级 (↑)`、`新建目录`、`上传文件`、`显示/隐藏点文件`、`刷新`。
  - 当有勾选条目时，动态浮现多选批量栏：`已选 N 项` + `打包下载 (.tar.gz)` + `删除`。
- **紧凑文件列表**：
  - 每行精简为：**复选框 + 类型图标（文件夹/符号链接/文件）+ 文件名（单行省略 + full title）+ 右对齐文件大小**；当侧栏被用户拖宽至 `>= 520px` 时自动展现修改时间列。
  - 行内操作（下载/重命名/删除）采用**悬停/键盘聚焦浮现图标按钮**，既不挤占文件名宽度，又保持单手可点。
  - 保留整个文件列表区域的拖拽上传投递区（drag & drop to `currentDir`）与传输字节进度条 + 取消按钮。
- **侧栏内嵌 + 一键放大文本编辑（双模切换）**：
  - 点击纯文本文件后，直接在侧栏内进入 `TextEditorPanel`（单列沉浸编辑：返回列表、文件路径、未保存标记、字节配额、重载、保存 `Ctrl/Cmd+S`）。
  - 在编辑器工具栏右侧增加 **`放大编辑`（`Maximize2`）** 按钮：将**当前同一份编辑器状态**（将 `editingFile` 与编辑器状态提升至外层可控或复用同一组件实例挂入 `ModalFrame size="xl"`）无缝切换到居中宽弹窗中编辑，弹窗右上角提供 **`收回到侧栏`（`Minimize2`）** 按钮。切换放大/收回期间**不丢失未保存的 `draft` 内容**，也不重新触发读取。

#### 2) 端口预览面板（`PortPreviewPanel.tsx`）

- 针对 340px 宽度将原本单行 4 控件改为**两行紧凑请求头**：
  - 第 1 行：`Method` 下拉 + `Port` 数字输入框 + `发送 / 取消` 主按钮。
  - 第 2 行：`Path` 路径输入框（支持 `/` 开头路径）。
- 下方依次为可折叠的 `请求头` / `请求体`、响应状态胶囊（状态码、耗时 ms、字节数、截断提示）、可折叠响应头表格、以及 `正文 / HTML 预览` 切换。
- 当存在响应结果时，在视图切换旁提供 **`放大预览`** 按钮，可临时在宽弹窗（`size="xl"`）中查看大段 JSON 或沙箱 `iframe srcdoc` HTML 页面。

#### 3) 存储与数据盘面板（`StoragePanel.tsx`）

- 无论实例处于 `idle` 还是 `running` 均可随时打开查看：
  - **浏览器配额概览**：可视化进度条展示 `usage / quota`，配合持久化状态徽章（`已受保护` / `可能被回收`）与 `申请持久化存储` 按钮。
  - **当前磁盘模式与刷盘**：状态标签（持久化 / 只读快照 / 临时模式）+ 实时元数据（镜像大小、overlay 块数）+ `立即刷盘 (vm.sync)` 按钮。
  - **备份与重置**：`导出 .kwsparse.gz`、`导入恢复`、`重置数据盘` 纵向整齐排列，导入与重置保留内联二次确认框（运行态禁用导入/重置并清晰提示需先停止实例）。

---

## 5. 双栏设置中心设计（`SettingsDialog.tsx`）

将当前超长单列弹窗重构为 **左侧分类导航（`184px`）+ 右侧独立滚动内容区** 的双栏结构（弹窗总体宽约 `820px`，最大高度 `min(680px, 84vh)`；当视口宽度 `< 680px` 时自动折叠为顶部横向分段标签栏）。

### 5.1 五大分类与内容映射

| Tab ID | 导航标题 | 包含设置项与功能 |
| --- | --- | --- |
| `general` | **常规与终端** | 界面语言（跟随系统 / 简体中文 / English）、内核内存分配（自动推荐 / 手动 MiB）、`/data` 持久化开关、终端字号滑块（10–24px）、终端渲染器（DOM / WebGL2） |
| `distros` | **发行版镜像** | 内置镜像只读清单（Alpine Linux、Base Shell）、自定义远程镜像表格（编辑 / Range+CORS 连通性探测 / 删除）、添加远程镜像表单、镜像源 `distros.json` 索引批量导入、Nginx/Caddy CORS 折叠指引 |
| `network` | **网络与路由** | Wisp 代理 URL 输入与实时 9 字节 `CONTINUE` 握手探测、隐私与白名单提示、HTTP `fetchRoutes` 域名转发映射表增删 |
| `diagnostics` | **环境诊断** | `重新检测` 按钮、7 项浏览器环境检测列表（WebAssembly / BigInt / JSPI / 安全上下文 / COOP-COEP / IndexedDB / SMP 多核状态）、CPU 逻辑核数、`support.problems` 详细报错 |
| `about` | **关于** | 插件版本（`0.1.0`）、SDK 版本、单核 Worker 架构说明、`./THIRD-PARTY.md` 开源许可证链接 |

### 5.2 深链跳转（Deep-linking）

`SettingsDialog` 接收 `activeTab: SettingsTab`（或受控切换），支持以下外部入口直接定位到具体分组：

- 启动台 `+ 添加远程镜像` 卡片 → 打开 `distros` 页签
- 启动台配置胶囊 / 状态栏 `内存` → 打开 `general` 页签
- 启动台配置胶囊 / 状态栏 `网络` → 打开 `network` 页签
- 状态栏 `运行模式` / 启动失败提示 → 打开 `diagnostics` 页签

---

## 6. 互动式启动台与启动进度体验（`BootSplash.tsx`）

### 6.1 Idle / Stopped 态：互动式启动台（Launchpad）

打开插件页面保持**零 WASM 与零镜像下载**，同时在 `App.tsx` 挂载时执行一次轻量本地 `runPreflight()`（仅探测 `WebAssembly` / `BigInt` / `JSPI` / `crossOriginIsolated` / `IndexedDB`，纯 JS 内存检查，零网络请求）：

1. **标题与本地环境就绪条**：
   - 主标题：`Unkernel Linux`（或简洁双语文案，去掉多余的全大写 eyebrow 装饰）。
   - 右侧或下方附带即时状态胶囊：JSPI 通过时显示 `✓ 浏览器内核环境就绪`；缺失 JSPI 时无需等到用户点击启动才报错，直接在启动台高亮提示并引导查看浏览器版本要求。
   - 若上一次实例刚退出（`status === "stopped"` 且有 `snapshot.exit`），显示一行紧凑的退出摘要（退出类型与退出码）。
2. **可点选发行版卡片网格**（`grid-template-columns: repeat(auto-fill, minmax(190px, 1fr))`）：
   - **Alpine Linux**（内置 · `~4 MiB` · 按需分页加载）
   - **Base Shell (BusyBox)**（内置 · `0 MiB` · 仅 initramfs）
   - **所有用户自定义远程镜像**（标明“远程”）
   - **虚线快捷卡片 `+ 添加远程镜像`**：点击直接打开设置弹窗的 `distros` 分页。
   - 选中态使用清晰的强调色边框与角标勾选，点击卡片即更新 `preferences.selectedDistroId`。
3. **当前配置摘要胶囊条**：
   - 一行紧凑可点击胶囊：`内存: 自动`（点击跳 `Settings -> general`）、`数据盘: 持久化`（点击打开左侧 `Storage` 侧栏）、`网络: 离线 / Wisp`（点击跳 `Settings -> network`）。
4. **主行动区**：
   - 主 CTA 按钮：`启动 <选中发行版名称>`（当预检明确缺少 JSPI 时给出清晰警示或直接导向诊断指引）。
   - 辅助按钮：`所有设置`。

### 6.2 Booting / Stopping / Error / Unsupported 态

- **启动进度（`booting` / `preflight`）**：保留 5 步阶段条（`Worker -> 下载 -> 编译 -> 内存 -> 引导`），以紧凑水平步骤条呈现，配平滑进度条、精确字节进度与可自动滚动的宿主日志框，底部提供明确的 `取消启动` 按钮。
- **错误与不支持页（`error` / `unsupported`）**：保持简洁卡片排版，错误原因、解决步骤与宿主日志折叠区层级分明，提供 `重试启动` 与 `打开设置（环境诊断）` 快捷按钮。

---

## 7. 终端标签栏与交互式底部状态栏

### 7.1 终端标签栏（`TerminalTabs.tsx` + `TerminalView.tsx`）

- **单点新建入口**：彻底移除顶栏的 `+ 新终端`，新建操作统一收敛到终端标签条 `[Console] [Shell 2 ×] [+]` 及快捷键 `Alt+T`。
- **右侧图标化动作条**：
  - 将原先纯文字的 `复制`、`粘贴`、`查找` 替换为紧凑 `16px` 线性图标按钮（带文字短标签或悬停 Tooltip 显示完整名称与快捷键如 `Ctrl+Shift+F`）。
  - 维持原有全部交互能力：选区复制、HTTP 环境降级粘贴弹框、OSC 52 剪贴板写入、`@wterm/dom` 搜索浮层（含区分大小写 `Aa`、匹配计数、上/下导航）、右键上下文菜单、终端拖拽上传至 `~/Downloads`。

### 7.2 交互式底部状态栏（`StatusBar.tsx`，固定 `26px`）

底部状态条升级为类似 VS Code 的可交互状态条（所有按钮均带细腻 hover 高亮与明确 `title` 提示）：

- **左侧状态分段**：
  1. **运行模式**（`单核 Worker`）→ 点击打开 `Settings -> diagnostics`
  2. **内存**（`自动` / `512 MiB` / `已分配 512 MiB`）→ 点击打开 `Settings -> general`
  3. **网络**（`离线` / `Wisp · host` / `路由 N 条`，运行且开启网络时附带实时 `↓rx ↑tx` 字节统计）→ 点击打开 `Settings -> network`
  4. **数据盘**（带语义色点：`持久化` / `只读快照` / `临时模式` / `已禁用`）→ 点击切换左侧 `Storage` 侧栏
- **右侧提示与快捷语言**：
  5. **紧凑状态提示胶囊**：运行/启动/关机中显示短警告徽标 `⚠ 关闭窗口将中断实例`（完整说明放入 `title` 悬停提示，不再占用大片底部横向空间）；空闲态显示简短状态词。
  6. **快捷语言切换按钮**：直接显示 `中文` / `EN`，点击一键在 `zh-CN` 与 `en` 之间切换（调用 `onUpdatePreferences({ language: next })`；如需切回“跟随系统”，仍可在 `Settings -> general` 中选择 `auto`）。

---

## 8. 视觉设计系统与图标规范

### 8.1 审美定位与色彩令牌（仅深色工作台）

采用**精致现代开发者工作台（Zed / Linear 风格）**：深邃冷灰基底消除视觉噪点，克制使用 1px 结构线划分区域，主强调色采用专业耐看的**翠青色（Teal-Emerald）**，与终端光标和 Linux 运行态天然呼应，不滥用高饱和霓虹或渐变卡片。

```css
:root {
  color-scheme: dark;

  /* 表面层级（从底到浮层逐级微抬） */
  --bg-canvas: #0b0d10;      /* 终端画布与最底层主背景 */
  --bg-shell: #101318;       /* 顶栏 / 导轨 / 侧栏 / 状态栏外壳 */
  --bg-surface: #161a21;     /* 启动台卡片 / 设置导航 / 面板内区块 */
  --bg-elevated: #1c212b;    /* 下拉菜单 / 弹窗 / 悬浮工具栏 */
  --bg-input: #12161c;       /* 输入框与下拉框底色 */
  --bg-hover: rgba(255, 255, 255, 0.055);
  --bg-active: rgba(255, 255, 255, 0.09);

  /* 边界线 */
  --border-subtle: #1f242e;
  --border-default: #29303d;
  --border-strong: #374050;

  /* 文本层级 */
  --text-primary: #e4e8ef;
  --text-secondary: #98a2b3;
  --text-muted: #667085;

  /* 主题强调与语义色 */
  --accent: #2fb896;         /* 翠青主强调：主按钮、激活指示、选中边框 */
  --accent-hover: #26a082;
  --accent-soft: rgba(47, 184, 150, 0.14);
  --info: #5b93ff;
  --info-soft: rgba(91, 147, 255, 0.13);
  --warning: #e5b554;
  --warning-soft: rgba(229, 181, 84, 0.12);
  --danger: #eb6b6b;
  --danger-soft: rgba(235, 107, 107, 0.13);

  /* 圆角与动效 */
  --radius-sm: 5px;
  --radius-md: 8px;
  --radius-lg: 11px;
  --shadow-float: 0 12px 32px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.04);
}
```

### 8.2 排版与终端兼容性细节

- **字体角色**：UI 文本使用无衬线系统字体栈（`-apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "Noto Sans SC", sans-serif`）；路径、端口号、文件大小、字节计数、命令与终端使用等宽字体（`--font-mono`）并启用 `font-variant-numeric: tabular-nums`。
- **克制修饰**：移除所有无实际信息的全大写 eyebrow 标签和多余装饰性圆点拼接；交互动效仅响应用户操作（面板展开、菜单弹出、状态切换），保持 `prefers-reduced-motion` 兼容。
- **终端画布保留规则**：完整保留 `.terminal-host.wterm` 中的 `height: round(down, 100%, 1px)`（防止 Firefox 下 `@wterm/dom` 滚动抖动）以及自定义滚动条规则，并将 `--term-bg` 与 `--bg-canvas`（`#0b0d10`）完全对齐，实现无接缝的终端画布体验。

### 8.3 零依赖内置 SVG 图标库（`src/components/Icons.tsx`）

所有图标采用统一规范的轻量 React SVG 组件（默认 `width="16" height="16"`、`viewBox="0 0 16 16"`、`fill="none"`、`stroke="currentColor"`、`strokeWidth="1.5"`、`strokeLinecap="round"`、`strokeLinejoin="round"`、`aria-hidden="true"`）：

- **工作台导轨与面板**：`TerminalIcon`、`FolderIcon`、`GlobeIcon`、`HardDriveIcon`、`SettingsIcon`
- **电源与生命周期**：`PlayIcon`、`SquareIcon`、`RotateCcwIcon`、`PowerIcon`、`ZapIcon`、`RefreshCwIcon`
- **终端与剪贴板**：`PlusIcon`、`CopyIcon`、`ClipboardIcon`、`SearchIcon`
- **文件与编辑器**：`FileTextIcon`、`LinkIcon`、`ArrowUpIcon`、`FolderPlusIcon`、`UploadIcon`、`DownloadIcon`、`PencilIcon`、`TrashIcon`、`EyeIcon`、`EyeOffIcon`、`MaximizeIcon`、`MinimizeIcon`
- **通用导航与状态**：`ChevronDownIcon`、`ChevronRightIcon`、`CloseIcon`、`CheckIcon`、`AlertTriangleIcon`、`LanguagesIcon`

---

## 9. 组件拆分、状态流转与 i18n 变更清单

### 9.1 文件与组件映射表

| 文件路径 | 变更类型 | 职责说明 |
| --- | --- | --- |
| `src/runtime/*` | **保持不变** | 保留所有核心运行时逻辑与 90+ 单元测试；挂载预检复用现有 `runPreflight()`。 |
| `src/components/Icons.tsx` | **新增** | 零外部依赖的 16px 线性 SVG 图标集合。 |
| `src/components/PowerMenu.tsx` | **新增** | 顶栏电源组合下拉菜单（安全关机 / 重启 / 分隔线 / 强制停止）及键盘/外部点击关闭逻辑。 |
| `src/components/ActivityBar.tsx` | **新增** | 48px 左侧图标导轨（文件 / 端口 / 存储 / 设置）。 |
| `src/components/SidePanel.tsx` | **新增** | 可拖拽调宽（260–560px）且支持 `<760px` 自动切换浮层抽屉的左侧分屏外壳。 |
| `src/components/StatusBar.tsx` | **新增** | 26px 底部交互式状态栏，支持点击跳转设置分类、切换存储面板与一键中/英切换。 |
| `src/components/TopBar.tsx` | **重构** | 瘦身为 40px 单行顶栏（品牌 / 状态 / 上下文发行版胶囊 / 启停与 PowerMenu）。 |
| `src/components/BootSplash.tsx` | **重构** | 空闲态升级为互动式启动台（发行版卡片选区、本地就绪徽章、配置胶囊、快捷添加镜像），优化启动/停止/错误视图。 |
| `src/components/TerminalTabs.tsx` | **小幅重构** | 34px 紧凑标签条，配套图标化操作按钮。 |
| `src/components/TerminalView.tsx` | **小幅重构** | 右侧 `复制 / 粘贴 / 查找` 改为图标+短标签/Tooltip，适配新色彩令牌。 |
| `src/components/FileBrowserDialog.tsx` → `FileBrowserPanel.tsx` | **重构（可兼顾导出别名）** | 改为适配 340px 侧栏的紧凑文件管理器；内置对未运行态的友好引导空态。 |
| `src/components/TextEditorPanel.tsx` | **增强** | 新增侧栏内编辑与弹窗放大编辑（`ModalFrame size="xl"`）无缝切换，保持未保存状态不丢失。 |
| `src/components/PortPreviewDialog.tsx` → `PortPreviewPanel.tsx` | **重构** | 适配 340px 侧栏的两行紧凑请求栏 + 响应放大预览弹窗支持。 |
| `src/components/StorageDialog.tsx` → `StoragePanel.tsx` | **重构** | 适配侧栏的磁盘配额进度条、刷盘及 `.kwsparse.gz` 导入/导出/重置面板。 |
| `src/components/SettingsDialog.tsx` | **重构** | 改为左导航右内容双栏分类弹窗，支持 `activeTab` 深链定位与响应式顶栏标签切换。 |
| `src/App.tsx` | **重构** | 编排新工作台状态：`activePanel: "files" | "ports" | "storage" | null`、`sidePanelWidth`、`settingsState: { open: boolean; tab: SettingsTab }`、挂载时执行一次只读 `runPreflight()`。 |
| `src/styles.css` | **重写/整理** | 建立统一的设计令牌系统、工作台 Grid/Flex 布局、侧栏/抽屉、启动台卡片、双栏设置中心与响应式断点样式。 |
| `src/i18n/messages.ts` | **增量扩充** | 保留现有消息键兼容性，补充电源菜单、侧栏展开/收起/放大编辑、启动台就绪态与添加卡片、设置 5 分类标签、状态栏快捷语言等 `zh-CN` / `en` 文案。 |

### 9.2 核心 UI 状态流转

```text
App 状态补充：
  - activePanel: "files" | "ports" | "storage" | null   (默认 null，不抢占启动台与终端空间)
  - sidePanelWidth: number                              (localStorage 持久化，默认 340)
  - settingsTab: "general" | "distros" | "network" | "diagnostics" | "about" | null
  - mountPreflight: PreflightDiagnostics | null         (挂载时本地 runPreflight() 结果，零网络请求)
  - expandedEditor: { filePath: string; fileName: string } | null  (或保留在 FileBrowserPanel 内提升至 ModalFrame)
```

---

## 10. 分阶段实施路线与验收清单

### Phase 1：设计令牌、图标库与工作台壳层
- 重构 `src/styles.css` 颜色与排版令牌体系（保持 `@wterm/dom` 滚动修复）。
- 新增 `src/components/Icons.tsx`、`PowerMenu.tsx`、`ActivityBar.tsx`、`SidePanel.tsx`、`StatusBar.tsx`。
- 重构 `TopBar.tsx` 与 `App.tsx` 顶层布局骨架（`40px` 顶栏 + `48px` 导轨 + 侧栏槽位 + `26px` 交互状态栏）。

### Phase 2：互动式启动台与终端区打磨
- 重构 `BootSplash.tsx` 为互动式启动台（发行版卡片选择器、即时只读 `runPreflight()` 就绪检测、配置胶囊）。
- 打磨 `TerminalTabs.tsx` 与 `TerminalView.tsx` 图标化动作条与浮层样式。

### Phase 3：侧栏工具面板与双栏设置中心
- 将文件浏览（含双模文本编辑器）、端口预览、存储管理改造为适配 340px 侧栏的面板组件（保留宽弹窗放大查看/编辑能力）。
- 将 `SettingsDialog.tsx` 重构为 5 分类双栏设置弹窗并打通全部深链跳转。
- 补充并校验 `src/i18n/messages.ts` 中英双语文案。

### Phase 4：响应式适配、文档同步与全量验收
- 适配 `< 760px` 浮层侧栏与 `< 520px` 极窄顶栏。
- 同步更新 [docs/specs/ext-unkernel.md](specs/ext-unkernel.md) 第 3 节信息架构与交互设计描述。
- 执行全量验证：
  - `pnpm typecheck`：TypeScript 严格类型检查通过
  - `pnpm test`：Vitest 全部单元测试通过
  - `pnpm build`：产物相对路径构建成功，前端 JS+CSS 总 gzip 体积控制在 `< 300 KiB` 预算内
  - 浏览器端人工核验：打开页面空闲态网络面板零 `unkernel.wasm.gz` / `.erofs` 请求；侧栏分屏拖拽、窄屏浮层、电源菜单、双模编辑器、双栏设置深链、中英切换及 GoDesk 窗口缩放均表现正常。
