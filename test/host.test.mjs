import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const SAMPLE = [
  '// demo',
  'export function loadOrder(id) {',
  '  const order = db.get(id)',
  '  if (!order) {',
  '    throw new Error("missing")',
  '  }',
  '  return order',
  '}',
  '',
  'function helper() {',
  '  return 1',
  '}',
].join('\n')

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-code-map-test-'))
  const home = path.join(base, 'home')
  const work = path.join(base, 'work')
  fs.mkdirSync(path.join(work, 'src'), { recursive: true })
  fs.writeFileSync(path.join(work, 'src', 'order.js'), SAMPLE, 'utf8')
  fs.writeFileSync(path.join(work, 'secret.txt'), 'no', 'utf8')
  process.env.DSH_HOME = home
  return { base, home, work }
}

function makeCtx() {
  const captured = { tools: [], routes: [], sections: [], disposers: [] }
  const ctx = {
    tools: { register(tool) { captured.tools.push(tool); return () => {} } },
    webServer: { register(route) { captured.routes.push(route); return () => {} } },
    systemPrompt: { section(section) { captured.sections.push(section); return () => {} } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') captured.disposers.push(dispose) },
    on() {},
  }
  return { ctx, captured }
}

function callRoute(routes, apiPath, query) {
  const route = routes.find((r) => r.path === '/api/dsh-code-map' + apiPath)
  assert.ok(route, 'route exists: ' + apiPath)
  const out = { status: 0, body: null }
  const res = {
    writeHead(status) { out.status = status },
    end(payload) { try { out.body = JSON.parse(String(payload)) } catch { out.body = String(payload) } },
  }
  const req = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:60868' },
    url: '/api/dsh-code-map' + apiPath + '?' + new URLSearchParams(query).toString(),
  }
  return route.handler(req, res).then(() => out)
}

test('host registers the tool, prompt section, REST routes and validates live workspace', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx()
    const plugin = apply(ctx, {})
    assert.equal(captured.tools.length, 1)
    const tool = captured.tools[0]
    assert.equal(tool.name, 'show_code_map')
    assert.ok(tool.parameters.required.includes('nodes'))
    assert.equal(captured.routes.length, 2)
    assert.equal(captured.sections.length, 1)
    assert.match(captured.sections[0].text(), /show_code_map/)
    assert.equal(typeof plugin.getActive, 'function')

    const exec = { agent: { session: { id: 'sess-1', header: { cwd: env.work } } } }
    const args = {
      title: '加载订单',
      summary: '按 id 读订单，没有就抛错',
      nodes: [
        { id: 'a', label: '进入 loadOrder', kind: 'entry', detail: '接收订单 id', source: { path: 'src/order.js', startLine: 2, endLine: 4 } },
        { id: 'b', label: '缺失时抛错', kind: 'decision', source: { path: 'src/order.js', symbol: 'loadOrder' } },
        { id: 'c', label: '返回订单', kind: 'end', source: { path: 'src/order.js' } },
        { id: 'd', label: '写审计日志', inferred: true },
      ],
      edges: [
        { from: 'a', to: 'b', label: '查询' },
        { from: 'a', to: 'c' },
        { from: 'b', to: 'd', label: '推测', kind: 'error' },
      ],
    }
    const result = await tool.execute(args, exec)
    assert.equal(result.ok, true)
    assert.equal(result.nodes, 4)
    assert.equal(result.verified, 2)
    assert.equal(result.fileOnly, 1)
    assert.equal(result.inferred, 1)
    assert.equal(result.edges, 3)

    const stored = path.join(env.home, 'code-map', 'sessions', 'sess-1.json')
    assert.ok(fs.existsSync(stored))
    const raw = JSON.parse(fs.readFileSync(stored, 'utf8'))
    assert.equal(raw.activeMapId, result.mapId)
    assert.equal(raw.maps.length, 1)

    const state = await callRoute(captured.routes, '/state', { sessionId: 'sess-1' })
    assert.equal(state.status, 200)
    assert.equal(state.body.ok, true)
    assert.equal(state.body.activeId, result.mapId)
    assert.equal(state.body.activeMap.id, result.mapId)
    assert.equal(state.body.activeMap.counts.verified, 2)
    assert.equal(state.body.activeMap.counts.inferred, 1)
    assert.deepEqual(state.body.activeMap.drift, { staleNodeIds: [], staleFiles: [] })
    assert.equal(state.body.history.length, 1)

    // source file route: referenced file works, unreferenced file is refused
    const fileOk = await callRoute(captured.routes, '/file', { sessionId: 'sess-1', mapId: result.mapId, path: 'src/order.js' })
    assert.equal(fileOk.status, 200)
    assert.equal(fileOk.body.ok, true)
    assert.match(fileOk.body.text, /loadOrder/)
    assert.equal(fileOk.body.lineCount, 12)
    assert.equal(fileOk.body.language, 'js')
    assert.equal(fileOk.body.stale, false)
    const fileDenied = await callRoute(captured.routes, '/file', { sessionId: 'sess-1', mapId: result.mapId, path: 'secret.txt' })
    assert.equal(fileDenied.status, 403)

    // editing the source turns the map stale
    fs.appendFileSync(path.join(env.work, 'src', 'order.js'), '\n// edited\n', 'utf8')
    const state2 = await callRoute(captured.routes, '/state', { sessionId: 'sess-1' })
    assert.deepEqual(state2.body.activeMap.drift.staleFiles, ['src/order.js'])
    assert.ok(state2.body.activeMap.drift.staleNodeIds.length >= 1)
    const fileStale = await callRoute(captured.routes, '/file', { sessionId: 'sess-1', mapId: result.mapId, path: 'src/order.js' })
    assert.equal(fileStale.body.stale, true)

    // a second map becomes active; the old one is still reachable via mapId for history
    const result2 = await tool.execute({ ...args, title: '加载订单 v2' }, exec)
    assert.notEqual(result2.mapId, result.mapId)
    const state3 = await callRoute(captured.routes, '/state', { sessionId: 'sess-1', mapId: result.mapId })
    assert.equal(state3.body.activeId, result2.mapId)
    assert.equal(state3.body.activeMap.id, result.mapId)
    assert.equal(state3.body.activeMap.title, '加载订单')
    assert.equal(state3.body.history.length, 2)
    assert.equal(state3.body.history[0].title, '加载订单 v2')

    // bad tool call rejects with a concrete, fixable message (and does not add a map)
    await assert.rejects(
      tool.execute({ ...args, nodes: [{ id: 'x', label: '错文件', source: { path: 'src/nope.js' } }], edges: [] }, exec),
      (err) => /文件不存在：src\/nope\.js/.test(String(err.message)),
    )
    const state4 = await callRoute(captured.routes, '/state', { sessionId: 'sess-1' })
    assert.equal(state4.body.history.length, 2)

    // missing session id is a 400
    const bad = await callRoute(captured.routes, '/state', {})
    assert.equal(bad.status, 400)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('host state survives a plugin reload (maps reload from disk)', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const { apply } = await import('../lib/index.js')
    const first = makeCtx()
    apply(first.ctx, {})
    const exec = { agent: { session: { id: 'sess-persist', header: { cwd: env.work } } } }
    const r = await first.captured.tools[0].execute({
      title: '持久化', summary: '重启后还在',
      nodes: [{ id: 'a', label: '入口', source: { path: 'src/order.js', startLine: 2 } }], edges: [],
    }, exec)
    assert.equal(r.ok, true)

    const second = makeCtx()
    apply(second.ctx, {})
    const state = await callRoute(second.captured.routes, '/state', { sessionId: 'sess-persist' })
    assert.equal(state.body.activeId, r.mapId)
    assert.equal(state.body.activeMap.title, '持久化')
    assert.equal(state.body.activeMap.nodes[0].source.path, 'src/order.js')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('design maps are saved under the workspace docs/code-map as markdown + json', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx()
    apply(ctx, {})
    const tool = captured.tools[0]
    assert.deepEqual(tool.parameters.properties.mode.enum, ['code', 'design'])
    const exec = { agent: { session: { id: 'sess-design', header: { cwd: env.work } } } }
    const args = {
      mode: 'design', title: '订单超时取消 v2', summary: '先设计再实现',
      nodes: [
        { id: 'a', label: '接收订单', kind: 'entry', detail: '新入口' },
        { id: 'b', label: '复用现有取消逻辑', source: { path: 'src/order.js', symbol: 'loadOrder' } },
        { id: 'c', label: '写审计日志', kind: 'async', symbol: 'writeAuditLog', file: 'src/audit.js', signature: 'writeAuditLog(orderId): void', spec: ['异步写入', '失败只记录不抛出'] },
      ],
      edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
    }
    const r = await tool.execute(args, exec)
    assert.equal(r.ok, true)
    assert.equal(r.mode, 'design')
    assert.equal(r.nodes, 3)
    assert.equal(r.verified, 1)
    assert.equal(r.planned, 2)
    assert.equal(r.repoWarning, '')
    assert.equal(r.repoDoc, 'docs/code-map/订单超时取消-v2.md')
    assert.equal(r.repoJson, 'docs/code-map/订单超时取消-v2.json')
    const dir = path.join(env.work, 'docs', 'code-map')
    const mdFile = path.join(dir, '订单超时取消-v2.md')
    const jsonFile = path.join(dir, '订单超时取消-v2.json')
    assert.ok(fs.existsSync(mdFile))
    assert.ok(fs.existsSync(jsonFile))
    const md = fs.readFileSync(mdFile, 'utf8')
    assert.match(md, /flowchart TD/)
    assert.match(md, /待实现/)
    assert.match(md, /`src\/order\.js:2-8`/)
    assert.match(md, /计划文件 `src\/audit\.js`；`writeAuditLog`；签名 `writeAuditLog\(orderId\): void`/)
    assert.match(md, /   - 异步写入/)
    const saved = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))
    assert.equal(saved.mode, 'design')
    assert.equal(saved.nodes[0].status, 'design')
    assert.equal(saved.nodes[2].symbol, 'writeAuditLog')
    assert.equal(saved.nodes[2].file, 'src/audit.js')
    assert.equal(saved.nodes[2].signature, 'writeAuditLog(orderId): void')
    assert.deepEqual(saved.nodes[2].spec, ['异步写入', '失败只记录不抛出'])
    const state = await callRoute(captured.routes, '/state', { sessionId: 'sess-design' })
    assert.equal(state.body.activeMap.mode, 'design')
    assert.equal(state.body.activeMap.nodes[0].status, 'design')
    assert.equal(state.body.activeMap.counts.design, 2)

    // implementing a step and re-submitting the design updates the same files (same slug, no duplicates)
    const r2 = await tool.execute({
      ...args,
      nodes: args.nodes.map((n) => n.id === 'a' ? { ...n, source: { path: 'src/order.js', startLine: 1, endLine: 2 } } : n),
    }, exec)
    assert.equal(r2.repoDoc, r.repoDoc)
    assert.equal(r2.planned, 1)
    assert.equal(r2.verified, 2)
    assert.equal(fs.readdirSync(dir).length, 2)
    const saved2 = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))
    assert.equal(saved2.nodes[0].status, 'verified')

    // code-mode maps never write into the workspace docs
    const r3 = await tool.execute({
      title: '普通代码地图', summary: '只读代码',
      nodes: [{ id: 'x', label: '入口', source: { path: 'src/order.js', startLine: 2 } }], edges: [],
    }, exec)
    assert.equal(r3.mode, 'code')
    assert.equal(r3.repoDoc, '')
    assert.equal(fs.readdirSync(dir).length, 2)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('node schema in manifest stays in sync with the tool limits', async () => {
  const { LIMITS } = await import('../lib/core.js')
  const { apply } = await import('../lib/index.js')
  const { ctx, captured } = makeCtx()
  apply(ctx, {})
  const tool = captured.tools[0]
  assert.equal(tool.parameters.properties.nodes.maxItems, LIMITS.maxNodes)
  assert.equal(tool.parameters.properties.edges.maxItems, LIMITS.maxEdges)
  assert.ok(crypto.randomUUID)
})
