<div align="center">
  <img src="public/icon.svg" width="96" height="96" alt="Unkernel Linux 图标">
  <h1>Unkernel Linux · 浏览器中的 Linux</h1>
  <p><strong>一个真正的 Linux 内核，跑在浏览器里。</strong></p>
  <p>纯 Web 的 GoDesk 扩展，在插件窗口内启动 WebAssembly Linux 内核 — 没有宿主机后端、没有 Host API、没有服务端进程。</p>
  <p>
    <a href="https://github.com/EziosWJ/ext-unkernel/releases"><img src="https://img.shields.io/badge/release-v0.1-blue" alt="最新版本"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
    <a href="manifest.json"><img src="https://img.shields.io/badge/Extension_Host-%3E%3D0.1.0-green" alt="Extension Host 0.1.0 或更新版本"></a>
    <a href="https://www.webassembly.org/"><img src="https://img.shields.io/badge/runtime-WebAssembly-654FF0?logo=webassembly&logoColor=white" alt="WebAssembly"></a>
  </p>
  <p><a href="README.md">English</a> · 简体中文</p>
</div>

![Unkernel Linux 空闲态启动台](docs/screenshots/overview.png)

Unkernel Linux 把整套 Linux 客户机放进浏览器：编译为 WebAssembly 的内核、BusyBox initramfs、Alpine（或自定义）根文件系统、PTY 终端、文件与端口面板，以及基于 IndexedDB 的 `/data` 数据盘。被管理主机上不执行任何东西，插件也不包含 Go 或 Lua 后端。

> **状态 — v0.1.0。** V1 基线与 V1.1 完善项均已实现：按需发行版镜像、支持搜索与剪贴板的多标签终端、文件管理与内嵌文本编辑、端口预览、数据盘备份与恢复、Wisp 联网与 HTTP 转发路由、重构后的工作台，以及中英双语界面。类型检查与 269 项单元测试通过，打包与 `ext validate` 通过。最新工作台的浏览器端人工核验仍待完成。

## 功能

- **纯浏览器 Linux 虚拟机** — 通过官方 `unkernel/web` SDK，在单核 Web Worker（`cpus: 1`）中启动 Linux 7.x `aarch64` 客户机。零 Go/Lua 后端、零 Host API 调用，不依赖 `SharedArrayBuffer`，也不要求宿主提供 COOP/COEP。
- **按需加载发行版镜像** — 内置 Alpine 3.24（约 4 MiB）与零额外下载的 BusyBox 基础 Shell；只有点击启动时才通过 HTTP `Range` 分块拉取。支持按 URL 添加远程 `.erofs`/`.ext4` 镜像、检测 CORS + `206 Partial Content`，或从 `distros.json` 镜像索引批量导入。页面空闲期不会预下载大文件。
- **生命周期与启动反馈** — 空闲态为互动式启动台，包含本地 JSPI 预检、Worker/下载/编译/内存/引导五阶段进度、宿主日志流与可取消启动。运行态提供刷盘、安全关机、重启实例与强制停止。
- **多标签终端** — 最多 8 个 `@wterm/dom` PTY Shell，自动适配窗口尺寸，支持终端内搜索（`Ctrl+Shift+F`）、带 HTTP 降级的复制/粘贴与 OSC 52、`Alt+T` / `Alt+W` / `Alt+1..9` 标签快捷键，以及失败自动回退 DOM 的可选 WebGL2 渲染器。文件可直接拖入终端，流式写入 `~/Downloads`。
- **文件侧栏** — 通过面包屑与路径栏浏览 Guest 目录、显示/隐藏点文件、新建目录、重命名、二次确认删除、下载单文件或将多选打包为 `.tar.gz`、向当前目录上传，并可就地编辑小体积文本文件。传输显示字节进度且支持取消。
- **端口侧栏** — 通过 `vm.connect(port)` + `fetchOver()` 向 Guest `127.0.0.1:<port>` 的服务发 HTTP 请求，查看状态码、响应头与正文，并在受限 `iframe srcdoc` 中预览 HTML。不注册根路径 Service Worker。
- **持久化 `/data` 数据盘** — 可写 ext4 数据盘存储在 IndexedDB，使用「同一时间一个标签页」的 Web Lock（纯 HTTP 下会降级为 BroadcastChannel 探测）；其他标签页占用时以内存快照运行并显示横幅。提供配额与持久化申请、显式刷盘，以及 `.kwsparse.gz` 整盘导出、导入与重置。
- **默认离线的网络** — 未配置时 Guest 完全没有网络。填写 Wisp 地址可启用 TCP，并提供真实握手探测；HTTP 转发路由把 Guest 域名映射到目标基础 URL，可独立于 Wisp 生效。两者都在下次启动时应用。
- **工作台布局与本地化** — 40 px 顶栏、48 px 左侧导轨、260–560 px 可拖拽侧栏（< 760 px 降级为浮层抽屉）、26 px 可交互状态栏（含内存与实时网络计数）、五分类设置弹窗，完整 `zh-CN` / `en` 界面。

![Unkernel Linux 运行 Alpine 并展开文件侧栏](docs/screenshots/workspace.png)

## 环境要求

- **GoDesk**（Extension Host `>= 0.1.0`），或独立的 Extension Host / 静态 Web 服务器。
- 支持 **WebAssembly JSPI** 的浏览器：Chrome / Edge 137+、Firefox 153+、macOS 上的 Safari 27+，或 iOS/iPadOS 27 上的任意浏览器。不支持 JSPI 时，预检会说明缺失项，且不会下载任何资源。
- 建议使用 **HTTPS 或 `localhost`**，以便 Web Locks 与持久化存储正常工作。纯 `http://` 页面也可运行，但磁盘锁会降级为 `BroadcastChannel` 探测。
- 提供内置镜像时需要支持 **Range 请求** 的 HTTP 服务。`ext dev` 支持；普通 `python3 -m http.server` 不支持，只能渲染空闲界面，无法启动镜像。
- 被管理主机无需任何依赖：不需要 Shell 命令、Docker、Node.js 或可写路径。Node.js 与 pnpm 仅用于构建插件。

## 安装

从代码仓库构建扩展包：

```sh
git clone https://github.com/EziosWJ/ext-unkernel.git
cd ext-unkernel
pnpm install
pnpm run fetch-assets   # 下载并校验固定版本的内核与 Alpine 镜像
pnpm typecheck
pnpm test
pnpm build              # 构建静态前端至 web/
pnpm run validate       # ext pkg + ext validate dist/de.jianwang.unkernel-0.1.0.zip
```

`pnpm run validate` 会生成 `dist/de.jianwang.unkernel-0.1.0.zip`。压缩包只包含运行时文件 —— `manifest.json`、`web/` 与固定的内核/镜像资源；`docs/`、`src/` 与 README 不会打入包内。

安装方式二选一：

- **GoDesk** — 打开扩展页面，安装该 ZIP，然后启动 **Unkernel Linux**。
- **独立 Extension Host** — 在仓库内运行 `ext dev` 获得热重载开发实例，或用任意支持 Range 的静态服务器托管构建后的 `web/`。

## 配置

所有设置保存在当前浏览器的 `localStorage`（键名 `ext-unkernel:v1:preferences`）。没有宿主配置 schema，也没有服务端状态，因此在 GoDesk、独立宿主与静态预览中的行为完全一致。

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `selectedDistroId` | string | `"alpine"` | 选中的镜像：`"alpine"`、`"none"`（BusyBox 基础 Shell），或自定义镜像 ID。 |
| `customDistros` | array | `[]` | 远程镜像条目 `{ id, name, url, description? }`。 |
| `memoryMiB` | number \| `null` | `null` | 内核内存（MiB）；`null` 表示按浏览器环境自动计算，手动值最小 64 MiB。 |
| `persistData` | boolean | `true` | 挂载 IndexedDB 支撑的 `/data` 数据盘；`false` 使用内存快照。 |
| `wispUrl` | string | `""` | Wisp 服务地址（`ws://`、`wss://` 或同源路径如 `/wisp/`）；留空则 Guest 离线。 |
| `fetchRoutes` | array | `[]` | HTTP 路由 `{ id, host, targetUrl }`，把 Guest 普通 HTTP 请求经浏览器转发。 |
| `terminalFontSize` | number | `13` | 终端字号，10–24 px。 |
| `terminalRenderer` | `"dom"` \| `"webgl"` | `"dom"` | `@wterm/dom` 渲染器；WebGL2 不可用时自动回退 DOM。 |
| `language` | `"auto"` \| `"zh-CN"` \| `"en"` | `"auto"` | 界面语言，`auto` 跟随浏览器。 |

内存、磁盘模式、网络与自定义镜像均在**下次启动**时生效；运行中的 Guest 保持启动时的选项。

## 使用

- **空闲态** — 选择发行版卡片或添加远程镜像，确认 JSPI 预检，然后启动；高级设置一键可达。
- **运行态** — 左侧导轨切换文件、端口与存储侧栏；顶栏提供刷盘与电源菜单；终端标签位于工作区上方。
- **状态栏** — 点击模式、内存、网络或磁盘区段，可直达对应设置分类或存储面板；语言区段用于中英切换。
- **设置** — 五个分类：常规与终端、发行版镜像、网络与路由、环境诊断、关于。修改立即保存。

## 架构

插件是 React + TypeScript 前端，与 `unkernel/web` SDK 之间只有一个运行时边界，不存在后端进程。

| 层次 | 路径 | 职责 |
| --- | --- | --- |
| 工作台壳层 | `src/App.tsx` | 内核快照状态、三档布局、侧栏、终端标签、电源与刷盘动作 |
| UI 组件 | `src/components/` | 顶栏、启动台、左导轨、侧栏、文件浏览、端口预览、存储、设置、终端 |
| 内核控制器 | `src/runtime/kernelController.ts` | `createKernel({ worker: true, cpus: 1, ... })`、启动阶段、PTY Shell、统计、刷盘与停止 |
| 发行版注册表 | `src/runtime/distros.ts` | 内置镜像、自定义条目、Range/CORS 探测、`distros.json` 索引导入 |
| Guest 文件 | `src/runtime/files.ts` | POSIX/BusyBox 脚本、流式上传下载、新建/重命名/删除、文本读写、中止 |
| 数据盘 | `src/runtime/storage.ts` | IndexedDB 磁盘、Web Locks/BroadcastChannel 锁、导出、导入、重置、持久化 |
| 网络 | `src/runtime/network.ts` | Wisp 地址校验与握手探测、`fetchRoutes` 构造 `NetSpec` |
| 端口预览 | `src/runtime/portPreview.ts` | 通过 `vm.connect` + `fetchOver` 访问 Guest HTTP、响应头/正文解析、2 MiB 上限 |
| 偏好设置 | `src/runtime/preferences.ts` | `localStorage` schema、默认值、清洗 |
| 环境预检 | `src/runtime/preflight.ts` | `checkSupport()`、安全上下文、跨源隔离、IndexedDB、SMP 阻塞原因 |
| 本地化 | `src/i18n/` | `zh-CN` / `en` 文案与语言解析 |
| 构建资源 | `scripts/fetch-assets.mjs` | 固定上游 Tag、SHA-256 校验、许可证提取 |

控制器把选中的镜像、内存、磁盘与网络参数传给 `createKernel()`。SDK 在 Web Worker 中运行 Guest；页面只负责终端、面板与浏览器持久化。`DisplaySlot` 与 `DisplayAdapter` 接口保留为 V2 挂载点，用于帧缓冲 Canvas、`evdev`、音频、GL/Vulkan，以及宿主机具备跨源隔离时的多核 SMP。

## 限制与安全

- **单核是设计选择。** GoDesk 以同源 iframe 嵌入插件且没有 COOP/COEP，页面不是跨源隔离的，`SharedArrayBuffer` 不可用，因此 Guest 始终以 `cpus: 1` 启动。
- **生命周期限于浏览器。** 关闭窗口即终止虚拟机；数据只有在 Guest 刷盘或正常关机后才写入 IndexedDB，运行中界面会给出关闭提醒。浏览器仍可能在存储压力下回收数据，建议在提示时授予持久化存储。
- **同一时间一个标签页。** 数据盘由 Web Lock 保护；其他标签页持锁时，本实例降级为纯内存快照并显示横幅。
- **不与宿主机文件系统互通。** 文件只能通过浏览器上传/下载进出，被管理主机的目录永远不会被挂载。
- **网络默认关闭。** 启用 Wisp 后，代理可以看到 Guest 的出站目标与未加密的 HTTP 内容（HTTPS 仍端到端加密）。官方 `wisp.unkernel.dev` 只接受其白名单内的官方 Origin，请使用自建或明确获准的 Wisp 服务。`fetchRoutes` 为纯 HTTP，并受目标站点 CORS 策略限制。
- **远程镜像必须支持流式读取。** 镜像服务器需对 `Range: bytes=0-63` 返回 `206 Partial Content`，允许本页 Origin，并暴露 `Content-Range`；返回 `200` 表示不支持 Range，无法启动。
- **资源上限。** 端口预览响应上限 2 MiB，内嵌文本编辑上限 512 KiB（含 NUL 的二进制内容会被拒绝），终端最多 8 个 Shell；不注册根路径 `/vm-sw.js` Service Worker。
- **第三方许可。** 插件代码为 MIT；内置内核与 BusyBox 为 GPL-2.0，Alpine 软件包各自遵循其许可证。声明随附于 `web/licenses/` 与 `web/THIRD-PARTY.md`。

## 开发与验证

```sh
pnpm install
pnpm run fetch-assets   # 固定版本 unkernel.wasm.gz + alpine.erofs，SHA-256 校验
pnpm typecheck
pnpm test               # Vitest，9 个文件共 269 项测试
pnpm build
pnpm run validate       # ext pkg + ext validate
pnpm run pack           # 仅 ext pkg
```

`scripts/fetch-assets.mjs` 固定上游发布 Tag、文件名与 SHA-256，并把上游 `LICENSE`、`LICENSE-MIT` 与 `THIRD-PARTY.md` 写入 `public/`。大体积二进制不提交进 Git。

验证以单元测试加浏览器人工清单为主；仓库刻意不提供 Playwright E2E 套件。人工清单覆盖同标签页重启后的持久化、跨标签页磁盘锁、剪贴板降级、终端搜索与快捷键、传输取消、文本编辑上限、Wisp 握手、HTTP 转发路由与端口预览。

## 文档

- [产品与技术规格说明书](docs/specs/ext-unkernel.md) — 范围、状态机、子系统契约、打包与验收标准。
- [可行性评估](docs/feasibility-assessment.md) — SDK 薄壳与改造官方 Web 的路线对比、JSPI/Worker/Range/存储兼容矩阵、风险。
- [UI 重构设计方案](docs/ui-redesign-plan.md) — 工作台布局、响应式断点、侧栏与设置结构。
- [术语表](GLOSSARY.md) — 宿主、浏览器沙箱、镜像源、数据盘、传输模式。
- [架构决策记录](docs/adr/) — SDK 薄壳、混合资源分发、单核 Worker、浏览器本地持久化。
- [第三方声明](public/THIRD-PARTY.md) — 随附许可证。

## 许可证

[MIT](LICENSE) © 2026 Jian Wang。内置第三方组件遵循各自许可证，详见 [public/THIRD-PARTY.md](public/THIRD-PARTY.md)。
