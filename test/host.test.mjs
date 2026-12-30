import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LIMITS, DIAGRAM_TYPES, NODE_KINDS, EDGE_KINDS, RELATIONS, MEMBER_KINDS, GROUP_KINDS, FRAGMENT_KINDS } from '../lib/core.js'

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
  fs.writeFileSync(path.join(work, 'src', 'audit.js'), 'export function writeAudit() {}\n', 'utf8')
  fs.writeFileSync(path.join(work, 'secret.txt'), 'no', 'utf8')
  process.env.DSH_HOME = home
  return { base, home, work }
}

function makeCtx(extra = {}) {
  const captured = { tools: [], routes: [], sections: [], disposers: [] }
  const ctx = {
    tools: { register(tool) { captured.tools.push(tool); return () => {} } },
    webServer: { register(route) { captured.routes.push(route); return () => {} } },
    systemPrompt: { section(section) { captured.sections.push(section); return () => {} } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') captured.disposers.push(dispose) },
    on() {},
    ...extra,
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

test('host registers the unified tool schema, prompt section and loopback REST routes', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const mod = await import('../lib/index.js')
    // 重画要给当前会话的 agent 发 followup，必须声明 agents 注入，否则 Cordis 会拒绝访问。
    assert.ok(Array.isArray(mod.inject) && mod.inject.includes('agents'))
    const { apply } = mod
    const { ctx, captured } = makeCtx()
    const plugin = apply(ctx, {})
    assert.equal(captured.tools.length, 1)
    const tool = captured.tools[0]
    assert.equal(tool.name, 'show_code_map')
    assert.equal(tool.parameters.properties.type.enum.length, DIAGRAM_TYPES.length)
    assert.deepEqual(tool.parameters.properties.type.enum, DIAGRAM_TYPES)
    assert.deepEqual(tool.parameters.properties.nodes.items.properties.kind.enum, NODE_KINDS)
    assert.deepEqual(tool.parameters.properties.edges.items.properties.kind.enum, EDGE_KINDS)
    assert.deepEqual(tool.parameters.properties.edges.items.properties.relation.enum, RELATIONS)
    assert.deepEqual(tool.parameters.properties.nodes.items.properties.members.items.properties.kind.enum, MEMBER_KINDS)
    assert.deepEqual(tool.parameters.properties.groups.items.properties.kind.enum, GROUP_KINDS)
    assert.deepEqual(tool.parameters.properties.fragments.items.properties.kind.enum, FRAGMENT_KINDS)
    assert.equal(tool.parameters.properties.mode, undefined)
    assert.equal(tool.parameters.required.includes('mode'), false)
    assert.equal(tool.parameters.properties.slug.type, 'string')
    assert.equal(tool.parameters.required.includes('slug'), false)
    assert.ok(tool.parameters.required.includes('type'))
    assert.equal(captured.routes.length, 6)
    assert.equal(captured.sections.length, 1)
    const guidance = captured.sections[0].text()
    assert.match(guidance, /没有“代码模式 \/ 设计模式”之分/)
    assert.match(guidance, /类图/)
    assert.match(guidance, /时序图/)
    assert.match(guidance, /fragments/)
    assert.match(guidance, /source/)
    assert.equal(typeof plugin.getActive, 'function')
    assert.equal(tool.parameters.properties.nodes.maxItems, LIMITS.maxNodes)
    assert.equal(tool.parameters.properties.edges.maxItems, LIMITS.maxEdges)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('host executes a class diagram, persists it, saves repo docs, serves source and reports drift', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx()
    apply(ctx, {})
    const tool = captured.tools[0]
    const exec = { agent: { session: { id: 'sess-1', header: { cwd: env.work } } } }
    const args = {
      type: 'class', title: '订单类图', summary: '订单服务与仓储接口的关系',
      nodes: [
        {
          id: 'svc', label: 'OrderService', kind: 'class', stereotype: 'service', group: 'domain',
          detail: '订单用例编排', source: { path: 'src/order.js', symbol: 'loadOrder' },
          members: [
            { kind: 'field', name: 'repo', type: 'OrderRepository', visibility: '-' },
            { kind: 'method', name: 'cancel(id: string): Promise<Order>', visibility: '+' },
          ],
          spec: ['取消操作必须幂等'],
        },
        {
          id: 'repo', label: 'OrderRepository', kind: 'interface', group: 'domain',
          detail: '订单持久化抽象', file: 'src/repo.ts',
          members: [{ kind: 'method', name: 'save', signature: 'save(order: Order): Promise<void>', abstract: true }],
        },
        { id: 'log', label: '审计消费者', kind: 'class', detail: '订阅取消事件', inferred: true },
      ],
      edges: [
        { from: 'svc', to: 'repo', relation: 'dependency', label: '取消后保存' },
        { from: 'svc', to: 'log', kind: 'async', label: '发布 OrderCancelled' },
      ],
      groups: [{ id: 'domain', label: '订单域', kind: 'layer', description: '订单相关的类与接口' }],
    }
    const result = await tool.execute(args, exec)
    assert.equal(result.ok, true)
    assert.equal(result.type, 'class')
    assert.equal(result.mode, undefined)
    assert.equal(result.nodes, 3)
    assert.equal(result.verified, 1)
    assert.equal(result.unlinked, 2)
    assert.equal(result.inferred, 1)
    assert.equal(result.edges, 2)
    assert.equal(result.repoWarning, '')
    assert.equal(result.repoDoc, 'docs/code-map/订单类图.md')
    assert.equal(result.repoJson, 'docs/code-map/订单类图.dshmap.json')
    assert.equal(result.mode, undefined)

    const stored = path.join(env.home, 'code-map', 'sessions', 'sess-1.json')
    assert.ok(fs.existsSync(stored))
    const raw = JSON.parse(fs.readFileSync(stored, 'utf8'))
    assert.equal(raw.version, 2)
    assert.equal(raw.activeMapId, result.mapId)
    assert.equal(raw.maps.length, 1)
    assert.equal(raw.maps[0].type, 'class')
    assert.equal('mode' in raw.maps[0], false)
    assert.equal(raw.maps[0].nodes[0].members.length, 2)
    assert.equal(raw.maps[0].groups[0].id, 'domain')

    const mdFile = path.join(env.work, 'docs', 'code-map', '订单类图.md')
    const jsonFile = path.join(env.work, 'docs', 'code-map', '订单类图.dshmap.json')
    assert.ok(fs.existsSync(mdFile) && fs.existsSync(jsonFile))
    const md = fs.readFileSync(mdFile, 'utf8')
    assert.match(md, /classDiagram/)
    assert.match(md, /OrderService/)
    assert.match(md, /- repo: OrderRepository|—|`-repo: OrderRepository`/)
    assert.match(md, /取消后保存/)
    assert.match(md, /源码：`src\/order\.js:2-8`/)
    assert.match(md, /订单域/)
    const saved = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))
    assert.equal(saved.type, 'class')
    assert.equal('mode' in saved, false)
    assert.equal(saved.autoRedraw, false)
    assert.equal(saved.slug, '订单类图')
    assert.equal(saved.diagramFile, 'docs/code-map/订单类图.dshmap.json')

    const state = await callRoute(captured.routes, '/state', { sessionId: 'sess-1' })
    assert.equal(state.status, 200)
    assert.equal(state.body.ok, true)
    assert.equal(state.body.activeId, result.mapId)
    assert.equal(state.body.activeMap.type, 'class')
    assert.equal('mode' in state.body.activeMap, false)
    assert.equal(state.body.activeMap.nodes[0].status, 'verified')
    assert.equal(state.body.activeMap.nodes[0].members.length, 2)
    assert.equal(state.body.activeMap.nodes[0].group, 'domain')
    assert.equal(state.body.activeMap.groups.length, 1)
    assert.equal(state.body.activeMap.counts.verified, 1)
    assert.equal(state.body.activeMap.counts.unlinked, 2)
    assert.equal(state.body.activeMap.counts.inferred, 1)
    assert.deepEqual(state.body.activeMap.drift, { staleNodeIds: [], staleFiles: [] })
    assert.equal(state.body.history.length, 1)
    assert.equal(state.body.history[0].type, 'class')

    const fileOk = await callRoute(captured.routes, '/file', { sessionId: 'sess-1', mapId: result.mapId, path: 'src/order.js' })
    assert.equal(fileOk.status, 200)
    assert.equal(fileOk.body.ok, true)
    assert.match(fileOk.body.text, /loadOrder/)
    assert.equal(fileOk.body.lineCount, 12)
    assert.equal(fileOk.body.language, 'js')
    assert.equal(fileOk.body.stale, false)
    const fileDenied = await callRoute(captured.routes, '/file', { sessionId: 'sess-1', mapId: result.mapId, path: 'src/audit.js' })
    assert.equal(fileDenied.status, 403)

    // 只有元素自己那段代码变了才算过期：改 loadOrder 内部一行。
    fs.writeFileSync(path.join(env.work, 'src', 'order.js'), SAMPLE.replace('return order', 'return order || null'), 'utf8')
    const state2 = await callRoute(captured.routes, '/state', { sessionId: 'sess-1' })
    assert.deepEqual(state2.body.activeMap.drift.staleFiles, ['src/order.js'])
    assert.ok(state2.body.activeMap.drift.staleNodeIds.includes('svc'))
    const fileStale = await callRoute(captured.routes, '/file', { sessionId: 'sess-1', mapId: result.mapId, path: 'src/order.js' })
    assert.equal(fileStale.body.stale, true)
    assert.equal(fileStale.body.ok, true)

    // Second map becomes active; the first is still served via history `mapId`.
    const result2 = await tool.execute({ ...args, title: '订单类图 v2' }, exec)
    assert.notEqual(result2.mapId, result.mapId)
    const state3 = await callRoute(captured.routes, '/state', { sessionId: 'sess-1', mapId: result.mapId })
    assert.equal(state3.body.activeId, result2.mapId)
    assert.equal(state3.body.activeMap.id, result.mapId)
    assert.equal(state3.body.activeMap.title, '订单类图')
    assert.equal(state3.body.history.length, 2)
    assert.equal(state3.body.history[0].title, '订单类图 v2')

    await assert.rejects(
      tool.execute({ ...args, type: 'flow', nodes: [{ id: 'x', label: '错文件', source: { path: 'src/nope.js' } }], edges: [] }, exec),
      (err) => /文件不存在：src\/nope\.js/.test(String(err.message)),
    )
    const state4 = await callRoute(captured.routes, '/state', { sessionId: 'sess-1' })
    assert.equal(state4.body.history.length, 2)
    assert.equal(state4.body.activeId, result2.mapId)

    const bad = await callRoute(captured.routes, '/state', {})
    assert.equal(bad.status, 400)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('host saves every diagram family to docs/code-map, including ungrounded ones', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx()
    apply(ctx, {})
    const tool = captured.tools[0]
    const exec = { agent: { session: { id: 'sess-families', header: { cwd: env.work } } } }
    const diagramLine = {
      flow: 'flowchart TD', class: 'classDiagram', sequence: 'sequenceDiagram', state: 'stateDiagram-v2',
      er: 'erDiagram', component: 'flowchart LR', deployment: 'flowchart LR', usecase: 'flowchart LR', dataflow: 'flowchart LR',
    }
    for (const type of DIAGRAM_TYPES) {
      const r = await tool.execute({
        type, title: '家族-' + type, summary: '测试 ' + type + ' 的保存与导出',
        nodes: [{ id: 'a', label: '入口 ' + type }], edges: [],
      }, exec)
      assert.equal(r.ok, true, type)
      assert.equal(r.type, type, type)
      assert.equal(r.verified, 0, type)
      assert.equal(r.unlinked, 1, type)
      assert.equal(r.repoDoc, 'docs/code-map/家族-' + type + '.md')
      const md = fs.readFileSync(path.join(env.work, r.repoDoc), 'utf8')
      assert.ok(md.includes(diagramLine[type]), type + ' should export ' + diagramLine[type])
      const saved = JSON.parse(fs.readFileSync(path.join(env.work, r.repoJson), 'utf8'))
      assert.equal(saved.type, type)
      assert.equal('mode' in saved, false)
    }
    const dir = path.join(env.work, 'docs', 'code-map')
    assert.equal(fs.readdirSync(dir).length, DIAGRAM_TYPES.length * 2)
    const state = await callRoute(captured.routes, '/state', { sessionId: 'sess-families' })
    assert.equal(state.body.history.length, DIAGRAM_TYPES.length)
    assert.equal(state.body.activeMap.type, 'dataflow')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('host migrates legacy code/design-mode session maps on read', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const dir = path.join(env.home, 'code-map', 'sessions')
    fs.mkdirSync(dir, { recursive: true })
    const legacy = {
      version: 1, sessionId: 'sess-old', activeMapId: 'old1',
      maps: [{
        version: 1, id: 'old1', sessionId: 'sess-old', title: '旧设计图', summary: '旧格式', kind: 'flow', mode: 'design',
        cwd: env.work, createdAt: 1700000000000,
        nodes: [
          { id: 'a', label: '旧计划', kind: 'entry', status: 'design', inferred: false, source: null, detail: '旧设计步骤', spec: ['保留'] },
          { id: 'b', label: '旧推断', kind: 'step', status: 'inferred', inferred: true, source: null },
          { id: 'c', label: '已核验', kind: 'step', status: 'verified', inferred: false, source: { path: 'src/order.js', symbol: 'loadOrder', startLine: 2, endLine: 8, fileHash: null, lineCount: 12 } },
        ],
        edges: [{ from: 'a', to: 'b', label: '猜测', kind: 'normal' }],
      }],
    }
    fs.writeFileSync(path.join(dir, 'sess-old.json'), JSON.stringify(legacy), 'utf8')
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx()
    const plugin = apply(ctx, {})
    const state = await callRoute(captured.routes, '/state', { sessionId: 'sess-old' })
    assert.equal(state.status, 200)
    assert.equal(state.body.activeMap.type, 'flow')
    assert.equal('mode' in state.body.activeMap, false)
    assert.doesNotMatch(JSON.stringify(state.body), /"mode"/)
    assert.deepEqual(state.body.activeMap.nodes.map((n) => n.status), ['unlinked', 'unlinked', 'verified'])
    assert.equal(state.body.activeMap.nodes[1].inferred, true)
    assert.equal(state.body.activeMap.nodes[0].inferred, false)
    assert.deepEqual(state.body.activeMap.counts, { total: 3, verified: 1, file: 0, unlinked: 2, inferred: 1 })
    assert.equal(state.body.history[0].type, 'flow')
    const active = plugin.getActive('sess-old')
    assert.equal(active.title, '旧设计图')
    assert.equal('mode' in active, false)
    // tools still work after migration, and the next save writes v2
    const tool = captured.tools[0]
    const exec = { agent: { session: { id: 'sess-old', header: { cwd: env.work } } } }
    const r = await tool.execute({ type: 'flow', title: '新图', summary: '继续使用', nodes: [{ id: 'n', label: 'N' }], edges: [] }, exec)
    assert.equal(r.ok, true)
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'sess-old.json'), 'utf8'))
    assert.equal(raw.version, 2)
    assert.equal(raw.maps[0].type, 'flow')
    assert.equal(raw.maps.length, 2)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('host state survives a plugin reload and config limits stay in sync with the manifest', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const { apply } = await import('../lib/index.js')
    const first = makeCtx()
    apply(first.ctx, { maxNodes: 5 })
    assert.equal(first.captured.tools[0].parameters.properties.nodes.maxItems, 5)
    assert.equal(first.captured.tools[0].parameters.properties.mode, undefined)
    const exec = { agent: { session: { id: 'sess-persist', header: { cwd: env.work } } } }
    const r = await first.captured.tools[0].execute({
      type: 'state', title: '持久化', summary: '重启后还在',
      nodes: [{ id: 'a', label: '初始', kind: 'initial' }, { id: 'b', label: '已支付', kind: 'state' }, { id: 'c', label: '完成', kind: 'final' }],
      edges: [{ from: 'a', to: 'b', label: '支付' }, { from: 'b', to: 'c', label: '发货' }],
    }, exec)
    assert.equal(r.ok, true)
    await assert.rejects(
      first.captured.tools[0].execute({
        type: 'flow', title: '太多节点', summary: '超过配置上限',
        nodes: Array.from({ length: 6 }, (_, i) => ({ id: 'n' + i, label: 'N' + i })), edges: [],
      }, exec),
      (err) => /nodes 最多 5 个/.test(String(err.message)),
    )

    const second = makeCtx()
    apply(second.ctx, {})
    const state = await callRoute(second.captured.routes, '/state', { sessionId: 'sess-persist' })
    assert.equal(state.body.activeId, r.mapId)
    assert.equal(state.body.activeMap.type, 'state')
    assert.equal(state.body.activeMap.title, '持久化')
    assert.equal(state.body.activeMap.nodes.length, 3)
    assert.equal(state.body.activeMap.counts.unlinked, 3)
    const md = fs.readFileSync(path.join(env.work, 'docs', 'code-map', '持久化.md'), 'utf8')
    assert.match(md, /stateDiagram-v2/)
    assert.match(md, /\[\*\] -->/)
    assert.match(md, /--> \[\*\]/)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('host tool schema stays in sync with core limits', async () => {
  const { apply } = await import('../lib/index.js')
  const { ctx, captured } = makeCtx()
  apply(ctx, {})
  const tool = captured.tools[0]
  assert.equal(tool.parameters.properties.nodes.maxItems, LIMITS.maxNodes)
  assert.equal(tool.parameters.properties.edges.maxItems, LIMITS.maxEdges)
  assert.equal(tool.parameters.properties.groups.maxItems, LIMITS.maxGroups)
  assert.equal(tool.parameters.properties.fragments.maxItems, LIMITS.maxFragments)
  assert.equal(tool.parameters.properties.nodes.items.properties.members.items.properties.kind.enum.includes('column'), true)
  assert.equal(tool.parameters.properties.nodes.items.properties.source.additionalProperties, false)
  assert.equal(tool.parameters.additionalProperties, false)
})

test('file-backed diagrams: endpoints, atomic rewrite, auto flag, AI redraw success and single-attempt failure', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const calls = []
    const fakeAgent = {
      status: 'idle',
      followup(message) { calls.push(message); this.status = 'running' },
    }
    const agents = { get: (id) => (id === 'sess-file' ? fakeAgent : null) }
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx({ agents })
    const plugin = apply(ctx, {})
    const tool = captured.tools[0]
    const exec = { agent: { session: { id: 'sess-file', header: { cwd: env.work } } } }
    const file = 'docs/code-map/订单图.dshmap.json'
    fs.mkdirSync(path.join(env.work, 'docs', 'code-map'), { recursive: true })
    fs.writeFileSync(path.join(env.work, 'docs', 'code-map', '订单图.json'), JSON.stringify({ version: 2, nodes: [{ id: 'x', label: 'X' }], edges: [] }), 'utf8')

    const args = {
      type: 'class', title: '订单图', summary: 'v1',
      nodes: [
        { id: 'svc', label: 'OrderService', kind: 'class', source: { path: 'src/order.js', symbol: 'loadOrder' }, members: [{ kind: 'field', name: 'repo', type: 'Repo' }] },
        { id: 'repo', label: 'Repo', kind: 'interface' },
      ],
      edges: [{ from: 'svc', to: 'repo', relation: 'dependency', label: '读写' }],
    }
    const r = await tool.execute(args, exec)
    assert.equal(r.repoJson, file)
    assert.ok(fs.existsSync(path.join(env.work, file)))
    assert.equal(fs.existsSync(path.join(env.work, 'docs', 'code-map', '订单图.json')), false)
    const raw = JSON.parse(fs.readFileSync(path.join(env.work, file), 'utf8'))
    assert.equal(raw.autoRedraw, false)
    assert.equal(raw.slug, '订单图')
    assert.equal(raw.diagramFile, file)

    const latest = await callRoute(captured.routes, '/latest', { sessionId: 'sess-file' })
    assert.equal(latest.status, 200)
    assert.equal(latest.body.diagramFile, file)
    assert.equal(latest.body.type, 'class')
    assert.equal(latest.body.title, '订单图')
    assert.equal(latest.body.cwd, env.work)

    const dia = await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(dia.status, 200)
    assert.equal(dia.body.map.title, '订单图')
    assert.equal(dia.body.map.diagramFile, file)
    assert.equal(dia.body.autoRedraw, false)
    assert.deepEqual(dia.body.redraw, { status: 'idle' })
    assert.equal(dia.body.map.nodes[0].status, 'verified')
    assert.equal(dia.body.map.groups.length, 0)

    const src = await callRoute(captured.routes, '/file', { sessionId: 'sess-file', cwd: env.work, file, path: 'src/order.js' })
    assert.equal(src.status, 200)
    assert.match(src.body.text, /loadOrder/)
    assert.equal(src.body.stale, false)
    // 在符号前面插一行：纯行号平移 → 服务端直接把图里的行号跟到 3-9 并写回，不算过期、也不叫 AI。
    fs.writeFileSync(path.join(env.work, 'src', 'order.js'), '// shifted\n' + SAMPLE, 'utf8')
    const shifted = await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(shifted.body.map.nodes[0].stale, false)
    assert.deepEqual([shifted.body.map.nodes[0].source.startLine, shifted.body.map.nodes[0].source.endLine], [3, 9])
    const shiftedFile = await callRoute(captured.routes, '/file', { sessionId: 'sess-file', cwd: env.work, file, path: 'src/order.js' })
    assert.equal(shiftedFile.body.stale, false)
    const denied = await callRoute(captured.routes, '/file', { sessionId: 'sess-file', cwd: env.work, file, path: 'src/audit.js' })
    assert.equal(denied.status, 403)
    const bad = await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file: 'docs/code-map/nope.dshmap.json' })
    assert.equal(bad.status, 404)

    const autoOn = await callRoute(captured.routes, '/auto', { sessionId: 'sess-file', cwd: env.work, file, enabled: '1' })
    assert.equal(autoOn.status, 200)
    assert.equal(autoOn.body.autoRedraw, true)
    assert.equal(JSON.parse(fs.readFileSync(path.join(env.work, file), 'utf8')).autoRedraw, true)

    const redraw = await callRoute(captured.routes, '/redraw', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(redraw.status, 200)
    assert.deepEqual(redraw.body.redraw, { status: 'pending' })
    assert.equal(calls.length, 1)
    const msg = calls[0]
    assert.equal(msg.role, 'user')
    assert.equal(msg.source.kind, 'user')
    assert.equal(msg.content[0].type, 'text')
    const prompt = msg.content[0].text
    assert.ok(prompt.includes(file))
    assert.match(prompt, /slug 传 "订单图"/)
    assert.match(prompt, /type 保持 "class"/)
    assert.equal(fakeAgent.status, 'running')

    const again = await callRoute(captured.routes, '/redraw', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(again.status, 200)
    assert.equal(calls.length, 1)

    const r2 = await tool.execute({
      ...args, slug: '订单图', summary: 'v2',
      nodes: [...args.nodes, { id: 'log', label: 'Logger', kind: 'class' }],
      edges: [...args.edges, { from: 'repo', to: 'log', relation: 'dependency' }],
    }, exec)
    assert.equal(r2.repoJson, file)
    assert.equal(JSON.parse(fs.readFileSync(path.join(env.work, file), 'utf8')).autoRedraw, true)
    plugin._tickWatch(Date.now() + 10000)
    const after = await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file })
    assert.deepEqual(after.body.redraw, { status: 'idle' })
    assert.equal(after.body.map.summary, 'v2')

    // 只加注释不算结构变化：自动重画不触发。
    fs.appendFileSync(path.join(env.work, 'src', 'order.js'), '\n// change 1\n', 'utf8')
    plugin._tickWatch(Date.now() + 19000)
    assert.equal(calls.length, 1)
    // Auto mode: a real code change (inside loadOrder) queues one redraw; without an updated file it fails once and never auto-retries.
    fs.writeFileSync(
      path.join(env.work, 'src', 'order.js'),
      fs.readFileSync(path.join(env.work, 'src', 'order.js'), 'utf8').replace('return order', 'return order || null'),
      'utf8',
    )
    plugin._tickWatch(Date.now() + 20000)
    assert.equal(calls.length, 2)
    plugin._tickWatch(Date.now() + 22000)
    fakeAgent.status = 'idle'
    plugin._tickWatch(Date.now() + 27000)
    const failed = await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(failed.body.redraw.status, 'failed')
    assert.match(failed.body.redraw.message, /没有更新/)
    assert.equal(failed.body.autoRedraw, false)
    assert.equal(JSON.parse(fs.readFileSync(path.join(env.work, file), 'utf8')).autoRedraw, false)
    assert.equal(calls.length, 2)
    fs.appendFileSync(path.join(env.work, 'src', 'order.js'), '\n// change 2\n', 'utf8')
    plugin._tickWatch(Date.now() + 38000)
    plugin._tickWatch(Date.now() + 40000)
    assert.equal(calls.length, 2)

    const retry = await callRoute(captured.routes, '/redraw', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(retry.status, 200)
    assert.deepEqual(retry.body.redraw, { status: 'pending' })
    assert.equal(calls.length, 3)
    const autoOff = await callRoute(captured.routes, '/auto', { sessionId: 'sess-file', cwd: env.work, file, enabled: '0' })
    assert.equal(autoOff.body.redraw.status, 'pending')
    assert.equal(calls.length, 3)
    plugin._tickWatch(Date.now() + 50000)
    assert.equal((await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file })).body.redraw.status, 'pending')
    fakeAgent.status = 'idle'
    plugin._tickWatch(Date.now() + 56000)
    assert.equal((await callRoute(captured.routes, '/diagram', { sessionId: 'sess-file', cwd: env.work, file })).body.redraw.status, 'failed')

    agents.get = () => null
    const before = fs.readFileSync(path.join(env.work, file), 'utf8')
    const noAgent = await callRoute(captured.routes, '/redraw', { sessionId: 'sess-file', cwd: env.work, file })
    assert.equal(noAgent.status, 503)
    assert.match(noAgent.body.error, /没有可用的 AI/)
    assert.equal(fs.readFileSync(path.join(env.work, file), 'utf8'), before)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('AI redraw finds an idle agent in the workspace and clears stale hashes after rewrite', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const calls = []
    const liveAgent = {
      status: 'idle',
      session: { id: 'live-agent-session', header: { cwd: env.work } },
      followup(message) { calls.push(message); this.status = 'running' },
    }
    // The diagram tab's session id intentionally differs from the live agent's id.
    const agents = { get: () => null, list: () => [liveAgent] }
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx({ agents })
    const plugin = apply(ctx, {})
    const tool = captured.tools[0]
    const exec = { agent: { session: { id: 'diagram-tab-session', header: { cwd: env.work } } } }
    const file = 'docs/code-map/刷新图.dshmap.json'
    const args = {
      type: 'class', title: '刷新图', summary: 'v1',
      nodes: [{ id: 'svc', label: 'OrderService', kind: 'class', source: { path: 'src/order.js', symbol: 'loadOrder' } }],
      edges: [],
    }
    await tool.execute(args, exec)
    // 符号自己的代码改了（同时整体下移一行）：这才算过期。
    fs.writeFileSync(path.join(env.work, 'src', 'order.js'), '// shifted\n' + SAMPLE.replace('return order', 'return order || null'), 'utf8')
    const before = await callRoute(captured.routes, '/diagram', { sessionId: 'diagram-tab-session', cwd: env.work, file })
    assert.equal(before.body.map.drift.staleNodeIds.length, 1)

    const redraw = await callRoute(captured.routes, '/redraw', { sessionId: 'diagram-tab-session', cwd: env.work, file })
    assert.equal(redraw.status, 200)
    assert.deepEqual(redraw.body.redraw, { status: 'pending' })
    assert.equal(calls.length, 1)
    assert.match(calls[0].content[0].text, /slug 传 "刷新图"/)

    // Simulate the AI rewriting the same diagram while keeping the old line range/hash.
    const oldRaw = JSON.parse(fs.readFileSync(path.join(env.work, file), 'utf8'))
    const rewritten = {
      ...oldRaw,
      summary: 'v2',
      updatedAt: Date.now(),
      nodes: oldRaw.nodes.map((n) => ({
        ...n,
        source: { ...n.source, startLine: 2, endLine: 8, fileHash: 'stale-hash', lineCount: 12 },
      })),
    }
    fs.writeFileSync(path.join(env.work, file), JSON.stringify(rewritten, null, 2) + '\n', 'utf8')
    plugin._tickWatch(Date.now() + 1000)
    const after = await callRoute(captured.routes, '/diagram', { sessionId: 'diagram-tab-session', cwd: env.work, file })
    assert.deepEqual(after.body.redraw, { status: 'idle' })
    assert.equal(after.body.map.summary, 'v2')
    assert.deepEqual(after.body.map.drift.staleNodeIds, [])
    assert.deepEqual([after.body.map.nodes[0].source.startLine, after.body.map.nodes[0].source.endLine], [3, 9])
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('pure renames update the diagram directly; auto redraw only fires for structural code changes', async () => {
  const env = setup()
  const prevHome = process.env.DSH_HOME
  try {
    const calls = []
    const fakeAgent = {
      status: 'idle',
      followup(message) { calls.push(message); this.status = 'running' },
    }
    const agents = { get: () => fakeAgent }
    const { apply } = await import('../lib/index.js')
    const { ctx, captured } = makeCtx({ agents })
    const plugin = apply(ctx, {})
    const tool = captured.tools[0]
    const exec = { agent: { session: { id: 'rename-session', header: { cwd: env.work } } } }
    const file = 'docs/code-map/改名图.dshmap.json'
    await tool.execute({
      type: 'flow', title: '改名图', summary: '示例',
      nodes: [{ id: 'load', label: 'loadOrder', source: { path: 'src/order.js', symbol: 'loadOrder' } }],
      edges: [],
    }, exec)

    // 函数改名：图里的标签和 source.symbol 自动跟着变，不叫 AI。
    fs.writeFileSync(path.join(env.work, 'src', 'order.js'), SAMPLE.replace(/loadOrder/g, 'fetchOrder'), 'utf8')
    const afterRename = await callRoute(captured.routes, '/diagram', { sessionId: 'rename-session', cwd: env.work, file })
    assert.equal(afterRename.status, 200)
    assert.equal(afterRename.body.map.nodes[0].label, 'fetchOrder')
    assert.equal(afterRename.body.map.nodes[0].source.symbol, 'fetchOrder')
    assert.deepEqual(afterRename.body.map.drift.staleNodeIds, [])
    assert.equal(calls.length, 0)
    assert.match(fs.readFileSync(path.join(env.work, file), 'utf8'), /"label": "fetchOrder"/)

    await callRoute(captured.routes, '/auto', { sessionId: 'rename-session', cwd: env.work, file, enabled: '1' })
    // 只改注释：不触发自动重画。
    fs.appendFileSync(path.join(env.work, 'src', 'order.js'), '\n// only a comment\n', 'utf8')
    plugin._tickWatch(Date.now() + 10000)
    assert.equal(calls.length, 0)
    // 在元素自己的代码里加一条语句：结构变了，自动重画才触发一次。
    fs.writeFileSync(
      path.join(env.work, 'src', 'order.js'),
      fs.readFileSync(path.join(env.work, 'src', 'order.js'), 'utf8').replace('return order', 'const extra = 1\n  return order'),
      'utf8',
    )
    plugin._tickWatch(Date.now() + 20000)
    assert.equal(calls.length, 1)
    assert.match(calls[0].content[0].text, /slug 传 "改名图"/)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { fs.rmSync(env.base, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})
