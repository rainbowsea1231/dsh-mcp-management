/**
 * `/mcp` 指令：在输入框里管理 MCP，不切设置页。
 *
 * 这个模块只做「解析参数 → 调 rpc.js 的动作 → 组一段可读文本」，
 * 落盘、备份、重挂一律复用 rpc.js 的 op*，所以指令和面板永远是同一套行为。
 *
 * 几个刻意的选择：
 *   - 不 import 任何 `@deepseek-ai/*`：宿主侧一直靠 ctx.get/inject 拿服务，
 *     注册表那边的 CommandDefinitionId 是可选的，省掉就能继续零新增依赖。
 *   - 不声明 `input.hint`：声明了宿主的输入框会先用 leadingInput 认领，
 *     用户得再按一次回车；不声明则 `/mcp off github` 一行直接执行。
 *   - `recordInput: false`：参数里可能带 `--env` / `--header` 的密钥，
 *     不把整行写进会话日志。
 *
 * 作用域：add 默认写项目清单（--global 抬到全局）；启停 / 删除 / 测试先找项目，
 * 再找全局，输出里始终回显真正作用的那个作用域。
 */

import { GLOBAL_SCOPE, PROJECT_SCOPE } from './constants.js'
import { probeServer } from './probe.js'
import {
  describeScope,
  opInit,
  opReload,
  opRemove,
  opSave,
  opToggle,
  sessionDirOf,
} from './rpc.js'
import { readServersFile } from './servers.js'
import { errorText } from './util.js'

export const MCP_COMMAND_NAME = 'mcp'
export const MCP_COMMAND_DESCRIPTION = '管理 MCP：列出 / 启停 / 增删 / 测试 / 重载'

/** 每个作用域最多列这么多条，多出来的写一句话，别把卡片撑爆。 */
const ROWS_PER_SCOPE = 20

/** 一行摘要 + 正文；首行是命令卡片折叠时看到的那句。 */
export const USAGE = [
  '用法：/mcp <子命令>',
  '  /mcp                       列出全局与当前项目的 MCP',
  '  /mcp list [--global|--project]',
  '  /mcp add <名字> <URL|命令> [参数…] [--global] [--env K=V] [--header K:V] [--cwd 目录] [--timeout 毫秒] [--force]',
  '  /mcp rm <名字> [--global]',
  '  /mcp on|off <名字> [--global]',
  '  /mcp test <名字> [--global]',
  '  /mcp init [--global]',
  '  /mcp reload',
  '作用域：add 默认写项目清单（--global 写全局）；启停 / 删除 / 测试先找项目，再找全局。',
].join('\n')

const NO_PROJECT = '当前会话没有工作目录，项目作用域用不了：加 `--global` 写到全局清单。'

// ── 分词 ────────────────────────────────────────────────────────────────────
/**
 * 空白分词，支持 "…" / '…' 分组、双引号内 \" 与 \\ 转义。
 * @param {string} text
 * @returns {{ tokens?: string[], error?: string }}
 */
export function tokenize(text) {
  const out = []
  let current = ''
  let started = false
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== '') {
      if (ch === '\\' && quote === '"' && i + 1 < text.length && (text[i + 1] === '"' || text[i + 1] === '\\')) {
        current += text[i + 1]
        i += 1
        continue
      }
      if (ch === quote) {
        quote = ''
        continue
      }
      current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      started = true
      continue
    }
    if (/\s/u.test(ch)) {
      if (started) {
        out.push(current)
        current = ''
        started = false
      }
      continue
    }
    current += ch
    started = true
  }
  if (quote !== '') return { error: `引号没有闭合：${quote}` }
  if (started) out.push(current)
  return { tokens: out }
}

const VERB_ALIASES = {
  ls: 'list',
  list: 'list',
  add: 'add',
  set: 'add',
  rm: 'rm',
  del: 'rm',
  remove: 'rm',
  on: 'on',
  enable: 'on',
  off: 'off',
  disable: 'off',
  test: 'test',
  probe: 'test',
  init: 'init',
  reload: 'reload',
  help: 'help',
}

/**
 * 把 `/mcp` 后面的整行拆成 verb + 位置参数 + 开关。
 * @param {string} rawInput - 斜杠后面那一整段（不含 `/mcp`）。
 * @returns {{ verb?: string, positional?: string[], flags?: object, error?: string }}
 */
export function parseMcpArgs(rawInput) {
  const split = tokenize(String(rawInput ?? ''))
  if (split.error !== undefined) return { error: split.error }

  const tokens = split.tokens
  const flags = { global: false, project: false, force: false, env: {}, header: {}, cwd: undefined, timeout: undefined }
  const positional = []
  let stopFlags = false

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (stopFlags || !token.startsWith('--')) {
      positional.push(token)
      continue
    }
    if (token === '--') {
      stopFlags = true
      continue
    }
    const lower = token.toLowerCase()
    if (lower === '--global' || lower === '-g') {
      flags.global = true
      continue
    }
    if (lower === '--project' || lower === '-p') {
      flags.project = true
      continue
    }
    if (lower === '--force' || lower === '-f') {
      flags.force = true
      continue
    }
    if (lower === '--env' || lower === '--header' || lower === '--cwd' || lower === '--timeout') {
      const value = tokens[i + 1]
      if (value === undefined) return { error: `${token} 后面缺一个值` }
      i += 1
      if (lower === '--cwd') {
        flags.cwd = value
      } else if (lower === '--timeout') {
        const timeout = Number(value)
        if (!Number.isFinite(timeout) || timeout <= 0) return { error: `--timeout 需要一个正整数毫秒数，收到 "${value}"` }
        flags.timeout = timeout
      } else {
        const at = value.indexOf('=')
        const at2 = lower === '--header' ? value.indexOf(':') : -1
        const cut = at !== -1 ? at : at2
        if (cut <= 0) return { error: `${token} 需要 K=V 写法，收到 "${value}"` }
        const key = value.slice(0, cut).trim()
        const val = value.slice(cut + 1).trim()
        if (key === '') return { error: `${token} 的键是空的` }
        if (lower === '--env') flags.env[key] = val
        else flags.header[key] = val
      }
      continue
    }
    // `add` 的服务器参数经常长成 --stdio / --port：过了目标那一格就原样当参数，
    // 只有别的子命令才把不认识的 --xxx 当拼错。
    const head = positional.length > 0 ? VERB_ALIASES[positional[0].toLowerCase()] : undefined
    if (head === 'add' && positional.length >= 2) {
      positional.push(token)
      continue
    }
    return { error: `未知参数 ${token}（/mcp help 看用法）` }
  }

  if (flags.global && flags.project) return { error: '--global 与 --project 只能给一个' }

  const head = positional.length > 0 ? positional[0].toLowerCase() : 'list'
  const verb = VERB_ALIASES[head]
  if (verb === undefined) return { error: `不认识的子命令 "${positional[0]}"（/mcp help 看用法）` }
  return { verb, positional: positional.slice(1), flags }
}

// ── 文本 ────────────────────────────────────────────────────────────────────
const SCOPE_LABEL = { [GLOBAL_SCOPE]: '全局', [PROJECT_SCOPE]: '项目' }

function success(text) {
  return { kind: 'success', text }
}

function failure(text) {
  return { kind: 'error', text }
}

function clip(text, limit = 200) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

/** 一条服务器配置在列表里的「目标」：stdio 是命令行，http 是 URL。 */
export function targetOf(server) {
  if (server.transport === 'streamable-http') return String(server.url ?? '')
  const args = Array.isArray(server.args) && server.args.length > 0 ? ` ${server.args.join(' ')}` : ''
  return `${server.command ?? ''}${args}`
}

function statusOf(read) {
  switch (read.status) {
    case 'ok': return 'ok'
    case 'empty': return '空文件'
    case 'missing': return '文件不存在'
    case 'invalid': return '文件损坏'
    default: return String(read.status ?? '未知')
  }
}

function countsOf(read) {
  const total = read.servers.length
  const on = read.servers.filter((server) => server.enabled !== false).length
  return { total, on }
}

/** 一个作用域的标题 + 每条一行（按名字 / 传输对齐，落在 <pre> 里）。 */
function scopeSection(label, read) {
  const { total, on } = countsOf(read)
  const head = `[${label}] ${read.file} · ${statusOf(read)}${total > 0 ? ` · ${total} 个（${on} 启用）` : ''}`
  const lines = [head]
  if (read.status === 'invalid') {
    lines.push(`  ${clip(read.error)}`)
    lines.push('  这一条不影响正在跑的挂载；改好文件后 /mcp reload。')
    return lines
  }
  if (total === 0) {
    lines.push(read.status === 'missing' ? '  （文件还没建：/mcp init 或 /mcp add <名字> <命令|URL>）' : '  （还没有 MCP）')
    return lines
  }
  const rows = read.servers.slice(0, ROWS_PER_SCOPE)
  const nameWidth = Math.max(4, ...rows.map((server) => server.name.length))
  const transportWidth = Math.max(9, ...rows.map((server) => server.transport.length))
  for (const server of rows) {
    const mark = server.enabled === false ? '○' : '●'
    lines.push(`  ${mark} ${server.name.padEnd(nameWidth)}  ${server.transport.padEnd(transportWidth)}  ${clip(targetOf(server), 120)}`)
  }
  if (total > ROWS_PER_SCOPE) lines.push(`  …还有 ${total - ROWS_PER_SCOPE} 个（设置 → MCP 看全部）`)
  if (read.mountError !== undefined && read.mountError !== '') lines.push(`  挂载失败：${clip(read.mountError)}`)
  if (Array.isArray(read.warnings) && read.warnings.length > 0) lines.push(`  提示：${clip(read.warnings.join('；'))}`)
  return lines
}

const HINTS = {
  'invalid-config': '字段没通过校验，按上面列出来的改。',
  'file-invalid': '清单文件解析不了：先修文件，或加 --force 覆盖重建。',
  'duplicate-name': '同一个作用域里名字必须唯一（它就是工具前缀 mcp__<名字>__*）。',
  'not-found': '用 /mcp 看一眼清单里的名字。',
  'file-unavailable': '清单文件不存在或解析不了：/mcp init 建一个，或先修文件。',
}

/** 把 RPC 的失败信封变成一段人话（带下一步）。 */
export function describeFailure(result) {
  const code = result?.error?.code ?? 'internal'
  const message = result?.error?.message ?? '未知错误'
  const fields = result?.error?.details?.fields
  const lines = [`${message}（${code}）`]
  if (fields !== undefined && typeof fields === 'object') {
    for (const [field, text] of Object.entries(fields)) lines.push(`  ${field}：${text}`)
  }
  const hint = HINTS[code]
  if (hint !== undefined) lines.push(hint)
  return lines.join('\n')
}

// ── 作用域 ──────────────────────────────────────────────────────────────────
/** 当前会话的项目目录；拿不到就是 undefined（不猜 process.cwd()）。 */
export function projectDirFor(runtime, agent) {
  try {
    const dir = runtime?.projectDirOf?.(agent)
    if (typeof dir === 'string' && dir.trim() !== '') return dir
  } catch {
    /* workingDirectory 服务不在或会话已销毁 */
  }
  const sessionId = agent?.session?.header?.id
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  const fallback = sessionDirOf(runtime, sessionId)
  return typeof fallback === 'string' && fallback !== '' ? fallback : undefined
}

/**
 * 名字属于哪个作用域：显式 flag 优先，否则项目有就用项目，再退全局。
 * @returns {Promise<{ scope?: string, error?: string }>}
 */
async function resolveScopeOf(runtime, dir, name, flags) {
  if (flags.global) return { scope: GLOBAL_SCOPE }
  if (flags.project) return dir === undefined ? { error: NO_PROJECT } : { scope: PROJECT_SCOPE }
  if (dir !== undefined) {
    const project = await readServersFile(runtime.projectFileOf(dir))
    if (project.servers.some((server) => server.name === name)) return { scope: PROJECT_SCOPE }
  }
  const global = await readServersFile(runtime.paths.globalFile)
  if (global.servers.some((server) => server.name === name)) return { scope: GLOBAL_SCOPE }
  return { error: `找不到 "${name}"（/mcp 看一眼清单）` }
}

/** add 的落点：默认项目，--global 抬到全局。 */
function addScopeOf(dir, flags) {
  if (flags.global) return { scope: GLOBAL_SCOPE }
  return dir === undefined ? { error: NO_PROJECT } : { scope: PROJECT_SCOPE }
}

/**
 * 另一侧作用域里是否已经有同名条目。
 *
 * 一个会话同时看得见全局与项目两份清单，两行同名会抢同一个 `serverName`
 * （工具前缀 `mcp__<名字>__*` 也撞），挂载只会剩一条。面板没有这道检查，指令先挡一下。
 *
 * @returns {Promise<string|undefined>} 冲突时的人话
 */
async function crossScopeClash(runtime, dir, scope, name) {
  const otherFile =
    scope === GLOBAL_SCOPE ? (dir === undefined ? undefined : runtime.projectFileOf(dir)) : runtime.paths.globalFile
  if (otherFile === undefined) return undefined
  const other = await readServersFile(otherFile)
  if (!other.servers.some((server) => server.name === name)) return undefined
  const otherLabel = scope === GLOBAL_SCOPE ? '项目' : '全局'
  const otherFlag = scope === GLOBAL_SCOPE ? '--project' : '--global'
  return (
    `「${name}」已经在${otherLabel}作用域里了（${otherFile}）。` +
    `同一会话里两行同名会撞 serverName：换个名字，或先 /mcp rm ${name} ${otherFlag} 再重加。`
  )
}

async function listText(runtime, dir, flags) {
  if (flags.project && dir === undefined) return failure(NO_PROJECT)
  const global = await describeScope(runtime, GLOBAL_SCOPE)
  const showGlobal = !flags.project
  const showProject = !flags.global && dir !== undefined
  const project = showProject ? await describeScope(runtime, PROJECT_SCOPE, dir) : undefined

  const globalCounts = countsOf(global)
  const projectCounts = project === undefined ? undefined : countsOf(project)
  const parts = [`MCP：全局 ${globalCounts.total} 个（${globalCounts.on} 启用）`]
  if (projectCounts === undefined) {
    parts.push(dir === undefined ? '项目作用域不可用（当前会话没有工作目录）' : '只看全局')
  } else {
    parts.push(`项目 ${projectCounts.total} 个（${projectCounts.on} 启用）`)
    parts.push(dir)
  }
  const summary = parts.join(' · ')

  const lines = [summary]
  if (project !== undefined) lines.push(...scopeSection(SCOPE_LABEL[PROJECT_SCOPE], project))
  if (showGlobal) lines.push(...scopeSection(SCOPE_LABEL[GLOBAL_SCOPE], global))
  lines.push('提示：/mcp off <名字> 停用 · /mcp test <名字> 测连通 · /mcp help 看全部')
  return success(lines.join('\n'))
}

// ── 执行 ────────────────────────────────────────────────────────────────────
/**
 * 跑一条 `/mcp` 指令。任何失败都变成 `{ kind: 'error' }`，不往外抛。
 *
 * @param {object} runtime - createRuntime() 的返回值（需要 paths / liveAgents /
 *   projectDirOf / projectFileOf / syncGlobal / syncAgent）。
 * @param {{ rawInput?: string, agent?: object }} invocation - 宿主命令的调用快照。
 * @param {{ probe?: Function, dirOf?: Function }} [options] - 测试用替身。
 * @returns {Promise<{ kind: 'success'|'error', text: string }>}
 */
export async function runMcpCommand(runtime, invocation, options = {}) {
  const probe = typeof options.probe === 'function' ? options.probe : probeServer
  const dirOf = typeof options.dirOf === 'function' ? options.dirOf : projectDirFor
  const parsed = parseMcpArgs(invocation?.rawInput ?? '')
  if (parsed.error !== undefined) return failure(`${parsed.error}\n\n${USAGE}`)

  const { verb, positional, flags } = parsed
  const dir = dirOf(runtime, invocation?.agent)

  switch (verb) {
    case 'help':
      return success(USAGE)

    case 'list':
      return listText(runtime, dir, flags)

    case 'reload': {
      const result = await opReload(runtime, dir === undefined ? {} : { dir })
      if (result.ok !== true) return failure(`重新加载失败：${describeFailure(result)}`)
      return listText(runtime, dir, flags)
    }

    case 'init': {
      const scope = flags.global ? GLOBAL_SCOPE : addScopeOf(dir, flags).scope
      if (scope === undefined) return failure(NO_PROJECT)
      const result = await opInit(runtime, { scope, dir })
      if (result.ok !== true) return failure(`创建失败：${describeFailure(result)}`)
      return success(`清单已就绪：${result.value.file}（${SCOPE_LABEL[scope]}作用域）`)
    }

    case 'add':
      return addOne(runtime, dir, positional, flags)

    case 'rm': {
      const name = positional[0]
      if (name === undefined) return failure(`/mcp rm 需要名字。\n\n${USAGE}`)
      const target = await resolveScopeOf(runtime, dir, name, flags)
      if (target.error !== undefined) return failure(target.error)
      const result = await opRemove(runtime, { scope: target.scope, dir, name })
      if (result.ok !== true) return failure(`删除失败：${describeFailure(result)}`)
      return success(`已删除 MCP「${name}」（${SCOPE_LABEL[target.scope]}作用域），挂载已刷新。`)
    }

    case 'on':
    case 'off': {
      const name = positional[0]
      if (name === undefined) return failure(`/mcp ${verb} 需要名字。\n\n${USAGE}`)
      const target = await resolveScopeOf(runtime, dir, name, flags)
      if (target.error !== undefined) return failure(target.error)
      const enabled = verb === 'on'
      const result = await opToggle(runtime, { scope: target.scope, dir, name, enabled })
      if (result.ok !== true) return failure(`${enabled ? '启用' : '停用'}失败：${describeFailure(result)}`)
      return success(
        `MCP「${name}」已${enabled ? '启用' : '停用'}（${SCOPE_LABEL[target.scope]}作用域）。` +
          (enabled ? '连上要等下一轮请求才出现在工具清单里。' : '配置保留，不再连接。'),
      )
    }

    case 'test':
      return testOne(runtime, dir, positional, flags, probe)

    default:
      return failure(`不认识的子命令。\n\n${USAGE}`)
  }
}

async function addOne(runtime, dir, positional, flags) {
  const name = positional[0]
  const target = positional[1]
  if (name === undefined || target === undefined) {
    return failure(`/mcp add 需要名字和一个目标（URL 或命令）。\n\n${USAGE}`)
  }
  const scopeOf = addScopeOf(dir, flags)
  if (scopeOf.error !== undefined) return failure(scopeOf.error)

  // 同名同时挂在全局和项目里会撞出一个会话同时看见两行 mcp-client（serverName 冲突），
  // 面板也拦不住这种情况 —— 指令这里先挡一道。
  const clash = await crossScopeClash(runtime, dir, scopeOf.scope, name)
  if (clash !== undefined) return failure(clash)

  const isHttp = /^https?:\/\//iu.test(target)
  const server = {
    name,
    transport: isHttp ? 'streamable-http' : 'stdio',
    enabled: true,
  }
  if (isHttp) {
    server.url = target
    if (Object.keys(flags.header).length > 0) server.headers = { ...flags.header }
  } else {
    server.command = target
    const args = positional.slice(2)
    if (args.length > 0) server.args = args
    if (flags.cwd !== undefined) server.cwd = flags.cwd
  }
  if (Object.keys(flags.env).length > 0) server.env = { ...flags.env }
  if (flags.timeout !== undefined) server.toolCallTimeoutMs = flags.timeout

  const result = await opSave(runtime, { scope: scopeOf.scope, dir, server, overwrite: flags.force })
  if (result.ok !== true) return failure(`保存失败：${describeFailure(result)}`)
  const where = SCOPE_LABEL[scopeOf.scope]
  const described = isHttp ? `streamable-http ${server.url}` : `stdio ${targetOf(server)}`
  const ignored = !isHttp && Object.keys(flags.header).length > 0 ? '（--header 只对 streamable-http 生效，已忽略）' : ''
  return success(
    `已保存 MCP「${name}」到${where}作用域（${result.value.file}）：${described}。${ignored}` +
      '已重挂，工具在下一轮请求里出现。',
  )
}

async function testOne(runtime, dir, positional, flags, probe) {
  const name = positional[0]
  if (name === undefined) return failure(`/mcp test 需要名字。\n\n${USAGE}`)
  const target = await resolveScopeOf(runtime, dir, name, flags)
  if (target.error !== undefined) return failure(target.error)
  const file = target.scope === GLOBAL_SCOPE ? runtime.paths.globalFile : runtime.projectFileOf(dir)
  const read = await readServersFile(file)
  const server = read.servers.find((item) => item.name === name)
  if (server === undefined) return failure(`找不到 "${name}"（${SCOPE_LABEL[target.scope]}作用域，${file}）`)

  let result
  try {
    result = await probe(server)
  } catch (error) {
    return failure(`MCP「${name}」探测失败（${SCOPE_LABEL[target.scope]}作用域）：${clip(errorText(error), 400)}`)
  }
  const where = SCOPE_LABEL[target.scope]
  if (result?.ok === true) {
    return success(
      `MCP「${name}」连通正常：${result.toolCount ?? 0} 个工具，${result.latencyMs ?? 0}ms（${where}作用域）。`,
    )
  }
  return failure(`MCP「${name}」连不上（${where}作用域）：${clip(result?.error ?? '未知错误', 400)}`)
}

// ── 注册 ────────────────────────────────────────────────────────────────────
/**
 * 往宿主的命令注册表里挂 `/mcp`。
 * @param {object} ctx - 可用的 commands 服务所在的 ctx（`ctx.inject(['commands'], …)` 里那个）。
 * @param {object} runtime - createRuntime() 的返回值。
 * @param {object} [logger]
 * @returns {() => void} 注销函数
 */
export function registerMcpCommand(ctx, runtime, logger) {
  const commands = ctx?.commands
  if (commands === undefined || typeof commands.register !== 'function') {
    logger?.warn?.('commands 服务不可用，/mcp 指令没有注册')
    return () => {}
  }
  return commands.register({
    name: MCP_COMMAND_NAME,
    description: MCP_COMMAND_DESCRIPTION,
    recordInput: false,
    handler: async (invocation) => {
      try {
        return await runMcpCommand(runtime, invocation)
      } catch (error) {
        const text = `/mcp 执行失败：${errorText(error)}`
        logger?.warn?.(text)
        return failure(text)
      }
    },
  })
}
