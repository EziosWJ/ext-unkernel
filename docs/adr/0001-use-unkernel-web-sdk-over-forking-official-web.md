# 0001：基于官方 `unkernel/web` SDK 构建轻量插件，而非 Fork 官方 `web/` 应用

- 状态：已采纳（2026-11-29）

## 背景

`pithings/unkernel` 同时提供零依赖 TypeScript SDK（npm 包 `unkernel` 的 `unkernel/web` 入口，MIT）和完整演示站源码（`web/`，即 `unkernel.dev`）。我们需要决定 `ext-unkernel` 是直接复用并改造官方 `web/`，还是基于官方 SDK 构建轻量插件外壳。

## 决策

采用 **官方 `unkernel/web` TypeScript SDK + 轻量定制插件前端外壳**，并直接复用官方 MIT 模块（`@wterm/dom` 终端组件、`web/src/upload.ts` 流式文件传输逻辑、`web/src/data.ts` 磁盘互斥锁与 `.kwsparse.gz` 导出逻辑）。不 Fork 或直接打包官方 `web/` 完整应用。

## 理由

1. **避免“桌面套桌面”与快捷键冲突**：官方 `web/` 是一个约 1.4 MB / 80+ 模块的完整在线桌面（自带 Dock、顶栏、窗口管理器 `wm.ts`、随机在线壁纸、Showcase 应用库及全局快捷键），与 GoDesk 自身桌面外壳重叠。
2. **避免与纯静态子路径宿主冲突**：官方 `web/` 深度依赖 `nitro-nightly` 服务端、主仓虚拟模块 `virtual:unkernel-kernel`、根路径 `/distros/` 与 `/_gl/` 以及根作用域 Service Worker `/vm-sw.js`；而 Extension Host 将插件作为纯静态文件托管在 `/extensions/de.jianwang.unkernel/web/`。
3. **最低长期维护成本**：内核加载、流式解压、Worker 封装、IndexedDB 磁盘、Range 发行版读取、vsock、PTY、Wisp 与显示接口均已由官方 SDK 封装。上游迭代时只需升级 `unkernel` npm 依赖，无需维护侵入式 Fork Patch。

## 影响与权衡

- V1 不自带官方演示站的 Showcase 应用商店、`/vm/<port>/` 本地 Web 预览和 `wland` 多窗口 Wayland 桌面。
- 通过在前端保留 `DisplayAdapter` 扩展接口，后续仍可按需增量接入 `/dev/fb0`、WebGL2/WebGPU 或 `wland`，不会锁死演进路径。
