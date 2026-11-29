# Unkernel 集成至 GoDesk 插件（`ext-unkernel`）技术可行性与兼容性评估

- **评估对象**：[pithings/unkernel](https://github.com/pithings/unkernel)（基于源码 `package.json` `v0.2.0` 与最新主干代码审阅）
- **目标宿主**：GoDesk（嵌入 `github.com/EziosWJ/Extension-Host v0.2.1`）及独立 `ext` 宿主
- **评估日期**：2026-11-29
- **约束前提**：纯 Web 前端插件、不引入 Go/Lua 后端、不依赖 Host API、不修改 GoDesk 核心代码、优先验证单核运行

---

## 1. 结论摘要

**结论：完全可行，且可实现“零 GoDesk 核心改动、零宿主机后端、零核心二进制体积增量”的轻量集成。**

1. **推荐架构路线**：采用 **官方 TypeScript SDK（`unkernel/web`，零依赖、MIT）+ 轻量定制前端外壳 + 直接复用官方 MIT 辅助模块**（`@wterm/dom` 终端、`upload.ts` 流式文件传输、`data.ts` 磁盘锁与备份工具）。**不推荐**直接打包或 Fork 改造官方 `web/` 完整桌面站（原因见第 3 节）。
2. **核心兼容性判断**：
   - **单核 + Web Worker 在 GoDesk 现有同源 iframe 中可直接运行**：经源码核实（`js/core/worker-host.ts`、`js/web/cpu.ts`），`createKernel({ worker: true, cpus: 1 })` **不依赖 COOP/COEP 或 `SharedArrayBuffer`**，在非跨源隔离环境下自动回退为 `postMessage` 传输，同时不阻塞主线程 UI。
   - **静态资源与 HTTP Range 天然兼容**：Extension Host 使用 Go 标准库 `http.ServeFile` 托管 `/extensions/{id}/web/`，原生支持 HTTP `Range` / `206 Partial Content` / `Content-Range` 与 `Last-Modified` 校验，且不会对 `.erofs` 强行压缩，天然满足 SDK `HttpBase` 按需分页读取要求。
   - **唯一的硬前置门槛是浏览器 JSPI**：需要支持 WebAssembly Stack Switching（`WebAssembly.Suspending` / `WebAssembly.promising`），即 Chrome / Edge 137+、Firefox 153+、Safari 27+。SDK 内置 `checkSupport()` 可在加载 WASM 前执行探测并给出明确降级提示。
   - **多核 SMP 受限于宿主无 COOP/COEP**：不修改 GoDesk 核心响应头时，GoDesk 窗口 iframe 无法成为 `crossOriginIsolated`，因此首版应锁定单核（`cpus: 1`），把 SMP 作为未来宿主/新标签页演进项。
3. **资源分发与体积结论**：采用 **混合策略**——插件 ZIP 内置 `unkernel.wasm.gz`（~4 MiB）+ `alpine.erofs`（~4 MiB），总包约 8–9 MiB（远低于 Extension Host 64 MiB 单文件 / 256 MiB 总包上限，且对 GoDesk 主程序体积零影响）；点击“启动”才按需下载；Debian（~57 MiB，已逼近 64 MiB 单文件上限）及自定义镜像走用户可配置的 CORS 镜像源 URL 按需 Range 加载。

---

## 2. Unkernel 官方架构与关键源码机制

经审阅 `pithings/unkernel` 源码，其浏览器侧核心设计如下：

| 层次 | 实现位置 | 关键机制 |
| --- | --- | --- |
| 内核与基础系统 | `unkernel.wasm`（`js/web.ts`） | Linux 7.x 原生编译为单个 Wasm 模块（含真实 Sv48 MMU、ext4、overlayfs、TCP/IP 栈）+ 嵌入的 Zig aarch64 模拟器/JIT `kwemu` + 内置 initramfs（busybox、`kwbox`、`kwtty`）+ `unkernel.datadisk` 稀疏模板段。 |
| 流式解压与编译 | `js/core/load.ts` | `loadKernelModule()` 通过 gzip 魔数（`0x1f 0x8b`）自动识别 `.wasm.gz`，使用 `DecompressionStream("gzip")` 边下边解压并合成 `Content-Type: application/wasm` 交由 `WebAssembly.compileStreaming` 编译。 |
| 浏览器入口 SDK | `js/web.ts`（npm `unkernel/web`） | 零运行时依赖、MIT 协议。暴露 `createKernel`、`checkSupport`、`openDataDisk`、`openDistroDisk`、`importDataDisk`、`resetDataDisk`、`wispBackend`、`createAudioOut`、`webCpuBlocker` 等。 |
| Worker 封装 | `js/web/worker.ts`、`js/core/worker-host.ts` | npm 发布产物通过 `build.config.ts` 将 Worker 代码内联为 Blob URL（`inlineWorkerUrl`），下游打包器无需额外 Worker 入口配置。无 `SharedArrayBuffer` 时自动走 `postMessage`。 |
| 发行版按需加载 | `js/core/distro.ts`、`js/core/block.ts` | `HttpBase.open()` 首包请求 `Range: bytes=0-262143`，读取前 1024 字节中的 `KWDISTRO` 头和超级块，随后按需分页（256 KiB chunk）和预取，**严格要求 HTTP `206 Partial Content` + `Content-Range`**。 |
| 持久化磁盘 | `js/web/disk.ts` | `IdbStore` 以 4 KiB 块粒度将 ext4 写操作落盘至 IndexedDB（数据库 `kwdisk:kwdata-v1`），每次 guest `fsync` / ext4 日志提交（约每 5 秒）以 `durability: "strict"` 提交单个事务。 |
| 网络与图形 | `js/core/net-wisp.ts`、`js/core/display.ts`、`gl.ts`、`vk.ts` | 默认无网络（`net` 缺省）；传入 `wispBackend` / Wisp spec 启用出站 TCP；图形分 `/dev/fb0`（`display` + `evdev`）和按需加载的 GL（`virgl.mjs` + `virgl.wasm`）/ Vulkan（`kwvk-naga.wasm`）。 |

---

## 3. 路线对比：直接复用官方 `web/` 应用 vs 基于 SDK 轻量开发

### 3.1 官方 `web/` 应用的实际构成与硬耦合

阅读 `/tmp/unkernel/web/` 源码可见，官方 `web/` 并非单纯的终端页面，而是一个约 **1.4 MB TS/React 源码、80+ 模块** 的完整在线 OS 演示站（`unkernel.dev`），存在以下与 GoDesk 插件规范直接冲突的耦合点：

1. **强依赖 Nitro 服务端与源码仓构建**：
   - `web/vite.config.ts` 深度耦合 `nitro-nightly`（Node 服务端运行态）、`virtual:unkernel-kernel` 虚拟模块（读取主仓 `include/kw_emu.h`、`vendor/build/` 或实时调用 GitHub Releases API）、以及相对路径导入 `../../js/`，脱离主仓无法独立构建。
   - 依赖服务端路由 `server/distros.ts`（`/distros/**`）和 `server/vm.ts`（`/vm/**` 预览兜底）。
2. **多处根路径硬编码，破坏插件子路径 `/extensions/{id}/web/`**：
   - 硬编码 `/distros/...`、`/_gl/...`、`/_vk/...`、`/licenses.md`。
   - Service Worker `public/vm-sw.js` 固定注册在根路径 `/` 以拦截 `/vm/<id>/<port>/`，而在 GoDesk 插件沙箱中无法也不应注册占据全站根作用域的 Service Worker。
3. **“桌面套桌面”体验与快捷键冲突**：
   - 内置完整的桌面外壳（`Dock.tsx` 53 KB、`Overview.tsx` 37 KB、`Launcher.tsx` 29 KB、`TopBar.tsx` 22 KB、`wm.ts` 28 KB、`Wallpaper.tsx` 默认外联 `picsum.photos` 拉随机壁纸）与 12 类 Showcase 演示应用。
   - 全局接管 `⌘K`、`Ctrl-Shift-O`、`Ctrl-A` 等快捷键，在 GoDesk 桌面窗口内会形成双任务栏、双窗口管理器与快捷键冲突。
4. **外部白名单服务在私有部署下不可用**：
   - `mirror.unkernel.dev` 仅放行 `unkernel.dev`、`localhost`、局域网 IP 和 `*.vercel.app`（公网自定义域名下触发 CORS 失败）。
   - `wss://wisp.unkernel.dev:6680/` 仅放行 `unkernel.dev` 与 `localhost`（局域网和公网域名均被拒绝）。
5. **维护成本高**：`boot.ts` 单文件 1907 行（111 KB），将终端、窗口管理、Wayland、应用安装器、自动挂起、Web 预览紧耦合。上游高频迭代下，维护一套剥离 Nitro 与改写路径的 Fork Patch 成本极高。

### 3.2 对比矩阵

| 评估维度 | 方案 A：基于 `unkernel/web` SDK 薄壳 + 复用 MIT 模块（推荐） | 方案 B：Fork 改造官方 `web/` 完整应用 |
| --- | --- | --- |
| 代码体量与维护成本 | **极低**：约 600–1200 行薄壳代码，升级只需更新 `unkernel` npm 包 | **高**：需长期维护 80+ 文件与 Nitro/路径改造 Patch，合并冲突频繁 |
| 纯前端静态契合度 | **完美契合**：标准 Vite SPA + 相对路径，零服务端依赖 | **冲突较多**：需剥离 Nitro、移除/重写 `/vm-sw.js` 与绝对路径 |
| GoDesk 窗口融入度 | **原生融入**：单一应用窗口（顶栏 + 终端 + 弹窗），无套娃桌面 | **体验割裂**：桌面里套桌面，Dock/顶栏/快捷键双重重叠 |
| 功能完整度（首版） | 覆盖全部既定需求（镜像、启停、终端、文件浏览/传输、持久化） | 多出 Showcase、Wayland 多窗与 `/vm/` 预览，但 `/vm/` 预览在纯静态宿主下仍失效 |
| Wisp 与 GUI 扩展性 | **平滑演进**：直接对接 SDK `net`、`display`/`evdev`/`gl`/`vk` 原生接口 | 开箱含 `wland`/GL，但裁剪与子路径适配成本远高于按需引入 |

**决策结论**：选择 **方案 A**（详见 [ADR-0001](adr/0001-use-unkernel-web-sdk-over-forking-official-web.md)），并直接复用官方 MIT 模块（`@wterm/dom`、`upload.ts`、`data.ts`），避免重复造轮子。

---

## 4. 关键技术兼容性评估矩阵

### 4.1 综合兼容性表

| 检查项 | GoDesk / Extension Host 现状 | Unkernel 要求 | 兼容判定 | 关键说明与缓解措施 |
| --- | --- | --- | --- | --- |
| **iframe 沙箱** | `ExtensionWindow.tsx` 渲染同源 `<iframe src="/extensions/{id}/web/">`，**无 `sandbox` 属性** | 同源访问 IndexedDB、Web Worker、Blob URL、WebAssembly、JSPI | **通过** | 具备完整同源浏览器能力；最小化窗口时 iframe 保持挂载（VM 继续运行），关闭窗口直接卸载 iframe（见 4.6）。 |
| **JSPI** | 宿主无拦截；纯浏览器引擎特性 | 强依赖 `WebAssembly.Suspending` 与 `WebAssembly.promising` | **条件通过** | 仅支持 Chrome/Edge 137+、Firefox 153+、Safari 27+。启动前调用 `checkSupport()` 拦截并在 UI 展示明确浏览器版本要求，不触发 WASM 下载。 |
| **Web Worker** | 同源 iframe 无 CSP 限制，允许 `new Worker(blobUrl, { type: "module" })` | `worker: true` 启动内联 Blob Module Worker | **通过** | 发布的 `unkernel` npm 包已将 Worker 内联为 Blob URL；单核模式下 Worker 内执行内核不会卡死 GoDesk 界面。 |
| **COOP / COEP 与 `SharedArrayBuffer`** | GoDesk `httpserver/routes.go` 与 Extension Host `gateway.go` **均未设置 COOP/COEP 响应头** | 单核（`cpus: 1`）：**不需要**；多核 SMP（`cpus > 1`）：**强依赖** `crossOriginIsolated` | **单核通过 / SMP 受限** | 浏览器规范要求 iframe 跨源隔离必须由**顶层文档（GoDesk）与 iframe 共同开启** COOP+COEP。不改 GoDesk 核心时仅支持单核（`postMessage` 传输）。详见 4.2。 |
| **静态资源、MIME 与 HTTP Range** | `gateway.go` 使用 `http.ServeFile`，`Cache-Control: no-cache`，不自动 gzip | `.erofs` 强依赖 `206 Partial Content` + `Content-Range`；`.wasm` 需正确流式编译 | **通过** | Go `http.ServeFile` 原生支持字节范围请求（206）与 `Last-Modified` / `304` 缓存验证；且 `loadKernelModule()` 自动解压 `.wasm.gz` 并合成 `application/wasm` 响应头。 |
| **Extension Host 包体积限制** | `bundle.go` 硬限制：**单文件 ≤ 64 MiB、总包 ≤ 256 MiB、文件数 ≤ 4096** | `unkernel.wasm.gz` ~4 MiB、`alpine.erofs` ~4 MiB、`debian.erofs` ~57 MiB | **混合方案通过** | 内置 `unkernel.wasm.gz` + `alpine.erofs` 仅 ~8–9 MiB；不把 `debian.erofs` 打进 ZIP，避免上游增长突破 64 MiB 单文件红线。 |
| **外部镜像源 CORS** | 浏览器直连外部源，受目标站点 CORS 策略限制 | `HttpBase` 跨域请求需 `Access-Control-Allow-Origin` + `Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified` | **需注意** | GitHub Releases 无 CORS；`mirror.unkernel.dev` 仅放行 `unkernel.dev` / `localhost` / 局域网 IP / `*.vercel.app`。公网自定义域名需自建或配置支持 Range+CORS 的静态镜像源。 |
| **IndexedDB 与存储** | 与 GoDesk 同源（GoDesk 本体仅用 `localStorage` 存主题/快捷方式，未占用 `kwdisk:*`） | 使用 `indexedDB`（`kwdisk:kwdata-v1`），`durability: "strict"` | **通过** | 无命名冲突；多标签页通过 Web Locks 互斥（纯 HTTP 非安全上下文自动降级为 `BroadcastChannel` 探测）。 |
| **非安全上下文（局域网纯 HTTP）** | GoDesk 常部署在 `http://<LAN-IP>:5000` | 基础内核、Worker、IndexedDB 可运行；`navigator.locks`、`navigator.clipboard`、`Cache API`、`crypto.subtle` 受限 | **可降级通过** | Unkernel 源码已专门考虑纯 HTTP 局域网场景（`IdbStore` 避开 `crypto.randomUUID()`，`data.ts` 锁降级为 `BroadcastChannel`，`distro.ts` 用 `hash53` 替代 `crypto.subtle`）。剪贴板复制提供降级方案。 |

### 4.2 专题说明：COOP/COEP、单核与未来多核演进

1. **为什么单核在 GoDesk 中可行**：
   - `js/core/worker-host.ts` 在创建 `WorkerKernel` 时先检测 `sharedMemoryAvailable()`；当 `crossOriginIsolated === false` 时，不创建 `SharedArrayBuffer`，而是通过 `postMessage` 传递控制台输入输出、帧数据与 vsock 载荷。
   - `js/web/cpu.ts` 仅在启动次级 CPU（SMP）时才检查 `SharedArrayBuffer` 与 `Atomics.waitAsync`。因此 `createKernel({ worker: true, cpus: 1 })` 在普通页面和无 COOP/COEP 的 GoDesk iframe 中均可稳定运行。
2. **为什么不引入 `coi-serviceworker` 强行解锁 iframe 跨源隔离**：
   - 按浏览器规范，子 iframe 无法单方面通过 Service Worker 让自己成为 `crossOriginIsolated`——如果顶层 GoDesk 页面未下发 COOP/COEP，子 iframe 的 `crossOriginIsolated` 恒为 `false`。
   - 仅当用户在 GoDesk 扩展列表中点击“在新标签页打开”（`/extensions/de.jianwang.unkernel/web/` 成为顶层文档）且部署于 HTTPS / `localhost` 时，Service Worker 注入 COOP/COEP 才在理论上可行；但会引入首次打开自动二次刷新和 Service Worker 生命周期管理复杂度，不符合“最轻量、低维护成本”原则。
3. **未来 SMP 演进路径**：
   - 插件代码中通过 SDK 的 `webCpuBlocker({ worker: true })` 动态探测当前上下文是否满足跨源隔离；一旦未来 GoDesk/反向代理开启 COOP/COEP 或在独立受控标签页运行，设置项可自动解锁多核选项，无需重构插件。

### 4.3 专题说明：窗口生命周期与数据安全

经审阅 GoDesk `frontend/src/App.tsx`（第 337 行、411–416 行）：
- **单窗口约束**：GoDesk 桌面内对同一 `plugin.id` 只允许打开一个窗口（`extension-de.jianwang.unkernel`），但用户仍可通过“新标签页打开”形成多实例并发。因此复用 `data.ts` 的 `acquireDiskLock()` 至关重要：第二个实例自动以内存快照模式挂载 `/data` 并显著提示“当前实例变更不持久化”。
- **最小化**：窗口 `stage === 'minimized'` 时 `closing` 为 `false`，`<ExtensionWindow />` 保持挂载，后台 Linux 内核与终端会话继续运行。
- **关闭窗口**：点击关闭按钮时 `closing` 立即变为 `true`，GoDesk 卸载 iframe，浏览器终止页面与 Worker，**不会**等待异步 `poweroff` 或 `vm.sync()`。
  - **缓解机制**：
    1. Unkernel 的 `IdbStore` 在每次 guest `fsync` / ext4 journal commit（默认 5 秒周期）时均以 `durability: "strict"` 落盘，常规写文件在数秒内即安全持久化。
    2. 工具栏提供显式 **“刷盘（Sync）”**（调用 `vm.sync()`）和 **“安全关机（Poweroff）”**（执行 guest `poweroff` 后等待 `vm.exited`）动作，并在状态栏清晰提示“关闭窗口会直接中断运行中的实例”。
    3. 独立新标签页场景下，运行中监听 `beforeunload` 提示用户确认离开。

---

## 5. 风险清单与缓解措施

| 风险 | 影响 | 严重度 | 缓解策略 |
| --- | --- | --- | --- |
| 用户浏览器版本不支持 JSPI | 无法启动任何内核 | 高 | 启动前运行 `checkSupport()`，明确展示缺失项及 Chrome 137+ / Firefox 153+ / Safari 27+ 升级指引。 |
| 外部镜像 URL 缺少 CORS 或 `Content-Range` 暴露头 | Debian/自定义远程镜像加载失败 | 中 | 内置 Alpine 保障离线可用；远程镜像设置页内置连通性预检（探测 `Range: bytes=0-63` 是否返回 `206` 与 `Content-Range`），失败时给出 Nginx/Caddy 配置示例。 |
| 浏览器隐私模式或存储配额不足导致 IndexedDB 失败 | `/data` 无法持久化 | 中 | 沿用 `data.ts` 降级策略：自动切为内存临时数据盘并显示醒目顶部横幅，不阻断启动；提供 `.kwsparse.gz` 手动导出备份。 |
| `unkernel` 上游处于快速迭代期（`v0.2.x`） | SDK API 或 ABI 变动 | 中 | 锁定 `unkernel` npm 版本，且打包脚本确保 `unkernel.wasm.gz` 与内置 `alpine.erofs` 来自同一 Release（同 `KW_ABI_VERSION`），并校验 `distros.json` 的 SHA-256。 |
| 许可证合规（MIT + GPL-2.0） | 发行插件包包含 GPL-2.0 内核与 Alpine 软件包 | 中 | 插件源码保持 MIT；打包脚本自动把上游 `LICENSE`、`LICENSE-MIT`、`THIRD-PARTY.md` 及镜像来源说明打入 ZIP 并可在“关于”弹窗查看。 |
| 手机或低内存设备分配默认内存失败 | WASM `WebAssembly.Memory` 分配 OOM | 低 | 直接使用 SDK `autoMemoryMiB()` 与 `DEFAULT_MEMORY_FALLBACK_MIB` 自动降级分配，并在设置中允许手动指定 `memoryMiB`。 |

---

## 6. 实现前最小验证清单（PoC 验收项）

在进入完整前端实现前，建议按以下顺序用最小 PoC 在 `ext dev` 与 GoDesk 嵌入环境中各验证一次：

1. **JSPI & iframe 环境验证**：在 GoDesk 窗口 iframe 内调用 `checkSupport()`，确认 `ok: true, jspi: true`、`crossOriginIsolated: false`。
2. **WASM 按需与流式解压验证**：通过相对路径 `./assets/unkernel.wasm.gz` 调用 `createKernel({ worker: true, cpus: 1, kernel: ... })`，验证页面加载时不请求 WASM，点击启动后触发请求并成功引导 busybox。
3. **Extension Host Range 请求验证**：通过相对路径 `./distros/alpine.erofs` 启动 Alpine，在浏览器 DevTools Network 确认收到 `206 Partial Content`、`Content-Range` 和分块按需请求（而非一次性拉取整文件）。
4. **IndexedDB 持久化与多标签锁验证**：在 Alpine 内写入 `/root/test.txt` 或 `/home/user/test.txt` 并执行 `sync`，关闭 GoDesk 窗口后重新打开启动，确认文件保留；同时在“新标签页”打开第二份，确认触发只读快照提示。
5. **流式上传/下载验证**：通过 `vm.spawn(..., { pty: false })` 上传一个 5–10 MiB 测试文件并导出校验 SHA-256 一致。
6. **Wisp 与远程镜像验证**：填入自定义支持 CORS+Range 的远程 `.erofs` URL 及自建 Wisp URL，分别验证远程镜像启动与 `curl`/`apk update`。
