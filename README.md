[简体中文](README.md) | [English](README.en.md)

# DeepSeek Harness MCP 管理 · Plus

> 社区维护的 fork，基于原作者 [benzBrake/dsh-mcp-management](https://github.com/benzBrake/dsh-mcp-management) 的 **1.1.1**（MIT，见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)）。npm 包名：`dsh-mcp-management-plus`。与原作者无隶属关系。

在 DeepSeek Harness（DSH）的 Web 界面里管理 MCP 服务器：添加本地命令或远程服务、从 JSON 导入配置，并在会话里测试连接、启停项目 MCP。

## 相比上游 1.1.1 多了什么

- **修好新版 DSH 的 HTTP 400**：`POST /api/mcp-management` 的 Fetch 路由补上必需的 `requestBody: 'buffered'`。在 DSH 0.2.3-alpha.4+（含 0.3.0-rc.2）上打开「设置 → MCP」不再报 `transport failure for /api/mcp-management: HTTP 400`。
- **跨作用域复制**：在「设置 → MCP」的服务器行上多了「复制到项目」/「复制到全局」按钮。点了就把这条已保存的 MCP 配置（含启用状态）复制到另一个作用域，源配置不变；目标已有同名时先确认再覆盖。
- 包名、许可证文本、归属说明、测试与文档的整理（协议版本升到 4，插件热更新后请重启 DeepSeek Harness）。

> **不要和原版同时启用。** 两版共用插件 id `mcp-management` 和路由 `/api/mcp-management`。请先在 DSH 的插件页卸载 `dsh-mcp-management`，再安装并启用本包。已有的 `mcp.yml` 和 `.dsh/mcp.yml` 不用迁移，直接沿用。

| 作用域 | 适用场景 | 默认配置文件 |
| --- | --- | --- |
| 全局 | 当前 DSH profile 的所有项目都能用 | `<DSH_HOME>/profiles/<profile>/mcp.yml` |
| 项目 | 只在该项目目录的会话里生效 | `<项目>/.dsh/mcp.yml` |

## 安装

需要 DeepSeek Harness **0.2.2-rc.1 或更新版本**。

1. 在 DSH 侧栏打开 **插件 → 添加插件**，输入 `dsh-mcp-management-plus`（如果之前装过 `dsh-mcp-management`，先卸载它）。
2. 点击 **安装 → 立即启用**，按提示重启 DeepSeek Harness。
3. 打开 **设置 → MCP**。

如果插件页搜不到包名，把安装源切换到 **npm 官方源** 后重试。

## 添加并测试 MCP

1. 在 **设置 → MCP** 选择 **全局** 或 **项目**。选项目时先确认项目目录：可以从 **已知项目** 里选一个工作区，或填写绝对路径。
2. 点击 **添加 MCP**。本地服务选 **stdio**，填写启动命令和参数；远程服务选 **Streamable HTTP**，填写 MCP 地址及所需请求头。手头已有其他客户端的 `mcpServers` 配置时，点击 **粘贴 JSON 导入**，确认预览后导入。
3. 保存后点服务器旁的 **测试**。连接成功会显示可用工具数和耗时；新的工具会在下一轮会话请求里出现。

同名导入默认跳过；要替换当前作用域里的服务器，在预览里勾选 **同名覆盖**。编辑页的 **复制为 JSON** 可以用来备份或分享单台配置，分享前请删掉请求头和环境变量里的密钥。

### 复制到另一个作用域

在 **设置 → MCP** 中：

- 在「全局」页点某台服务器的 **复制到项目**：它会被写进当前选中项目的 `.dsh/mcp.yml`。
- 在「项目」页点 **复制到全局**：它会被写进 `<DSH_HOME>/profiles/<profile>/mcp.yml`。
- 目标已有同名服务器时会弹出确认；确认后覆盖目标，取消则什么也不改。
- 只复制已保存的配置；停用状态、环境变量、请求头、超时都会原样带过去。源作用域不动。目标文件若本身已损坏，需要先修好或重建。

## 在工作区和会话中管理

| 入口 | 可以做什么 |
| --- | --- |
| **设置 → MCP** | 对全局和项目 MCP 进行添加、编辑、删除、导入、测试、启停，以及跨作用域复制 |
| **工作区 → ⋯ → MCP 管理** | 管理所选工作区的项目 MCP；右键工作区也能打开 |
| **会话 → MCP** | 查看当前项目配置，测试、启停项目 MCP，并查看只读的全局清单 |
| **会话输入框** | 用 `/mcp list` 查看清单、`/mcp help` 查看命令；Web 输入框的 `/mcp` 选择器可直接启停服务器 |

## 常见问题

- **测试成功，但会话里还没有工具**：先确认服务器已启用、项目目录选对了，再发起下一轮请求。仍然缺工具就看面板里的挂载错误，并确认全局和项目里没有同名服务器。
- **刚更新后找不到 `/mcp` 或项目列表不全**：重启 DeepSeek Harness 并刷新浏览器。重启前也可以在设置页填写项目绝对路径。
- **手动改配置文件后没生效**：等一会儿或点 **重新加载**。面板报 YAML 错误时，修好再加载；插件会保留上一份可用挂载。
- **遇到 `already in use`**：检查全局与项目是否有同名服务器。全局页提示发现旧配置时，可以点 **迁移到 mcp.yml**，迁移前会备份原配置。
- **从原版换过来**：确认 DSH 插件页里 `dsh-mcp-management` 已卸载、`dsh-mcp-management-plus` 已启用，然后重启 DSH。两个包不能同时启用。

## 进一步阅读

- `/mcp` 命令、JSON 导入格式、YAML 示例和配置状态：见[上游使用参考](https://github.com/benzBrake/dsh-mcp-management/blob/HEAD/docs/usage.md)。
- 本地开发、测试与维护：见[上游开发指南](https://github.com/benzBrake/dsh-mcp-management/blob/HEAD/docs/development.md)；本 fork 的改动与发布说明见 [docs/FORK.md](docs/FORK.md)。
- 版本记录见 [CHANGELOG.md](CHANGELOG.md)；问题请提交到 [本 fork 的 GitHub Issues](https://github.com/rainbowsea1231/dsh-mcp-management/issues)。
- 许可证 [MIT](LICENSE)；来源与署名见 [NOTICE.md](NOTICE.md)。
