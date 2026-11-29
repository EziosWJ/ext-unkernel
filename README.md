# ext-unkernel

面向 [GoDesk](https://github.com/EziosWJ/GoDesk) 与 [Extension Host](https://github.com/EziosWJ/Extension-Host) 的纯 Web 独立插件，将 [Unkernel](https://github.com/pithings/unkernel)（编译为 WebAssembly 的真实 Linux 内核）以零宿主机后端的方式集成到浏览器窗口中。

- **插件 ID**：`de.jianwang.unkernel`
- **当前阶段**：V1 已实现并完成静态打包与 Range 冒烟验证（`dist/de.jianwang.unkernel-0.1.0.zip`）
- **核心原则**：纯前端、零 Go/Lua 后端、零 Host API 依赖、浏览器端本地计算与持久化

## 快速开始（构建与打包）

```sh
pnpm install
pnpm run fetch-assets   # 下载并校验固定版本的 unkernel.wasm.gz 与 alpine.erofs 到 public/
pnpm typecheck
pnpm test
pnpm build              # 构建纯静态前端至 web/
pnpm run validate       # 运行 ext pkg && ext validate dist/de.jianwang.unkernel-0.1.0.zip
```

本地联调：

```sh
ext dev                 # 启动独立 Extension Host 调试（或安装 dist/*.zip 到 GoDesk）
```

## 核心特性

- **纯客户端运行**：通过官方 TypeScript SDK（`unkernel/web`）在浏览器 Web Worker 中单核启动真实 Linux 内核，不占用 GoDesk 宿主机 CPU/内存，不修改 GoDesk 核心代码。
- **混合资源按需加载**：插件 ZIP 仅内置 `unkernel.wasm.gz`（~4 MiB）与 `alpine.erofs`（~4 MiB），点击“启动”时才拉取；Debian 等大型镜像或自定义镜像通过可配置 CORS URL 按需 Range 读取。
- **终端、文件与持久化**：集成 `@wterm/dom` 多标签终端、Guest 文件流式上传与轻量目录浏览下载弹窗，以及基于浏览器 IndexedDB 的 `/data` 持久化磁盘（含多标签互斥锁与 `.kwsparse.gz` 整盘备份导入/导出/重置）。
- **可扩展预留**：默认离线沙箱，设置项预留 `wss://` Wisp 代理配置；架构层预留 Display/Canvas 视图槽位与 SDK `display`/`evdev`/`gl`/`vk` 适配接口，供二期接入 `/dev/fb0`、WebGL2/WebGPU 与 Wayland。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [GLOSSARY.md](GLOSSARY.md) | 领域术语表（宿主、浏览器沙箱、镜像源、数据盘、传输模式等统一词汇） |
| [docs/feasibility-assessment.md](docs/feasibility-assessment.md) | 可行性与兼容性技术评估（官方 Web 复用 vs SDK 二次开发、iframe/JSPI/Worker/COOP-COEP/Range/存储矩阵与风险） |
| [docs/specs/ext-unkernel.md](docs/specs/ext-unkernel.md) | 产品与技术规格说明书（范围、交互、模块架构、数据流、分期与验收标准） |
| [docs/adr/0001-use-unkernel-web-sdk-over-forking-official-web.md](docs/adr/0001-use-unkernel-web-sdk-over-forking-official-web.md) | ADR-0001：采用官方 `unkernel/web` SDK 薄壳方案而非改造官方 `web/` 应用 |
| [docs/adr/0002-hybrid-wasm-and-distro-asset-delivery.md](docs/adr/0002-hybrid-wasm-and-distro-asset-delivery.md) | ADR-0002：WASM 与 Linux 发行版镜像采用混合分发与按需加载策略 |
| [docs/adr/0003-single-core-worker-without-coop-coep.md](docs/adr/0003-single-core-worker-without-coop-coep.md) | ADR-0003：首版优先采用单核 Web Worker 模式，兼容无 COOP/COEP 宿主 |
| [docs/adr/0004-browser-local-persistence-and-offline-first-networking.md](docs/adr/0004-browser-local-persistence-and-offline-first-networking.md) | ADR-0004：采用浏览器本地持久化（IndexedDB + `localStorage`）与默认离线网络策略 |

## 许可证说明

- 本插件自身代码、文档及所复用的 Unkernel SDK（`unkernel/web`）与辅助模块均采用 **MIT** 许可证。
- 未来打包发行时，若插件 ZIP 内置 `unkernel.wasm.gz`（含 Linux 7.x 内核与 busybox 基础系统，GPL-2.0）及 `alpine.erofs`（发行版软件包各自许可证），发行包需随附上游 `LICENSE`、`LICENSE-MIT` 与 `THIRD-PARTY.md` 声明。
