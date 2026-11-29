# ext-unkernel 插件规格说明书（Spec）

- **状态**：V1 基线已实现（含中英双语、90 项单元测试、`dist/de.jianwang.unkernel-0.1.0.zip` 打包与 Range 冒烟验证）；V1.1 完善规划（M1–M3）已对齐，待实施
- **插件标识**：`de.jianwang.unkernel`
- **适用宿主**：GoDesk（嵌入模式）与独立 `ext` 宿主（Extension Host v0.1.0+，Host API v1）
- **约束红线**：纯 Web 前端插件（仅 `entry.web`）、零 Go/Lua 后端、零 Host API 依赖、不修改 GoDesk 核心代码

---

## 0. 文档职责与引用

| 文档 | 职责 |
| --- | --- |
| 本文 | 产品范围、交互设计、状态机、模块架构、子系统契约、构建打包、分期与验收标准 |
| [GLOSSARY.md](../../GLOSSARY.md) | 领域统一术语（宿主、被管理主机、Guest、内核包、发行版镜像、数据盘等） |
| [可行性与兼容性评估](../feasibility-assessment.md) | 官方源码调研、路线对比、iframe/JSPI/Worker/COOP-COEP/Range/存储兼容性结论与 PoC 清单 |
| [ADR-0001](../adr/0001-use-unkernel-web-sdk-over-forking-official-web.md) | 选用官方 `unkernel/web` SDK 薄壳方案而非改造官方 `web/` |
| [ADR-0002](../adr/0002-hybrid-wasm-and-distro-asset-delivery.md) | WASM 与发行版镜像混合分发与按需加载策略 |
| [ADR-0003](../adr/0003-single-core-worker-without-coop-coep.md) | 首版锁定单核 Web Worker 模式以兼容无 COOP/COEP 宿主 |
| [ADR-0004](../adr/0004-browser-local-persistence-and-offline-first-networking.md) | 浏览器本地持久化（IndexedDB + `localStorage`）与默认离线网络策略 |

---

## 1. 背景与设计目标

GoDesk 提供面向被管理主机的系统运维能力。用户在某些场景下需要在浏览器侧即时获得一个**完全与被管理主机隔离的轻量 Linux 沙箱**（测试命令、运行脚本、演示教学、离线实验），且不希望增加 GoDesk 服务端负担、不引入额外后端进程、也不增大 GoDesk 单二进制体积。

`ext-unkernel` 基于官方 [Unkernel](https://github.com/pithings/unkernel) TypeScript SDK，将真实 WebAssembly Linux 内核集成到 GoDesk 独立插件窗口中。

**核心设计原则**：
1. **最简薄壳，最大复用**：不重复实现内核调度、磁盘层、终端模拟器或流式传输；内核与设备层复用 `unkernel/web`，终端复用 `@wterm/dom`，文件传输与磁盘管理直接复用/薄适配官方 MIT 模块。
2. **零加载浪费**：打开插件窗口仅加载极小的 UI 代码（目标 < 300 KiB gzip），**不自动下载** `unkernel.wasm.gz` 与 `.erofs` 镜像；直到用户明确点击“启动”才按需流式加载。
3. **贴合 GoDesk 窗口形态**：插件自身是单一桌面应用窗口，不自带套娃桌面、壁纸、Dock 或抢占 GoDesk 快捷键。
4. **本地优先与安全降级**：离线可运行 Alpine / BusyBox；遇到不支持 JSPI、隐私模式 IndexedDB 禁用、多标签冲突或远程镜像 CORS 失败时给出清晰可操作提示。

---

## 2. 产品范围

### 2.1 V1 目标（首版，已实现）

> 当前代码库已完成 V1 全部基线功能与中英双语国际化（`zh-CN` / `en`）。

- **环境预检**：启动前自动调用 `checkSupport()` 检测 WebAssembly、BigInt、JSPI，以及探测 IndexedDB、安全上下文、跨源隔离状态并在诊断区展示。
- **Linux 镜像选择与生命周期**：
  - 支持内置镜像选择：`Alpine Linux`（内置 `./distros/alpine.erofs`，~4 MiB）、`Base Shell (BusyBox)`（无需额外镜像，0 MiB）。
  - 支持远程镜像选择：预置/用户自定义支持 CORS + HTTP Range 的 `.erofs`/`.ext4` URL（如 `debian.erofs`），并提供一键 Range/CORS 连通性检测。
  - 支持启动（Boot，含下载/编译/内存分配/引导阶段进度）、安全关机（Poweroff）、强制停止（Force Stop）、重启（Reboot）。
- **多标签终端交互**：
  - 基于 `@wterm/dom` 渲染终端，默认承载主控制台（console），支持通过 `vm.spawn()` 新建/切换/关闭多个独立 PTY Shell 标签页（默认上限 8 个）。
  - 随 GoDesk 窗口尺寸变化自动触发终端 `fit` 与 `vm.resize(cols, rows)` / `pty.resize(cols, rows)`。
- **文件导入导出与轻量 Guest 目录浏览**：
  - 拖拽文件到窗口或点击“上传”按钮，流式写入 Guest（`~/Downloads` 或当前浏览目录），不占满浏览器内存。
  - 提供轻量 **Guest 目录浏览弹窗**：通过 `vm.exec` 列出目录内容（支持路径导航、返回上级、隐藏文件切换），点击单文件直接下载，点击目录打包为 `.tar.gz` 下载，并支持直接向当前浏览目录上传文件。
- **数据持久化与磁盘管理**：
  - 默认挂载基于 IndexedDB 的持久化 `/data` 磁盘（`kwdisk:kwdata-v1`），各发行版变更保留在 `/data/distros/<name>/`。
  - 跨标签页互斥锁（Web Locks，非安全上下文降级为 `BroadcastChannel`），防止双开写坏磁盘；冲突时自动以内存快照模式运行并给出醒目横幅提示。
  - 提供显式 **刷盘（Sync）**、**整盘导出（`.kwsparse.gz`）**、**整盘导入恢复** 与 **重置数据盘** 操作。
- **可扩展预留**：
  - **Wisp 网络**：默认离线；设置面板预留 `wss://` Wisp 代理 URL 配置项（存入 `localStorage`），填入后启动即通过 SDK 启用 Guest TCP 联网。
  - **图形界面**：架构层预留 `DisplaySlot` 视图槽位与 `DisplayAdapter` 接口（覆盖 `display`/`evdev`/`gl`/`vk`），V1 保持关闭，不增加首版 UI 复杂度。

### 2.2 V1.1 完善目标（M1–M3，已确认待实施）

- **M1 · 稳定性修复与终端日常体验**：
  - **修复同页重启磁盘自锁 Bug**：`src/runtime/storage.ts` 中 `acquireDiskLock()` 改为支持显式释放或同页生命周期复用，避免同一窗口内「启动 → 关机 → 再次启动」与自身锁冲突误降级为只读快照。
  - **剪贴板与 OSC 52**：终端工具条/右键支持复制选区与粘贴，纯 HTTP 局域网无 `navigator.clipboard` 时自动降级（`execCommand` 复制 / 轻弹窗粘贴），并接入 `@wterm/dom` `onClipboardWrite`（OSC 52）。
  - **终端内搜索栏**：`Ctrl+Shift+F` 或工具条按钮唤起搜索栏，复用 `@wterm/dom` 内置 `search()` / `findNext()` / `findPrevious()` / `clearSearch()`。
  - **终端快捷键与可选 WebGL2 渲染器**：使用不与浏览器冲突的快捷键管理终端标签（如 `Alt+T` 新建、`Alt+W` 关闭、`Alt+1..9` 切换），设置页提供 `@wterm/dom` WebGL2 渲染开关（不支持时自动回退 DOM）。
  - **保持主 Console 原始输出**：明确保留主 Console 原始内核与用户态输出，不做 `dmesg` 折叠或过滤。
- **M2 · 文件工作流与轻量文本编辑**：
  - **传输体验补齐**：上传与下载均支持取消（`AbortController` + 关闭对应 Guest 子进程）以及实时字节进度显示（补齐第 5.3 节下载进度与取消）。
  - **基础文件管理**：Guest 目录浏览弹窗增加新建目录、重命名、删除（二次确认）、多选打包下载 `.tar.gz`、以及弹窗内直接拖拽文件上传到当前浏览目录。
  - **轻量文本查看与编辑**：对小体积纯文本/脚本/配置文件（带体积上限与二进制字节保护）提供弹窗内纯文本查看与编辑并写回 Guest，不引入重型编辑器依赖。
- **M3 · 发行版镜像生态与网络/端口能力**：
  - **发行版镜像管理增强**：支持编辑已有自定义镜像条目；新增从含 `distros.json` 索引的镜像源基址一键拉取可用发行版列表并勾选导入（严格保持按需加载与零自动下载原则）。
  - **Wisp 连通性测试与流量展示**：设置页提供 Wisp 一键连通性探测（真实 WebSocket 握手并验证 Wisp 9 字节 `CONTINUE` 首帧 `type === 3`，明确区分超时、Origin 拒绝、协议不匹配等错误）；运行态定期读取 `vm.stats().net` 在状态栏展示实时收发流量与连接数。
  - **HTTP `fetchRoutes` 路由配置**：支持在设置页配置域名到目标基础 URL 的 `NetSpec.backend.routes` 映射，既可配合 Wisp 也可在未填 Wisp 地址时以 `servers: []` 独立生效（并在 UI 明确说明受限于浏览器 CORS 与纯 HTTP）。
  - **轻量 Guest 端口预览/请求面板**：通过 `vm.connect(port)` + `fetchOver()` 在弹窗内向 Guest `127.0.0.1:<port>` 发 HTTP 请求，支持查看状态码/响应头/正文及沙箱 `iframe srcdoc` 简易 HTML 预览，**不注册根路径 Service Worker**。

### 2.3 V2 演进目标（预留，不在 V1/V1.1 实现）

- 开启 `/dev/fb0` Framebuffer `<canvas>` 折叠/分屏视图、`evdev` 键鼠输入与 Web Audio（`createAudioOut()`）。
- 按需懒加载 Guest OpenGL ES（`virgl.mjs` + `virgl.wasm`）与 Vulkan（`kwvk-naga.wasm`），或按需集成 `wland` Wayland 视图。
- 当宿主或独立新标签页具备 `crossOriginIsolated` 时，根据 `webCpuBlocker({ worker: true })` 自动解锁多核 SMP（`cpus > 1`）与共享内存传输选项。
- 可选 Session 内存快照挂起与恢复（`vm.snapshot()` / `createKernel({ restore })`）。

### 2.4 非目标（明确不做）

- 不引入 Go/Lua 后端，不调用任何 GoDesk Host API（`/api/v1/*` 或 `/extensions/{id}/api/*`）。
- 不修改 GoDesk 核心前端或后端代码（包括不强行向 GoDesk 注入 COOP/COEP 响应头）。
- 不复刻官方 `unkernel.dev` 的套娃桌面、Showcase 应用商店、随机在线壁纸或注册根路径 `/vm-sw.js` Service Worker（V1.1 的 Guest 端口预览改用弹窗内 `vm.connect()` + `fetchOver()`，不占用站点头域 SW）。
- 不将 `debian.erofs`（~57 MiB）或其他大型发行版镜像直接塞入插件 ZIP。
- 不与被管理主机文件系统直接互通（浏览器用户如需在两处搬运文件，通过常规浏览器下载/上传完成）。
- V1.1 明确不做：Playwright 等浏览器 E2E 自动化测试套件（继续保持 Vitest 单元测试 + 人工验证清单）、拖拽上传整个本地文件夹的递归遍历、以及基于 `vm.mount()` + `showDirectoryPicker` 的 9P 本机目录挂载（确保局域网纯 HTTP 与多浏览器一致可用）。

---

## 3. 信息架构与交互设计

### 3.1 窗口布局

插件在 GoDesk 窗口内占据 100% 视口，采用紧凑工作台布局（详见 [UI 重构设计方案](../ui-redesign-plan.md)）：

```text
+------------------------------------------------------------------------------+
| TopBar (40px, 单行不折行): [>_ Unkernel Linux] [状态] [发行版胶囊]  [刷盘] [电源 ▾] |
+----+------------------+------------------------------------------------------+
|    | SidePanel        | Banner (按需): 只读快照提示 / 临时模式 / 错误提示      |
| 📁 | (340px 可拖拽，  |------------------------------------------------------|
| 🌐 |  <760px 浮层抽屉) | TabBar (34px): [Console] [Shell 2 ×] [+] [复制/粘贴/查找]|
| 💾 |                  |------------------------------------------------------|
|    | 文件 / 端口 /    | Workspace:                                           |
| -- | 存储面板         |   - 未启动态：互动式启动台（发行版卡片+本地预检+配置）|
| ⚙  | (含放大弹窗切换) |   - 启动中态：5步阶段条 + 进度条 + 宿主日志 + 取消   |
|    |                  |   - 运行中态：@wterm/dom 终端画布 + V2 DisplaySlot   |
+----+------------------+------------------------------------------------------+
| StatusBar (26px 交互式): 单核 Worker | 内存 | 网络(含流量) | 盘 | 提示 | 中文/EN |
+------------------------------------------------------------------------------+
```

- **TopBar（`40px`）**：严格按实例状态展示操作按钮（`idle`/`stopped` 仅主启动按钮，`running` 展示`刷盘`与 `PowerMenu` 下拉菜单），`< 520px` 自动隐藏品牌文字。
- **ActivityBar（`48px`）+ SidePanel（`260px–560px`）**：左侧导轨切换「文件」「端口」「存储」侧栏分屏（`< 760px` 自动降级为滑出浮层抽屉），底部按钮打开 5 分类双栏设置弹窗（`SettingsDialog`，支持深链跳转）。文件编辑器与端口预览均支持侧栏内嵌与 `xl` 宽弹窗一键切换。
- **StatusBar（`26px`）**：支持点击直达对应设置分类或存储面板，并提供一键中/英语言切换。

### 3.2 实例状态机

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> preflight: 点击启动
    preflight --> unsupported: 缺少 JSPI / WebAssembly
    preflight --> booting: 预检通过
    booting --> running: 内核与首终端就绪
    booting --> error: 下载/编译/内存/镜像失败
    running --> stopping: 点击关机(poweroff)或强制停止
    running --> stopped: Guest 自主 poweroff / halt / wasm trap
    stopping --> stopped: vm.exited 完成
    stopped --> preflight: 重新启动
    error --> preflight: 重试启动
```

**关键状态语义**：
- `idle`：初始状态，**零 WASM/镜像网络请求**。用户可自由切换镜像、调整内存、配置 Wisp 或管理本地持久化磁盘。
- `preflight`：执行 `checkSupport()`；如缺失 JSPI 直接进入 `unsupported` 并展示浏览器版本升级指引（Chrome/Edge 137+、Firefox 153+、Safari 27+）。
- `booting`：显示 `onProgress` 细粒度阶段（`download` 字节进度、`compile`、`memory`、`start`），允许取消启动（`AbortController`）。
- `running`：禁用镜像切换与磁盘重置/导入（需先停止实例），允许新增终端、传输文件、浏览目录、手动刷盘、查看诊断。
- `stopping`：
  - **安全关机（推荐默认）**：执行 `vm.exec("poweroff")`（或向控制台发送关机信号）并等待最多 8 秒直到 `vm.exited`；超时则提示可转为强制停止。
  - **强制停止**：先尝试 `vm.sync()`（超时 3 秒），随后调用 `vm.stop()` 终止 Worker。

### 3.3 GoDesk 窗口生命周期交互约定

- **最小化窗口**：GoDesk 保持 iframe 挂载，VM 在后台继续运行，恢复窗口后终端内容与会话完好。
- **关闭 GoDesk 窗口**：GoDesk 直接卸载 iframe，浏览器会立刻终止 Worker。UI 需在状态栏/关机提示中保持低干扰说明：“关闭窗口将直接终止运行中的 Linux；重要改动请先点击刷盘或安全关机”。
- **独立新标签页打开**：运行状态下监听 `window.beforeunload`，在关闭标签页前给出浏览器原生离开确认。

---

## 4. 技术架构与模块划分

### 4.1 技术栈与复用边界

| 层级 | 选型 | 说明 |
| --- | --- | --- |
| 构建与 UI | Vite + TypeScript + React 19 + 轻量 CSS | 与 GoDesk 前端及 Unkernel 官方生态一致；构建配置 `base: "./"`，确保全部产物路径相对 `/extensions/de.jianwang.unkernel/web/` 可用。 |
| 核心运行时 | `unkernel`（npm，`unkernel/web` 入口） | 零依赖 MIT SDK，负责 WASM 加载/流式 gunzip、Blob Web Worker、IndexedDB 磁盘、HTTP Range 发行版、vsock、PTY、`vm.exec`、Wisp 与显示接口。 |
| 终端视图 | `@wterm/dom` | 与 Unkernel 官方一致的轻量 MIT 终端组件，避免引入过重依赖。 |
| 复用 MIT 工具 | 适配自 `pithings/unkernel` `web/src/upload.ts` 与 `web/src/data.ts` | 保留原 MIT 版权头：流式上传脚本 `uploadFile`、单文件/目录打包 `readPaths`、多标签磁盘锁 `acquireDiskLock`、`.kwsparse.gz` 导出 `downloadKwsparse`。 |

### 4.2 建议目录结构

```text
ext-unkernel/
├── manifest.json                 # Extension Host 插件清单（id: de.jianwang.unkernel）
├── package.json                  # 前端构建脚本与依赖（unkernel, @wterm/dom, react, vite）
├── vite.config.ts                # base: "./", build.outDir: "web"
├── scripts/
│   └── fetch-assets.mjs          # 按锁定的 unkernel 版本拉取/校验 unkernel.wasm.gz 与 alpine.erofs 到 public/
├── public/                       # 构建时自动复制到 web/（不提交大型二进制到 git，由脚本拉取）
│   ├── icon.svg                  # 插件图标（≤ 256 KiB）
│   ├── assets/unkernel.wasm.gz   # ~4 MiB，按需加载
│   ├── distros/alpine.erofs      # ~4 MiB，按需 Range 加载
│   └── THIRD-PARTY.md            # 上游许可证与第三方声明
├── src/
│   ├── main.tsx                  # 入口挂载
│   ├── App.tsx                   # 顶层布局与面板编排
│   ├── runtime/
│   │   ├── kernelController.ts   # 状态机、createKernel 封装、启停/同步/重连
│   │   ├── preflight.ts          # checkSupport() 与环境诊断报告
│   │   ├── distros.ts            # 内置/远程发行版注册表与 Range+CORS 预检
│   │   ├── storage.ts            # 适配 data.ts：磁盘锁、IndexedDB 备份/恢复/重置、配额估算
│   │   ├── files.ts              # 适配 upload.ts + 目录列表命令封装（ls 解析）
│   │   ├── preferences.ts        # localStorage 命名空间配置读写与校验
│   │   ├── network.ts            # Wisp NetSpec 构造与 URL 校验
│   │   └── displayAdapter.ts     # V2 预留：Display / Evdev / GL / VK 适配接口（V1 空实现）
│   └── components/
│       ├── TopBar.tsx
│       ├── TerminalTabs.tsx
│       ├── TerminalView.tsx      # @wterm/dom 封装 + ResizeObserver + 拖拽上传
│       ├── BootSplash.tsx        # 未启动/预检失败/启动进度视图
│       ├── FileBrowserDialog.tsx # 轻量 Guest 目录浏览、下载与上传弹窗
│       ├── StorageDialog.tsx     # IndexedDB 占用、刷盘、导入/导出/重置
│       ├── SettingsDialog.tsx    # 镜像 URL、内存、Wisp URL、诊断与关于/许可证
│       └── DisplaySlot.tsx       # V2 预留图形视图占位槽
└── web/                          # Vite 构建产物（gitignore，供 ext dev / ext pack 打包）
```

---

## 5. 核心子系统契约设计

### 5.1 发行版注册表与按需资源加载

1. **内置发行版（零外网依赖）**：
   - `alpine`（默认）：`url: "./distros/alpine.erofs"`，通过相对当前页面 URL 解析为同源 `/extensions/de.jianwang.unkernel/web/distros/alpine.erofs`。
   - `none`（Base Shell）：`distro: undefined`，仅加载 `./assets/unkernel.wasm.gz`，直接进入 BusyBox shell。
2. **远程发行版（如 Debian 或自定义 `.erofs`）**：
   - 用户可在设置中添加/选择远程镜像条目：`{ id, name, url, description }`。
   - **Range + CORS 预检**：点击“测试连接”时发送 `fetch(url, { headers: { Range: "bytes=0-63" }, cache: "no-cache" })`：
     - 验证 `status === 206` 且可读到 `Content-Range` 头（匹配 `/\/(\d+)$/`），提取镜像总大小并展示成功状态。
     - 若失败（CORS 错误、返回 `200` 而非 `206`、缺少 `Content-Range` 暴露），明确提示服务端需配置 `Access-Control-Allow-Origin` 与 `Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified`。
3. **内核加载**：
   - 仅在 `boot()` 调用时传入 `kernel: new URL("./assets/unkernel.wasm.gz", location.href)`。
   - 依赖 SDK `loadKernelModule()` 自动通过 gzip 魔数识别并流式解压编译。

### 5.2 单核 Worker 运行时封装

```ts
// kernelController.ts 启动参数基线（V1）
const vm = await createKernel({
  worker: true,
  cpus: 1,
  kernel: new URL("./assets/unkernel.wasm.gz", location.href),
  distro: selectedDistro.url ? new URL(selectedDistro.url, location.href) : undefined,
  memoryMiB: prefs.memoryMiB ?? autoMemoryMiB(),
  disks: diskSpec ? [diskSpec] : [],
  net: buildNetSpec(prefs), // 默认 undefined（离线）；配置 wispUrl 后为 wisp spec
  onProgress: handleBootProgress,
  onDiskError: handleDiskError,
  // V2 预留：display / sound / gl / vk 由 displayAdapter 注入
});
```

- **Worker 磁盘规格（`diskSpec`）**：
  - 正常持有磁盘锁：`{ kind: "data", template: "bundled" }`（Worker 内调用 `openDataDisk()` 持久化写入 IndexedDB `kwdisk:kwdata-v1`）。
  - 检测到其他标签页已持有锁，或用户开启“临时模式（不持久化）”：`{ kind: "data", template: "bundled", mode: "snapshot" }`，顶部展示警告横幅。
- **Console 与多终端**：
  - 主标签页绑定 `vm.output` / `vm.write`（可选经 `ConsoleRouter` 过滤或高亮内核日志）。
  - 用户点击“+ 新终端”时调用 `vm.spawn(undefined, [], { cols, rows })` 创建独立 PTY 会话；关闭标签页调用 `pty.close()`。

### 5.3 Guest 文件传输与轻量目录浏览弹窗

1. **流式上传（复用 `upload.ts`）**：
   - 通过 `vm.spawn("/bin/sh", ["-c", UPLOAD_SH, "sh", safeName, String(file.size), targetDir], { pty: false })` 将 `file.stream()` 流式管道写入临时文件，校验字节数后原子链接/重命名，避免同名覆盖（自动追加 `(2)`）且不占用大块浏览器内存。
   - 支持窗口拖拽文件上传（默认写入 `~/Downloads`）以及在目录浏览弹窗中向当前浏览目录上传。
2. **轻量目录浏览（`FileBrowserDialog`）**：
   - 通过 `vm.exec("/bin/sh", ["-c", LIST_DIR_SH, "sh", currentDir])` 读取目录条目。
   - 脚本使用标准 POSIX / BusyBox 兼容命令输出结构化文本（每行 `类型\t大小\t修改时间戳\t名称`，避免解析本地化 `ls -l` 文本带来的歧义；优先 `stat` 并在 BusyBox 无 GNU `stat` 标志时回退安全 `for` 遍历）。
   - 支持目录点击进入、面包屑/上一级导航、手动输入任意绝对路径跳转、显示/隐藏点文件、刷新。
   - 操作动作：
     - **文件**：点击下载 -> 复用 `readPaths(vm, [fullPath])` 通过 `cat` 流式导出原始文件。
     - **目录**：点击打包下载 -> 复用 `readPaths(vm, [fullPath])` 通过 `tar -czf -` 流式导出 `<dir>.tar.gz`。
     - **上传到此目录**：弹出文件选择器，调用 `uploadFile(vm, file, { dir: currentDir })` 后自动刷新列表。
   - 单次传输展示已发送/已接收字节进度，并支持取消。

### 5.4 数据持久化与本地配置

1. **浏览器本地配置（`localStorage`）**：
   - 统一前缀 `ext-unkernel:v1:`，仅保存非敏感前端偏好：
     - `selectedDistroId`: `"alpine"` | `"none"` | 自定义镜像 ID
     - `customDistros`: `Array<{ id: string; name: string; url: string }>`
     - `memoryMiB`: `number | null`（`null` 表示自动 `autoMemoryMiB()`）
     - `persistData`: `boolean`（默认 `true`）
     - `wispUrl`: `string`（默认 `""`，离线）
     - `terminalFontSize`: `number`
   - 不依赖 GoDesk Host API 或 `manifest.json` 后端配置接口，保证在嵌入 GoDesk、独立 `ext` 与纯静态预览下行为完全一致。
2. **数据盘管理（`StorageDialog`）**：
   - 展示 `navigator.storage.estimate()` 估算占用与配额、`navigator.storage.persisted()` 状态（支持用户点击申请 `persist()`）。
   - **手动刷盘**：运行中调用 `vm.sync()`。
   - **整盘导出**：
     - 停止状态：直接打开 `openDataDisk` 读取并调用 `downloadKwsparse()` 导出 `.kwsparse.gz`。
     - 运行状态：先 `vm.sync()`，通过 Worker 导出接口（`vm.exportDataDisk` 或停止后导出，PoC 阶段核实 `WorkerKernel` 是否暴露 `exportParts`；若 Worker 模式不直接暴露，则提示“停止实例后导出以保证一致性”）。
   - **整盘导入 / 重置**：仅在实例停止态可用，调用 `importDataDisk(bytes)` 或 `resetDataDisk()`，操作前要求二次确认。

### 5.5 扩展槽位预留（Wisp 与图形界面）

1. **Wisp 网络预留（`runtime/network.ts`）**：
   - `buildNetSpec(prefs)`：当 `prefs.wispUrl` 为合法 `ws://` 或 `wss://`（或相对同源路径如 `/wisp/`）时返回 `{ kind: "net", backend: { kind: "wisp", servers: [resolvedUrl] } }`；为空时返回 `undefined`（Guest 无 `eth0`，彻底离线）。
   - 设置面板清晰提示：Wisp 代理可见 Guest 出站目标域名与明文流量（HTTPS 仍端到端加密），且官方 `wisp.unkernel.dev` 不对第三方域名开放，需填写自建或可用的 Wisp 地址。
2. **图形界面预留（`runtime/displayAdapter.ts` + `components/DisplaySlot.tsx`）**：
   - 定义稳定接口：
     ```ts
     export interface DisplayAdapter {
       readonly enabled: boolean;
       bootOptions(): Partial<Pick<CreateKernelOptions, "display" | "sound" | "gl" | "gpu" | "vk">>;
       attach(vm: KernelHandle, container: HTMLElement): () => void;
     }
     ```
   - V1 注册 `NoopDisplayAdapter`（`enabled: false`，`bootOptions()` 返回 `{}`），工作区与标签栏保留可选视图切换位；V2 接入 `/dev/fb0` Canvas + `evdev`、WebGL2 `virgl` 或 `wland` 时仅需实现该接口并挂载至 `DisplaySlot`，不改动内核控制器与终端代码。

### 5.6 V1.1 增量契约要点

1. **磁盘锁生命周期（`runtime/storage.ts` + `runtime/kernelController.ts`）**：
   - `acquireDiskLock()` 返回包含显式 `release()` 方法的锁句柄（或由同一页面控制器复用已持有锁，在停止/卸载时释放），保证同一标签页「启动 → 关机 → 再次启动」不再与自身锁冲突而误入只读快照模式。
2. **`distros.json` 镜像源索引导入（`runtime/distros.ts` + `components/SettingsDialog.tsx`）**：
   - 从用户输入的镜像源基址拉取 `<baseUrl>/distros.json`，校验 `{ distros: [{ name, file, size, sha256 }] }` 结构，基于 `baseUrl` 解析各镜像的相对 URL。
   - 仅在弹窗列出可用镜像并将用户勾选条目写入 `customDistros`（不触发任何 `.erofs`/`.ext4` 预下载）。
3. **文件传输取消、管理与轻量文本编辑（`runtime/files.ts` + `components/FileBrowserDialog.tsx`）**：
   - `uploadFile` 与 `readPaths` 增加 `signal?: AbortSignal` 与 `onBytes?: (bytes: number) => void`；触发中止时关闭对应 Guest 子进程（`p.close()`）与输入输出流，清理未完成临时文件并拒绝 Promise（`AbortError`）。
   - `mkdir` / `rename` / `remove` 与多选打包均通过 POSIX/BusyBox 兼容脚本或 `readPaths(vm, selectedPaths)` 执行。
   - 纯文本查看/编辑在读取前检查文件大小上限（如 ≤ 512 KiB）并检测 NUL（`\0`）字节，拒绝二进制文件以保护页面内存与数据安全；保存时沿用安全写入流写回 Guest。
4. **网络探测、`fetchRoutes` 与 Guest 端口预览（`runtime/network.ts` + `components/SettingsDialog.tsx` + 端口预览弹窗）**：
   - **Wisp 真实探测**：使用 `new WebSocket(url)`（`binaryType = "arraybuffer"`）在超时窗口内等待 Wisp 服务端返回至少 9 字节且 `data[0] === 3`（Wisp `CONTINUE` 控制帧）后立即关闭连接，区分握手超时、连接被拒/Origin 拦截、非 Wisp 协议响应。
   - **`fetchRoutes` 构造**：`buildNetSpec()` 在配置了 `wispUrl` 或非空 `fetchRoutes` 时返回 `NetSpec`；当仅配置 `fetchRoutes` 而未填 `wispUrl` 时，使用 `{ kind: "net", backend: { kind: "wisp", servers: [], routes } }`，使域名 HTTP `fetch` 转发可在离线基线下独立生效。
   - **端口预览**：在 Guest 端口预览/请求面板中通过 `vm.connect(port)` 配合 SDK `fetchOver()` 向 Guest `127.0.0.1:<port>` 发起单次 HTTP 请求，展示状态码、响应头与正文，HTML 响应使用受限 `<iframe sandbox="..." srcdoc="...">` 预览。

---

## 6. 构建、打包与合规规范

1. **资源锁定与拉取脚本（`scripts/fetch-assets.mjs`）**：
   - 维护锁定的上游 `unkernel` Release Tag、文件名与 SHA-256 校验值。
   - 构建前下载（或从本地缓存读取）对应版本的 `unkernel.wasm`（gzip 压缩生成 `unkernel.wasm.gz`）与 `alpine.erofs`，校验哈希与 ABI 一致性后放入构建静态目录，**大体积二进制不直接提交进 Git 仓库**。
   - 同时提取上游 `LICENSE`、`LICENSE-MIT`、`THIRD-PARTY.md` 写入输出目录，供合规展示与打包随附。
2. **Extension Host 打包验收**：
   - Vite 构建输出至 `web/`，确保 `manifest.json` 的 `entry.web`（`web/index.html`）和图标路径均存在且为相对路径。
   - 执行 `ext validate --strict .` 通过严格市场校验。
   - 执行 `ext pack .` 输出 `dist/de.jianwang.unkernel-<version>.zip`，校验单文件 ≤ 64 MiB、总包约 8–10 MiB（远低于 256 MiB 上限）。

---

## 7. 分期路线与验收标准

### 阶段划分

| 阶段 | 状态 | 目标 | 核心交付 |
| --- | --- | --- | --- |
| **Phase 0（PoC 验证）** | 已完成 | 验证浏览器与宿主底层假设 | 在 Extension Host 静态服务与 Range 冒烟场景下验证核心假设 |
| **Phase 1（V1 核心基线）** | 已完成 | 交付可用的轻量纯前端插件 | 镜像选择（内置 Alpine/BusyBox + 远程 CORS URL）、单核 Worker 启停、多标签 `@wterm/dom` 终端、Guest 文件流式上传与目录浏览下载、IndexedDB 持久化与 `.kwsparse.gz` 备份、Wisp 设置项与 GUI 槽位预留、中英双语、90 项单元测试、8.0 MiB 安装包 |
| **Phase 1.1（V1.1 体验与能力完善）** | 待实施（规划已确认） | 修复同页重启自锁并打磨终端、文件与网络生态 | **M1**：磁盘锁释放/复用、剪贴板（HTTP 降级 + OSC 52）、终端搜索栏、不冲突标签快捷键、可选 WebGL2 渲染；**M2**：上传/下载取消与字节进度、目录新建/重命名/删除/多选打包/弹窗拖拽上传、小文本查看与编辑；**M3**：自定义镜像编辑与 `distros.json` 索引导入、Wisp 真实握手探测与状态栏流量统计、`fetchRoutes` 配置、弹窗内 `vm.connect` + `fetchOver` 端口预览 |
| **Phase 2（图形与性能扩展）** | 预留 | 按需增强交互与算力 | `/dev/fb0` Canvas + `evdev` 面板、可选音频输出、按需懒加载 GL/Vulkan 选项、跨源隔离环境下自动解锁多核 SMP |

### V1 验收标准

1. **零核心改动与零体积增量**：GoDesk 仓库无任何代码修改；安装插件后仅存于 Extension Host 数据目录，不增大 GoDesk 主程序。
2. **纯前端无后端**：`manifest.json` 仅声明 `entry.web`，网络面板零 `/api/v1/*` 与 `/extensions/*/api/*` 请求。
3. **按需加载验证**：打开插件窗口未点击启动时，不产生 `unkernel.wasm.gz` 和 `.erofs` 请求；点击启动 Alpine 时，`.erofs` 以 HTTP `206 Partial Content` 分块加载。
4. **单核稳定交互**：在无 COOP/COEP 的 GoDesk 窗口中可启动 Alpine，运行常规命令（`uname -a`、shell 脚本、编辑文件），多标签终端缩放与输入正常，窗口最小化再还原会话不中断。
5. **文件与持久化闭环**：可在目录浏览弹窗中浏览、上传并下载文件（内容 SHA-256 一致）；写入文件经 Sync 或正常关机后，关闭并重开 GoDesk 窗口数据仍保留；导出 `.kwsparse.gz` 后重置再导入可恢复原数据；双标签打开能触发磁盘锁保护。
6. **异常降级清晰**：不支持 JSPI 的浏览器不下载 WASM 并展示版本指引；无效远程镜像 URL 或 Wisp 地址报错明确、可恢复。

### V1.1 验收标准（Vitest 单测 + 人工验证清单）

1. **M1 稳定性与终端验证**：
   - 同一窗口内连续执行「启动 → 安全关机/强制停止 → 再次启动」，数据盘保持 `persistent` 持久化模式而非自锁降级为只读快照；跨标签页双开仍能触发只读快照保护。
   - 在纯 HTTP 局域网与 HTTPS/`localhost` 环境下终端复制/粘贴可用，Guest 内执行 OSC 52 序列可同步写入剪贴板。
   - `Ctrl+Shift+F` 与按钮均可打开搜索栏完成文本匹配与上/下跳转；`Alt+T` / `Alt+W` / `Alt+1..9` 标签操作不触发浏览器关闭/新建页热键冲突；WebGL2 开关开启且环境不支持时可平滑回退 DOM。
   - 主 Console 保持原生内核与用户态输出，无隐藏或截断。
2. **M2 文件工作流验证**：
   - 上传与下载均显示实时字节进度，点击取消可立即中止传输且不在 Guest 留下半截临时文件。
   - 目录弹窗支持新建目录、重命名、二次确认删除、多选打包导出 `.tar.gz` 以及直接向当前目录拖拽上传文件。
   - 可查看与编辑小体积纯文本文件并写回 Guest（内容一致）；超出体积上限或含二进制 NUL 字节的文件拒绝作为纯文本打开并给出清晰提示。
3. **M3 镜像生态与网络验证**：
   - 支持编辑既有自定义镜像条目；输入含 `distros.json` 的镜像基址可拉取索引并勾选导入，导入过程及页面空闲期均零 `.erofs` 下载。
   - 设置页 Wisp 测试可执行真实 WebSocket 握手并校验 `CONTINUE` 首帧，不可达/被拒/非 Wisp 端点报错准确；运行态开启网络时状态栏实时更新收发流量与连接数。
   - 配置 `fetchRoutes` 后（无论是否填写 Wisp 地址），Guest 内对应域名 HTTP 请求可通过浏览器 `fetch` 返回响应。
   - Guest 端口预览面板可通过 `vm.connect(port)` + `fetchOver()` 访问 Guest `127.0.0.1:<port>` 的 HTTP 服务（支持响应头/正文查看与受限 `iframe srcdoc` HTML 预览），且网络面板无 `/vm-sw.js` 注册。
