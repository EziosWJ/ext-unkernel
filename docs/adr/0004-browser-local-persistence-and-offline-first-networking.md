# 0004：采用浏览器本地持久化（IndexedDB + `localStorage`）与默认离线网络策略

- 状态：已采纳（2026-11-29）

## 背景

`ext-unkernel` 要求零 Go/Lua 后端、零 Host API 依赖，并支持数据持久化、文件导入导出及预留 Wisp 网络代理能力。同时经核实，Unkernel 官方 Wisp 服务端 `wss://wisp.unkernel.dev:6680/` 仅允许 `unkernel.dev` 与 `localhost` 来源，对局域网 IP 和公网自定义域名均会拒绝连接。

## 决策

1. **全浏览器本地持久化，零 Host API 依赖**：
   - Guest `/data` 持久化磁盘直接使用 SDK 的 `openDataDisk()` 存于浏览器 IndexedDB（`kwdisk:kwdata-v1`，`durability: "strict"`），并复用官方 `data.ts` 的跨标签页互斥锁（Web Locks，纯 HTTP 降级为 `BroadcastChannel`）及 `.kwsparse.gz` 整盘备份导入/导出/重置能力。
   - 插件自身偏好配置（镜像选择、远程镜像列表、内存大小、Wisp 地址、终端字号）保存在浏览器 `localStorage`（命名空间 `ext-unkernel:v1:*`），不读写 Extension Host 的服务端配置或业务 SQLite。
2. **默认离线，按需配置 Wisp 联网**：
   - 默认不向 `createKernel` 传入 `net` 选项，Guest 以纯离线沙箱启动，无 `eth0`。
   - 设置面板预留 Wisp WebSocket URL 输入项（`ws://`、`wss://` 或同源相对路径如 `/wisp/`），用户填写自建或可用代理地址后即启用 `wisp` 网络后端。

## 影响与权衡

- 插件完全脱离后端状态，在 GoDesk 嵌入模式、独立 `ext` 宿主甚至纯静态服务器中行为完全一致。
- 数据与偏好绑定于当前浏览器与站点源（Origin），跨设备同步需通过内置的 `.kwsparse.gz` 整盘导出/导入手动完成。
- 默认离线避免了私有部署环境下连不上官方 Wisp 白名单导致的误报错，并避免在用户不知情的情况下将 Guest 流量发往第三方中转服务。
