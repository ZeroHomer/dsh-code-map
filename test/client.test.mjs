import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildMap, publicMap, DIAGRAM_TYPES } from '../lib/core.js'
import { EXAMPLES } from './fixtures/diagrams.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const code = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8')
let definition = null
new Function('window', code)({ __ModuleLoader__: { load(d) { definition = d } } })
const fakeReact = {
  createElement: () => null,
  useState: () => [null, () => {}],
  useEffect: () => {},
  useRef: () => ({ current: null }),
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
}
const mod = definition.factory(() => fakeReact)
const cm = mod.__cm
const REAL_IO = {
  readFileSync: (file, enc) => fs.readFileSync(file, enc),
  statSync: (file) => fs.statSync(file),
}
function exampleMap(type) {
  const map = buildMap(EXAMPLES[type], { cwd: root, sessionId: 'demo', id: 'cm_' + type, now: 1 }, REAL_IO)
  return publicMap(map, { staleNodeIds: [], staleFiles: [] })
}

test('client module registers under the package id and exposes pure helpers', () => {
  assert.equal(definition.id, 'dsh-code-map')
  assert.deepEqual(mod.inject, ['slots', 'sidebarRight', 'sidebarRightTabs', 'documentPreviews'])
  assert.equal(typeof mod.apply, 'function')
  assert.equal(cm.API_BASE, '/api/dsh-code-map')
  assert.equal(cm.MAP_KIND, 'code-map')
  assert.equal(cm.FILE_KIND, 'code-map-file')
  assert.deepEqual(cm.DIAGRAM_TYPES, DIAGRAM_TYPES)
  for (const fn of ['layoutFlow', 'layoutGraph', 'layoutSequence', 'layoutFor', 'searchNodes', 'codeSnippetWindow', 'nodeSize', 'sessionFileAddress', 'diagramLocation', 'openDiagramsFolder', 'openDiagramFileTab', 'openSourceInViewer']) {
    assert.equal(typeof cm[fn], 'function', 'missing helper ' + fn)
  }
})

test('package.json declares bundle/client halves and the expected docs/artifacts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-code-map')
  assert.equal(pkg.exports['./client'], './lib/client.js')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-documentpreview'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
  for (const f of ['lib/index.js', 'lib/core.js', 'lib/client.js', 'cordis.patch.yml', 'icon.svg', 'locale/zh.json', 'locale/en.json', 'docs/DETAIL.md', 'docs/REDESIGN.md', 'README.md']) {
    assert.ok(fs.existsSync(path.join(root, f)), 'missing file: ' + f)
  }
})

test('nodeSize grows with members and card-level member visibility is capped', () => {
  const plain = cm.nodeSize('class', { id: 'a', label: 'A', kind: 'class' })
  const rich = cm.nodeSize('class', {
    id: 'a', label: 'A', kind: 'class',
    members: [
      ...Array.from({ length: 6 }, (_, i) => ({ kind: 'field', name: 'f' + i, type: 'string' })),
      ...Array.from({ length: 6 }, (_, i) => ({ kind: 'method', name: 'm' + i, signature: 'm' + i + '()' })),
    ],
  })
  assert.equal(plain.w, 252)
  assert.ok(rich.h > plain.h + 100)
  const vis = cm.visibleMembers({ members: [
    ...Array.from({ length: 6 }, (_, i) => ({ kind: 'field', name: 'f' + i })),
    ...Array.from({ length: 6 }, (_, i) => ({ kind: 'method', name: 'm' + i })),
  ] }, 'class')
  assert.equal(vis.fields.length, 4)
  assert.equal(vis.methods.length, 4)
  assert.equal(vis.hidden, 4)
  const cols = cm.visibleMembers({ members: Array.from({ length: 9 }, (_, i) => ({ kind: 'column', name: 'c' + i })) }, 'entity')
  assert.equal(cols.columns.length, 6)
  assert.equal(cols.hidden, 3)
  const seq = cm.nodeSize('sequence', { id: 'p', label: '很长很长的参与者名称用于测试宽度', kind: 'participant', stereotype: 'HTTP API' })
  assert.ok(seq.w >= 124 && seq.w <= 224)
  const actor = cm.nodeSize('usecase', { id: 'u', label: 'User', kind: 'actor' })
  assert.equal(actor.shape, 'actor')
})

test('layoutFlow lays a linear chain top to bottom with a centered column', () => {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, label: id, kind: 'step' }))
  const layout = cm.layoutFlow(nodes, [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }])
  assert.equal(layout.nodes.length, 3)
  assert.deepEqual(layout.nodes.map((n) => n.pos.row), [0, 1, 2])
  const [a, b, c] = layout.nodes.map((n) => n.pos)
  assert.ok(b.y > a.y && c.y > b.y)
  assert.equal(a.x, b.x)
  assert.equal(b.x, c.x)
  assert.equal(layout.edges.length, 2)
  for (const e of layout.edges) {
    assert.match(e.d, /^M /)
    assert.equal(e.back, false)
    assert.equal(e.style, 'normal')
    assert.equal(e.markerEnd, 'normal')
  }
  assert.ok(layout.width >= 360)
  assert.ok(layout.height > c.y + c.h)
})

test('layoutFlow puts branch targets on the same row side by side', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id, kind: 'step' }))
  const layout = cm.layoutFlow(nodes, [
    { from: 'a', to: 'b', label: '成功' },
    { from: 'a', to: 'c', label: '失败', kind: 'error' },
    { from: 'b', to: 'd' },
    { from: 'c', to: 'd' },
  ])
  const byId = new Map(layout.nodes.map((n) => [n.id, n]))
  const b = byId.get('b').pos
  const c = byId.get('c').pos
  const d = byId.get('d').pos
  assert.equal(b.row, c.row)
  assert.equal(b.y, c.y)
  assert.notEqual(b.x, c.x)
  assert.ok(d.row > b.row)
  const err = layout.edges.find((e) => e.label === '失败')
  assert.equal(err.kind, 'error')
  assert.equal(err.style, 'error')
  assert.equal(err.markerEnd, 'error')
  assert.equal(err.from, 'a')
  assert.equal(err.back, false)
})

test('layoutFlow wraps wide layers and routes cycles around side gutters', () => {
  const nodes = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, label: id, kind: 'step' }))
  const layout = cm.layoutFlow(nodes, ['b', 'c', 'd', 'e', 'f', 'g'].map((to) => ({ from: 'a', to })))
  const byId = new Map(layout.nodes.map((n) => [n.id, n]))
  assert.equal(byId.get('a').pos.row, 0)
  assert.equal(byId.get('b').pos.row, 1)
  assert.equal(byId.get('c').pos.row, 1)
  assert.equal(byId.get('d').pos.row, 1)
  assert.ok(byId.get('g').pos.row > byId.get('d').pos.row)

  const cyc = cm.layoutFlow(nodes.slice(0, 3), [
    { from: 'a', to: 'b' }, { from: 'b', to: 'c', kind: 'async' }, { from: 'c', to: 'a', label: '重试' },
  ])
  const retry = cyc.edges.find((e) => e.label === '重试')
  assert.equal(retry.back, true)
  assert.equal(retry.mode, 'detour')
  assert.match(retry.d, / Q /)
  assert.ok(retry.labelX >= 0 && retry.labelX <= cyc.width)
  assert.ok(retry.labelY >= 0 && retry.labelY <= cyc.height)
  assert.equal(cyc.edges.find((e) => e.kind === 'async').style, 'async')
})

test('layoutGraph moves a dragged node without shifting others and re-routes edges', () => {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, label: id, kind: 'step' }))
  const map = { type: 'flow', nodes, edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: '下一步' }] }
  const base = cm.layoutGraph(map)
  const b0 = base.nodes.find((n) => n.id === 'b').pos
  const a0 = base.nodes.find((n) => n.id === 'a').pos
  const c0 = base.nodes.find((n) => n.id === 'c').pos
  const moved = cm.layoutGraph(map, { b: { x: b0.x + 140, y: b0.y + 180 } })
  const b1 = moved.nodes.find((n) => n.id === 'b').pos
  assert.equal(b1.x, b0.x + 140)
  assert.equal(b1.y, b0.y + 180)
  assert.equal(moved.nodes.find((n) => n.id === 'a').pos.x, a0.x)
  assert.equal(moved.nodes.find((n) => n.id === 'c').pos.y, c0.y)
  for (const e of moved.edges) {
    assert.match(e.d, /^M /)
    assert.ok(!/NaN/.test(e.d))
    assert.ok(e.labelX >= 0 && e.labelX <= moved.width)
    assert.ok(e.labelY >= 0 && e.labelY <= moved.height)
  }
  for (const n of moved.nodes) {
    assert.ok(n.pos.x >= 0 && n.pos.x + n.pos.w <= moved.width)
    assert.ok(n.pos.y >= 0 && n.pos.y + n.pos.h <= moved.height)
  }
})

test('roundedPath turns axis-aligned waypoints into a smooth path', () => {
  assert.equal(cm.roundedPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 80, y: 50 }], 10), 'M 0 0 L 0 40 Q 0 50 10 50 L 80 50')
})

test('layoutGraph ignores invalid endpoints, draws self relations as loops, and gives every detour a lane', () => {
  const single = cm.layoutGraph({ type: 'flow', nodes: [{ id: 'a', label: 'a' }], edges: [{ from: 'a', to: 'missing' }, { from: 'a', to: 'a' }, { from: 'x', to: 'a' }] })
  assert.equal(single.edges.length, 1)
  assert.equal(single.edges[0].mode, 'loop')
  assert.match(single.edges[0].d, /^M /)
  assert.ok(single.edges[0].labelX >= 0 && single.edges[0].labelX <= single.width)
  assert.ok(single.edges[0].labelY >= 0 && single.edges[0].labelY <= single.height)
  assert.equal(single.nodes.length, 1)
  const nodes = ['a', 'k', 's', 'w', 't', 'r'].map((id) => ({ id, label: id, kind: 'step' }))
  const layout = cm.layoutGraph({ type: 'flow', nodes, edges: [
    { from: 'a', to: 't' }, { from: 'k', to: 't' }, { from: 's', to: 'r' }, { from: 'w', to: 'r' }, { from: 't', to: 'r' },
  ] })
  const detours = layout.edges.filter((e) => e.mode === 'detour')
  assert.ok(detours.length >= 2, 'expected detours, got ' + layout.edges.map((e) => e.mode).join(','))
  assert.equal(new Set(detours.map((e) => e.d)).size, detours.length)
  for (const e of detours) assert.ok(!/NaN/.test(e.d))
})

test('all nine diagram families lay out inside their bounds without invalid paths', () => {
  for (const type of DIAGRAM_TYPES) {
    const map = exampleMap(type)
    const layout = cm.layoutFor(map)
    assert.ok(layout && layout.nodes.length === map.nodes.length, type + ' should layout all nodes')
    assert.ok(layout.width > 0 && layout.height > 0, type + ' size')
    for (const n of layout.nodes) {
      assert.ok(Number.isFinite(n.pos.x) && Number.isFinite(n.pos.y), type + ' node pos')
      assert.ok(n.pos.x >= 0 && n.pos.y >= 0, type + ' positive pos')
      assert.ok(n.pos.x + n.pos.w <= layout.width + 1, type + ' node within width: ' + n.id)
      assert.ok(n.pos.y + n.pos.h <= layout.height + 1, type + ' node within height: ' + n.id)
    }
    for (const e of layout.edges) {
      assert.ok(typeof e.d === 'string' && e.d.startsWith('M '), type + ' edge path')
      assert.ok(!/NaN|undefined/.test(e.d), type + ' edge path numbers')
      assert.ok(e.labelX >= 0 && e.labelX <= layout.width, type + ' labelX')
      assert.ok(e.labelY >= 0 && e.labelY <= layout.height, type + ' labelY')
    }
    for (const g of layout.groups || []) {
      assert.ok(g.w > 0 && g.h > 0, type + ' group size')
      assert.ok(g.x >= 0 && g.x + g.w <= layout.width + 1, type + ' group within width: ' + g.id)
      assert.ok(g.y >= 0 && g.y + g.h <= layout.height + 1, type + ' group within height: ' + g.id)
    }
    if (type === 'sequence') {
      assert.ok(layout.bars.length > 0, 'sequence should derive activation bars')
      assert.ok(layout.fragments.length >= 2, 'sequence fragments should be placed')
      for (const f of layout.fragments) {
        assert.ok(f.x >= 0 && f.x + f.w <= layout.width + 1, 'fragment inside width')
        assert.ok(f.y >= 0 && f.y + f.h <= layout.height + 1, 'fragment inside height')
      }
    }
  }
})

test('class and ER layouts use UML markers, dashed implementation edges and cardinality labels', () => {
  const map = exampleMap('class')
  const layout = cm.layoutFor(map)
  const comp = layout.edges.find((e) => e.relation === 'composition')
  assert.equal(comp.markerStart, 'diamond-filled-start')
  assert.equal(comp.style, 'normal')
  const impl = layout.edges.find((e) => e.relation === 'implementation')
  assert.equal(impl.markerEnd, 'triangle')
  assert.equal(impl.style, 'dashed')
  const dep = layout.edges.find((e) => e.relation === 'dependency')
  assert.equal(dep.markerEnd, 'open')
  assert.equal(dep.style, 'dashed')
  const er = cm.layoutFor(exampleMap('er'))
  assert.ok(er.edges.every((e) => e.fromCardinality && e.toCardinality))
})

test('layoutGraph draws group boxes around members and nested boxes', () => {
  const map = exampleMap('component')
  const layout = cm.layoutFor(map)
  assert.equal(layout.groups.length, 1)
  const host = layout.groups.find((g) => g.id === 'hostSide')
  assert.ok(host)
  for (const id of ['host', 'core', 'store', 'docs']) {
    const n = layout.nodes.find((x) => x.id === id)
    assert.ok(n.pos.x >= host.x && n.pos.x + n.pos.w <= host.x + host.w)
    assert.ok(n.pos.y >= host.y && n.pos.y + n.pos.h <= host.y + host.h)
  }
  // nested groups: an inner group box sits inside its parent.
  const nested = cm.layoutGraph({
    type: 'component',
    nodes: ['a', 'b', 'c'].map((id) => ({ id, label: id, kind: 'component', group: id === 'c' ? 'inner' : 'outer' })),
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
    groups: [{ id: 'outer', label: 'Outer', kind: 'layer' }, { id: 'inner', label: 'Inner', kind: 'layer', parent: 'outer' }],
  })
  const outer = nested.groups.find((g) => g.id === 'outer')
  const inner = nested.groups.find((g) => g.id === 'inner')
  assert.ok(outer && inner)
  assert.ok(inner.x >= outer.x && inner.x + inner.w <= outer.x + outer.w)
  assert.ok(inner.depth > outer.depth)
})

test('layoutSequence orders messages, draws self calls/fragments/bars, and follows x drags', () => {
  const map = {
    type: 'sequence', title: 'S', summary: 's',
    nodes: [{ id: 'a', label: 'A', kind: 'participant' }, { id: 'b', label: 'B', kind: 'participant' }, { id: 'c', label: 'C', kind: 'participant' }],
    edges: [
      { id: 'm3', from: 'b', to: 'c', label: 'three', order: 3, kind: 'sync' },
      { id: 'm1', from: 'a', to: 'b', label: 'one', order: 1, kind: 'sync' },
      { id: 'm2', from: 'b', to: 'b', label: 'self', order: 2, kind: 'sync' },
      { id: 'm4', from: 'c', to: 'a', label: 'back', order: 4, kind: 'reply' },
    ],
    fragments: [{ kind: 'loop', label: 'retry', fromMessage: 'm3', toMessage: 'm4' }],
    groups: [],
  }
  const layout = cm.layoutSequence(map)
  assert.deepEqual(layout.edges.map((e) => e.id), ['m1', 'm2', 'm3', 'm4'])
  assert.deepEqual(layout.edges.map((e) => e.kind), ['sync', 'sync', 'sync', 'reply'])
  assert.equal(layout.edges[1].self, true)
  assert.ok(layout.edges[1].d.includes(' Q '))
  assert.equal(layout.fragments.length, 1)
  assert.ok(layout.bars.length > 0)
  for (const n of layout.nodes) assert.equal(n.pos.y, layout.nodes[0].pos.y)
  assert.ok(layout.nodes[0].pos.x < layout.nodes[1].pos.x && layout.nodes[1].pos.x < layout.nodes[2].pos.x)
  const a0 = layout.nodes.find((n) => n.id === 'a')
  const m1Before = layout.edges.find((e) => e.id === 'm1')
  const moved = cm.layoutSequence(map, { a: { x: a0.pos.x + 90, y: 0 } })
  const a1 = moved.nodes.find((n) => n.id === 'a')
  const m1After = moved.edges.find((e) => e.id === 'm1')
  assert.equal(a1.pos.x, a0.pos.x + 90)
  assert.equal(m1After.fromX, m1Before.fromX + 90)
  assert.equal(m1After.fromX, a1.pos.cx)
  assert.ok(moved.width >= a1.pos.x + a1.pos.w)
  for (const e of moved.edges) assert.ok(!/NaN/.test(e.d))
})

test('searchNodes matches labels, symbols, members, files and notes with a reason', () => {
  const nodes = [
    { id: 'a', label: 'OrderService', symbol: 'OrderService', source: { path: 'src/order/service.ts', symbol: 'OrderService' }, members: [{ name: 'cancelOrder', signature: 'cancelOrder(id)' }], spec: ['幂等'] },
    { id: 'b', label: 'Audit log', detail: '写入审计日志', members: [{ name: 'append', type: 'Log' }], file: 'src/audit.ts' },
    { id: 'c', label: '无关节点', detail: 'nothing here' },
  ]
  assert.deepEqual(cm.searchNodes(nodes, ''), [])
  assert.equal(cm.searchNodes(nodes, 'order')[0].node.id, 'a')
  assert.equal(cm.searchNodes(nodes, 'cancelorder')[0].reasonKey, 'searchReason.member')
  assert.equal(cm.searchNodes(nodes, '幂等')[0].node.id, 'a')
  assert.equal(cm.searchNodes(nodes, 'scale')[0], undefined)
  assert.equal(cm.searchNodes(nodes, 'audit.ts')[0].node.id, 'b')
  assert.equal(cm.searchNodes(nodes, '审计')[0].node.id, 'b')
  assert.deepEqual(cm.searchNodes(nodes, 'zzzz'), [])
})

test('codeSnippetWindow centers around targets and keeps short files whole', () => {
  assert.deepEqual(cm.codeSnippetWindow(5, 2, 3, 14), { from: 1, to: 5, clippedTop: false, clippedBottom: false })
  const mid = cm.codeSnippetWindow(100, 50, 52, 14)
  assert.equal(mid.to - mid.from + 1, 14)
  assert.ok(mid.from <= 50 && mid.to >= 52)
  assert.equal(mid.clippedTop, true)
  assert.equal(mid.clippedBottom, true)
  const top = cm.codeSnippetWindow(100, 2, 2, 14)
  assert.equal(top.from, 1)
  assert.equal(top.clippedTop, false)
  const bottom = cm.codeSnippetWindow(100, 99, 100, 14)
  assert.equal(bottom.to, 100)
  assert.equal(bottom.clippedBottom, false)
  const fileOnly = cm.codeSnippetWindow(100, null, null, 14)
  assert.deepEqual(fileOnly, { from: 1, to: 14, clippedTop: false, clippedBottom: true })
})

test('edge helpers classify relations and state/sequence labels', () => {
  assert.equal(cm.edgeLineStyle('class', { relation: 'implementation', kind: 'normal' }), 'dashed')
  assert.equal(cm.edgeLineStyle('flow', { kind: 'error' }), 'error')
  assert.equal(cm.edgeLineStyle('flow', { kind: 'async' }), 'async')
  assert.deepEqual(cm.edgeMarkers('class', { relation: 'inheritance' }), { end: 'triangle' })
  assert.deepEqual(cm.edgeMarkers('class', { relation: 'composition' }), { start: 'diamond-filled-start' })
  assert.deepEqual(cm.edgeMarkers('usecase', { relation: 'include' }), { end: 'open' })
  assert.equal(cm.edgeText('state', { label: 'submit', guard: 'valid', action: 'save()' }), 'submit [valid] / save()')
  assert.equal(cm.edgeText('sequence', { label: 'load', params: 'id', condition: 'found' }), '[found] load(id)')
  assert.equal(cm.edgeText('flow', { label: '失败', condition: 'retry < 3' }), '失败 [retry < 3]')
})

test('tokenizeLine highlights keywords, strings, numbers, comments and HTML tags', () => {
  const toks = cm.tokenizeLine('const x = 42 // hi', 'js')
  const kinds = toks.map((t) => t.t)
  assert.ok(kinds.includes('kw'))
  assert.ok(kinds.includes('num'))
  assert.ok(kinds.includes('com'))
  assert.equal(toks.find((t) => t.t === 'kw').s, 'const')
  assert.equal(toks.find((t) => t.t === 'num').s, '42')
  assert.equal(toks.find((t) => t.t === 'com').s, '// hi')
  const url = cm.tokenizeLine('const u = "http://x" // c', 'js')
  assert.equal(url.find((t) => t.t === 'str').s, '"http://x"')
  assert.equal(url.find((t) => t.t === 'com').s, '// c')
  const py = cm.tokenizeLine('x = 1  # note', 'py')
  assert.equal(py.find((t) => t.t === 'com').s, '# note')
  const hash = cm.tokenizeLine('# not a comment', 'js')
  assert.equal(hash.some((t) => t.t === 'com'), false)
  assert.equal(hash.map((t) => t.s).join(''), '# not a comment')
  const html = cm.tokenizeLine('<div class="a">', 'html')
  assert.equal(html[0].t, 'tag')
  assert.equal(html[0].s, '<div')
  assert.deepEqual(cm.tokenizeLine('', 'js'), [])
})

test('codeWindow shows small files whole and slices large files around the target', () => {
  assert.deepEqual(cm.codeWindow(100, 10, 20), { from: 1, to: 100, clippedTop: false, clippedBottom: false })
  const mid = cm.codeWindow(5000, 2500, 2520)
  assert.equal(mid.from, 2000)
  assert.equal(mid.to, 3799)
  assert.equal(mid.clippedTop, true)
  assert.equal(mid.clippedBottom, true)
  const top = cm.codeWindow(5000, 100, 120)
  assert.equal(top.from, 1)
  assert.equal(top.to, 1800)
  assert.equal(top.clippedBottom, true)
  const bottom = cm.codeWindow(5000, 4900, 4920)
  assert.equal(bottom.from, 3201)
  assert.equal(bottom.to, 5000)
  assert.equal(bottom.clippedTop, true)
  assert.equal(bottom.clippedBottom, false)
  assert.equal(cm.codeWindow(5000, null, null).to, 1800)
})

test('path, line and time helpers handle Windows separators and labels', () => {
  assert.equal(cm.basename('src\\order\\cancel.py'), 'cancel.py')
  assert.equal(cm.basename('cancel.py'), 'cancel.py')
  assert.equal(cm.dirnameOf('src\\order\\cancel.py'), 'src/order')
  assert.equal(cm.dirnameOf('cancel.py'), '')
  assert.equal(cm.formatLines(12, 12), 'L12')
  assert.equal(cm.formatLines(12, 20), 'L12–20')
  assert.equal(cm.formatLines(12, null), 'L12')
  assert.equal(cm.formatLines(null, null), '')
  assert.equal(cm.typeOf({ type: 'er' }), 'er')
  assert.equal(cm.typeOf({ kind: 'flow' }), 'flow')
  assert.equal(cm.typeOf({}), 'flow')
  assert.equal(cm.formatTime(null), '')
})

test('makeT resolves zh/en labels, including new inspector and meta keys', () => {
  assert.equal(cm.makeT('zh-CN')('tab.title'), '设计图')
  assert.equal(cm.makeT('en-US')('tab.title'), 'Design map')
  assert.equal(cm.makeT('zh')('meta.nodes', { n: 5 }), '5 个元素')
  assert.equal(cm.makeT('en')('meta.unlinked', { n: 2 }), '2 unlinked')
  assert.equal(cm.makeT('zh')('inspector.lineCount', { n: 12 }), '共 12 行')
  assert.equal(cm.makeT('zh')('type.sequence'), '时序图')
  assert.equal(cm.makeT('en')('type.sequence'), 'Sequence')
  assert.equal(cm.makeT('zh')('unknown.key'), 'unknown.key')
})

test('session store actions toggle selection, positions, history and zoom', () => {
  const sid = 'test-state-session'
  cm.getState(sid)
  cm.chooseNode(sid, 'a')
  assert.equal(cm.getState(sid).selectedId, 'a')
  cm.selectNode(sid, 'a')
  assert.equal(cm.getState(sid).selectedId, null)
  cm.selectNode(sid, 'b')
  assert.equal(cm.getState(sid).selectedId, 'b')
  cm.clearSelection(sid)
  assert.equal(cm.getState(sid).selectedId, null)
  cm.setZoom(sid, 1.2)
  assert.equal(cm.getState(sid).zoom, 1.2)
  cm.moveNode(sid, 'map1', 'a', 10, 20)
  cm.moveNode(sid, 'map1', 'b', 30, 40)
  assert.deepEqual(cm.getState(sid).positions.map1, { a: { x: 10, y: 20 }, b: { x: 30, y: 40 } })
  cm.resetLayout(sid, 'map1')
  assert.equal(cm.getState(sid).positions.map1, undefined)
  const prev = cm.getState(sid).showHistory
  cm.toggleHistory(sid)
  assert.equal(cm.getState(sid).showHistory, !prev)
})

// A minimal one-pass renderer: enough to execute every component function and
// verify the element tree is well-formed without a browser or the real React.
function makeSmokeReact() {
  return {
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children: children.length === 0 ? undefined : (children.length === 1 ? children[0] : children) } }
    },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useEffect() {},
    useRef(initial) { return { current: initial === undefined ? null : initial } },
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
  }
}
function renderTree(node, depth = 0) {
  if (depth > 240) throw new Error('render tree too deep')
  if (node == null || typeof node === 'boolean') return null
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((n) => renderTree(n, depth + 1)).filter((n) => n != null)
  if (typeof node !== 'object' || !node.type) throw new Error('invalid element: ' + String(node))
  if (typeof node.type === 'function') {
    const out = node.type({ ...(node.props || {}) })
    return renderTree(out, depth + 1)
  }
  return { tag: node.type, props: node.props || {}, children: renderTree(node.props && node.props.children, depth + 1) }
}
function treeText(tree) {
  if (tree == null) return ''
  if (typeof tree === 'string') return tree
  if (Array.isArray(tree)) return tree.map(treeText).join(' ')
  return tree.children ? treeText(tree.children) : ''
}

test('component smoke test renders every diagram family, overview and selected inspector without throwing', () => {
  const smokeReact = makeSmokeReact()
  const smokeMod = definition.factory(() => smokeReact)
  const scm = smokeMod.__cm
  for (const type of DIAGRAM_TYPES) {
    const map = exampleMap(type)
    const sid = 'smoke-' + type
    const st = scm.getState(sid)
    st.loaded = true; st.loading = false; st.activeMap = map; st.activeId = map.id
    st.history = [{ id: map.id, title: map.title, summary: map.summary, createdAt: map.createdAt, nodeCount: map.nodes.length, edgeCount: map.edges.length, type }]
    st.selectedId = null
    const tree = renderTree(scm.components.MapPanel({ sessionId: sid, _right: null }))
    const text = treeText(tree)
    assert.ok(text.includes(map.title), type + ' renders the title')
    assert.ok(text.includes('怎么读这张图'), type + ' renders the guide when nothing is selected')
    assert.ok(text.includes(map.summary), type + ' renders the summary')
    // Select an element with source when possible, so inspector + code peek path is exercised.
    const pick = map.nodes.find((n) => n.source) || map.nodes[0]
    st.selectedId = pick.id
    const selectedTree = renderTree(scm.components.MapPanel({ sessionId: sid, _right: null }))
    const selectedText = treeText(selectedTree)
    assert.ok(selectedText.includes(pick.label), type + ' selected element title')
    assert.ok(selectedText.includes('成员') || selectedText.includes('源码') || selectedText.includes('它是什么'), type + ' inspector sections')
    if (pick.source) assert.ok(selectedText.includes('代码片段') || selectedText.includes('正在读取代码片段'), type + ' code peek section')
  }
  // Also exercise the compact layout branch (sheet inspector + guide) directly.
  const map = exampleMap('sequence')
  const sid = 'smoke-compact'
  const st = scm.getState(sid)
  st.loaded = true; st.activeMap = map; st.activeId = map.id; st.selectedId = null
  // root width state is not set through the one-pass fake; rendering still works.
  const tree = renderTree(scm.components.MapPanel({ sessionId: sid, _right: null }))
  assert.ok(treeText(tree).includes(map.title))

  // Overlays, watcher chrome and source page branches.
  st.showHistory = true
  st.history = [
    { id: map.id, title: map.title, summary: map.summary, createdAt: 1, nodeCount: map.nodes.length, edgeCount: map.edges.length, type: 'sequence' },
    { id: 'older', title: '旧版本', summary: '', createdAt: 1, nodeCount: 2, edgeCount: 1, type: 'flow' },
  ]
  const withHistory = treeText(renderTree(scm.components.MapPanel({ sessionId: sid, _right: null })))
  assert.ok(withHistory.includes('历史版本'))
  st.showHistory = false
  // Viewing an old history version: banner + "viewing" marker are rendered.
  st.activeId = 'latest-id'; st.viewingId = 'older-id'; st.activeMap = { ...map, id: 'older-id' }
  st.history = [
    { id: 'latest-id', title: '最新版本', summary: '', createdAt: 2, nodeCount: 3, edgeCount: 1, type: 'sequence' },
    { id: 'older-id', title: '旧版本', summary: '', createdAt: 1, nodeCount: 2, edgeCount: 2, type: 'sequence' },
  ]
  const historyViewText = treeText(renderTree(scm.components.MapPanel({ sessionId: sid, _right: null })))
  assert.ok(historyViewText.includes('正在查看历史版本'))
  assert.ok(historyViewText.includes('最新版本'))
  assert.ok(historyViewText.includes('返回最新'))
  st.activeId = map.id; st.viewingId = ''; st.activeMap = map
  assert.ok(treeText(renderTree(scm.components.MapWatcher({ sessionId: sid, _right: null }))).includes('设计图'))
  assert.ok(treeText(renderTree(scm.components.HeaderButton({ sessionId: sid, _right: null }))).includes('设计图'))
  const codeTree = renderTree(scm.components.CodePanel({
    _right: null, sessionId: sid,
    useTabInfo: () => ({ tab: { navigation: { params: { sessionId: sid, mapId: map.id, path: 'lib/core.js', startLine: 1, endLine: 2 } } } }),
  }))
  assert.ok(treeText(codeTree).includes('正在读取源码'))
  const emptyState = scm.getState('smoke-empty')
  emptyState.loaded = true; emptyState.loading = false; emptyState.activeMap = null
  assert.ok(treeText(renderTree(scm.components.MapPanel({ sessionId: 'smoke-empty', _right: null }))).includes('还没有设计图'))
})

test('refresh discards stale in-flight responses and still fetches the selected history map', async () => {
  const sid = 'test-refresh-race'
  const st = cm.getState(sid)
  const original = globalThis.fetch
  const calls = []
  const release = []
  const response = (id) => ({
    ok: true, json: async () => ({
      ok: true, activeId: 'new1', serverTime: 1, history: [],
      activeMap: { id, title: id, nodes: [], edges: [], counts: { total: 0, verified: 0, file: 0, unlinked: 0, inferred: 0 } },
    }),
  })
  globalThis.fetch = (url) => {
    calls.push(String(url))
    return new Promise((resolve) => { release.push(resolve) })
  }
  try {
    const first = cm.refresh(sid)
    await new Promise((r) => setImmediate(r))
    assert.equal(calls.length, 1)
    cm.selectMap(sid, 'old1')
    assert.equal(st.viewingId, 'old1')
    await cm.refresh(sid) // coalesced while the first request is in flight
    assert.equal(calls.length, 1)
    release[0](response('new1'))
    await first
    await new Promise((r) => setImmediate(r))
    assert.equal(calls.length, 2)
    assert.match(calls[1], /mapId=old1/)
    release[1](response('old1'))
    await new Promise((r) => setTimeout(r, 5))
    assert.equal(st.activeMap.id, 'old1')
    assert.equal(st.viewingId, 'old1')
    assert.equal(st.loaded, true)
    assert.equal(st.inflight, false)
  } finally {
    globalThis.fetch = original
  }
})

test('refresh follows a genuinely new active diagram even while an older history map is being viewed', async () => {
  const sid = 'test-follow-new'
  const st = cm.getState(sid)
  const original = globalThis.fetch
  const calls = []
  const release = []
  const tick = () => new Promise((r) => setImmediate(r))
  const pack = (activeId, mapId, title) => ({
    ok: true, json: async () => ({
      ok: true, activeId, serverTime: 1,
      history: [
        { id: activeId, title: 'latest', type: 'flow', nodeCount: 0, edgeCount: 0, createdAt: 2 },
        { id: 'old0', title: 'old', type: 'flow', nodeCount: 0, edgeCount: 0, createdAt: 1 },
      ],
      activeMap: { id: mapId, title, type: 'flow', nodes: [], edges: [], counts: { total: 0, verified: 0, file: 0, unlinked: 0, inferred: 0 } },
    }),
  })
  globalThis.fetch = (url) => {
    calls.push(String(url))
    return new Promise((resolve) => { release.push(resolve) })
  }
  try {
    const first = cm.refresh(sid)
    await tick()
    release[0](pack('m1', 'm1', 'first'))
    await first
    await tick()
    assert.equal(st.activeMap.id, 'm1')
    cm.selectMap(sid, 'old0')
    await tick()
    assert.equal(calls.length, 2)
    assert.match(calls[1], /mapId=old0/)
    release[1](pack('m2', 'old0', 'old'))
    await tick(); await tick()
    assert.equal(calls.length, 3)
    assert.doesNotMatch(calls[2], /mapId=/)
    assert.equal(st.viewingId, '')
    release[2](pack('m2', 'm2', 'second'))
    await tick(); await tick()
    assert.equal(st.activeId, 'm2')
    assert.equal(st.activeMap.id, 'm2')
    assert.equal(st.viewingId, '')
  } finally {
    globalThis.fetch = original
  }
})

test('a failed first load leaves the loading state and exposes the error', async () => {
  const sid = 'test-load-failure'
  const st = cm.getState(sid)
  const original = globalThis.fetch
  globalThis.fetch = () => Promise.reject(new Error('network down'))
  try {
    await cm.refresh(sid)
    assert.equal(st.loaded, true)
    assert.equal(st.loading, false)
    assert.equal(st.inflight, false)
    assert.match(st.error, /network down/)
  } finally {
    globalThis.fetch = original
  }
})

test('auto-fit keeps text readable and architecture families get distinct shapes', () => {
  assert.equal(cm.fitZoomFor(420, 1034), 0.75)
  assert.equal(cm.fitZoomFor(0, 1034), 0.75)
  assert.equal(cm.fitZoomFor(1052, 1034), 1)
  assert.ok(cm.fitZoomFor(900, 800) > 0.75)
  assert.equal(cm.nodeShape('dataflow', { kind: 'external' }), 'external')
  assert.equal(cm.nodeShape('dataflow', { kind: 'datastore' }), 'cylinder')
  assert.equal(cm.nodeShape('dataflow', { kind: 'process' }), 'card')
  assert.equal(cm.nodeShape('component', { kind: 'database' }), 'cylinder')
  assert.equal(cm.nodeShape('component', { kind: 'queue' }), 'queue')
  assert.equal(cm.nodeShape('deployment', { kind: 'node' }), 'deploy')
  assert.equal(cm.nodeShape('deployment', { kind: 'external' }), 'external')
  assert.equal(cm.nodeShape('flow', { kind: 'decision' }), 'decision')
  assert.equal(cm.nodeShape('sequence', { kind: 'actor' }), 'card')
})

test('diagram file addresses and locations follow the workspace docs/code-map layout', () => {
  assert.equal(cm.absolutePathOf('C:\\repo\\', 'src\\a.ts'), 'C:/repo/src/a.ts')
  assert.equal(cm.sessionFileAddress('s 1', 'docs/code-map/订 单.dshmap.json'), 'dsh-resource://file/session/s%201/docs/code-map/%E8%AE%A2%20%E5%8D%95.dshmap.json')
  assert.equal(cm.sessionFileAddress('s1', 'C:\\repo\\src\\a.ts'), 'dsh-resource://file/session/s1/C:/repo/src/a.ts')
  const abs = cm.diagramLocation('dsh-resource://file/session/s1/C:/repo/docs/code-map/x.dshmap.json', 'C:/repo/docs/code-map/x.dshmap.json', '', '')
  assert.deepEqual(abs, { sessionId: 's1', cwd: 'C:/repo', file: 'docs/code-map/x.dshmap.json', slug: 'x' })
  const rel = cm.diagramLocation(cm.sessionFileAddress('s2', 'docs/code-map/订 单.dshmap.json'), '', 'D:/proj', '')
  assert.deepEqual(rel, { sessionId: 's2', cwd: 'D:/proj', file: 'docs/code-map/订 单.dshmap.json', slug: '订 单' })
  assert.equal(cm.diagramLocation('dsh-resource://file/session/s1/C:/repo/README.md', '', '', ''), null)
})

test('navigation helpers open the diagram folder, a diagram file, and source lines in host tabs', () => {
  const calls = []
  const right = {
    openTabIn(...args) { calls.push(['tab', ...args]) },
    openResourceIn(...args) { calls.push(['res', ...args]) },
  }
  assert.equal(cm.openDiagramsFolder(right, 's1'), true)
  assert.deepEqual(calls[0], ['tab', 's1', 'files', { params: { path: 'docs/code-map' } }])
  assert.equal(cm.openDiagramFileTab(right, 's1', 'docs/code-map/x.dshmap.json', 'C:/repo'), true)
  assert.equal(calls[1][0], 'res')
  assert.equal(calls[1][1], 's1')
  assert.equal(calls[1][2], 'dsh-resource://file/session/s1/C:/repo/docs/code-map/x.dshmap.json')
  assert.equal(cm.openSourceInViewer(right, null, 's1', 'C:/repo', { source: { path: 'src/order service.ts', startLine: 12, endLine: 20 } }), true)
  assert.deepEqual(calls[2], ['res', 's1', 'dsh-resource://file/session/s1/C:/repo/src/order%20service.ts', { params: { line: 12 } }])
  const fallback = []
  const right2 = {
    openTab(...args) { fallback.push(['tab', ...args]) },
    openResource(...args) { fallback.push(['res', ...args]) },
  }
  assert.equal(cm.openDiagramsFolder(right2, 's1'), true)
  assert.equal(cm.openDiagramFileTab(right2, 's1', 'docs/code-map/x.dshmap.json'), true)
  assert.equal(fallback.length, 2)
  assert.equal(fallback[0][1], 'files')
  assert.equal(fallback[1][0], 'res')
  assert.equal(fallback[1][1], 'dsh-resource://file/session/s1/docs/code-map/x.dshmap.json')
})

test('FileMapView smoke: resolves a .dshmap.json tab and renders its loading state', () => {
  const smokeMod = definition.factory(() => makeSmokeReact())
  const FileMapView = smokeMod.__cm.components.FileMapView
  assert.equal(typeof FileMapView, 'function')
  const address = 'dsh-resource://file/session/s1/C:/repo/docs/code-map/x.dshmap.json'
  const tree = renderTree(FileMapView({
    resourceAddress: address,
    content: { kind: 'text', text: '{"type":"flow"}', pages: [], eof: true },
    sessionId: 's1', _right: null,
    useTabInfo: () => ({ tab: null }),
    useResource: () => ({ value: { absolutePath: 'C:/repo/docs/code-map/x.dshmap.json' } }),
    useSession: (selector) => selector({ cwd: 'C:/repo' }),
  }))
  assert.match(treeText(tree), /正在读取设计图/)
})

function makeConfiguredSmokeReact(states) {
  const base = makeSmokeReact()
  let i = 0
  return {
    ...base,
    useState(initial) {
      const value = i < states.length ? states[i++] : (typeof initial === 'function' ? initial() : initial)
      return [value, () => {}]
    },
  }
}

test('FileMapView renders every family loaded, failed-redraw retry, selected inspector, and compact guide', () => {
  const address = 'dsh-resource://file/session/s1/C:/repo/docs/code-map/x.dshmap.json'
  const makeProps = () => ({
    resourceAddress: address,
    content: { kind: 'text', text: '{}', pages: [], eof: true },
    sessionId: 's1', _right: null,
    useTabInfo: () => ({ tab: null }),
    useResource: () => ({ value: { absolutePath: 'C:/repo/docs/code-map/x.dshmap.json' } }),
    useSession: (selector) => selector({ cwd: 'C:/repo' }),
  })
  for (const type of DIAGRAM_TYPES) {
    const map = exampleMap(type)
    const data = { loading: false, error: '', map, redraw: { status: 'idle' }, autoRedraw: false }
    const react = makeConfiguredSmokeReact([
      data, 0, {}, null, null, null, false, '', false, 0, false, false, false, { root: 900, wrap: 900 },
    ])
    const sm = definition.factory(() => react)
    const text = treeText(renderTree(sm.__cm.components.FileMapView(makeProps())))
    assert.ok(text.includes(map.title), type + ' file view title')
    assert.ok(text.includes('AI 重画'), type + ' AI button')
    assert.ok(text.includes('自动重画'), type + ' auto switch')
  }
  const map = exampleMap('class')
  const source = map.nodes.find((n) => n.source)
  const failedData = { loading: false, error: '', map, redraw: { status: 'failed', message: 'AI 没有更新图文件' }, autoRedraw: true }
  let sm = definition.factory(() => makeConfiguredSmokeReact([
    failedData, 0, {}, source.id, null, null, false, '', false, 0, false, false, false, { root: 900, wrap: 900 },
  ]))
  let text = treeText(renderTree(sm.__cm.components.FileMapView(makeProps())))
  assert.ok(text.includes('重试'))
  assert.ok(text.includes('查看完整源码'))
  assert.ok(text.includes('它是什么'))
  const compactData = { loading: false, error: '', map, redraw: { status: 'idle' }, autoRedraw: false }
  sm = definition.factory(() => makeConfiguredSmokeReact([
    compactData, 0, {}, null, null, null, false, '', true, 0, false, false, false, { root: 520, wrap: 520 },
  ]))
  text = treeText(renderTree(sm.__cm.components.FileMapView(makeProps())))
  assert.ok(text.includes(map.title))
  assert.ok(text.includes('怎么读这张图'))
})

test('edge labels are larger, never ellipsized, and layout reserves room for full labels', () => {
  const source = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8')
  for (const selector of ['.cm-edge-label {', '.cm-seq-msg-label {']) {
    const start = source.indexOf(selector)
    assert.ok(start >= 0, selector)
    const rule = source.slice(start, source.indexOf('}', start))
    assert.ok(!/text-overflow:ellipsis/.test(rule), selector + ' must not truncate')
    assert.ok(!/overflow:hidden/.test(rule), selector + ' must not clip')
    assert.ok(/white-space:normal/.test(rule), selector + ' should wrap instead of ellipsize')
    const size = Number(/font-size:([\d.]+)px/.exec(rule)?.[1])
    assert.ok(size >= 11, selector + ' should be at least 11px')
  }
  const map = {
    type: 'flow', title: '标签', summary: '',
    nodes: [
      { id: 'a', label: '起点', kind: 'entry' },
      { id: 'b', label: '处理', kind: 'step' },
      { id: 'c', label: '结束', kind: 'end' },
    ],
    edges: [
      { from: 'a', to: 'b', label: '收到订单创建事件并且校验通过' },
      { from: 'b', to: 'c', label: '写入订单表并发布已创建事件' },
    ],
  }
  const layout = cm.layoutFor(map)
  assert.ok(layout.width >= 260)
  for (const e of layout.edges) {
    assert.ok(e.labelX - 130 >= 0, 'label left edge stays inside canvas')
    assert.ok(e.labelX + 130 <= layout.width, 'label right edge stays inside canvas')
    assert.ok(e.labelY - 20 >= 0, 'label top stays inside canvas')
  }
})

test('dense graphs spread parallel edges across lanes instead of merging them', () => {
  const layered = cm.layoutFor({
    type: 'flow', title: '平行连线', summary: '',
    nodes: ['s1', 's2', 'm1', 'm2', 'e1', 'e2'].map((id) => ({ id, label: id, kind: 'step' })),
    edges: [
      { from: 's1', to: 'm1' }, { from: 's1', to: 'm2' }, { from: 's2', to: 'm1' }, { from: 's2', to: 'm2' },
      { from: 'm1', to: 'e1' }, { from: 'm1', to: 'e2' }, { from: 'm2', to: 'e1' }, { from: 'm2', to: 'e2' },
    ],
  })
  const elbowYs = layered.edges.filter((e) => e.mode === 'elbow').map((e) => e.labelY)
  assert.ok(elbowYs.length >= 3)
  assert.equal(new Set(elbowYs).size, elbowYs.length, 'parallel horizontal segments are staggered')
  const rows = [...new Set(layered.nodes.map((n) => n.pos.y))].sort((a, b) => a - b)
  assert.ok(rows.length >= 2)
  assert.ok(rows[1] - rows[0] >= 120, 'generous vertical breathing room')

  const detours = cm.layoutFor({
    type: 'flow', title: '回边通道', summary: '',
    nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id, kind: 'step' })),
    edges: [
      { from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' },
      { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'd', to: 'a' }, { from: 'c', to: 'a' }, { from: 'd', to: 'b' },
    ],
  })
  const right = detours.edges.filter((e) => e.mode === 'detour' && e.labelX > detours.width / 2).map((e) => e.labelX).sort((a, b) => a - b)
  const left = detours.edges.filter((e) => e.mode === 'detour' && e.labelX <= detours.width / 2).map((e) => e.labelX).sort((a, b) => a - b)
  assert.ok(right.length >= 2 && left.length >= 2, 'detour lanes spread on both sides')
  for (const lanes of [right, left]) {
    for (let i = 1; i < lanes.length; i++) assert.ok(lanes[i] - lanes[i - 1] >= 28, 'detour lanes stay apart')
  }
})
