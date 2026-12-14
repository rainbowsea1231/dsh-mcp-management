/**
 * 侧边栏工作区：项目下拉要写「侧边栏显示的名字」，所以名字从侧边栏那份数据来。
 *
 * 两条路，优先第一条：
 *   1. `workspaceRegistry` 服务（@deepseek-ai/dsh-workspace）：`list()` 就是侧边栏顺序，
 *      每项有 `path` / `title` / `sessionIds`，重命名工作区后这里立刻跟着变。
 *   2. 退回去读 `DSH_HOME/storages/workspace.json`：同一个 domain 落盘的样子
 *      （`global.workspaceIds` 顺序 + `tables.workspaces`）。
 *
 * 服务在（哪怕工作区列表是空的）就以服务为准，不去碰文件：一份数据一个来源。
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { homeDir } from './paths.js'
import { errorText } from './util.js'

/** Windows 与 posix 两种分隔符都认得，末尾的斜杠不算一段。 */
export function baseName(dir) {
  const text = String(dir === undefined || dir === null ? '' : dir).replace(/[\\/]+$/, '')
  const parts = text.split(/[\\/]+/)
  return parts[parts.length - 1] || text
}

export function workspaceStorageFile(runtime) {
  const override = runtime?.paths?.workspaceFile
  // 路径由 profile 决定（resolvePaths 不产出这一项时不进配置文件，测试可临时覆盖）
  if (typeof override === 'string' && override.trim() !== '') return override.trim()
  return join(homeDir(), 'storages', 'workspace.json')
}

/** registry 服务 → [{ id, dir, title, sessions }]；服务不在 / 形状不对返回 undefined。 */
function fromRegistry(runtime) {
  let registry
  try {
    registry = runtime?.ctx?.get?.('workspaceRegistry')
  } catch {
    return undefined
  }
  if (registry === undefined || registry === null || typeof registry.list !== 'function') return undefined
  let list
  try {
    list = registry.list()
  } catch {
    return undefined
  }
  if (!Array.isArray(list)) return undefined
  return list.map((entity) => {
    let sessions = 0
    try {
      sessions = Array.isArray(entity?.sessionIds) ? entity.sessionIds.length : 0
    } catch {
      sessions = 0
    }
    return {
      id: typeof entity?.id === 'string' ? entity.id : undefined,
      dir: typeof entity?.path === 'string' ? entity.path : '',
      title: typeof entity?.title === 'string' ? entity.title : '',
      sessions,
    }
  })
}

/** 退回读落盘文件：同一个 domain，按 `global.workspaceIds` 的顺序。 */
function fromStorage(runtime) {
  const file = workspaceStorageFile(runtime)
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    return { file, list: [], error: errorText(error) }
  }
  const table = raw?.tables?.workspaces ?? {}
  const order = Array.isArray(raw?.global?.workspaceIds) ? raw.global.workspaceIds : Object.keys(table)
  const list = []
  for (const id of order) {
    const item = table?.[id]
    if (item === undefined || typeof item.path !== 'string' || item.path.trim() === '') continue
    list.push({
      id,
      dir: item.path,
      title: typeof item.title === 'string' ? item.title : '',
      sessions: Array.isArray(item.sessionIds) ? item.sessionIds.length : 0,
    })
  }
  return { file, list, error: undefined }
}

/** 压掉空目录、补上缺的名字（没名字就用目录末段，和宿主建工作区时的规则一致）。 */
function normalize(list) {
  const seen = new Set()
  const out = []
  for (const item of list) {
    const dir = typeof item.dir === 'string' ? item.dir.trim() : ''
    if (dir === '') continue
    const key = dir.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const title = typeof item.title === 'string' && item.title.trim() !== '' ? item.title.trim() : baseName(dir)
    out.push({ id: item.id, dir, title, sessions: Number.isFinite(item.sessions) ? item.sessions : 0 })
  }
  return out
}

/**
 * 侧边栏工作区清单（顺序即侧边栏顺序）。
 * @returns {{ source: 'registry' | 'storage', file?: string, list: Array<{id?: string, dir: string, title: string, sessions: number}>, error?: string }}
 */
export function sidebarWorkspaces(runtime) {
  const registry = fromRegistry(runtime)
  if (registry !== undefined) return { source: 'registry', file: undefined, list: normalize(registry), error: undefined }
  const storage = fromStorage(runtime)
  return { source: 'storage', file: storage.file, list: normalize(storage.list), error: storage.error }
}

/** 菜单按稳定 ID 查当前工作区。已移除的项目不从落盘副本或目录反推。 */
export function workspaceById(runtime, id) {
  if (typeof id !== 'string' || id.trim() === '') return undefined
  const item = fromRegistry(runtime)?.find((row) => row.id === id)
  if (item === undefined || item.dir === '') return undefined
  return { ...item, title: item.title.trim() || baseName(item.dir) }
}

/** 只给面板用的瘦版本：`{ dir, title }`。 */
export function workspaceList(runtime) {
  return sidebarWorkspaces(runtime).list.map((item) => ({ dir: item.dir, title: item.title }))
}
