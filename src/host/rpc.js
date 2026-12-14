/**
 * RPC 层：浏览器面板 ↔ 宿主的唯一通道。
 *
 *   POST /api/mcp-management
 *   { type: 'client-request', rpcId, payload: { action, data } }
 *   → { type: 'server-response', rpcId, result: { ok, value } | { ok:false, error } }
 *
 * 动作：state save remove toggle copy init import migrate reload probe。
 * scope 用 global / project；project 作用域的目录按 dir → session → 当前会话目录依次取：
 * 设置页给 dir（用户选的绝对路径），会话页签只给 session（由服务端反查工作目录）。
 * 工作区弹窗走独立的 workspace 动作：Host 根据 workspaceId 固定项目范围。
 */

import { existsSync } from 'node:fs'
import { lstat, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { GLOBAL_FILE_HEADER, GLOBAL_SCOPE, PROTOCOL_REVISION, PROJECT_FILE_HEADER, PROJECT_SCOPE } from './constants.js'
import { parseClaudeMcp, parseCodexMcp, parseMcpJson } from './import.js'
import { collectPatchMcpRows, readPatchRows, removePatchMcpRows, writePatchRows } from './migrate.js'
import { samePath } from './paths.js'
import { probeServer } from './probe.js'
import { normalizeServerRow, readServersFile, validateServerInput, writeServersFile } from './servers.js'
import { errorText, isRecord, toStringMap } from './util.js'
import { sidebarWorkspaces, workspaceById } from './workspaces.js'

// ── envelope ────────────────────────────────────────────────────────────────
export function ok(value) {
  return { ok: true, value }
}

export function fail(code, message, details = {}) {
  return { ok: false, error: { code, message, details } }
}

// ── 作用域 ↔ 文件 ───────────────────────────────────────────────────────────
/**
 * 项目下拉的候选：先摆侧边栏工作区（顺序、名字都跟侧边栏一致），再补上只有 agent
 * 在跑、没登记成工作区的目录（比如临时用 cwd 开的会话）。`title` 就是侧边栏显示名。
 */
export function projectInventory(runtime) {
  const keyOf = (dir) => String(dir).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase()
  const known = new Map()
  for (const item of sidebarWorkspaces(runtime).list) {
    if (known.has(keyOf(item.dir))) continue
    known.set(keyOf(item.dir), { dir: item.dir, title: item.title, sessions: item.sessions, running: 0, live: 0 })
  }
  const extra = new Map()
  const touch = (dir) => {
    const hit = known.get(keyOf(dir))
    if (hit !== undefined) return hit
    const fresh = extra.get(keyOf(dir)) ?? { dir, title: '', sessions: 0, running: 0, live: 0 }
    extra.set(keyOf(dir), fresh)
    return fresh
  }
  for (const agent of runtime.liveAgents()) {
    const dir = runtime.projectDirOf(agent)
    if (dir === undefined) continue
    const entry = touch(dir)
    entry.live += 1
    if (agent.status === 'running') entry.running += 1
  }
  for (const state of runtime.runtime.agents.values()) {
    if (typeof state?.dir === 'string' && state.dir !== '') touch(state.dir)
  }
  const shape = (entry) => ({
    dir: entry.dir,
    title: entry.title,
    // 工作区自己记着会话数，没登记的目录只能数活着的
    sessions: Math.max(entry.sessions, entry.live),
    running: entry.running,
  })
  const rest = [...extra.values()].sort((a, b) => a.dir.localeCompare(b.dir))
  return [...[...known.values()].map(shape), ...rest.map(shape)]
}

/**
 * 会话 → 项目目录。
 *
 * 会话页签（conversation.view）手里只有 sessionId，没有 dir；补目录这件事放在这里，
 * 两条路都走一遍：
 *   1. 活着的 agent：agent.id 或它那份 session.header.id 命中 → projectDirOf
 *   2. sessions 服务的会话头：会话刚开、agent 还没建时只有这一步能成
 * 都拿不到就返回 undefined，交回 guessProjectDir 的旧行为。
 */
export function sessionDirOf(runtime, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  for (const agent of runtime.liveAgents()) {
    try {
      const dir = runtime.projectDirOf(agent)
      if (agent.id === sessionId && dir !== undefined) return dir
      const header = agent.session?.header
      if (header?.id !== sessionId) continue
      if (dir !== undefined) return dir
      if (typeof header.cwd === 'string' && header.cwd !== '') return header.cwd
    } catch {
      /* 会话可能正在销毁：换下一条 */
    }
  }
  try {
    const record = runtime.ctx?.get?.('sessions')?.get?.(sessionId)
    const cwd = record?.header?.cwd ?? record?.session?.header?.cwd ?? record?.cwd
    if (typeof cwd === 'string' && cwd !== '') return cwd
  } catch {
    /* 服务不在或会话已删 */
  }
  return undefined
}

/** 动作里的目录：显式 dir 优先，其次按 session 反查，都没有就返回 undefined。 */
export function dirOf(runtime, payload) {
  const explicit = payload?.dir
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit
  return sessionDirOf(runtime, payload?.session)
}

export function guessProjectDir(runtime) {
  const agents = runtime.liveAgents()
  const running = agents.find((agent) => agent.status === 'running')
  const chosen = running ?? agents[agents.length - 1]
  const dir = chosen === undefined ? undefined : runtime.projectDirOf(chosen)
  if (dir !== undefined) return dir
  return process.cwd()
}

function projectDirOrGuess(runtime, dir) {
  if (typeof dir !== 'string' || dir.trim() === '') return guessProjectDir(runtime)
  return resolve(isAbsolute(dir) ? dir : dir.trim())
}

/** 某个作用域当前「有多少会话看得到 / 挂上了」。 */
export function mountSummary(runtime, dir) {
  const agents = runtime.liveAgents()
  if (dir === undefined) {
    const mounted = runtime.runtime.global.tree === undefined ? 0 : agents.length
    const failed = runtime.runtime.global.mountError === undefined ? 0 : 1
    return { agents: agents.length, mounted, failed }
  }
  const states = [...runtime.runtime.agents.values()].filter((state) => samePath(state.dir, dir))
  const live = agents.filter((agent) => samePath(runtime.projectDirOf(agent), dir)).length
  return {
    agents: Math.max(states.length, live),
    mounted: states.filter((state) => state.tree !== undefined).length,
    failed: states.filter((state) => state.mountError !== undefined).length,
  }
}

export async function describeScope(runtime, scope, dir) {
  if (scope === GLOBAL_SCOPE) {
    const read = await readServersFile(runtime.paths.globalFile)
    return {
      scope,
      dir: undefined,
      file: read.file,
      exists: read.exists,
      status: read.status,
      servers: read.servers,
      warnings: read.warnings,
      error: read.error,
      mountError: runtime.runtime.global.mountError,
      ...mountSummary(runtime, undefined),
    }
  }
  const projectDir = projectDirOrGuess(runtime, dir)
  const file = runtime.projectFileOf(projectDir)
  const read = await readServersFile(file)
  const state = [...runtime.runtime.agents.values()].find((item) => samePath(item.dir, projectDir))
  return {
    scope,
    dir: projectDir,
    file: read.file,
    exists: read.exists,
    status: read.status,
    servers: read.servers,
    warnings: read.warnings,
    error: read.error,
    mountError: state?.mountError,
    ...mountSummary(runtime, projectDir),
  }
}

export function fileForScope(runtime, scope, dir) {
  if (scope === GLOBAL_SCOPE) return runtime.paths.globalFile
  const projectDir = projectDirOrGuess(runtime, dir)
  return runtime.projectFileOf(projectDir)
}

// ── 动作 ────────────────────────────────────────────────────────────────────
export async function opState(runtime, payload) {
  const dir = dirOf(runtime, payload)
  const global = await describeScope(runtime, GLOBAL_SCOPE)
  const project = await describeScope(runtime, PROJECT_SCOPE, dir)
  let legacy = { count: 0, names: [] }
  try {
    const { rows } = await readPatchRows(runtime.paths.patchFile)
    const found = collectPatchMcpRows(rows)
    legacy = {
      count: found.length,
      names: found.map((item) => item.row?.config?.serverName ?? item.row?.id).filter(Boolean),
    }
  } catch {
    /* 补丁文件坏了不影响 MCP 面板 */
  }
  return ok({
    // 接口版本：插件热更新会先换掉浏览器那半，宿主这半要等 DSH 重启；
    // 面板靠这个数判断“对面还是不是启动时那份代码”（旧宿主根本不发 → undefined）。
    revision: PROTOCOL_REVISION,
    global,
    project,
    projects: projectInventory(runtime),
    legacy,
    paths: {
      globalFile: runtime.paths.globalFile,
      projectFile: runtime.paths.projectFile,
      patchFile: runtime.paths.patchFile,
    },
  })
}

export async function opSave(runtime, payload) {
  const scope = payload?.scope === PROJECT_SCOPE ? PROJECT_SCOPE : GLOBAL_SCOPE
  const file = fileForScope(runtime, scope, dirOf(runtime, payload))
  const server = payload?.server ?? {}
  const fields = validateServerInput(server)
  if (Object.keys(fields).length > 0) return fail('invalid-config', 'MCP 服务器配置不合法', { fields })

  const read = await readServersFile(file)
  if (read.status === 'invalid' && payload?.overwrite !== true) {
    return fail('file-invalid', `${file} 解析失败，先修复或选择覆盖`, { file, error: read.error })
  }
  const list = read.status === 'invalid' ? [] : read.servers
  const originalName = typeof payload?.originalName === 'string' ? payload.originalName : ''
  const normalized = {
    name: server.name.trim(),
    transport: server.transport === 'streamable-http' ? 'streamable-http' : 'stdio',
    enabled: server.enabled !== false,
  }
  if (normalized.transport === 'stdio') {
    normalized.command = server.command.trim()
    if (Array.isArray(server.args) && server.args.length > 0) normalized.args = server.args.map((x) => String(x))
    if (typeof server.cwd === 'string' && server.cwd.trim() !== '') normalized.cwd = server.cwd.trim()
  } else {
    normalized.url = server.url.trim()
    if (isRecord(server.headers) && Object.keys(server.headers).length > 0) normalized.headers = toStringMap(server.headers)
  }
  if (isRecord(server.env) && Object.keys(server.env).length > 0) normalized.env = toStringMap(server.env)
  if (server.toolCallTimeoutMs !== undefined && server.toolCallTimeoutMs !== null && server.toolCallTimeoutMs !== '') {
    const timeout = Number(server.toolCallTimeoutMs)
    if (Number.isFinite(timeout) && timeout > 0) normalized.toolCallTimeoutMs = timeout
  }

  const index = originalName === '' ? -1 : list.findIndex((item) => item.name === originalName)
  const clash = list.findIndex((item, i) => i !== index && item.name === normalized.name)
  if (clash !== -1) return fail('duplicate-name', `已经有一个叫 "${normalized.name}" 的 MCP 了`)
  if (index === -1) list.push(normalized)
  else list[index] = normalized

  const header = scope === GLOBAL_SCOPE ? GLOBAL_FILE_HEADER : PROJECT_FILE_HEADER
  await writeServersFile(file, list, header)
  await resync(runtime, scope, dirOf(runtime, payload))
  return ok({ saved: normalized.name, file, scope })
}

/**
 * 从 JSON 或外部客户端配置批量导入。
 *
 * data: { scope, dir?, text, source?, replace?, overwrite?, dryRun? }
 *   source   claude / codex；省略时沿用通用 JSON 导入
 *   replace  同名服务器直接覆盖（缺省跳过并在结果里列出来）
 *   overwrite 文件本身解析不了时也照写（与 save 的 overwrite 同义）
 *   dryRun   只解析、只算冲突，不落盘 —— 面板的即时预览走这条
 *
 * 整段不是 JSON → json-invalid；一条都不认识 → json-empty；
 * 单条有问题只进 warnings，其余照常导入。
 */
export async function opImport(runtime, payload) {
  const scope = payload?.scope === PROJECT_SCOPE ? PROJECT_SCOPE : GLOBAL_SCOPE
  const source = payload?.source
  if (source !== undefined && source !== 'claude' && source !== 'codex') {
    return fail('import-source-invalid', '未知的 MCP 导入来源')
  }
  const dir = dirOf(runtime, payload)
  if (source !== undefined && (scope !== PROJECT_SCOPE || typeof dir !== 'string' || !isAbsolute(dir))) {
    return fail('import-project-required', '请先选择项目，再导入 Claude 或 Codex 配置')
  }
  const file = fileForScope(runtime, scope, dir)
  if (source !== undefined) {
    const invalidTarget = await validateProjectFile(runtime, dir, file)
    if (invalidTarget) return invalidTarget
  }
  const text = typeof payload?.text === 'string' ? payload.text : ''
  const format = source === 'codex' ? 'Codex TOML' : source === 'claude' ? 'Claude JSON' : 'JSON'
  const errorPrefix = source === undefined ? 'json' : 'import'
  if (text.trim() === '') return fail(`${errorPrefix}-empty`, `${format} 内容为空`)

  let parsed
  try {
    if (source === 'claude') parsed = parseClaudeMcp(text)
    else if (source === 'codex') parsed = await parseCodexMcp(text)
    else parsed = parseMcpJson(text)
  } catch (error) {
    return fail(`${errorPrefix}-invalid`, errorText(error), { text: errorText(error) })
  }
  if (parsed.servers.length === 0) {
    return fail(`${errorPrefix}-empty`, `这份 ${format} 里没有解析出任何 MCP 服务器`, { warnings: parsed.warnings })
  }

  const read = await readServersFile(file)
  if (read.status === 'invalid' && payload?.overwrite !== true) {
    return fail('file-invalid', `${file} 解析失败，先修复或选择覆盖`, { file, error: read.error })
  }
  const list = read.status === 'invalid' ? [] : read.servers
  const replace = payload?.replace === true
  const dryRun = payload?.dryRun === true
  const imported = []
  const replaced = []
  const skipped = []

  for (const server of parsed.servers) {
    const index = list.findIndex((item) => item.name === server.name)
    if (index !== -1) {
      if (!replace) {
        skipped.push({ name: server.name, reason: 'duplicate-name' })
        continue
      }
      list[index] = server
      replaced.push(server.name)
      continue
    }
    list.push(server)
    imported.push(server.name)
  }

  const warnings = parsed.warnings
  if (source !== undefined) {
    const globalNames = new Set((await readServersFile(fileForScope(runtime, GLOBAL_SCOPE))).servers.map((server) => server.name))
    const conflicts = imported.concat(replaced).filter((name) => globalNames.has(name))
    if (conflicts.length > 0) warnings.push(`与全局 MCP 同名，同一会话可能只挂载其中一条：${conflicts.join('、')}`)
  }

  const value = {
    file,
    scope,
    shape: parsed.shape,
    count: parsed.servers.length,
    imported,
    replaced,
    skipped,
    warnings,
    preview: parsed.servers,
    dryRun,
  }
  if (dryRun) return ok(value)
  if (imported.length === 0 && replaced.length === 0) return ok({ ...value, written: false })

  const header = scope === GLOBAL_SCOPE ? GLOBAL_FILE_HEADER : PROJECT_FILE_HEADER
  await writeServersFile(file, list, header)
  await resync(runtime, scope, dir)
  return ok({ ...value, written: true })
}

export async function opRemove(runtime, payload) {
  const scope = payload?.scope === PROJECT_SCOPE ? PROJECT_SCOPE : GLOBAL_SCOPE
  const file = fileForScope(runtime, scope, dirOf(runtime, payload))
  const name = String(payload?.name ?? '')
  const read = await readServersFile(file)
  if (read.status === 'invalid' || read.status === 'missing') {
    return fail('file-unavailable', `读不到 ${file}`)
  }
  const list = read.servers.filter((item) => item.name !== name)
  if (list.length === read.servers.length) return fail('not-found', `找不到 "${name}"`)
  await writeServersFile(file, list, scope === GLOBAL_SCOPE ? GLOBAL_FILE_HEADER : PROJECT_FILE_HEADER)
  await resync(runtime, scope, dirOf(runtime, payload))
  return ok({ removed: name })
}

export async function opToggle(runtime, payload) {
  const scope = payload?.scope === PROJECT_SCOPE ? PROJECT_SCOPE : GLOBAL_SCOPE
  const file = fileForScope(runtime, scope, dirOf(runtime, payload))
  const name = String(payload?.name ?? '')
  const enabled = payload?.enabled === true
  const read = await readServersFile(file)
  if (read.status !== 'ok') return fail('file-unavailable', `读不到 ${file}`)
  const list = read.servers.map((item) => (item.name === name ? { ...item, enabled } : item))
  if (!list.some((item) => item.name === name)) return fail('not-found', `找不到 "${name}"`)
  await writeServersFile(file, list, scope === GLOBAL_SCOPE ? GLOBAL_FILE_HEADER : PROJECT_FILE_HEADER)
  await resync(runtime, scope, dirOf(runtime, payload))
  return ok({ name, enabled })
}

/**
 * 跨作用域复制（dsh-mcp-management-plus 新增）：把一台已保存的 MCP 从 global 复制到
 * project，或从 project 复制到 global。配置原样复制（含 enabled 状态），源不动。
 *
 * data: { from, to, name, dir?, replace?, overwrite? }
 *   replace   目标作用域里有同名条目时替换它；缺省报 duplicate-name
 *   overwrite 目标文件本身解析不了时从空列表重建；缺省报 file-invalid（与 save 同义）
 *
 * 错误码：invalid-scope / same-scope / not-found / file-invalid / duplicate-name。
 */
export async function opCopy(runtime, payload) {
  const from = payload?.from === PROJECT_SCOPE ? PROJECT_SCOPE : payload?.from === GLOBAL_SCOPE ? GLOBAL_SCOPE : undefined
  const to = payload?.to === PROJECT_SCOPE ? PROJECT_SCOPE : payload?.to === GLOBAL_SCOPE ? GLOBAL_SCOPE : undefined
  if (from === undefined || to === undefined) return fail('invalid-scope', 'from / to 必须是 global 或 project')
  if (from === to) return fail('same-scope', '源作用域与目标作用域不能相同')

  const dir = dirOf(runtime, payload)
  const name = String(payload?.name ?? '')
  const sourceFile = fileForScope(runtime, from, dir)
  const targetFile = fileForScope(runtime, to, dir)

  const source = await readServersFile(sourceFile)
  if (source.status === 'invalid') {
    return fail('file-invalid', `${sourceFile} 解析失败`, { file: sourceFile, error: source.error })
  }
  const server = source.servers.find((item) => item.name === name)
  if (server === undefined) return fail('not-found', `找不到 "${name}"`)

  const target = await readServersFile(targetFile)
  if (target.status === 'invalid' && payload?.overwrite !== true) {
    return fail('file-invalid', `${targetFile} 解析失败，先修复或选择覆盖`, { file: targetFile, error: target.error })
  }
  const list = target.status === 'invalid' ? [] : target.servers
  const index = list.findIndex((item) => item.name === name)
  if (index !== -1 && payload?.replace !== true) {
    return fail('duplicate-name', `目标作用域已经有一个叫 "${name}" 的 MCP 了；确认覆盖后再复制`, { name, scope: to })
  }
  const copy = { ...server }
  if (index === -1) list.push(copy)
  else list[index] = copy

  const header = to === GLOBAL_SCOPE ? GLOBAL_FILE_HEADER : PROJECT_FILE_HEADER
  await writeServersFile(targetFile, list, header)
  await resync(runtime, to, dir)
  return ok({ copied: name, from, to, file: targetFile, replaced: index !== -1 })
}

export async function opInit(runtime, payload) {
  const scope = payload?.scope === PROJECT_SCOPE ? PROJECT_SCOPE : GLOBAL_SCOPE
  const file = fileForScope(runtime, scope, dirOf(runtime, payload))
  if (!existsSync(file)) {
    const header = scope === GLOBAL_SCOPE ? GLOBAL_FILE_HEADER : PROJECT_FILE_HEADER
    await writeServersFile(file, [], header)
  }
  await resync(runtime, scope, dirOf(runtime, payload))
  return ok({ file })
}

export async function opMigrate(runtime) {
  const { rows, header } = await readPatchRows(runtime.paths.patchFile)
  const found = collectPatchMcpRows(rows)
  if (found.length === 0) return ok({ migrated: 0, names: [] })
  const read = await readServersFile(runtime.paths.globalFile)
  const existing = read.status === 'invalid' ? [] : read.servers
  const names = new Set(existing.map((item) => item.name))
  const migrated = []
  for (const item of found) {
    const normalized = normalizeServerRow(item.row, 0)
    if (normalized.error !== undefined) continue
    if (names.has(normalized.server.name)) continue
    names.add(normalized.server.name)
    existing.push(normalized.server)
    migrated.push(normalized.server.name)
  }
  await writeServersFile(runtime.paths.globalFile, existing, GLOBAL_FILE_HEADER)
  removePatchMcpRows(rows, found)
  await writePatchRows(runtime.paths.patchFile, rows, header)
  // 旧实例由补丁更新拆掉；给它一点时间再挂，避免 serverName 冲突
  await new Promise((r) => setTimeout(r, 900))
  try {
    await runtime.syncGlobal()
  } catch {
    /* 补丁更新可能顺手把本插件重启了，下一次 apply 会自己挂上 */
  }
  return ok({ migrated: migrated.length, names: migrated, file: runtime.paths.globalFile })
}

export async function opReload(runtime, payload) {
  const target = dirOf(runtime, payload)
  await runtime.syncGlobal()
  if (target !== undefined) {
    const dir = resolve(String(target))
    for (const agent of runtime.liveAgents()) {
      if (!samePath(runtime.projectDirOf(agent), dir)) continue
      await runtime.syncAgent(agent)
    }
  } else {
    runtime.syncAllAgents()
  }
  return opState(runtime, payload)
}

export async function resync(runtime, scope, dir) {
  if (scope === GLOBAL_SCOPE) {
    await runtime.syncGlobal()
    return
  }
  const projectDir = projectDirOrGuess(runtime, dir)
  for (const agent of runtime.liveAgents()) {
    if (!samePath(runtime.projectDirOf(agent), projectDir)) continue
    await runtime.syncAgent(agent)
  }
}

// ── 工作区弹窗 ──────────────────────────────────────────────────────────────
function isInside(dir, file) {
  const child = relative(dir, file)
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child)
}

// 配置尚未创建时，仍然检查已存在的父目录是否通过符号链接指向别处。
async function resolveConfigPath(path) {
  try {
    await lstat(path)
  } catch (error) {
    const parent = dirname(path)
    if (error?.code !== 'ENOENT' || parent === path) throw error
    return join(await resolveConfigPath(parent), relative(parent, path))
  }
  return realpath(path)
}

async function validateProjectFile(runtime, dir, file) {
  const directory = isAbsolute(dir) ? await stat(dir).catch(() => undefined) : undefined
  if (!directory?.isDirectory()) return fail('workspace-unavailable', '项目目录不可用', { dir })

  const profileFiles = [runtime.paths.globalFile, runtime.paths.patchFile]
    .filter((value) => typeof value === 'string' && value !== '')
    .map((value) => resolve(value))
  if (!isInside(dir, file) || profileFiles.some((path) => samePath(path, file))) {
    return fail('workspace-file-outside-project', 'MCP 配置文件必须位于项目目录内，且与全局配置分开', { file })
  }
  try {
    const canonicalDir = await realpath(dir)
    const canonicalProfileFiles = await Promise.all(profileFiles.map((path) => resolveConfigPath(path).catch(() => path)))
    for (const target of [file, `${file}.bak`]) {
      const canonicalTarget = await resolveConfigPath(target)
      if (!isInside(canonicalDir, canonicalTarget) || canonicalProfileFiles.some((path) => samePath(path, canonicalTarget))) {
        return fail('workspace-file-outside-project', 'MCP 配置或备份指向项目之外或全局配置', { file })
      }
    }
  } catch (error) {
    return fail('workspace-file-outside-project', '项目 MCP 配置路径不可用', { file, error: errorText(error) })
  }
}

async function opWorkspace(runtime, payload) {
  const workspace = workspaceById(runtime, payload?.workspaceId)
  if (workspace === undefined) return fail('workspace-unavailable', '该项目已移除或工作区列表不可用')
  const { id, dir, title } = workspace
  const file = runtime.projectFileOf(dir)
  const invalidTarget = await validateProjectFile(runtime, dir, file)
  if (invalidTarget) return invalidTarget

  // 复用设置页的读写逻辑，忽略客户端传入的作用域、目录和会话。
  const scoped = { ...payload, scope: PROJECT_SCOPE, dir }
  const state = async () => ok({
    revision: PROTOCOL_REVISION,
    workspace: { id, title },
    project: await describeScope(runtime, PROJECT_SCOPE, dir),
  })
  switch (payload.action) {
    case 'state': return state()
    case 'save': return opSave(runtime, scoped)
    case 'remove': return opRemove(runtime, scoped)
    case 'toggle': return opToggle(runtime, scoped)
    case 'init': return opInit(runtime, scoped)
    case 'import': return opImport(runtime, scoped)
    case 'reload':
      await resync(runtime, PROJECT_SCOPE, dir)
      return state()
    case 'probe': {
      const config = await readServersFile(file)
      if (config.status !== 'ok') return fail('file-unavailable', `读不到 ${file}`)
      const server = config.servers.find((item) => item.name === payload.name)
      if (server === undefined) return fail('not-found', `找不到 "${String(payload.name ?? '')}"`)
      return ok(await probeServer(server))
    }
    default: return fail('unknown-workspace-action', `Unknown workspace action ${String(payload.action)}`)
  }
}

// ── 分发 ────────────────────────────────────────────────────────────────────
export async function dispatch(runtime, action, data) {
  switch (action) {
    case 'workspace': return opWorkspace(runtime, data)
    case 'state': return opState(runtime, data ?? {})
    case 'save': return opSave(runtime, data ?? {})
    case 'remove': return opRemove(runtime, data ?? {})
    case 'toggle': return opToggle(runtime, data ?? {})
    case 'copy': return opCopy(runtime, data ?? {})
    case 'init': return opInit(runtime, data ?? {})
    case 'import': return opImport(runtime, data ?? {})
    case 'migrate': return opMigrate(runtime)
    case 'reload': return opReload(runtime, data ?? {})
    case 'probe': return ok(await probeServer(data?.server ?? {}))
    default: return fail('unknown-endpoint', `Unknown action ${String(action)}`)
  }
}

export async function readClientRequest(request) {
  let body
  try {
    body = await request.json()
  } catch {
    return undefined
  }
  if (body?.type !== 'client-request' || typeof body.rpcId !== 'string') return undefined
  return { rpcId: body.rpcId, action: body.payload?.action, data: body.payload?.data }
}
