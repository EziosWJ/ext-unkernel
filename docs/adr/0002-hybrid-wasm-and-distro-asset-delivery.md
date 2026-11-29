# 0002：WASM 内核与发行版镜像采用混合分发与按需加载策略

- 状态：已采纳（2026-11-29）

## 背景

Unkernel 运行需要内核包（`unkernel.wasm` 原始 ~9–10 MiB / gzip 后 ~3–4 MiB）和可选发行版镜像（`alpine.erofs` ~4 MiB、`debian.erofs` ~57 MiB）。同时受限于以下约束：

- GoDesk 核心程序体积不能增加；
- Extension Host 插件 ZIP 限制为 **单文件 ≤ 64 MiB、总计 ≤ 256 MiB**；
- GitHub Releases 不提供 CORS 头，官方 `mirror.unkernel.dev` 仅放行 `unkernel.dev`、`localhost`、局域网 IP 和 `*.vercel.app`，在公网自定义域名下会被浏览器跨域拦截；
- SDK Worker 模式下，`HttpBase` 严格要求镜像 URL 支持 HTTP `206 Partial Content` 与 `Content-Range`。

## 决策

采用 **混合资源分发 + 按需加载策略**：

1. **插件 ZIP 内置轻量基础资源**：构建打包时将锁版本的 `unkernel.wasm.gz`（~4 MiB）与 `alpine.erofs`（~4 MiB）打入插件 `web/` 目录（整包约 8–9 MiB，通过脚本拉取校验，不提交大文件进 Git）。
2. **严格按需加载**：打开插件页面不发起 WASM 或镜像请求；仅在用户点击“启动”时才由 SDK 流式下载并解压 `unkernel.wasm.gz`，通过 Extension Host `http.ServeFile` 对 `alpine.erofs` 进行 HTTP Range 分块加载。
3. **大型与自定义镜像走外部可配置 URL**：不将 `debian.erofs`（~57 MiB，逼近 64 MiB 单文件红线）塞入插件 ZIP，而是在设置页支持配置任意支持 CORS + HTTP Range 的镜像源 URL（并提供一键 Range/CORS 预检）。

## 影响与权衡

- GoDesk 主程序体积零增加；在离线、内网或公网自定义域名下均能开箱运行 Alpine 与 Base Shell（BusyBox），不依赖第三方域名白名单。
- 插件 ZIP 体积约为 8–10 MiB（高于纯 JS 插件），但远低于 Extension Host 的 256 MiB 上限，且换取了极高的开箱可靠性。
- 打包发行时需随附上游 `LICENSE`、`LICENSE-MIT` 与 `THIRD-PARTY.md` 以满足 GPL-2.0 内核与发行版软件包的合规要求。
