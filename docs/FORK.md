# dsh-mcp-management-plus — fork 说明

## 定位

给 DeepSeek Harness 用的 MCP 管理插件，社区维护 fork，发布在 npm：

- 包名：`dsh-mcp-management-plus`
- 当前版本：`1.2.0`
- 上游：`dsh-mcp-management@1.1.1`（benzBrake，MIT）
- 许可证与署名：[LICENSE](../LICENSE)、[NOTICE.md](../NOTICE.md)

目标：上游 1.1.1 的全部功能，加上 DSH 新版兼容修复和一个自己的功能（跨作用域复制），
自己掌握发布节奏，不再依赖上游什么时候合 PR。

## 与上游的关系

- fork 的源码基线是 npm 发布的 1.1.1 tarball。上游 GitHub `main` 当时仍停在 1.0.0；
  1.1.x 的 gitHead 不在 GitHub 上，因此用 npm tarball 而不是 GitHub `main`。
- npm 包名必须不同（`dsh-mcp-management` 已被原作者占用）。本包用不带作用域的新名字。
- 插件内部 id 与 RPC 路径**保持不变**（`mcp-management` / `/api/mcp-management`），
  这样 `mcp.yml`、`.dsh/mcp.yml`、用户已有的 profile 配置和 localStorage 里的项目目录都能沿用。
  代价：**不能和原版同时启用**，安装前先在 DSH 插件页卸载 `dsh-mcp-management`。
- 浏览器模块 id、`cordis.patch.yml` 的 `insert.name`、`package.json` 的 `name` 都改成新包名；
  `PLUGIN_VERSION` 与 `package.json` version、`PROTOCOL_REVISION` 与 `REQUIRED_REVISION` 保持一致（`npm run check` 校验）。

## 改动清单

### 1. Fetch 路由 requestBody（修复）

DSH 0.2.3-alpha.4+ 的 `createSharedFetchHandler` 只有路由声明 `requestBody: 'buffered'`
或 `streamingBody` 时才读请求体。上游 1.1.1 的 `connection.fetch.register({ path, methods, fetch })`
漏了这个字段，请求到达插件时 body 是空的，`request.json()` 抛错 → HTTP 400。

```diff
       const dispose = rpcCtx.connection.fetch.register({
         path: RPC_PATH,
         methods: ['POST'],
+        // DSH 0.2.3-alpha.4+ 按这个字段决定 bridge 是否读取请求体；漏了就只能拿到空 Request，
+        // request.json() 失败 → 400 invalid client-request envelope。
+        requestBody: 'buffered',
         fetch: async (request) => {
```

`tests/apply.test.mjs` 里有一条断言锁住它。这个问题也已提交给上游：PR #2
（https://github.com/benzBrake/dsh-mcp-management/pull/2）。

### 2. 跨作用域复制（新功能）

设置 → MCP 里每台服务器多一个按钮：全局页是「复制到项目」，项目页是「复制到全局」。

- 宿主 RPC：`dispatch(runtime, 'copy', { from, to, name, dir?, replace?, overwrite? })`
  - `from` / `to`：`global` 或 `project`（不能相同）；`dir`：项目作用域目录（与 save 等同义）
  - `replace: true`：目标作用域已有同名条目时替换，否则返回 `duplicate-name`
  - `overwrite: true`：目标文件本身解析失败时从空列表重建，否则返回 `file-invalid`
  - 成功后写目标文件（沿用 `writeServersFile` 的 `.bak` 与文件头），并按目标作用域 `resync`
  - 源配置不动；配置深拷贝（含 `enabled` 状态）
  - 其他错误码：`not-found`、`invalid-scope`、`same-scope`
- 客户端：`McpSection.copyServer` 读当前 `state` 判断目标是否同名 → 冲突时 `window.confirm` →
  调 `copy` → 清空旧提示、刷新 state、成功条显示「已把 X 复制到 Y」；条目按钮只在设置页出现
  （工作区弹窗不传 `onCopy`）。
- 协议：`PROTOCOL_REVISION` 从 3 抬到 4，客户端 `REQUIRED_REVISION = 4`，旧宿主热更新时会提示重启，
  复制按钮在旧宿主上禁用（`externalUnavailable`）。
- 测试：`tests/host.test.mjs` 新增两条，覆盖两个方向、同名拦截、replace 覆盖、源不变、参数错误与坏目标文件。

### 3. 包名 / 版本 / 资料

- `package.json`：`name` → `dsh-mcp-management-plus`，`version` → `1.2.0`，仓库/issue 链接指向本 fork，
  `files` 增加 `LICENSE`、`NOTICE.md`、`README.en.md`。
- `PLUGIN_VERSION` → `1.2.0`；`PLUGIN_NAME` / `PREFIX` 不变。
- 两份 YAML 文件头注释里的插件名改成 `dsh-mcp-management-plus`；`probe` 的 client name 同步。
- `client.js`：模块 id、`STYLE_ID` 改成 plus；`LS_KEY` 保持 `dsh-mcp-management/project-dir`，
  从原版升级的人存过的项目目录不丢。
- 新增 MIT `LICENSE`（保留原作者版权行）与 `NOTICE.md`；CHANGELOG 顶部加入 1.2.0，下面保留上游原文。
- 删除与 1.0.0 时代绑定的旧客户端测试、PowerShell 安装脚本和旧架构文档，保留并通过：
  `tests/apply.test.mjs`、`host.test.mjs`、`import.test.mjs`、`parity.test.mjs`。

## 开发与验证

```powershell
npm install
npm test          # 43 个用例（含 3 条设置面板接线：跨作用域复制按钮 → RPC / confirm）
npm run check     # 包名 / 模块 id / 版本与协议 / 入口 / fork 功能 / 行为基线
npm pack --dry-run
```

发布（npm 现在要求发布账号开启 2FA，或使用 Bypass 2FA 的 Granular Access Token；
本机账号当前 `tfa: false`，具体步骤与坑见 [RELEASE.md](RELEASE.md)）：

```powershell
npm publish --access public --registry=https://registry.npmjs.org/
```

## 上游同步

保留两个 git remote：`origin` 指上游（benzBrake），`fork` 指本仓库。上游发了新版本时：
从 npm 取新 tarball（或从 GitHub 取）→ 对比 `src/` → 保留本 fork 的两组改动（`requestBody`、
`opCopy` + 客户端按钮 + 文案）→ 版本号前进 → `npm test` / `npm run check`。

已知边界（与上游 1.1.1 相同）：每个会话各连一份 MCP 进程；新工具下一轮请求才出现；
浏览器半是单文件、不能加顶层 import；`sse` 按 `streamable-http` 近似。
