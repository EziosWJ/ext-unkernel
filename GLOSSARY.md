# ext-unkernel 术语表

`ext-unkernel` 是面向 GoDesk / Extension Host 的纯 Web 浏览器 Linux 插件。下文统一定义本仓库在文档、规格和代码中的核心术语，避免与 GoDesk 被管理主机概念混淆。

## 术语

**宿主（Host / Extension Host）**

安装、托管并分发本插件静态资源的 GoDesk 嵌入式扩展宿主或独立 `ext` 宿主。宿主仅负责静态文件服务（`/extensions/de.jianwang.unkernel/web/`），不参与任何 Linux 内核计算。

**被管理主机（Managed Host）**

运行 GoDesk 服务本身的 Linux 服务器。本插件的 Linux 计算任务**不在**被管理主机上执行，与被管理主机的文件系统、终端和进程完全隔离。

**Guest（客户机 / 浏览器 Linux 实例）**

通过 Unkernel 在用户浏览器标签页的 Web Worker 中启动的 WebAssembly Linux 内核及其用户态环境（aarch64 ELF 二进制经 `kwemu` 执行）。

**内核包（Base Kernel Bundle）**

`unkernel.wasm`（打包分发时可压缩为 `unkernel.wasm.gz`），包含编译为 WebAssembly 的 Linux 7.x 内核、内置基础 initramfs（busybox + `kwbox`/`kwtty`）、默认命令行及 `/data` 数据盘模板（`unkernel.datadisk` 自定义段）。

**发行版镜像（Distro Image）**

只读的 Linux 根文件系统镜像（`.erofs` 或 `.ext4`，卷标 `kwroot`），如 `alpine.erofs`、`debian.erofs`。运行时以只读底层挂载在 overlayfs 之下，不写入修改。

**数据盘（Data Disk / `kwdata`）**

挂载于 Guest `/data` 的可写 ext4 虚拟磁盘，存储于浏览器 IndexedDB（数据库名 `kwdisk:kwdata-v1`）。各发行版对根文件系统的写操作通过 overlayfs 持久化在 `/data/distros/<name>/` 中。

**稀疏盘快照（`.kwsparse.gz`）**

Unkernel 用于备份和恢复数据盘的稀疏块归档格式（gzip 压缩），仅记录非零数据块，供浏览器导出本地备份或重新导入恢复。

**磁盘互斥锁（Disk Lock）**

基于浏览器 Web Locks API（非安全上下文降级为 `BroadcastChannel` 探测）的跨标签页锁，确保同一浏览器中只有一个插件实例以持久写模式打开 IndexedDB 数据盘；并发打开的第二个实例自动降级为只读快照/内存模式。

**JSPI（JavaScript Promise Integration）**

WebAssembly 栈切换标准（`WebAssembly.Suspending` / `WebAssembly.promising`），供 Unkernel 在单线程事件循环中挂起和恢复内核执行栈。它是运行 Unkernel 的硬性浏览器前置条件。

**跨源隔离（Cross-Origin Isolation, COOP/COEP）**

页面同时满足 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp` 后的安全上下文状态（`self.crossOriginIsolated === true`），用于解锁 `SharedArrayBuffer`。本插件首版单核模式**不依赖**跨源隔离。

**单核模式（UP / Single-Core）**

`cpus: 1` 的内核运行模式，可在未开启 COOP/COEP 的同源 iframe 与 Web Worker 中直接运行，通过 `postMessage` 与主线程通信。

**多核模式（SMP）**

`cpus > 1` 的多处理器内核模式，每个虚拟 CPU 运行在独立嵌套 Web Worker 中并共享同一块 `SharedArrayBuffer`，强依赖跨源隔离上下文。

**Wisp 代理（Wisp Proxy）**

基于 WebSocket 的轻量 TCP 多路复用代理协议，用于在浏览器沙箱中为 Guest 提供出站 TCP 联网能力。

**Guest 目录浏览器（Guest File Browser）**

插件内嵌的轻量文件浏览弹窗，通过 `vm.exec` 列出 Guest 指定目录的条目，支持点击流式下载文件/目录打包以及向当前目录流式上传文件。
