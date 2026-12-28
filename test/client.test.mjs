import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const code = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8')

// Run in this realm so returned objects/arrays have plain prototypes (deepStrictEqual friendly).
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

test('client module registers under the package id and exposes the expected inputs', () => {
  assert.equal(definition.id, 'dsh-code-map')
  assert.deepEqual(mod.inject, ['slots', 'sidebarRight', 'sidebarRightTabs'])
  assert.equal(typeof mod.apply, 'function')
  assert.equal(cm.API_BASE, '/api/dsh-code-map')
  assert.equal(cm.MAP_KIND, 'code-map')
  assert.equal(cm.FILE_KIND, 'code-map-file')
})

test('package.json declares the bundle patch and client half', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-code-map')
  assert.equal(pkg.exports['./client'], './lib/client.js')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
  for (const f of ['lib/index.js', 'lib/core.js', 'lib/client.js', 'cordis.patch.yml', 'icon.svg', 'locale/zh.json', 'locale/en.json', 'docs/DETAIL.md']) {
    assert.ok(fs.existsSync(path.join(root, f)), 'missing file: ' + f)
  }
})

test('layoutFlow lays a linear chain top to bottom with a single centered column', () => {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, label: id }))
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
    assert.equal(e.kind, 'normal')
  }
  assert.ok(layout.width >= 300)
  assert.ok(layout.height > c.y + 76)
})

test('layoutFlow puts branch targets on the same layer side by side', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id }))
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
  assert.equal(err.from, 'a')
  assert.equal(err.back, false)
})

test('layoutFlow wraps layers wider than three nodes into extra rows', () => {
  const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id }))
  const edges = ['b', 'c', 'd', 'e'].map((to) => ({ from: 'a', to }))
  const layout = cm.layoutFlow(nodes, edges)
  const byId = new Map(layout.nodes.map((n) => [n.id, n]))
  assert.equal(byId.get('a').pos.row, 0)
  assert.equal(byId.get('b').pos.row, 1)
  assert.equal(byId.get('c').pos.row, 1)
  assert.equal(byId.get('d').pos.row, 1)
  assert.equal(byId.get('e').pos.row, 2)
  assert.equal(byId.get('b').pos.y, byId.get('d').pos.y)
  assert.ok(byId.get('e').pos.y > byId.get('d').pos.y)
})

test('layoutFlow routes a cycle back around a side gutter with rounded corners', () => {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, label: id }))
  const layout = cm.layoutFlow(nodes, [
    { from: 'a', to: 'b' }, { from: 'b', to: 'c', kind: 'async' }, { from: 'c', to: 'a', label: '重试' },
  ])
  assert.equal(layout.edges.length, 3)
  const retry = layout.edges.find((e) => e.label === '重试')
  assert.equal(retry.back, true)
  assert.equal(retry.mode, 'detour')
  assert.match(retry.d, / Q /)
  assert.ok(retry.labelX >= 0 && retry.labelX <= layout.width)
  assert.ok(retry.labelY >= 0 && retry.labelY <= layout.height)
  const asyncEdge = layout.edges.find((e) => e.kind === 'async')
  assert.equal(asyncEdge.back, false)
  const byId = new Map(layout.nodes.map((n) => [n.id, n]))
  assert.equal(byId.get('a').pos.row, 0)
  assert.equal(byId.get('c').pos.row, 2)
})

test('layoutFlow moves a dragged node without shifting others and re-routes edges', () => {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, label: id }))
  const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: '下一步' }]
  const base = cm.layoutFlow(nodes, edges)
  const b0 = base.nodes.find((n) => n.id === 'b').pos
  const a0 = base.nodes.find((n) => n.id === 'a').pos
  const moved = cm.layoutFlow(nodes, edges, { b: { x: b0.x + 240, y: b0.y + 180 } })
  const b1 = moved.nodes.find((n) => n.id === 'b').pos
  assert.equal(b1.x, b0.x + 240)
  assert.equal(b1.y, b0.y + 180)
  // other nodes stay put: the canvas never shifts under the pointer while dragging
  assert.equal(moved.nodes.find((n) => n.id === 'a').pos.x, a0.x)
  assert.equal(moved.nodes.find((n) => n.id === 'c').pos.y, base.nodes.find((n) => n.id === 'c').pos.y)
  for (const e of moved.edges) {
    assert.match(e.d, /^M /)
    assert.ok(!/NaN/.test(e.d))
    assert.ok(e.labelX >= 0 && e.labelX <= moved.width)
    assert.ok(e.labelY >= 0 && e.labelY <= moved.height)
  }
  assert.ok(moved.edges.some((e) => e.mode !== 'direct'))
  for (const n of moved.nodes) {
    assert.ok(n.pos.x >= 0 && n.pos.x + moved.nodeW <= moved.width)
    assert.ok(n.pos.y >= 0 && n.pos.y + moved.nodeH <= moved.height)
  }
})

test('roundedPath turns axis-aligned waypoints into a smooth path', () => {
  const d = cm.roundedPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 80, y: 50 }], 10)
  assert.equal(d, 'M 0 0 L 0 40 Q 0 50 10 50 L 80 50')
})

test('layoutFlow gives every detour edge its own lane', () => {
  const nodes = ['a', 'k', 's', 'w', 't', 'r'].map((id) => ({ id, label: id }))
  const layout = cm.layoutFlow(nodes, [
    { from: 'a', to: 't' }, { from: 'k', to: 't' }, { from: 's', to: 'r' }, { from: 'w', to: 'r' }, { from: 't', to: 'r' },
  ])
  const detours = layout.edges.filter((e) => e.mode === 'detour')
  assert.ok(detours.length >= 2, 'expected detours, got ' + layout.edges.map((e) => e.mode).join(','))
  // paths differ (separate lanes), and none contains NaN
  assert.equal(new Set(detours.map((e) => e.d)).size, detours.length)
  for (const e of detours) assert.ok(!/NaN/.test(e.d))
})

test('layoutFlow ignores unknown endpoints and self loops', () => {
  const layout = cm.layoutFlow([{ id: 'a', label: 'a' }], [
    { from: 'a', to: 'missing' }, { from: 'a', to: 'a' }, { from: 'x', to: 'a' },
  ])
  assert.equal(layout.edges.length, 0)
  assert.equal(layout.nodes.length, 1)
})

test('tokenizeLine highlights JS keywords, strings, numbers and comments', () => {
  const toks = cm.tokenizeLine('const x = 42 // hi', 'js')
  const kinds = toks.map((t) => t.t)
  assert.ok(kinds.includes('kw'))
  assert.ok(kinds.includes('num'))
  assert.ok(kinds.includes('com'))
  assert.equal(toks.find((t) => t.t === 'kw').s, 'const')
  assert.equal(toks.find((t) => t.t === 'num').s, '42')
  assert.equal(toks.find((t) => t.t === 'com').s, '// hi')
})

test('tokenizeLine keeps // inside a string as string content', () => {
  const toks = cm.tokenizeLine('const u = "http://x" // c', 'js')
  const str = toks.find((t) => t.t === 'str')
  assert.equal(str.s, '"http://x"')
  const com = toks.find((t) => t.t === 'com')
  assert.equal(com.s, '// c')
})

test('tokenizeLine treats # as a comment only for hash-like languages', () => {
  const py = cm.tokenizeLine('x = 1  # note', 'py')
  assert.equal(py.find((t) => t.t === 'com').s, '# note')
  const js = cm.tokenizeLine('# not a comment', 'js')
  assert.equal(js.some((t) => t.t === 'com'), false)
  assert.equal(js.map((t) => t.s).join(''), '# not a comment')
})

test('tokenizeLine highlights tags and returns empty for empty input', () => {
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
  assert.equal(top.clippedTop, false)
  assert.equal(top.clippedBottom, true)
  const bottom = cm.codeWindow(5000, 4900, 4920)
  assert.equal(bottom.from, 3201)
  assert.equal(bottom.to, 5000)
  assert.equal(bottom.clippedTop, true)
  assert.equal(bottom.clippedBottom, false)
  const noTarget = cm.codeWindow(5000, null, null)
  assert.equal(noTarget.from, 1)
  assert.equal(noTarget.to, 1800)
})

test('path and line formatting helpers handle Windows separators', () => {
  assert.equal(cm.basename('src\\order\\cancel.py'), 'cancel.py')
  assert.equal(cm.basename('cancel.py'), 'cancel.py')
  assert.equal(cm.dirnameOf('src\\order\\cancel.py'), 'src/order')
  assert.equal(cm.dirnameOf('cancel.py'), '')
  assert.equal(cm.formatLines(12, 12), 'L12')
  assert.equal(cm.formatLines(12, 20), 'L12–20')
  assert.equal(cm.formatLines(12, null), 'L12')
  assert.equal(cm.formatLines(null, null), '')
})

test('makeT resolves zh/en labels and substitutes parameters', () => {
  assert.equal(cm.makeT('zh-CN')('tab.title'), '代码地图')
  assert.equal(cm.makeT('en-US')('tab.title'), 'Code map')
  assert.equal(cm.makeT('zh')('meta.nodes', { n: 5 }), '5 个节点')
  assert.equal(cm.makeT('en')('meta.inferred', { n: 2 }), '2 inferred')
  assert.equal(cm.makeT('zh')('unknown.key'), 'unknown.key')
})
