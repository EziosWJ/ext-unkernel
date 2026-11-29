# 0003：首版锁定单核 Web Worker 模式，兼容无 COOP/COEP 宿主

- 状态：已采纳（2026-11-29）

## 背景

GoDesk 与 Extension Host 当前均未向页面下发 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp`（COOP/COEP）响应头，且本次集成约束不修改 GoDesk 核心代码。按浏览器安全模型，若顶层文档（GoDesk）未启用跨源隔离，其子 iframe 无法单方面进入 `crossOriginIsolated` 状态，也无法使用 `SharedArrayBuffer`。

## 决策

首版固定以 **单核 + Web Worker 模式（`createKernel({ worker: true, cpus: 1 })`）** 作为唯一默认运行路径，不引入 `coi-serviceworker` 强行篡改响应头，不要求宿主修改 COOP/COEP 配置。

## 理由

1. **源码验证可行**：Unkernel SDK 在 `cpus: 1` 且 `worker: true` 下不依赖 `SharedArrayBuffer`，当 `crossOriginIsolated === false` 时自动回退至 `postMessage` 传输，同时把内核与 `kwemu` 执行隔离在独立 Web Worker 线程，不阻塞 GoDesk 界面交互。
2. **`coi-serviceworker` 在 GoDesk 窗口内无效**：Service Worker 无法突破顶层文档未隔离的限制，在 GoDesk iframe 中无法解锁 `SharedArrayBuffer`，反而引入首次刷新与缓存失效等维护隐患。
3. **保留未来平滑升级能力**：代码侧通过 SDK 的 `webCpuBlocker({ worker: true })` 动态检测当前上下文能力；若未来 GoDesk 开启跨源隔离或用户通过受控反向代理独立打开，可无缝解锁多核 SMP（`cpus > 1`）与共享内存传输。

## 影响与权衡

- 首版 CPU 密集型并发任务受限于单核，且 Worker 与主线程间走 `postMessage` 拷贝而非零拷贝共享内存（对终端与常规 CLI 交互影响极小）。
- 彻底消除了对 GoDesk 核心响应头改造的依赖，避免影响 GoDesk 现有内置应用与其他第三方插件的跨源资源加载。
