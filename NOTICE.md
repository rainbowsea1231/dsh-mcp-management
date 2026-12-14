# NOTICE — 来源与署名

`dsh-mcp-management-plus` 是社区维护的 fork，原项目为：

- **dsh-mcp-management 1.1.1**，作者 **benzBrake**
  - 仓库：https://github.com/benzBrake/dsh-mcp-management
  - npm：https://www.npmjs.com/package/dsh-mcp-management

## 许可

上游 npm 发布包的 `package.json` 声明了 `"license": "MIT"`；截至 2026-12-14，上游 GitHub 仓库根目录没有 `LICENSE` 文件。本 fork 沿用该 MIT 声明并补齐了许可证正文（[LICENSE](LICENSE)），版权行同时保留原作者与本 fork 的署名。原作者不对本 fork 背书。

## 来源

本 fork 的 1.2.0 代码基线来自 npm 上发布的 `dsh-mcp-management@1.1.1` tarball：

- 文件：`dsh-mcp-management-1.1.1.tgz`
- sha1 shasum：`a2fa0ed3271c33d9560094bc2585e58d32eac286`
- integrity：`sha512-o/Iyk1c8WzkSvv/ecTgbZDyJ2zhmun1Ibs4uGlhO20+OGsG8q49H1PfTMmW55+UUS3l3a2d79V4flqAE8O7+IQ==`

本仓库更早的提交（到 `a73a057` 为止）是基于上游 GitHub `main`（当时为 1.0.0）的修复分支，保留在 git 历史里供对照。

## 本 fork 的修改

- `src/host/index.js`：`POST /api/mcp-management` 的 Fetch 路由补上 `requestBody: 'buffered'`（修复新版 DSH 的 HTTP 400）。
- `src/host/rpc.js`、`src/client/client.js`：新增跨作用域复制（RPC `copy` 动作 + 设置页的「复制到项目 / 复制到全局」按钮）。
- `src/host/constants.js`、`src/client/client.js`：包名/模块 id 改为 `dsh-mcp-management-plus`，版本 1.2.0，协议版本 4。
- 测试、文档、`LICENSE`、`NOTICE.md`、发布元数据。

其余功能来自上游 1.1.1，版权归原作者所有。
