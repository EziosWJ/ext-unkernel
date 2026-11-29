# ext-unkernel 插件规格说明书（Spec）

- **状态**：设计草案（已通过技术评估与设计评审，待进入 PoC 与 V1 实现）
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

### 2.1 V1 目标（首版）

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

### 2.2 V2 演进目标（预留，不在 V1 实现）

- 开启 `/dev/fb0` Framebuffer `<canvas>` 折叠/分屏视图、`evdev` 键鼠输入与 Web Audio（`createAudioOut()`）。
- 按需懒加载 Guest OpenGL ES（`virgl.mjs` + `virgl.wasm`）与 Vulkan（`kwvk-naga.wasm`），或按需集成 `wland` Wayland 视图。
- 当宿主或独立新标签页具备 `crossOriginIsolated` 时，根据 `webCpuBlocker({ worker: true })` 自动解锁多核 SMP（`cpus > 1`）与共享内存传输选项。
- 可选 Session 内存快照挂起与恢复（`vm.snapshot()` / `createKernel({ restore })`）。

### 2.3 非目标（明确不做）

- 不引入 Go/Lua 后端，不调用任何 GoDesk Host API（`/api/v1/*` 或 `/extensions/{id}/api/*`）。
- 不修改 GoDesk 核心前端或后端代码（包括不强行向 GoDesk 注入 COOP/COEP 响应头）。
- 不复刻官方 `unkernel.dev` 的套娃桌面、Showcase 应用商店、随机在线壁纸或根路径 `/vm-sw.js` 本地 Web 预览代理。
- 不将 `debian.erofs`（~57 MiB）或其他大型发行版镜像直接塞入插件 ZIP。
- 不与被管理主机文件系统直接互通（浏览器用户如需在两处搬运文件，通过常规浏览器下载/上传完成）。

---

## 3. 信息架构与交互设计

### 3.1 窗口布局

插件在 GoDesk 窗口内占据 100% 视口，采用简洁的三段式应用布局：

```text
+-------------------------------------------------------------------+
| TopBar: [镜像选择 v] [启动 / 关机 / 强制停止] [同步盘]              |
|         [+ 新终端] [文件] [存储] [设置]          状态徽章(运行中)   |
+-------------------------------------------------------------------+
| TabBar (运行中显示): [Console] [Shell 2 x] [+]   (预留: [显示] 槽)  |
+-------------------------------------------------------------------+
| Banner (按需): 只读快照提示 / 离线提示 / 错误提示                   |
+-------------------------------------------------------------------+
| Workspace:                                                        |
|   - 未启动态：欢迎/引导卡片（镜像说明 + 环境预检摘要 + 启动按钮）   |
|   - 启动中态：分阶段进度条（下载 / 编译 / 内存 / 启动）+ 日志流     |
|   - 运行中态：@wterm/dom 终端画布（100% 填充，支持拖拽文件上传）    |
|   - [V2 预留 DisplaySlot：可切换/分屏挂载 <canvas> 图形容器]        |
+-------------------------------------------------------------------+
| StatusBar: 单核 Worker(postMessage) | 内存 512 MiB | 网络:离线 | 盘 |
+-------------------------------------------------------------------+
```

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

| 阶段 | 目标 | 核心交付 |
| --- | --- | --- |
| **Phase 0（PoC 验证）** | 验证所有浏览器与宿主底层假设 | 最小 Vite 页在 GoDesk iframe 中完成 [可行性评估 第 6 节](../feasibility-assessment.md#6-实现前最小验证清单poc-验收项) 的 6 项实测 |
| **Phase 1（V1 核心发布）** | 交付可用的轻量纯前端插件 | 镜像选择（内置 Alpine/BusyBox + 远程 CORS URL）、单核 Worker 启停、多标签 `@wterm/dom` 终端、Guest 文件流式上传与目录浏览下载、IndexedDB 持久化与 `.kwsparse.gz` 备份、Wisp 设置项与 GUI 槽位预留 |
| **Phase 2（图形与性能扩展）** | 按需增强交互与算力 | `/dev/fb0` Canvas + `evdev` 面板、可选音频输出、按需懒加载 GL/Vulkan 选项、跨源隔离环境下自动解锁多核 SMP |

### V1 验收标准

1. **零核心改动与零体积增量**：GoDesk 仓库无任何代码修改；安装插件后仅存于 Extension Host 数据目录，不增大 GoDesk 主程序。
2. **纯前端无后端**：`manifest.json` 仅声明 `entry.web`，网络面板零 `/api/v1/*` 与 `/extensions/*/api/*` 请求。
3. **按需加载验证**：打开插件窗口未点击启动时，不产生 `unkernel.wasm.gz` 和 `.erofs` 请求；点击启动 Alpine 时，`.erofs` 以 HTTP `206 Partial Content` 分块加载。
4. **单核稳定交互**：在无 COOP/COEP 的 GoDesk 窗口中可启动 Alpine，运行常规命令（`uname -a`、shell 脚本、编辑文件），多标签终端缩放与输入正常，窗口最小化再还原会话不中断。
5. **文件与持久化闭环**：可在目录浏览弹窗中浏览、上传并下载文件（内容 SHA-256 一致）；写入文件经 Sync 或正常关机后，关闭并重开 GoDesk 窗口数据仍保留；导出 `.kwsparse.gz` 后重置再导入可恢复原数据；双标签打开能触发磁盘锁保护。
6. **异常降级清晰**：不支持 JSPI 的浏览器不下载 WASM 并展示版本指引；无效远程镜像 URL 或 Wisp 地址报错明确、可恢复。
