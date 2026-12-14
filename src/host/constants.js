/**
 * 常量：插件身份、RPC 通道、作用域、清单文件头。
 *
 * 这里的字符串会直接落进用户磁盘（两个 YAML 头）或变成 Loader 行的 name，
 * 改动前先看 docs/architecture.md 的“兼容性”一节。
 */

/** 被挂载的宿主机插件：配置一行，就是一个 MCP 服务器实例。 */
export const MCP_CLIENT = '@deepseek-ai/dsh-mcp-client'

/** 插件名：cordis 里插件的 name（cordis.patch.yml 里 insert 的 id 必须一致）。 */
export const PLUGIN_NAME = 'mcp-management'

/** 与 package.json 的 version 保持同步（scripts/check.mjs 会校验）。 */
export const PLUGIN_VERSION = '1.2.0'

/**
 * 客户端 ↔ 宿主的接口版本，随 `state` 回给面板；client.js 的 REQUIRED_REVISION 与它对齐。
 *
 * 插件热更新只换浏览器那半，宿主那半要等 DSH 重启才换新 —— 两份代码对着跑时，
 * 面板就得知道「宿主还是启动时那份」。凡是客户端会用、只有新宿主才发的字段，
 * 都把这个数 +1；旧宿主不发这个字段（按 0 算），面板据此提示重启 DeepSeek Harness。
 *
 *   2 → state 多了 revision；projects 带 title、按侧边栏顺序
 *   4 → 新增跨作用域复制动作 copy（plus fork）
 */
export const PROTOCOL_REVISION = 4

/** 浏览器侧 RPC 前缀，与 client.js 里的 PREFIX 必须一致。 */
export const PREFIX = 'mcp-management'

/** RPC 挂在宿主的 /api 前缀下。 */
export const CHANNEL = '/api'

/** 完整 RPC 路径：POST /api/mcp-management */
export const RPC_PATH = `${CHANNEL}/${PREFIX}`

/** serverName 同时是工具前缀（mcp__<name>__*）和 entry id 的来源，字符集收窄。 */
export const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/

export const GLOBAL_SCOPE = 'global'
export const PROJECT_SCOPE = 'project'

export const PROJECT_FILE_HEADER = `# 项目级 MCP —— 只在这个工作目录的会话里生效（dsh-mcp-management-plus 管理）
#
# name              → 工具前缀 mcp__<name>__*
# transport         → stdio | streamable-http
# command/args/cwd  → stdio 启动命令
# url/headers       → streamable-http 地址
# env               → 子进程环境变量
# toolCallTimeoutMs → 单次工具调用超时
# enabled: false    → 保留配置但不连接
`

export const GLOBAL_FILE_HEADER = `# 全局 MCP —— 所有项目、所有会话都能用（dsh-mcp-management-plus 管理）
#
# name              → 工具前缀 mcp__<name>__*
# transport         → stdio | streamable-http
# command/args/cwd  → stdio 启动命令
# url/headers       → streamable-http 地址
# env               → 子进程环境变量
# toolCallTimeoutMs → 单次工具调用超时
# enabled: false    → 保留配置但不连接
`
