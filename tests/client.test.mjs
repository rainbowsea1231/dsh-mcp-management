/**
 * 浏览器半的接线测试：不需要真浏览器，也不需要真 React。
 *
 * 给一个极简 hooks 实现（useState / useEffect / useCallback / useMemo / useRef /
 * useSyncExternalStore），用 window.__ModuleLoader__.load 把 src/client/client.js
 * 真跑起来，挂载设置页的 McpSection，然后像用户那样点按钮，检查发出去的 RPC 与界面文案。
 *
 * 锁的是「面板 ↔ 宿主」的约定，不是样式；重点是 plus 新增的跨作用域复制：
 *   - 全局页有「复制到项目」，发出 copy{from:'global', to:'project', dir, name, replace}
 *   - 目标同名时先 window.confirm，取消不发 RPC，确认才 replace: true
 *   - 项目页有「复制到全局」，发出 from:'project', to:'global' 的 copy
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CLIENT_PATH = fileURLToPath(new URL('../src/client/client.js', import.meta.url))
const clientUrl = (tag) => `${pathToFileURL(CLIENT_PATH).href}?case=${tag}`

// ── 极简 React（只够这个面板用） ─────────────────────────────────────────────
function createReact() {
  const instances = new Map()
  const state = { effects: [], scheduled: false, root: null, tree: null, current: null }
  const Fragment = Symbol('Fragment')

  const depsEqual = (a, b) =>
    Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => Object.is(item, b[index]))

  function hookSlot(inst, index, init) {
    let slot = inst.hooks[index]
    if (slot === undefined) {
      slot = init()
      inst.hooks[index] = slot
    }
    return slot
  }

  const React = {
    Fragment,
    createElement(type, props, ...children) {
      const merged = props ? { ...props } : {}
      if (children.length === 1) merged.children = children[0]
      else if (children.length > 1) merged.children = children
      return { type, props: merged }
    },
    useState(initial) {
      const inst = state.current
      const index = inst.index++
      const slot = hookSlot(inst, index, () => ({ value: typeof initial === 'function' ? initial() : initial }))
      const setValue = (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        schedule()
      }
      return [slot.value, setValue]
    },
    useEffect(fn, deps) {
      const inst = state.current
      const index = inst.index++
      const existing = inst.hooks[index]
      if (existing !== undefined && deps !== undefined && depsEqual(deps, existing.deps)) return
      inst.hooks[index] = { deps, cleanup: existing?.cleanup }
      state.effects.push(() => {
        const slot = inst.hooks[index]
        if (typeof slot.cleanup === 'function') slot.cleanup()
        const cleanup = fn()
        slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
      })
    },
    useCallback(fn, deps) {
      const inst = state.current
      const index = inst.index++
      const existing = inst.hooks[index]
      if (existing !== undefined && deps !== undefined && depsEqual(deps, existing.deps)) return existing.fn
      inst.hooks[index] = { deps, fn }
      return fn
    },
    useMemo(fn, deps) {
      const inst = state.current
      const index = inst.index++
      const existing = inst.hooks[index]
      if (existing !== undefined && deps !== undefined && depsEqual(deps, existing.deps)) return existing.value
      const value = fn()
      inst.hooks[index] = { deps, value }
      return value
    },
    useRef(initial) {
      const inst = state.current
      const index = inst.index++
      return hookSlot(inst, index, () => ({ current: initial }))
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot()
    },
  }

  function childrenOf(node) {
    const props = node.props || {}
    return props.children === undefined ? [] : Array.isArray(props.children) ? props.children : [props.children]
  }

  function renderNode(node, path) {
    if (node === null || node === undefined || node === false || node === true) return null
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${path}/${index}`))
    if (typeof node === 'string' || typeof node === 'number') return { text: String(node) }
    if (node.type === Fragment) {
      return { type: Fragment, props: node.props, children: childrenOf(node).map((child, index) => renderNode(child, `${path}/${index}`)) }
    }
    if (typeof node.type === 'function') {
      const inst = instances.get(path) ?? { hooks: [], index: 0 }
      inst.index = 0
      instances.set(path, inst)
      const previous = state.current
      state.current = inst
      let out
      try {
        out = node.type(node.props)
      } finally {
        state.current = previous
      }
      return renderNode(out, `${path}/out`)
    }
    return { type: node.type, props: node.props, children: childrenOf(node).map((child, index) => renderNode(child, `${path}/${index}`)) }
  }

  function renderTree() {
    state.effects = []
    state.tree = renderNode(state.root, 'root')
    const jobs = state.effects
    state.effects = []
    for (const job of jobs) job()
  }

  function schedule() {
    if (state.scheduled) return
    state.scheduled = true
    queueMicrotask(() => {
      state.scheduled = false
      renderTree()
    })
  }

  function* walk(node) {
    if (node === null || node === undefined) return
    if (Array.isArray(node)) {
      for (const child of node) yield* walk(child)
      return
    }
    yield node
    if (node.children) for (const child of node.children) yield* walk(child)
  }

  const textOf = (node) => {
    let out = ''
    for (const item of walk(node)) if (item.text !== undefined) out += item.text
    return out
  }

  return {
    React,
    mount(element) {
      state.root = element
      renderTree()
    },
    text() {
      return textOf(state.tree)
    },
    button(label, exact = false) {
      for (const node of walk(state.tree)) {
        if (node.type !== 'button') continue
        const text = textOf(node)
        if (exact ? text === label : text.includes(label)) return node
      }
      return undefined
    },
    /** 某台服务器那一行里的按钮（同名服务器可能存在多个作用域，必须按行定位）。 */
    serverButton(serverName, label) {
      for (const node of walk(state.tree)) {
        if (node.type !== 'div') continue
        const className = typeof node.props?.className === 'string' ? node.props.className : ''
        if (!className.split(/\s+/).includes('mp-server')) continue
        if (!textOf(node).startsWith(serverName)) continue
        for (const inner of walk(node)) {
          if (inner.type === 'button' && textOf(inner) === label) return inner
        }
      }
      return undefined
    },
  }
}

// ── 宿主替身 ────────────────────────────────────────────────────────────────
const PROJECT_DIR = 'D:\\work\\demo'
const IDA = { name: 'ida', transport: 'stdio', command: 'D:\\tools\\ida\\idalib-mcp.exe', args: ['--stdio'], enabled: true }
const WEB = { name: 'web', transport: 'streamable-http', url: 'https://example.test/mcp' }

function makeState() {
  return {
    revision: 4,
    global: {
      scope: 'global',
      file: 'C:\\Users\\demo\\.dsh\\profiles\\desktop\\mcp.yml',
      exists: true,
      status: 'ok',
      servers: [structuredClone(IDA)],
      warnings: [],
      agents: 1,
      mounted: 1,
      failed: 0,
    },
    project: {
      scope: 'project',
      dir: PROJECT_DIR,
      file: `${PROJECT_DIR}\\.dsh\\mcp.yml`,
      exists: true,
      status: 'empty',
      servers: [],
      warnings: [],
      agents: 1,
      mounted: 0,
      failed: 0,
    },
    projects: [{ dir: PROJECT_DIR, title: 'demo', sessions: 1, running: 1 }],
    legacy: { count: 0, names: [] },
    paths: {
      globalFile: 'C:\\Users\\demo\\.dsh\\profiles\\desktop\\mcp.yml',
      projectFile: '.dsh/mcp.yml',
      patchFile: 'C:\\Users\\demo\\.dsh\\profiles\\desktop\\cordis.patch.yml',
    },
  }
}

/**
 * 起一份设置页：import client.js（带 cache-busting）→ apply(ctx) → 挂载组件。
 * 假 RPC 会真的执行 copy 的数据改动，这样点完按钮刷新后能看到另一边的清单。
 */
async function setup(initialState = makeState(), options = {}) {
  const ui = createReact()
  const calls = []
  const dict = {}
  const state = structuredClone(initialState)
  const confirms = []
  let confirmAnswer = options.confirm !== false
  const store = new Map()
  if (options.storedDir !== false) store.set('dsh-mcp-management/project-dir', PROJECT_DIR)

  const fail = (code, message) => ({ ok: false, error: { code, message, details: {} } })
  let component

  const ctx = {
    connection: {
      rpc: {
        async call(channel, prefix, payload) {
          const action = payload.action
          const data = payload.data ?? {}
          calls.push({ channel, prefix, action, data })
          if (action === 'state') return { ok: true, value: structuredClone(state) }
          if (action === 'copy') {
            const src = state[data.from]
            const dst = state[data.to]
            const server = src?.servers?.find((item) => item.name === data.name)
            if (!server) return fail('not-found', `找不到 "${data.name}"`)
            const at = dst.servers.findIndex((item) => item.name === data.name)
            if (at !== -1 && data.replace !== true) return fail('duplicate-name', `已经有一个叫 "${data.name}" 的 MCP 了`)
            if (at === -1) dst.servers.push(structuredClone(server))
            else dst.servers[at] = structuredClone(server)
            dst.status = dst.servers.length > 0 ? 'ok' : 'empty'
            return { ok: true, value: { copied: data.name, from: data.from, to: data.to, file: dst.file, replaced: at !== -1 } }
          }
          return { ok: true, value: {} }
        },
      },
    },
    effect: (fn) => fn(),
    on: () => {},
    inject: () => () => {},
    logger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
    locale: {
      register(ns, value) {
        dict[ns] = value
        return () => {}
      },
      bind: (ns) => (key) => dict[ns]?.zh?.[key] ?? key,
    },
    slots: {
      inject: (_name, fn) => fn(),
      // 1.1.1 的注册签名是 register(options, Component)
      register: (options, RegisteredComponent) => {
        if (options.name === 'settings.section') component = RegisteredComponent
        return () => {}
      },
    },
  }

  let captured
  globalThis.window = {
    __ModuleLoader__: { load: (def) => (captured = def) },
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => { store.set(key, String(value)) },
      removeItem: (key) => { store.delete(key) },
    },
    confirm: (message) => {
      confirms.push(String(message))
      return confirmAnswer
    },
  }
  globalThis.document = {
    getElementById: () => null,
    head: { appendChild() {} },
    createElement: () => ({ id: '', textContent: '' }),
  }

  await import(clientUrl(`${Date.now()}-${Math.random()}`))
  assert.equal(captured?.id, 'dsh-mcp-management-plus', 'client.js 应该注册成 ModuleLoader 模块')
  assert.equal(typeof captured?.factory, 'function')
  captured
    .factory((id) => {
      if (id === 'react') return ui.React
      throw new Error(`unexpected module: ${id}`)
    })
    .apply(ctx)

  assert.ok(component, '应该向 settings.section 注册了设置面板组件')
  ui.mount(ui.React.createElement(component, { ctx }))
  await wait(30)
  return {
    ui,
    calls,
    confirms,
    state,
    setConfirm(value) {
      confirmAnswer = value
    },
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('设置面板：全局页有「复制到项目」，点击后按约定发 copy 并刷新出成功提示', async () => {
  const { ui, calls, state } = await setup()

  // 首屏：全局 ida 出现，并带有复制按钮
  assert.ok(ui.button('复制到项目', true), ui.text().slice(0, 500))
  assert.equal(calls[0].action, 'state')
  assert.equal(calls[0].channel, '/api')
  assert.equal(calls[0].prefix, 'mcp-management')

  ui.button('复制到项目', true).props.onClick()
  await wait(30)

  const copyCall = calls.find((call) => call.action === 'copy')
  assert.ok(copyCall, '应该发了 copy RPC')
  assert.deepEqual(copyCall.data, { from: 'global', to: 'project', dir: PROJECT_DIR, name: 'ida', replace: false })
  assert.equal(state.project.servers[0].name, 'ida')
  assert.equal(state.global.servers[0].name, 'ida', '源作用域不动')
  assert.ok(ui.text().includes('已把「ida」复制到项目。'), ui.text().slice(0, 500))

  // 切到项目页，清单里出现复制来的 ida，按钮变成「复制到全局」
  ui.button('项目', true).props.onClick()
  await wait(10)
  assert.ok(ui.text().includes('ida'), ui.text().slice(0, 500))
  assert.ok(ui.button('复制到全局', true), ui.text().slice(0, 500))
})

test('设置面板：目标同名先 confirm，取消不发 RPC，确认才 replace: true', async () => {
  const initial = makeState()
  initial.project.servers = [structuredClone(WEB)]
  initial.project.status = 'ok'
  initial.global.servers.push(structuredClone(WEB))
  const { ui, calls, confirms, setConfirm } = await setup(initial)

  setConfirm(false)
  ui.serverButton('web', '复制到项目').props.onClick()
  await wait(20)
  assert.equal(confirms.length, 1)
  assert.ok(confirms[0].includes('web'))
  assert.equal(calls.some((call) => call.action === 'copy'), false, '取消后不该发 copy')

  setConfirm(true)
  ui.serverButton('web', '复制到项目').props.onClick()
  await wait(30)
  assert.equal(confirms.length, 2)
  const copyCall = calls.find((call) => call.action === 'copy')
  assert.ok(copyCall)
  assert.equal(copyCall.data.name, 'web')
  assert.equal(copyCall.data.replace, true)
})

test('设置面板：项目页有「复制到全局」，payload 的 from/to 与当前选中项目一致', async () => {
  const initial = makeState()
  initial.project.servers = [structuredClone(WEB)]
  initial.project.status = 'ok'
  const { ui, calls, state } = await setup(initial)

  ui.button('项目', true).props.onClick()
  await wait(10)
  assert.ok(ui.button('复制到全局', true), ui.text().slice(0, 600))
  ui.button('复制到全局', true).props.onClick()
  await wait(30)

  const copyCall = calls.find((call) => call.action === 'copy')
  assert.ok(copyCall)
  assert.deepEqual(copyCall.data, { from: 'project', to: 'global', dir: PROJECT_DIR, name: 'web', replace: false })
  assert.equal(state.global.servers.some((server) => server.name === 'web'), true)
})
