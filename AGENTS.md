# 开发约定

优先用最简单的方案满足当前需求。安全措施以已确认的需求为准，额外的限制和验证流程仅在用户明确要求时加入。

## 架构边界

- 本仓库为纯 Web 前端 GoDesk 插件（`entry.web` 唯一入口），不引入 Go/Lua 后端，不依赖 Extension Host 的后端或 Host API，不修改 GoDesk 核心代码。
- 所有静态资源引用必须使用相对路径，保证在 `/extensions/de.jianwang.unkernel/web/` 子路径下运行正常。
- WASM 内核与发行版镜像必须按需加载，禁止在页面初始化阶段自动下载大体积二进制资源。

## 领域文档

探索或修改本仓库前，先阅读：

- 根目录 [GLOSSARY.md](GLOSSARY.md)
- [docs/adr/](docs/adr/) 中与改动相关的架构决策记录
- [docs/specs/ext-unkernel.md](docs/specs/ext-unkernel.md) 与 [docs/feasibility-assessment.md](docs/feasibility-assessment.md)
