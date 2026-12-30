import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  LIMITS, DIAGRAM_TYPES, NODE_KINDS, EDGE_KINDS, RELATIONS, MEMBER_KINDS,
  PALETTE_NAMES, PALETTE_PRESETS,
  normalizeArgs, resolveWithin, hashText, findSymbolRange, buildMap, computeDrift, publicMap, metaOf, countNodes, syncRenamedNodes,
  designSlug, renderDesignMarkdown, mapTypeOf,
} from '../lib/core.js'
import { EXAMPLES } from './fixtures/diagrams.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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
const REAL_IO = {
  readFileSync: (file, enc) => fs.readFileSync(file, enc),
  statSync: (file) => fs.statSync(file),
}

function fakeIo(files) {
  const map = new Map(Object.entries(files).map(([k, v]) => [path.resolve(k), v]))
  return {
    readFileSync: (file) => {
      const v = map.get(path.resolve(file))
      if (v == null) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e }
      return v
    },
    statSync: (file) => {
      const v = map.get(path.resolve(file))
      if (v == null) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e }
      return { size: Buffer.byteLength(v, 'utf8'), isFile: () => true }
    },
  }
}

function realMap(type, extra = {}) {
  return buildMap({ ...EXAMPLES[type], ...extra }, { cwd: ROOT, sessionId: 'demo', id: 'cm_' + type, now: 1700000000000 }, REAL_IO)
}

test('normalizeArgs fills type/kind defaults and accepts ungrounded elements without inferred', () => {
  const args = normalizeArgs({
    title: ' 订单超时取消 ',
    summary: ' 每分钟清理超时订单 ',
    mode: 'design', // legacy mode is ignored, not a mode switch
    kind: 'flow', // legacy top-level kind is accepted as type
    nodes: [
      { id: 'a', label: '定时任务' },
      { id: 'b', label: '缺失时抛错', kind: 'decision', inferred: true, detail: '推测步骤' },
      { id: 'c', label: '与源码无关的设计项', file: 'src/plan.ts', symbol: 'Plan' },
    ],
    edges: [{ from: 'a', to: 'b', label: '每分钟' }],
  })
  assert.equal(args.type, 'flow')
  assert.equal(args.title, '订单超时取消')
  assert.equal(args.summary, '每分钟清理超时订单')
  assert.equal(args.nodes[0].kind, 'step')
  assert.equal(args.nodes[0].source, null)
  assert.equal(args.nodes[1].kind, 'decision')
  assert.equal(args.nodes[1].inferred, true)
  assert.equal(args.nodes[2].file, 'src/plan.ts')
  assert.equal(args.edges[0].kind, 'normal')
  assert.equal(args.edges[0].id, 'm1')
  assert.equal('mode' in args, false)
})

test('normalizeArgs defaults kind and edge semantics per diagram family', () => {
  const cls = normalizeArgs({ type: 'class', title: 't', summary: 's', nodes: [{ id: 'a', label: 'A' }], edges: [] })
  assert.equal(cls.nodes[0].kind, 'class')
  const seq = normalizeArgs({
    type: 'sequence', title: 't', summary: 's',
    nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    edges: [
      { from: 'a', to: 'b', label: 'call' },
      { from: 'b', to: 'a', label: 'ret', kind: 'reply' },
      { from: 'a', to: 'a', label: 'self' },
    ],
  })
  assert.equal(seq.nodes[0].kind, 'participant')
  assert.equal(seq.edges[0].kind, 'sync')
  assert.deepEqual(seq.edges.map((e) => e.id), ['m1', 'm2', 'm3'])
  const er = normalizeArgs({ type: 'er', title: 't', summary: 's', nodes: [{ id: 'a', label: 'A', members: [{ name: 'id', type: 'int', pk: true }] }], edges: [] })
  assert.equal(er.nodes[0].kind, 'entity')
  assert.equal(er.nodes[0].members[0].kind, 'column')
  assert.equal(er.nodes[0].members[0].pk, true)
})

test('normalizeArgs reports structural problems together with fixable messages', () => {
  assert.throws(() => normalizeArgs({
    type: 'bogus',
    title: '',
    summary: '',
    nodes: [
      { id: 'a', label: '没有 kind 的问题', kind: 'weird' },
      { id: 'a', label: '重复 id' },
      { id: 'b', label: '坏行号', source: { path: 'x.js', startLine: 9, endLine: 3 } },
      { id: 'c', label: '推断还带 source', inferred: true, source: { path: 'x.js' } },
      { id: 'd', label: '坏成员', members: [{ name: 'x', kind: 'bogus' }] },
      { id: 'e', label: '坏分组引用', group: 'missing' },
    ],
    edges: [
      { from: 'a', to: 'ghost' },
      { from: 'a', to: 'b', relation: 'owns' },
    ],
    groups: [{ id: 'g', label: 'G', parent: 'nope' }],
    fragments: [{ kind: 'alt' }],
  }), (err) => {
    const text = String(err.message)
    assert.match(text, /title 不能为空/)
    assert.match(text, /summary 不能为空/)
    assert.match(text, /type 只能是/)
    assert.match(text, /kind 只能是/)
    assert.match(text, /节点 id 重复：a/)
    assert.match(text, /endLine 不能小于 startLine/)
    assert.match(text, /不要再给 source/)
    assert.match(text, /kind 只能是/)
    assert.match(text, /group 指向不存在的分组：missing/)
    assert.match(text, /指向不存在的节点：ghost/)
    assert.match(text, /relation 只能是/)
    assert.match(text, /parent 指向不存在的分组/)
    assert.ok(Array.isArray(err.problems) && err.problems.length >= 10)
    return true
  })
})

test('flow diagrams keep low-clutter degree limits, structural diagrams allow richer relations', () => {
  const mk = (type, edges, n = 5) => normalizeArgs({
    type, title: 't', summary: 's',
    nodes: Array.from({ length: n }, (_, i) => ({ id: 'n' + i, label: 'N' + i })),
    edges,
  })
  const fanOut = (from, targets) => targets.map((to) => ({ from, to }))
  assert.throws(() => mk('flow', fanOut('n0', ['n1', 'n2', 'n3'])), /流程图最多 2 条/)
  assert.doesNotThrow(() => mk('class', fanOut('n0', ['n1', 'n2', 'n3'])))
  assert.throws(() => mk('class', fanOut('n0', ['n1', 'n2', 'n3', 'n4', 'n0', 'n1', 'n2'])), /最多 6 条/)
  assert.throws(() => normalizeArgs({
    title: 't', summary: 's', nodes: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id })),
    edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'a', to: 'd' }, { from: 'a', to: 'e' }, { from: 'b', to: 'c' }, { from: 'b', to: 'd' }, { from: 'c', to: 'd' }, { from: 'd', to: 'e' }],
  }), /连线太多/)
  // A sequence participant may send/receive many messages, including self calls.
  const seqEdges = Array.from({ length: 14 }, (_, i) => ({ from: 'n0', to: i % 3 === 0 ? 'n0' : 'n1', label: 'm' + i, kind: i % 4 === 0 ? 'reply' : 'sync' }))
  assert.doesNotThrow(() => mk('sequence', seqEdges, 2))
})

test('sequence fragments validate ids, order, nesting and crossing', () => {
  const base = {
    type: 'sequence', title: 't', summary: 's',
    nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    edges: [
      { id: 'm1', from: 'a', to: 'b', label: 'one' },
      { id: 'm2', from: 'b', to: 'a', label: 'two', kind: 'reply' },
      { id: 'm3', from: 'a', to: 'b', label: 'three' },
      { id: 'm4', from: 'b', to: 'a', label: 'four', kind: 'reply' },
    ],
  }
  const ok = normalizeArgs({ ...base, fragments: [
    { kind: 'alt', label: 'outer', fromMessage: 'm1', toMessage: 'm4' },
    { kind: 'loop', label: 'inner', fromMessage: 'm2', toMessage: 'm3' },
  ] })
  assert.equal(ok.fragments.length, 2)
  assert.throws(() => normalizeArgs({ ...base, fragments: [{ kind: 'alt', fromMessage: 'ghost', toMessage: 'm2' }] }), /指向不存在的消息 id/)
  assert.throws(() => normalizeArgs({ ...base, fragments: [
    { kind: 'alt', fromMessage: 'm1', toMessage: 'm3' },
    { kind: 'opt', fromMessage: 'm2', toMessage: 'm4' },
  ] }), /fragments 不能交叉/)
  assert.throws(() => normalizeArgs({ ...base, type: 'flow', fragments: [{ kind: 'alt' }] }), /fragments 只用于 sequence/)
  // Fragment ranges follow visual order (`order`), even when edges arrive out of order.
  const reordered = normalizeArgs({
    ...base,
    edges: [{ ...base.edges[1], order: 2 }, { ...base.edges[0], order: 1 }],
    fragments: [{ kind: 'loop', label: 'both', fromMessage: 'm1', toMessage: 'm2' }],
  })
  assert.equal(reordered.fragments[0].fromIndex, 0)
  assert.equal(reordered.fragments[0].toIndex, 1)
})

test('members accept full method signatures and normalize visibility words', () => {
  const args = normalizeArgs({
    type: 'class', title: 't', summary: 's',
    nodes: [{
      id: 'a', label: 'A', members: [
        { kind: 'method', name: 'cancel(id: string): Promise<Order>', visibility: 'public' },
        { kind: 'field', name: 'repo', type: 'Repo', visibility: 'private' },
        { name: 'count', type: 'number', visibility: 'protected' },
      ],
    }],
    edges: [],
  })
  assert.deepEqual(args.nodes[0].members.map((m) => m.kind), ['method', 'field', 'field'])
  assert.equal(args.nodes[0].members[0].name, 'cancel')
  assert.equal(args.nodes[0].members[0].signature, 'cancel(id: string): Promise<Order>')
  assert.deepEqual(args.nodes[0].members.map((m) => m.visibility), ['+', '-', '#'])
})

test('resolveWithin keeps paths inside root and rejects escapes', () => {
  const root = path.resolve('D:/workspace/demo')
  const ok = resolveWithin(root, 'src\\order.js')
  assert.ok(ok)
  assert.equal(ok.rel, 'src/order.js')
  assert.equal(resolveWithin(root, '../other/file.js'), null)
  assert.equal(resolveWithin(root, '..\\other\\file.js'), null)
  assert.equal(resolveWithin(root, 'D:/workspace/demo/file.js'), null)
  assert.equal(resolveWithin(root, '/etc/passwd'), null)
  assert.equal(resolveWithin(root, './'), null)
  assert.equal(resolveWithin(root, ''), null)
  assert.equal(resolveWithin(root, 'src/../lib/a.js').rel, 'lib/a.js')
})

test('findSymbolRange follows JS braces and Python indentation blocks', () => {
  assert.deepEqual(findSymbolRange(SAMPLE, 'loadOrder'), { startLine: 2, endLine: 8 })
  assert.deepEqual(findSymbolRange(SAMPLE, 'helper'), { startLine: 10, endLine: 12 })
  assert.equal(findSymbolRange(SAMPLE, 'missingSymbol'), null)
  const py = ['class OrderService:', '    def cancel(self, order):', '        if order.expired:', '            self.db.delete(order)', '        return True', '', '    def other(self):', '        pass'].join('\n')
  assert.deepEqual(findSymbolRange(py, 'cancel'), { startLine: 2, endLine: 5 })
})

test('buildMap resolves verified, file-only, unlinked and inferred nodes', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  const map = buildMap({
    type: 'flow', title: '加载订单', summary: '按 id 读订单，没有就抛错',
    nodes: [
      { id: 'a', label: '入口', kind: 'entry', source: { path: 'src/order.js', startLine: 2, endLine: 4 }, detail: '读订单' },
      { id: 'b', label: '抛错', source: { path: 'src/order.js', symbol: 'loadOrder' } },
      { id: 'c', label: '返回', source: { path: 'src/order.js' } },
      { id: 'd', label: '日志', inferred: true },
      { id: 'e', label: '设计项', file: 'src/plan.ts', symbol: 'Plan' },
    ],
    edges: [{ from: 'a', to: 'b', label: '不存在' }, { from: 'a', to: 'c' }],
  }, { sessionId: 's1', cwd, now: 1700000000000, id: 'cm_test' }, io)

  assert.equal(map.version, 2)
  assert.equal(map.type, 'flow')
  assert.equal(map.id, 'cm_test')
  assert.equal(map.cwd, cwd)
  assert.equal(map.nodes.length, 5)
  assert.equal(map.nodes[0].status, 'verified')
  assert.deepEqual([map.nodes[0].source.startLine, map.nodes[0].source.endLine], [2, 4])
  assert.equal(map.nodes[0].source.fileHash, hashText(SAMPLE))
  assert.deepEqual([map.nodes[1].source.startLine, map.nodes[1].source.endLine], [2, 8])
  assert.equal(map.nodes[2].status, 'file')
  assert.equal(map.nodes[2].source.startLine, null)
  assert.equal(map.nodes[3].status, 'unlinked')
  assert.equal(map.nodes[3].inferred, true)
  assert.equal(map.nodes[3].source, null)
  assert.equal(map.nodes[4].status, 'unlinked')
  assert.equal(map.nodes[4].inferred, false)
  assert.equal(map.nodes[4].file, 'src/plan.ts')
  assert.deepEqual(countNodes(map), { total: 5, verified: 2, file: 1, unlinked: 2, inferred: 1 })
  assert.equal('mode' in map, false)
})

test('buildMap aggregates grounding problems instead of producing broken links', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  assert.throws(() => buildMap({
    type: 'flow', title: 't', summary: 's',
    nodes: [
      { id: 'a', label: '文件不在', source: { path: 'src/nope.js' } },
      { id: 'b', label: '越界行号', source: { path: 'src/order.js', startLine: 990 } },
      { id: 'c', label: '符号找不到', source: { path: 'src/order.js', symbol: 'nopeSymbol' } },
      { id: 'd', label: '越出目录', source: { path: '../secret.js' } },
    ],
    edges: [],
  }, { cwd }, io), (err) => {
    const text = String(err.message)
    assert.match(text, /文件不存在：src\/nope\.js/)
    assert.match(text, /超出 src\/order\.js 的总行数 12/)
    assert.match(text, /找不到符号「nopeSymbol」/)
    assert.match(text, /路径越出工作目录/)
    return true
  })
})

test('buildMap rejects empty node list and ignores legacy mode values', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({})
  assert.throws(() => buildMap({ title: 't', summary: 's', nodes: [], edges: [] }, { cwd }, io), /至少要有 1 个节点/)
  const map = buildMap({ title: 't', summary: 's', mode: 'anything', nodes: [{ id: 'a', label: 'A' }], edges: [] }, { cwd }, io)
  assert.equal(map.type, 'flow')
  assert.equal('mode' in map, false)
})

test('computeDrift only flags nodes whose own code changed', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const files = { 'D:/workspace/demo/src/order.js': SAMPLE, 'D:/workspace/demo/src/b.js': 'export const b = 2\n' }
  const io = fakeIo(files)
  const map = buildMap({
    type: 'flow', title: 't', summary: 's',
    nodes: [
      { id: 'a', label: 'A', source: { path: 'src/order.js', startLine: 2, endLine: 4 } },
      { id: 'b', label: 'B', source: { path: 'src/b.js', startLine: 1 } },
      { id: 'i', label: '未关联' },
    ],
    edges: [{ from: 'a', to: 'b' }],
  }, { cwd, id: 'cm_1', now: 1 }, io)
  assert.deepEqual(computeDrift(map, io), { staleNodeIds: [], staleFiles: [], relocated: {} })

  // 文件别处改动不算过期：尾部追加一行不改变 a 自己那段代码
  files['D:/workspace/demo/src/order.js'] = SAMPLE + '\n// edited\n'
  let d = computeDrift(map, fakeIo(files))
  assert.deepEqual(d.staleNodeIds, [])
  assert.deepEqual(d.staleFiles, [])

  // 行区间自己的代码变了才算过期
  files['D:/workspace/demo/src/order.js'] = SAMPLE.replace('const order = db.get(id)', 'const order = db.find(id)')
  d = computeDrift(map, fakeIo(files))
  assert.deepEqual(d.staleNodeIds, ['a'])
  assert.deepEqual(d.staleFiles, ['src/order.js'])

  files['D:/workspace/demo/src/order.js'] = SAMPLE + '\n// edited\n'
  delete files['D:/workspace/demo/src/b.js']
  d = computeDrift(map, fakeIo(files))
  assert.deepEqual(d.staleNodeIds, ['b'])
  assert.deepEqual(d.staleFiles, ['src/b.js'])
})

test('computeDrift follows a moved symbol instead of flagging the element', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const files = { 'D:/workspace/demo/src/order.js': SAMPLE }
  const map = buildMap({
    type: 'class', title: 't', summary: 's',
    nodes: [{ id: 'o', label: 'loadOrder', kind: 'class', source: { path: 'src/order.js', symbol: 'loadOrder' } }],
    edges: [],
  }, { cwd, id: 'cm_2', now: 1 }, fakeIo(files))
  assert.deepEqual(computeDrift(map, fakeIo(files)).staleNodeIds, [])

  // 在符号前面插一行：行号平移，但这段代码没变 → 只报告新行号，不报过期
  files['D:/workspace/demo/src/order.js'] = '// shifted\n' + SAMPLE
  const moved = computeDrift(map, fakeIo(files))
  assert.deepEqual(moved.staleNodeIds, [])
  assert.deepEqual(moved.relocated, { o: { startLine: 3, endLine: 9 } })

  // 符号自己的代码改了 → 过期
  files['D:/workspace/demo/src/order.js'] = SAMPLE.replace('throw new Error("missing")', 'throw new Error("gone")')
  assert.deepEqual(computeDrift(map, fakeIo(files)).staleNodeIds, ['o'])
})

test('publicMap exposes safe fields for v2 and migrates legacy design maps without any mode', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  const map = buildMap({
    type: 'class', title: 'T', summary: 'S',
    nodes: [{ id: 'a', label: 'A', kind: 'class', source: { path: 'src/order.js', symbol: 'loadOrder' }, members: [{ name: 'x', type: 'int' }], spec: ['keep'] }],
    edges: [],
  }, { cwd, sessionId: 's', id: 'cm_p', now: 123 }, io)
  const pub = publicMap(map, { staleNodeIds: ['a'], staleFiles: ['src/order.js'] })
  assert.equal(pub.id, 'cm_p')
  assert.equal(pub.type, 'class')
  assert.equal(pub.nodes[0].stale, true)
  assert.equal(pub.nodes[0].status, 'verified')
  assert.equal(pub.nodes[0].source.path, 'src/order.js')
  assert.equal(pub.nodes[0].source.symbol, 'loadOrder')
  assert.equal(pub.nodes[0].source.lineCount, 12)
  assert.deepEqual(pub.nodes[0].members, [{ kind: 'field', name: 'x', type: 'int', signature: '', visibility: '', pk: false, fk: false, nullable: false, unique: false, static: false, abstract: false, note: '' }])
  assert.equal(pub.cwd, undefined)
  assert.deepEqual(pub.drift, { staleNodeIds: ['a'], staleFiles: ['src/order.js'] })
  assert.deepEqual(pub.counts, { total: 1, verified: 1, file: 0, unlinked: 0, inferred: 0 })
  assert.equal('mode' in pub, false)
  assert.equal(pub.slug, 'T')
  assert.equal(pub.diagramFile, 'docs/code-map/T.dshmap.json')
  assert.deepEqual(metaOf(map), {
    id: 'cm_p', title: 'T', summary: 'S', createdAt: 123, nodeCount: 1, edgeCount: 0, type: 'class',
    slug: 'T', diagramFile: 'docs/code-map/T.dshmap.json',
  })

  const legacy = {
    version: 1, id: 'old', title: '旧设计图', summary: '旧数据', kind: 'flow', mode: 'design', cwd, createdAt: 1,
    nodes: [
      { id: 'a', label: '旧计划', kind: 'step', status: 'design', inferred: false, source: null },
      { id: 'b', label: '旧推断', kind: 'step', status: 'inferred', inferred: true, source: null },
    ],
    edges: [{ from: 'a', to: 'b' }],
  }
  assert.equal(mapTypeOf(legacy), 'flow')
  const oldPub = publicMap(legacy, { staleNodeIds: [], staleFiles: [] })
  assert.equal(oldPub.type, 'flow')
  assert.equal('mode' in oldPub, false)
  assert.equal(oldPub.diagramFile, 'docs/code-map/旧设计图.dshmap.json')
  assert.deepEqual(oldPub.nodes.map((n) => n.status), ['unlinked', 'unlinked'])
  assert.equal(oldPub.nodes[1].inferred, true)
  assert.deepEqual(oldPub.counts, { total: 2, verified: 0, file: 0, unlinked: 2, inferred: 1 })
})

test('every example builds from the workspace and renders its diagram family plus detail notes', () => {
  const diagramLine = {
    flow: 'flowchart TD',
    class: 'classDiagram',
    sequence: 'sequenceDiagram',
    state: 'stateDiagram-v2',
    er: 'erDiagram',
    component: 'flowchart LR',
    deployment: 'flowchart LR',
    usecase: 'flowchart LR',
    dataflow: 'flowchart LR',
  }
  const grounded = new Set(['flow', 'class', 'sequence', 'component', 'deployment', 'dataflow'])
  for (const type of DIAGRAM_TYPES) {
    assert.ok(EXAMPLES[type], 'missing example for ' + type)
    const map = realMap(type)
    assert.equal(map.type, type)
    assert.equal(map.version, 2)
    const pub = publicMap(map, { staleNodeIds: [], staleFiles: [] })
    assert.equal(pub.type, type)
    assert.equal(pub.counts.total, map.nodes.length)
    if (grounded.has(type)) assert.ok(pub.counts.verified > 0, type + ' example should include grounded nodes')
    const md = renderDesignMarkdown(map)
    assert.match(md, /```mermaid/)
    assert.ok(md.includes(diagramLine[type]), type + ' markdown should use ' + diagramLine[type])
    assert.match(md, /## 元素/)
    assert.match(md, /## 关系/)
    assert.ok(md.length > 900)
  }
  const cls = renderDesignMarkdown(realMap('class'))
  assert.match(cls, /classDiagram/)
  assert.match(cls, /«Aggregate Root»|«interface»/)
  assert.match(cls, /\*--/)
  assert.match(cls, /o--/)
  assert.match(cls, /\.\.\|>/)
  assert.match(cls, /成员：/)
  const relMd = renderDesignMarkdown({
    type: 'class', title: '关系', summary: '关系标记', createdAt: 1,
    nodes: [{ id: 'a', label: 'Base', kind: 'class' }, { id: 'b', label: 'Child', kind: 'class' }],
    edges: [{ from: 'b', to: 'a', relation: 'inheritance' }],
  })
  assert.match(relMd, /C2 --\|> C1/)
  const seq = renderDesignMarkdown(realMap('sequence'))
  assert.match(seq, /alt 校验通过/)
  assert.match(seq, /opt 有新版本/)
  assert.match(seq, /-->>/)
  assert.match(seq, /-\)/)
  const state = renderDesignMarkdown(realMap('state'))
  assert.match(state, /\[\*\] -->/)
  assert.match(state, /--> \[\*\]/)
  assert.match(state, /\[hash 不同\]/)
  assert.match(state, /markStale\(\)/)
  const er = renderDesignMarkdown(realMap('er'))
  assert.match(er, /\|\|--o\{/)
  assert.match(er, /PK/)
  assert.match(er, /FK/)
  const comp = renderDesignMarkdown(realMap('component'))
  assert.match(comp, /subgraph /)
  assert.match(comp, /Host 进程/)
  const usecase = renderDesignMarkdown(realMap('usecase'))
  assert.match(usecase, /subgraph /)
  assert.match(usecase, /\.\->/)
  const df = renderDesignMarkdown(realMap('dataflow'))
  assert.match(df, /flowchart LR/)
  assert.match(df, /需求 \/ 追问|图数据 \+ source/)
})

test('legacy renderDesignMarkdown handles old nodes and outputs details', () => {
  const map = {
    kind: 'flow', title: '新流程', summary: '一句话', createdAt: 1700000000000,
    nodes: [
      { id: 'a', label: '开始 "一"', kind: 'entry', status: 'design', source: null, detail: '说明', file: 'src/flow.js', symbol: 'startFlow', signature: 'startFlow(): void', spec: ['第一点', '第二点'] },
      { id: 'b', label: '判断', kind: 'decision', status: 'verified', source: { path: 'src/a.js', symbol: 'decide', startLine: 3, endLine: 9 }, detail: '' },
    ],
    edges: [{ from: 'a', to: 'b', label: '下一步', kind: 'normal' }],
  }
  const md = renderDesignMarkdown(map)
  assert.match(md, /^# 新流程/m)
  assert.match(md, /flowchart TD/)
  assert.match(md, /n1\(\["开始 '一'"\]\)/)
  assert.match(md, /n2\{"判断"\}/)
  assert.match(md, /n1 -->\|下一步\| n2/)
  assert.match(md, /### 1\. 开始 "一"/)
  assert.match(md, /- 类型：`entry` · 未关联源码/)
  assert.match(md, /- 计划文件：`src\/flow\.js`/)
  assert.match(md, /- 符号：`startFlow`/)
  assert.match(md, /- 签名：`startFlow\(\): void`/)
  assert.match(md, /  - 第一点/)
  assert.match(md, /源码：`src\/a\.js:3-9`/)
})

test('self relations are accepted for ER/class/state shapes and exported as self links', () => {
  const args = normalizeArgs({
    type: 'er', title: '分类树', summary: '分类可以有自己的父分类',
    nodes: [{
      id: 'cat', label: 'Category', kind: 'entity',
      members: [{ kind: 'column', name: 'id', type: 'int', pk: true }, { kind: 'column', name: 'parent_id', type: 'int', fk: true, nullable: true }],
    }],
    edges: [{ from: 'cat', to: 'cat', label: '父分类', fromCardinality: '0..1', toCardinality: '0..*' }],
  })
  assert.equal(args.edges.length, 1)
  assert.equal(args.edges[0].from, 'cat')
  const md = renderDesignMarkdown({
    version: 2, type: 'er', title: '分类树', summary: '', createdAt: 1,
    nodes: args.nodes, edges: args.edges, groups: [], fragments: [],
  })
  assert.match(md, /E1_cat \|o--o\{ E1_cat : "父分类"/)
})

test('designSlug produces safe, stable file names', () => {
  assert.equal(designSlug('订单超时取消'), '订单超时取消')
  assert.equal(designSlug('  超时/取消: v2?  '), '超时-取消-v2')
  assert.equal(designSlug('CON'), 'design-CON')
  assert.equal(designSlug(''), 'design-map')
  assert.equal(designSlug('a'.repeat(80)).length, 60)
})

test('schema constants cover the nine families and the unified detail vocabulary', () => {
  assert.equal(DIAGRAM_TYPES.length, 9)
  for (const k of ['class', 'interface', 'participant', 'entity', 'state', 'component', 'node', 'usecase', 'process']) assert.ok(NODE_KINDS.includes(k), k)
  for (const k of ['normal', 'error', 'async', 'sync', 'reply']) assert.ok(EDGE_KINDS.includes(k), k)
  for (const k of ['inheritance', 'implementation', 'composition', 'aggregation', 'dependency', 'include', 'extend']) assert.ok(RELATIONS.includes(k), k)
  for (const k of ['field', 'method', 'column']) assert.ok(MEMBER_KINDS.includes(k), k)
  assert.ok(LIMITS.maxMembers >= 12)
})

test('palette presets all provide nine valid low-saturation colour families', () => {
  assert.ok(PALETTE_NAMES.length >= 12)
  for (const name of PALETTE_NAMES) {
    const p = PALETTE_PRESETS[name]
    assert.ok(p.label, name + ' has a label')
    assert.match(p.accent, /^#[0-9a-f]{6}$/)
    assert.equal(p.kinds.length, 9, name + ' has nine kind colours')
    for (const hex of p.kinds) assert.match(hex, /^#[0-9a-f]{6}$/)
    assert.equal(p.kinds[0], p.accent)
  }
  for (const name of ['sage', 'teal', 'indigo', 'berry', 'sunset', 'macaron', 'washi']) assert.ok(PALETTE_NAMES.includes(name))
  assert.equal(PALETTE_NAMES.includes('slate'), false, 'no grey preset')
  assert.equal(PALETTE_NAMES.includes('morandi'), false, 'no grey-toned preset')
})

const CLASS_SAMPLE = [
  'class OrderService {',
  '  constructor(repo) {',
  '    this.repo = repo',
  '  }',
  '  loadOrder(id) {',
  '    const order = this.repo.get(id)',
  '    return order',
  '  }',
  '}',
].join('\n')

test('syncRenamedNodes follows class, method and property renames without an AI redraw', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const files = { 'D:/workspace/demo/src/order.js': CLASS_SAMPLE }
  const io = fakeIo(files)
  const map = buildMap({
    type: 'class', title: '订单服务', summary: '示例',
    nodes: [{
      id: 'svc', label: 'OrderService', kind: 'class',
      source: { path: 'src/order.js', symbol: 'OrderService' },
      members: [
        { kind: 'field', name: 'repo', type: 'Repo' },
        { kind: 'method', name: 'loadOrder', signature: 'loadOrder(id): Promise<Order>' },
      ],
    }],
    edges: [],
  }, { cwd, id: 'cm_rename', now: 1 }, io)

  // 纯改名：类名、方法名、属性名同时变，结构没变
  files['D:/workspace/demo/src/order.js'] = CLASS_SAMPLE
    .replace('OrderService', 'PurchaseOrderService')
    .replace(/repo/g, 'store')
    .replace('loadOrder', 'fetchOrder')
  const sync = syncRenamedNodes(map, fakeIo(files))
  assert.equal(sync.changed, true)
  assert.ok(sync.renames.some((r) => r.from === 'OrderService' && r.to === 'PurchaseOrderService'))
  assert.equal(map.nodes[0].label, 'PurchaseOrderService')
  assert.equal(map.nodes[0].symbol, 'PurchaseOrderService')
  assert.equal(map.nodes[0].source.symbol, 'PurchaseOrderService')
  assert.deepEqual(map.nodes[0].members.map((m) => m.name), ['store', 'fetchOrder'])
  assert.equal(map.nodes[0].members[1].signature, 'fetchOrder(id): Promise<Order>')
  assert.deepEqual(computeDrift(map, fakeIo(files)).staleNodeIds, [])

  // 只加注释：不是结构变化，同步哈希后不算过期
  files['D:/workspace/demo/src/order.js'] = files['D:/workspace/demo/src/order.js'].replace('  fetchOrder(id) {', '  // 查询订单\n  fetchOrder(id) {')
  assert.equal(syncRenamedNodes(map, fakeIo(files)).changed, true)
  assert.deepEqual(computeDrift(map, fakeIo(files)).staleNodeIds, [])

  // 真的加了语句：结构变了，不自动改写图，留给过期判定/AI 重画
  files['D:/workspace/demo/src/order.js'] = files['D:/workspace/demo/src/order.js'].replace('return order', 'const safe = order || null\n    return safe')
  const before = JSON.stringify(map)
  assert.equal(syncRenamedNodes(map, fakeIo(files)).changed, false)
  assert.equal(JSON.stringify(map), before)
  assert.deepEqual(computeDrift(map, fakeIo(files)).staleNodeIds, ['svc'])
})

test('syncRenamedNodes backfills token snapshots for older diagrams without changing them', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const files = { 'D:/workspace/demo/src/order.js': SAMPLE }
  const io = fakeIo(files)
  const map = buildMap({
    type: 'flow', title: '旧图', summary: '没有快照',
    nodes: [{ id: 'a', label: 'loadOrder', source: { path: 'src/order.js', symbol: 'loadOrder' } }],
    edges: [],
  }, { cwd, id: 'cm_old', now: 1 }, io)
  delete map.nodes[0].source.skeletonHash
  delete map.nodes[0].source.tokenSig
  const before = JSON.stringify(map.nodes[0].label)
  const sync = syncRenamedNodes(map, fakeIo(files))
  assert.equal(sync.changed, true)
  assert.equal(typeof map.nodes[0].source.skeletonHash, 'string')
  assert.equal(typeof map.nodes[0].source.tokenSig, 'string')
  assert.equal(JSON.stringify(map.nodes[0].label), before)
})
