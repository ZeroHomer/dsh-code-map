import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {
  LIMITS, normalizeArgs, resolveWithin, hashText, findSymbolRange, buildMap, computeDrift, publicMap, metaOf, countNodes,
  designSlug, renderDesignMarkdown,
} from '../lib/core.js'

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

test('normalizeArgs fills defaults and accepts an inferred node without source', () => {
  const args = normalizeArgs({
    title: ' 订单超时取消 ',
    summary: ' 每分钟清理超时订单 ',
    nodes: [
      { id: 'a', label: '定时任务', source: { path: 'src/job.js', symbol: 'run' } },
      { id: 'b', label: '清理', kind: 'decision', inferred: true, detail: '推测步骤' },
    ],
    edges: [{ from: 'a', to: 'b', label: '每分钟' }],
  })
  assert.equal(args.title, '订单超时取消')
  assert.equal(args.summary, '每分钟清理超时订单')
  assert.equal(args.kind, 'flow')
  assert.equal(args.nodes[0].kind, 'step')
  assert.equal(args.nodes[0].inferred, false)
  assert.equal(args.nodes[1].kind, 'decision')
  assert.equal(args.nodes[1].inferred, true)
  assert.equal(args.nodes[1].source, null)
  assert.equal(args.edges[0].kind, 'normal')
})

test('normalizeArgs reports every structural problem at once', () => {
  assert.throws(() => normalizeArgs({
    title: '',
    summary: '',
    nodes: [
      { id: 'a', label: '没有源码也没有 inferred' },
      { id: 'a', label: '重复 id', inferred: true },
      { id: 'b', label: '坏 kind', kind: 'weird', inferred: true },
      { id: 'c', label: '行号反了', source: { path: 'x.js', startLine: 9, endLine: 3 } },
      { id: 'd', label: '推断还带 source', inferred: true, source: { path: 'x.js' } },
    ],
    edges: [{ from: 'a', to: 'ghost' }, { from: 'a', to: 'a' }],
  }), (err) => {
    const text = String(err.message)
    assert.match(text, /title 不能为空/)
    assert.match(text, /summary 不能为空/)
    assert.match(text, /没有 source/)
    assert.match(text, /节点 id 重复：a/)
    assert.match(text, /kind 只能是/)
    assert.match(text, /endLine 不能小于 startLine/)
    assert.match(text, /不要再给 source/)
    assert.match(text, /指向不存在的节点：ghost/)
    assert.match(text, /不能自己指向自己/)
    assert.ok(Array.isArray(err.problems) && err.problems.length >= 8)
    return true
  })
})

test('normalizeArgs rejects crowded graphs: fan-out, fan-in and too many edges', () => {
  const mk = (ids) => ids.map((id) => ({ id, label: id, inferred: true }))
  // a → b, c, d and b → c, d : node a has 3 outgoing edges (5 edges / 4 nodes is under the edge cap)
  assert.throws(() => normalizeArgs({
    title: 't', summary: 's', nodes: mk(['a', 'b', 'c', 'd']),
    edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'a', to: 'd' }, { from: 'b', to: 'c' }, { from: 'b', to: 'd' }],
  }), (err) => /节点 a（a）有 3 条出边（最多 2 条）/.test(err.message) && err.problems.some((p) => /出边（最多 2 条）/.test(p)))
  // b, c, d all feed a : 3 incoming edges on a
  assert.throws(() => normalizeArgs({
    title: 't', summary: 's', nodes: mk(['a', 'b', 'c', 'd']),
    edges: [{ from: 'b', to: 'a' }, { from: 'c', to: 'a' }, { from: 'd', to: 'a' }],
  }), /节点 a（a）有 3 条入边（最多 2 条）/)
  // 3 nodes allow at most 5 edges; every pair gets both directions (degrees stay at 2)
  assert.throws(() => normalizeArgs({
    title: 't', summary: 's', nodes: mk(['a', 'b', 'c']),
    edges: [
      { from: 'a', to: 'b' }, { from: 'b', to: 'a', label: 'x' }, { from: 'a', to: 'c' },
      { from: 'c', to: 'a', label: 'y' }, { from: 'b', to: 'c' }, { from: 'c', to: 'b', label: 'z' },
    ],
  }), /连线太多（6 条，3 个节点最多 5 条）/)
})

test('normalizeArgs accepts a clean chain with one branch and one back edge', () => {
  const args = normalizeArgs({
    title: '主链', summary: '带一个分支和一条回边',
    nodes: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id, inferred: true })),
    edges: [
      { from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd', label: '成功' },
      { from: 'c', to: 'e', label: '失败', kind: 'error' }, { from: 'd', to: 'b', label: '重试' },
    ],
  })
  assert.equal(args.edges.length, 5) // 5 nodes allow up to 7; in/out degrees stay within 2
})

test('normalizeArgs rejects too many nodes / edges and bad kinds', () => {
  const many = Array.from({ length: LIMITS.maxNodes + 1 }, (_, i) => ({ id: 'n' + i, label: 'x', inferred: true }))
  assert.throws(() => normalizeArgs({ title: 't', summary: 's', nodes: many, edges: [] }), /最多 18 个/)
  assert.throws(() => normalizeArgs({ title: 't', summary: 's', nodes: [{ id: 'a', label: 'x', inferred: true }], edges: [], kind: 'sequence' }), /只支持 "flow"/)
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
  const nested = resolveWithin(root, 'src/../lib/a.js')
  assert.equal(nested.rel, 'lib/a.js')
})

test('findSymbolRange finds JS function blocks', () => {
  const r = findSymbolRange(SAMPLE, 'loadOrder')
  assert.deepEqual(r, { startLine: 2, endLine: 8 })
  const h = findSymbolRange(SAMPLE, 'helper')
  assert.deepEqual(h, { startLine: 10, endLine: 12 })
  assert.equal(findSymbolRange(SAMPLE, 'missingSymbol'), null)
})

test('findSymbolRange follows Python indentation blocks', () => {
  const py = ['class OrderService:', '    def cancel(self, order):', '        if order.expired:', '            self.db.delete(order)', '        return True', '', '    def other(self):', '        pass'].join('\n')
  const r = findSymbolRange(py, 'cancel')
  assert.deepEqual(r, { startLine: 2, endLine: 5 })
})

test('buildMap resolves lines, symbol, file-only and inferred nodes', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  const map = buildMap({
    title: '加载订单',
    summary: '按 id 读订单，没有就抛错',
    nodes: [
      { id: 'a', label: '入口', kind: 'entry', source: { path: 'src/order.js', startLine: 2, endLine: 4 }, detail: '读订单' },
      { id: 'b', label: '抛错', source: { path: 'src/order.js', symbol: 'loadOrder' } },
      { id: 'c', label: '返回', source: { path: 'src/order.js' } },
      { id: 'd', label: '日志', inferred: true },
    ],
    edges: [{ from: 'a', to: 'b', label: '不存在' }, { from: 'a', to: 'c' }],
  }, { sessionId: 's1', cwd, now: 1700000000000, id: 'cm_test' }, io)

  assert.equal(map.id, 'cm_test')
  assert.equal(map.sessionId, 's1')
  assert.equal(map.cwd, cwd)
  assert.equal(map.nodes.length, 4)
  assert.equal(map.nodes[0].status, 'verified')
  assert.deepEqual([map.nodes[0].source.startLine, map.nodes[0].source.endLine], [2, 4])
  assert.equal(map.nodes[0].source.fileHash, hashText(SAMPLE))
  assert.equal(map.nodes[1].status, 'verified')
  assert.deepEqual([map.nodes[1].source.startLine, map.nodes[1].source.endLine], [2, 8])
  assert.equal(map.nodes[2].status, 'file')
  assert.equal(map.nodes[2].source.startLine, null)
  assert.equal(map.nodes[3].status, 'inferred')
  assert.equal(map.nodes[3].source, null)
  assert.deepEqual(countNodes(map), { total: 4, verified: 2, file: 1, inferred: 1, design: 0 })
})

test('buildMap aggregates grounding problems instead of producing broken links', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  assert.throws(() => buildMap({
    title: 't', summary: 's',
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

test('buildMap rejects empty node list and bad edge targets through its message', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({})
  assert.throws(() => buildMap({ title: 't', summary: 's', nodes: [], edges: [] }, { cwd }, io), /至少要有 1 个节点/)
})

test('computeDrift detects changed, missing and untouched files', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const files = { 'D:/workspace/demo/src/order.js': SAMPLE, 'D:/workspace/demo/src/b.js': 'export const b = 2\n' }
  const io = fakeIo(files)
  const map = buildMap({
    title: 't', summary: 's',
    nodes: [
      { id: 'a', label: 'A', source: { path: 'src/order.js', startLine: 2, endLine: 4 } },
      { id: 'b', label: 'B', source: { path: 'src/b.js', startLine: 1 } },
      { id: 'i', label: '推断', inferred: true },
    ],
    edges: [{ from: 'a', to: 'b' }],
  }, { cwd, id: 'cm_1', now: 1 }, io)
  assert.deepEqual(computeDrift(map, io), { staleNodeIds: [], staleFiles: [] })

  files['D:/workspace/demo/src/order.js'] = SAMPLE + '\n// edited\n'
  let d = computeDrift(map, fakeIo(files))
  assert.deepEqual(d.staleNodeIds, ['a'])
  assert.deepEqual(d.staleFiles, ['src/order.js'])

  delete files['D:/workspace/demo/src/b.js']
  d = computeDrift(map, fakeIo(files))
  assert.deepEqual(d.staleNodeIds.sort(), ['a', 'b'])
  assert.deepEqual(d.staleFiles.sort(), ['src/b.js', 'src/order.js'])
})

test('publicMap exposes only client-safe fields with drift flags', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  const map = buildMap({
    title: 'T', summary: 'S',
    nodes: [{ id: 'a', label: 'A', source: { path: 'src/order.js', symbol: 'loadOrder' } }],
    edges: [],
  }, { cwd, sessionId: 's', id: 'cm_p', now: 123 }, io)
  const pub = publicMap(map, { staleNodeIds: ['a'], staleFiles: ['src/order.js'] })
  assert.equal(pub.id, 'cm_p')
  assert.equal(pub.nodes[0].stale, true)
  assert.equal(pub.nodes[0].status, 'verified')
  assert.equal(pub.nodes[0].source.path, 'src/order.js')
  assert.equal(pub.nodes[0].source.symbol, 'loadOrder')
  assert.equal(pub.nodes[0].source.lineCount, 12)
  assert.equal(pub.cwd, undefined)
  assert.deepEqual(pub.drift, { staleNodeIds: ['a'], staleFiles: ['src/order.js'] })
  assert.deepEqual(pub.counts, { total: 1, verified: 1, file: 0, inferred: 0, design: 0 })
  assert.equal(pub.mode, 'code')
  assert.deepEqual(metaOf(map), { id: 'cm_p', title: 'T', summary: 'S', createdAt: 123, nodeCount: 1, edgeCount: 0, mode: 'code' })
})

test('buildMap design mode allows nodes without source and labels them as planned', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  const map = buildMap({
    title: '超时取消 v2', summary: '设计新流程', mode: 'design',
    nodes: [
      { id: 'a', label: '接收订单', detail: '新接口' },
      { id: 'b', label: '复用现有取消逻辑', source: { path: 'src/order.js', symbol: 'loadOrder' } },
      { id: 'c', label: '写审计日志', kind: 'async' },
    ],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  }, { cwd, id: 'cm_design', now: 1700000000000 }, io)
  assert.equal(map.mode, 'design')
  assert.equal(map.nodes[0].status, 'design')
  assert.equal(map.nodes[0].inferred, false)
  assert.equal(map.nodes[0].source, null)
  assert.equal(map.nodes[1].status, 'verified')
  assert.equal(map.nodes[2].status, 'design')
  assert.deepEqual(countNodes(map), { total: 3, verified: 1, file: 0, inferred: 0, design: 2 })
  assert.deepEqual(computeDrift(map, io), { staleNodeIds: [], staleFiles: [] })
  const pub = publicMap(map, { staleNodeIds: [], staleFiles: [] })
  assert.equal(pub.mode, 'design')
  assert.equal(pub.nodes[0].status, 'design')
  assert.equal(metaOf(map).mode, 'design')
})

test('buildMap rejects unknown mode and keeps code mode strict about missing sources', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({})
  assert.throws(() => buildMap({ title: 't', summary: 's', mode: 'sketch', nodes: [{ id: 'a', label: 'a', inferred: true }], edges: [] }, { cwd }, io), /mode 只能是/)
  assert.throws(() => buildMap({ title: 't', summary: 's', nodes: [{ id: 'a', label: 'a' }], edges: [] }, { cwd }, io), /没有 source/)
})

test('designSlug produces safe, stable file names', () => {
  assert.equal(designSlug('订单超时取消'), '订单超时取消')
  assert.equal(designSlug('  超时/取消: v2?  '), '超时-取消-v2')
  assert.equal(designSlug('CON'), 'design-CON')
  assert.equal(designSlug(''), 'design-map')
  assert.equal(designSlug('a'.repeat(80)).length, 60)
})

test('renderDesignMarkdown writes a Mermaid flowchart and a status list', () => {
  const map = {
    mode: 'design', title: '新流程', summary: '一句话', createdAt: 1700000000000,
    nodes: [
      { id: 'a', label: '开始 "一"', kind: 'entry', status: 'design', source: null, detail: '说明', file: 'src/flow.js', symbol: 'startFlow', signature: 'startFlow(): void', spec: ['第一点', '第二点'] },
      { id: 'b', label: '判断', kind: 'decision', status: 'verified', source: { path: 'src/a.js', symbol: 'decide', startLine: 3, endLine: 9 }, detail: '' },
    ],
    edges: [{ from: 'a', to: 'b', label: '下一步', kind: 'normal' }],
  }
  const md = renderDesignMarkdown(map)
  assert.match(md, /^# 新流程/m)
  assert.match(md, /flowchart TD/)
  assert.match(md, /n1\["开始 '一'"\]/)
  assert.match(md, /n2\{"判断"\}/)
  assert.match(md, /n1 -->\|下一步\| n2/)
  assert.match(md, /1\. \*\*开始 "一"\*\*（待实现；计划文件 `src\/flow\.js`；`startFlow`；签名 `startFlow\(\): void`）：说明/)
  assert.match(md, /   - 第一点/)
  assert.match(md, /   - 第二点/)
  assert.match(md, /2\. \*\*判断\*\*（已核验；`src\/a\.js:3-9`；`decide`）/)
})

test('design nodes keep planned symbol, file, signature and spec details', () => {
  const cwd = path.resolve('D:/workspace/demo')
  const io = fakeIo({ 'D:/workspace/demo/src/order.js': SAMPLE })
  const map = buildMap({
    mode: 'design', title: 't', summary: 's',
    nodes: [
      { id: 'a', label: 'A', symbol: 'formatReadout', file: 'src\\readout.ts', signature: 'formatReadout(view): string', spec: ['角度 1 位小数', '缩放百分比'], detail: 'd' },
      { id: 'b', label: 'B', source: { path: 'src/order.js' }, symbol: 'loadOrder', signature: 'loadOrder(id): Order', spec: ['只读查询'] },
    ],
    edges: [{ from: 'a', to: 'b' }],
  }, { cwd, id: 'cm_d', now: 1 }, io)
  const a = map.nodes[0]
  const b = map.nodes[1]
  assert.equal(a.status, 'design')
  assert.equal(a.symbol, 'formatReadout')
  assert.equal(a.file, 'src/readout.ts')
  assert.equal(a.signature, 'formatReadout(view): string')
  assert.deepEqual(a.spec, ['角度 1 位小数', '缩放百分比'])
  // top-level symbol on a sourced node becomes its source symbol and resolves the lines
  assert.equal(b.status, 'verified')
  assert.equal(b.source.symbol, 'loadOrder')
  assert.deepEqual([b.source.startLine, b.source.endLine], [2, 8])
  assert.equal(b.signature, 'loadOrder(id): Order')
  assert.deepEqual(b.spec, ['只读查询'])
  const pub = publicMap(map, { staleNodeIds: [], staleFiles: [] })
  assert.equal(pub.nodes[0].file, 'src/readout.ts')
  assert.equal(pub.nodes[0].symbol, 'formatReadout')
  assert.equal(pub.nodes[0].signature, 'formatReadout(view): string')
  assert.deepEqual(pub.nodes[0].spec, ['角度 1 位小数', '缩放百分比'])
  // bad planned paths and oversized spec lists are rejected with clear problems
  assert.throws(() => normalizeArgs({ title: 't', summary: 's', nodes: [{ id: 'a', label: 'A', file: '../outside.ts', inferred: true }], edges: [] }, undefined, 'design'), /file 必须是相对工作目录/)
  assert.throws(() => normalizeArgs({ title: 't', summary: 's', nodes: [{ id: 'a', label: 'A', inferred: true, spec: ['1', '2', '3', '4', '5', '6', '7'] }], edges: [] }), /spec 最多 6 条/)
})
