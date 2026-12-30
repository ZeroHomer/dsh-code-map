/**
 * dsh-code-map — pure core logic (no DSH imports).
 *
 * One document model for software design diagrams: a diagram has a `type`
 * (flow / class / sequence / state / er / component / deployment / usecase /
 * dataflow) and every node may optionally be grounded in real source code.
 * There is no code-vs-design mode: grounded nodes become clickable source
 * references, ungrounded nodes are simply "unlinked" design/explanation items.
 *
 * The functions here validate the model, resolve source references under the
 * session cwd, build a persisted map record, detect drift and export Markdown.
 */
import path from 'node:path'
import crypto from 'node:crypto'

export const DIAGRAM_TYPES = [
  'flow', 'class', 'sequence', 'state', 'er', 'component', 'deployment', 'usecase', 'dataflow',
]
export const DIAGRAM_TYPE_LABELS = {
  flow: '流程图',
  class: '类图',
  sequence: '时序图',
  state: '状态图',
  er: 'ER 图',
  component: '组件/架构图',
  deployment: '部署图',
  usecase: '用例图',
  dataflow: '数据流图',
}

export const NODE_KINDS = [
  // flow
  'entry', 'step', 'decision', 'async', 'end',
  // shared / dataflow / deployment
  'store', 'external', 'process', 'datastore', 'database', 'queue', 'service',
  // class / component
  'class', 'interface', 'enum', 'abstract', 'component', 'module', 'package',
  // sequence / usecase
  'participant', 'actor', 'usecase', 'system',
  // state
  'state', 'initial', 'final', 'choice',
  // er
  'entity', 'view',
  // deployment
  'node', 'server', 'artifact', 'container',
]
export const DEFAULT_NODE_KIND = {
  flow: 'step',
  class: 'class',
  sequence: 'participant',
  state: 'state',
  er: 'entity',
  component: 'component',
  deployment: 'node',
  usecase: 'usecase',
  dataflow: 'process',
}
export const NODE_STATUS = ['verified', 'file', 'unlinked']
export const EDGE_KINDS = ['normal', 'error', 'async', 'sync', 'reply']
export const RELATIONS = [
  'association', 'inheritance', 'implementation', 'composition', 'aggregation', 'dependency',
  'include', 'extend', 'generalization', 'data', 'deploy',
]
export const MEMBER_KINDS = ['field', 'method', 'column', 'property', 'constant']
export const GROUP_KINDS = ['system', 'layer', 'package', 'module', 'environment', 'boundary', 'zone']
export const FRAGMENT_KINDS = ['alt', 'loop', 'opt', 'par', 'break']
export const DOCS_DIR = 'docs/code-map'
export const DIAGRAM_FILE_EXT = '.dshmap.json'

export const LIMITS = {
  maxNodes: 18,
  maxEdges: 40,
  maxLabel: 28,
  maxDetail: 160,
  maxEdgeLabel: 36,
  maxEdgeDetail: 160,
  maxTitle: 60,
  maxSummary: 200,
  maxPath: 260,
  maxSymbol: 120,
  maxSignature: 160,
  maxFileHint: 160,
  maxSpecItems: 6,
  maxSpecItem: 120,
  maxStereotype: 60,
  maxMembers: 16,
  maxMemberName: 80,
  maxMemberType: 80,
  maxMemberNote: 100,
  maxTechnology: 80,
  maxResponsibility: 160,
  maxActions: 120,
  maxParams: 140,
  maxCondition: 120,
  maxCardinality: 12,
  maxEdgeId: 40,
  maxGroups: 8,
  maxGroupLabel: 40,
  maxGroupDesc: 160,
  maxFragments: 8,
  maxFragLabel: 60,
  maxFileBytes: 2 * 1024 * 1024,
  maxHistory: 10,
}

// ───────────────────────── palettes (配色) ─────────────────────────
/**
 * The canvas is always white; a palette only decides the hue family of the
 * accents, so the AI can pick a scheme per diagram without hurting readability.
 * `kinds` maps to nine node-kind colour families (client CSS --cm-k1..--cm-k9).
 */
export const PALETTE_PRESETS = {
  clean: { label: '清爽蓝', accent: '#3d7ea6', kinds: ['#3d7ea6', '#7b6cb4', '#2f8f74', '#4a7bbd', '#b8862a', '#2e8b62', '#5a70b8', '#c0645b', '#5b7f96'] },
  ocean: { label: '海蓝', accent: '#2f6ea8', kinds: ['#2f6ea8', '#4f6fb8', '#2f7f9f', '#3f7cbe', '#b8862a', '#2b7f9a', '#5a76c0', '#5f7f9a', '#4a7390'] },
  forest: { label: '松绿', accent: '#2f7d5a', kinds: ['#2f7d5a', '#5c7fa0', '#1f8a72', '#4a8a5f', '#b8862a', '#2e8b62', '#3f7f8a', '#8a6a4f', '#4f7f6a'] },
  clay: { label: '陶土', accent: '#a0603c', kinds: ['#a0603c', '#8a5b7a', '#4f8a78', '#b0763f', '#b8862a', '#7d8a4f', '#8a6a5a', '#b05a4f', '#8a6f5f'] },
  violet: { label: '紫罗兰', accent: '#6b5bb0', kinds: ['#6b5bb0', '#8a6bb8', '#4a7fa0', '#7a6bc0', '#b8862a', '#5a7f9a', '#7a5bb8', '#a05a7a', '#6a6f9a'] },
  sage: { label: '鼠尾草', accent: '#5f9a7a', kinds: ['#5f9a7a', '#8a74b8', '#3f9a8a', '#7fa85a', '#c08a2a', '#3f9a6a', '#5f8ac0', '#b86a5a', '#6faa7a'] },
  teal: { label: '青瓷', accent: '#2f8a8f', kinds: ['#2f8a8f', '#5a7fa8', '#3f9480', '#57949e', '#b08a3e', '#3f8a6f', '#5a86a0', '#a06a6a', '#5a8285'] },
  indigo: { label: '靛青', accent: '#4f5f9e', kinds: ['#4f5f9e', '#6a5fb0', '#4a7f9a', '#5f6fb5', '#b08a3e', '#4f7f8a', '#6a6ac0', '#8a5f8a', '#5a6a8a'] },
  berry: { label: '莓果', accent: '#8a4f6f', kinds: ['#8a4f6f', '#7b6cb4', '#4f8a78', '#a05a7a', '#b08a3e', '#6f8f6a', '#8a6aa8', '#b05a60', '#8a6f7a'] },
  sunset: { label: '落霞', accent: '#b06a4a', kinds: ['#b06a4a', '#8a5f8a', '#5f8a78', '#c18355', '#b08a3e', '#8a8a4f', '#8a6a8a', '#c05a4f', '#8a6a5a'] },
  macaron: { label: '马卡龙', accent: '#7fa8c9', kinds: ['#7fa8c9', '#a99bc9', '#7fbfae', '#9fb7d9', '#d6b87d', '#86b894', '#9b9ad9', '#d99aa3', '#98b4d4'] },
  washi: { label: '和纸', accent: '#3f6fa0', kinds: ['#3f6fa0', '#8a6fb8', '#5f9a6f', '#3f9aa8', '#d4a23a', '#8a9a4f', '#4f7ac0', '#c06a72', '#8a5fa8'] },
}
export const PALETTE_NAMES = Object.keys(PALETTE_PRESETS)
export const DEFAULT_PALETTE = 'clean'
const PALETTE_HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Lower-cased `#rrggbb`, or '' when the value is not a colour. */
function normalizeHex(value) {
  const s = text(value).toLowerCase()
  if (!PALETTE_HEX.test(s)) return ''
  return s.length === 4 ? '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3] : s
}

/** Resolve a stored palette spec into the CSS custom properties the client applies. */
export function resolvePalette(spec) {
  const preset = spec && PALETTE_PRESETS[spec.preset] ? spec.preset : DEFAULT_PALETTE
  const base = PALETTE_PRESETS[preset]
  const accent = spec ? normalizeHex(spec.accent) : ''
  const kinds = base.kinds.slice()
  if (spec && Array.isArray(spec.kinds)) {
    spec.kinds.forEach((c, i) => {
      const hex = normalizeHex(c)
      if (hex && i < 9) kinds[i] = hex
    })
  }
  if (accent) kinds[0] = accent
  const colors = { '--cm-accent': accent || base.accent, '--cm-focus': accent || base.accent }
  kinds.forEach((c, i) => { colors['--cm-k' + (i + 1)] = c })
  return { preset, accent, colors }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const integer = (v) => (typeof v === 'number' && Number.isInteger(v) ? v : null)
const oneOf = (list, v) => typeof v === 'string' && list.includes(v)

function fail(problems) {
  const err = new Error(problems.join('\n'))
  err.problems = problems
  return err
}

function normalizeVisibility(v) {
  const raw = text(v).toLowerCase()
  if (['+', '-', '#', '~'].includes(raw)) return raw
  if (raw === 'public') return '+'
  if (raw === 'private') return '-'
  if (raw === 'protected') return '#'
  if (raw === 'package' || raw === 'internal') return '~'
  return ''
}

function cleanFileHint(v) {
  return text(v).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/')
}

function validFileHint(fileHint) {
  return !!fileHint && !fileHint.startsWith('/') && !/^[A-Za-z]:/.test(fileHint) && !fileHint.split('/').includes('..')
}

function normalizeMember(raw, tag, type, limits, problems) {
  if (!isObj(raw)) { problems.push(`${tag} 必须是对象（成员/列）`); return null }
  let kind = text(raw.kind)
  const rawName = text(raw.name)
  const signatureText = text(raw.signature)
  if (!kind) kind = type === 'er' ? 'column' : (signatureText || /\([^)]*\)/.test(rawName) ? 'method' : 'field')
  if (!oneOf(MEMBER_KINDS, kind)) {
    problems.push(`${tag}.kind 只能是：${MEMBER_KINDS.join(' / ')}`)
    return null
  }
  let name = rawName
  let signature = signatureText
  // Accept a full method signature in `name` when `signature` was omitted.
  if (kind === 'method' && !signature && /^[^\s(]+\s*\(/.test(name)) {
    signature = name
    name = name.replace(/\s*\(.*$/, '').trim()
  }
  if (!name) { problems.push(`${tag}.name 不能为空`); return null }
  if (name.length > limits.maxMemberName) problems.push(`${tag}.name 不能超过 ${limits.maxMemberName} 个字`)
  const memberType = text(raw.type)
  if (memberType.length > limits.maxMemberType) problems.push(`${tag}.type 不能超过 ${limits.maxMemberType} 个字`)
  if (signature.length > limits.maxSignature) problems.push(`${tag}.signature 不能超过 ${limits.maxSignature} 个字`)
  const note = text(raw.note)
  if (note.length > limits.maxMemberNote) problems.push(`${tag}.note 不能超过 ${limits.maxMemberNote} 个字`)
  return {
    kind,
    name,
    type: memberType,
    signature,
    visibility: normalizeVisibility(raw.visibility),
    pk: raw.pk === true || raw.primaryKey === true,
    fk: raw.fk === true || raw.foreignKey === true,
    nullable: raw.nullable === true,
    unique: raw.unique === true,
    static: raw.static === true,
    abstract: raw.abstract === true,
    note,
  }
}

function normalizeGroup(raw, tag, limits, problems) {
  if (!isObj(raw)) { problems.push(`${tag} 必须是对象`); return null }
  const id = text(raw.id)
  if (!id) { problems.push(`${tag}.id 不能为空`); return null }
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) { problems.push(`${tag}.id 只能包含字母、数字、下划线、短横线，最长 40 个字符`); return null }
  const label = text(raw.label)
  if (!label) problems.push(`分组 ${id} 的 label 不能为空`)
  else if (label.length > limits.maxGroupLabel) problems.push(`分组 ${id} 的 label 不能超过 ${limits.maxGroupLabel} 个字`)
  const kind = raw.kind == null || raw.kind === '' ? 'zone' : String(raw.kind)
  if (!oneOf(GROUP_KINDS, kind)) problems.push(`分组 ${id} 的 kind 只能是：${GROUP_KINDS.join(' / ')}`)
  const parent = text(raw.parent) || null
  const description = text(raw.description)
  if (description.length > limits.maxGroupDesc) problems.push(`分组 ${id} 的 description 不能超过 ${limits.maxGroupDesc} 个字`)
  return { id, label, kind, parent, description }
}

function normalizeArgs(raw, limits = LIMITS) {
  if (!isObj(raw)) throw fail(['参数必须是一个对象'])
  const problems = []

  const title = text(raw.title)
  if (!title) problems.push('title 不能为空')
  else if (title.length > limits.maxTitle) problems.push(`title 不能超过 ${limits.maxTitle} 个字`)

  const summary = text(raw.summary)
  if (!summary) problems.push('summary 不能为空（用一句话说清这张图讲什么）')
  else if (summary.length > limits.maxSummary) problems.push(`summary 不能超过 ${limits.maxSummary} 个字`)

  let type = raw.type == null ? '' : String(raw.type).trim()
  if (!type && raw.kind != null && oneOf(DIAGRAM_TYPES, String(raw.kind))) type = String(raw.kind) // legacy flow maps
  if (!type) type = 'flow'
  if (!oneOf(DIAGRAM_TYPES, type)) problems.push(`type 只能是：${DIAGRAM_TYPES.join(' / ')}`)
  const defaultKind = DEFAULT_NODE_KIND[type] || 'step'

  // ── groups (boundaries / layers / environments) ──
  const groupsIn = Array.isArray(raw.groups) ? raw.groups : []
  if (raw.groups != null && !Array.isArray(raw.groups)) problems.push('groups 必须是数组')
  if (groupsIn.length > limits.maxGroups) problems.push(`groups 最多 ${limits.maxGroups} 个（当前 ${groupsIn.length} 个）`)
  const groups = []
  const groupIds = new Set()
  groupsIn.forEach((g, i) => {
    const group = normalizeGroup(g, `groups[${i}]`, limits, problems)
    if (!group) return
    if (groupIds.has(group.id)) { problems.push(`分组 id 重复：${group.id}`); return }
    groupIds.add(group.id)
    groups.push(group)
  })
  for (const g of groups) {
    if (g.parent && !groupIds.has(g.parent)) problems.push(`分组 ${g.id} 的 parent 指向不存在的分组：${g.parent}`)
    if (g.parent === g.id) problems.push(`分组 ${g.id} 不能把自己作为 parent`)
  }
  for (const g of groups) {
    const seen = new Set([g.id])
    let cur = g.parent
    while (cur) {
      if (seen.has(cur)) { problems.push(`groups 存在循环嵌套：${g.id} → ${cur}`); break }
      seen.add(cur)
      const next = groups.find((x) => x.id === cur)
      cur = next ? next.parent : null
    }
  }

  // ── nodes ──
  const nodesIn = Array.isArray(raw.nodes) ? raw.nodes : []
  if (nodesIn.length === 0) problems.push('nodes 至少要有 1 个节点')
  if (nodesIn.length > limits.maxNodes) problems.push(`nodes 最多 ${limits.maxNodes} 个（当前 ${nodesIn.length} 个），请合并或删减元素`)

  const nodes = []
  const ids = new Set()
  nodesIn.forEach((n, i) => {
    const tag = `nodes[${i}]`
    if (!isObj(n)) { problems.push(`${tag} 必须是对象`); return }
    const id = text(n.id)
    if (!id) problems.push(`${tag}.id 不能为空`)
    else if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) problems.push(`${tag}.id 只能包含字母、数字、下划线、短横线，最长 40 个字符`)
    else if (ids.has(id)) problems.push(`节点 id 重复：${id}`)
    else ids.add(id)

    const label = text(n.label)
    if (!label) problems.push(`节点 ${id || tag} 的 label 不能为空`)
    else if (label.length > limits.maxLabel) problems.push(`节点 ${id || tag} 的 label 不能超过 ${limits.maxLabel} 个字`)

    const detail = text(n.detail)
    if (detail.length > limits.maxDetail) problems.push(`节点 ${id || tag} 的 detail 不能超过 ${limits.maxDetail} 个字`)

    let nodeKind = n.kind == null || n.kind === '' ? defaultKind : String(n.kind)
    if (!oneOf(NODE_KINDS, nodeKind)) problems.push(`节点 ${id || tag} 的 kind 只能是：${NODE_KINDS.join(' / ')}`)

    const stereotype = text(n.stereotype)
    if (stereotype.length > limits.maxStereotype) problems.push(`节点 ${id || tag} 的 stereotype 不能超过 ${limits.maxStereotype} 个字`)

    const group = text(n.group ?? n.parent) || null
    if (group && !groupIds.has(group)) problems.push(`节点 ${id || tag} 的 group 指向不存在的分组：${group}`)

    const topSymbol = text(n.symbol)
    if (topSymbol.length > limits.maxSymbol) problems.push(`节点 ${id || tag} 的 symbol 过长`)
    const fileHint = cleanFileHint(n.file)
    if (fileHint) {
      if (fileHint.length > limits.maxFileHint) problems.push(`节点 ${id || tag} 的 file 过长`)
      if (!validFileHint(fileHint)) problems.push(`节点 ${id || tag} 的 file 必须是相对工作目录的文件路径（不能是绝对路径或包含 ..）`)
    }
    const signature = text(n.signature)
    if (signature.length > limits.maxSignature) problems.push(`节点 ${id || tag} 的 signature 不能超过 ${limits.maxSignature} 个字`)
    const technology = text(n.technology)
    if (technology.length > limits.maxTechnology) problems.push(`节点 ${id || tag} 的 technology 不能超过 ${limits.maxTechnology} 个字`)
    const responsibility = text(n.responsibility)
    if (responsibility.length > limits.maxResponsibility) problems.push(`节点 ${id || tag} 的 responsibility 不能超过 ${limits.maxResponsibility} 个字`)
    const entry = text(n.entry)
    const exit = text(n.exit)
    if (entry.length > limits.maxActions) problems.push(`节点 ${id || tag} 的 entry 不能超过 ${limits.maxActions} 个字`)
    if (exit.length > limits.maxActions) problems.push(`节点 ${id || tag} 的 exit 不能超过 ${limits.maxActions} 个字`)

    const spec = []
    if (n.spec != null) {
      if (!Array.isArray(n.spec)) problems.push(`节点 ${id || tag} 的 spec 必须是字符串数组（实现要点）`)
      else {
        if (n.spec.length > limits.maxSpecItems) problems.push(`节点 ${id || tag} 的 spec 最多 ${limits.maxSpecItems} 条`)
        for (const item of n.spec) {
          const point = text(item)
          if (!point) continue
          if (point.length > limits.maxSpecItem) problems.push(`节点 ${id || tag} 的 spec 单条不能超过 ${limits.maxSpecItem} 个字`)
          spec.push(point)
        }
      }
    }

    const members = []
    if (n.members != null) {
      if (!Array.isArray(n.members)) problems.push(`节点 ${id || tag} 的 members 必须是数组`)
      else {
        if (n.members.length > limits.maxMembers) problems.push(`节点 ${id || tag} 的 members 最多 ${limits.maxMembers} 条`)
        n.members.forEach((m, mi) => {
          const normalized = normalizeMember(m, `${tag}.members[${mi}]`, type, limits, problems)
          if (normalized) members.push(normalized)
        })
      }
    }

    const inferred = n.inferred === true
    let source = null
    if (n.source != null) {
      if (!isObj(n.source)) {
        problems.push(`节点 ${id || tag} 的 source 必须是对象（或省略 source 表示未关联源码）`)
      } else {
        const p = text(n.source.path)
        if (!p) problems.push(`节点 ${id || tag} 的 source.path 不能为空`)
        else if (p.length > limits.maxPath) problems.push(`节点 ${id || tag} 的 source.path 过长`)
        const srcSymbol = text(n.source.symbol)
        if (srcSymbol.length > limits.maxSymbol) problems.push(`节点 ${id || tag} 的 source.symbol 过长`)
        let startLine = n.source.startLine == null ? null : integer(n.source.startLine)
        let endLine = n.source.endLine == null ? null : integer(n.source.endLine)
        if (n.source.startLine != null && (startLine === null || startLine < 1)) problems.push(`节点 ${id || tag} 的 source.startLine 必须是正整数`)
        if (n.source.endLine != null && (endLine === null || endLine < 1)) problems.push(`节点 ${id || tag} 的 source.endLine 必须是正整数`)
        if (startLine !== null && endLine === null) endLine = startLine
        if (startLine === null && endLine !== null) startLine = endLine
        if (startLine !== null && endLine !== null && endLine < startLine) problems.push(`节点 ${id || tag} 的 source.endLine 不能小于 startLine`)
        if (inferred) problems.push(`节点 ${id || tag} 标了 inferred:true 时不要再给 source（没有源码依据的步骤不挂源码位置）`)
        source = { path: p, symbol: srcSymbol || null, startLine, endLine }
      }
    }
    if (source && !source.symbol && topSymbol) source.symbol = topSymbol

    nodes.push({
      id, label, detail, kind: nodeKind, stereotype, inferred, source, symbol: source ? (source.symbol || '') : topSymbol,
      file: fileHint, signature, members, spec, entry, exit, technology, responsibility, group,
    })
  })

  // ── edges (relations / transitions / messages) ──
  const edgesIn = Array.isArray(raw.edges) ? raw.edges : []
  if (raw.edges != null && !Array.isArray(raw.edges)) problems.push('edges 必须是数组')
  if (edgesIn.length > limits.maxEdges) problems.push(`edges 最多 ${limits.maxEdges} 条（当前 ${edgesIn.length} 条）`)
  const edges = []
  const edgeKeys = new Set()
  const edgeIds = new Set()
  edgesIn.forEach((e, i) => {
    const tag = `edges[${i}]`
    if (!isObj(e)) { problems.push(`${tag} 必须是对象`); return }
    const from = text(e.from)
    const to = text(e.to)
    if (!from || !to) { problems.push(`${tag} 需要 from 和 to`); return }
    if (!ids.has(from)) problems.push(`${tag}.from 指向不存在的节点：${from}`)
    if (!ids.has(to)) problems.push(`${tag}.to 指向不存在的节点：${to}`)

    let id = text(e.id)
    if (!id) id = `m${i + 1}`
    if (id.length > limits.maxEdgeId) problems.push(`${tag}.id 不能超过 ${limits.maxEdgeId} 个字符`)
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) problems.push(`${tag}.id 只能包含字母、数字、下划线、短横线`)
    if (edgeIds.has(id)) {
      let n = 2
      let candidate = id + '_' + n
      while (edgeIds.has(candidate)) { n++; candidate = id + '_' + n }
      if (!text(e.id)) id = candidate
      else problems.push(`边 id 重复：${id}`)
    }
    edgeIds.add(id)

    let edgeKind = e.kind == null || e.kind === '' ? (type === 'sequence' ? 'sync' : 'normal') : String(e.kind)
    if (edgeKind === 'normal' && type === 'sequence') edgeKind = 'sync'
    if (!oneOf(EDGE_KINDS, edgeKind)) problems.push(`${tag}.kind 只能是：${EDGE_KINDS.join(' / ')}`)

    const relation = e.relation == null ? '' : String(e.relation).trim()
    if (relation && !oneOf(RELATIONS, relation)) problems.push(`${tag}.relation 只能是：${RELATIONS.join(' / ')}`)

    const label = text(e.label)
    if (label.length > limits.maxEdgeLabel) problems.push(`${tag}.label 不能超过 ${limits.maxEdgeLabel} 个字`)
    const detail = text(e.detail)
    if (detail.length > limits.maxEdgeDetail) problems.push(`${tag}.detail 不能超过 ${limits.maxEdgeDetail} 个字`)

    const order = e.order == null ? null : integer(e.order)
    if (e.order != null && (order === null || order < 0)) problems.push(`${tag}.order 必须是非负整数`)
    const params = text(e.params)
    const condition = text(e.condition)
    const guard = text(e.guard)
    const action = text(e.action)
    if (params.length > limits.maxParams) problems.push(`${tag}.params 不能超过 ${limits.maxParams} 个字`)
    if (condition.length > limits.maxCondition) problems.push(`${tag}.condition 不能超过 ${limits.maxCondition} 个字`)
    if (guard.length > limits.maxCondition) problems.push(`${tag}.guard 不能超过 ${limits.maxCondition} 个字`)
    if (action.length > limits.maxParams) problems.push(`${tag}.action 不能超过 ${limits.maxParams} 个字`)

    const fromCardinality = text(e.fromCardinality ?? e.fromMult)
    const toCardinality = text(e.toCardinality ?? e.toMult)
    if (fromCardinality.length > limits.maxCardinality) problems.push(`${tag}.fromCardinality 不能超过 ${limits.maxCardinality} 个字`)
    if (toCardinality.length > limits.maxCardinality) problems.push(`${tag}.toCardinality 不能超过 ${limits.maxCardinality} 个字`)

    if (type !== 'sequence') {
      const key = `${from}\u0000${to}\u0000${label}\u0000${edgeKind}`
      if (edgeKeys.has(key)) problems.push(`重复的连线：${from} → ${to}${label ? '（' + label + '）' : ''}`)
      else edgeKeys.add(key)
    }

    edges.push({
      id, from, to, label, kind: edgeKind, relation, detail, order,
      params, condition, guard, action, fromCardinality, toCardinality,
    })
  })

  // ── sequence fragments (alt / loop / opt / par / break) ──
  const fragmentsIn = Array.isArray(raw.fragments) ? raw.fragments : []
  const fragments = []
  if (raw.fragments != null && !Array.isArray(raw.fragments)) problems.push('fragments 必须是数组')
  if (fragmentsIn.length && type !== 'sequence') problems.push('fragments 只用于 sequence（时序图）的控制片段')
  if (type === 'sequence') {
    if (fragmentsIn.length > limits.maxFragments) problems.push(`fragments 最多 ${limits.maxFragments} 个（当前 ${fragmentsIn.length} 个）`)
    // Fragments are about the visual sequence, which is ordered by `order` (falling back to
    // input order), not necessarily by the order the model listed the edges.
    const visualEdges = edges
      .map((e, i) => ({ id: e.id, order: e.order != null ? e.order : i, i }))
      .sort((a, b) => a.order - b.order || a.i - b.i)
    const edgeIndexById = new Map(visualEdges.map((e, pos) => [e.id, pos]))
    fragmentsIn.forEach((f, i) => {
      const tag = `fragments[${i}]`
      if (!isObj(f)) { problems.push(`${tag} 必须是对象`); return }
      const kind = f.kind == null || f.kind === '' ? 'opt' : String(f.kind)
      if (!oneOf(FRAGMENT_KINDS, kind)) problems.push(`${tag}.kind 只能是：${FRAGMENT_KINDS.join(' / ')}`)
      const label = text(f.label ?? f.guard ?? f.condition)
      if (label.length > limits.maxFragLabel) problems.push(`${tag}.label 不能超过 ${limits.maxFragLabel} 个字`)
      let fromMessage = text(f.fromMessage ?? f.from)
      let toMessage = text(f.toMessage ?? f.to)
      if (!fromMessage && visualEdges.length) fromMessage = visualEdges[0].id
      if (!toMessage && visualEdges.length) toMessage = visualEdges[visualEdges.length - 1].id
      if (!edgeIndexById.has(fromMessage)) problems.push(`${tag}.fromMessage 指向不存在的消息 id：${fromMessage || '（空）'}`)
      if (!edgeIndexById.has(toMessage)) problems.push(`${tag}.toMessage 指向不存在的消息 id：${toMessage || '（空）'}`)
      let fromIndex = edgeIndexById.has(fromMessage) ? edgeIndexById.get(fromMessage) : null
      let toIndex = edgeIndexById.has(toMessage) ? edgeIndexById.get(toMessage) : null
      if (fromIndex !== null && toIndex !== null && fromIndex > toIndex) {
        problems.push(`${tag} 的 fromMessage 必须排在 toMessage 之前（当前 ${fromMessage} 在 ${toMessage} 后面）`)
        ;[fromIndex, toIndex] = [toIndex, fromIndex]
      }
      if (fromIndex !== null && toIndex !== null) {
        fragments.push({ kind, label, fromMessage, toMessage, fromIndex, toIndex })
      }
    })
    // Crossing fragments make alt/loop boxes unreadable; disallow crossings, allow nesting.
    for (let i = 0; i < fragments.length; i++) {
      for (let j = i + 1; j < fragments.length; j++) {
        const a = fragments[i]
        const b = fragments[j]
        const aContainsB = a.fromIndex <= b.fromIndex && b.toIndex <= a.toIndex
        const bContainsA = b.fromIndex <= a.fromIndex && a.toIndex <= b.toIndex
        const disjoint = a.toIndex < b.fromIndex || b.toIndex < a.fromIndex
        if (!aContainsB && !bContainsA && !disjoint) {
          problems.push(`fragments 不能交叉：${a.fromMessage}–${a.toMessage} 与 ${b.fromMessage}–${b.toMessage} 要么分开，要么完整嵌套`)
        }
      }
    }
  }

  // ── density guards (per diagram family) ──
  if (nodes.length > 0 && edges.length > 0) {
    if (type === 'flow') {
      const maxEdgesForNodes = nodes.length + 2
      if (edges.length > maxEdgesForNodes) {
        problems.push(`连线太多（${edges.length} 条，${nodes.length} 个节点最多 ${maxEdgesForNodes} 条）：请合并节点，或把次要关系写进节点的 detail，只保留主流程和必要的判断分支`)
      }
      const outCount = new Map()
      const inCount = new Map()
      for (const e of edges) {
        outCount.set(e.from, (outCount.get(e.from) || 0) + 1)
        inCount.set(e.to, (inCount.get(e.to) || 0) + 1)
      }
      for (const n of nodes) {
        if (!n.id) continue
        const out = outCount.get(n.id) || 0
        const inc = inCount.get(n.id) || 0
        if (out > 2) problems.push(`节点 ${n.id}（${n.label || '未命名'}）有 ${out} 条出边（流程图最多 2 条）：请合并分支，或把分支改成串行步骤`)
        if (inc > 2) problems.push(`节点 ${n.id}（${n.label || '未命名'}）有 ${inc} 条入边（流程图最多 2 条）：请把多个上游先合并成一个节点再指向它，或把次要关系写进 detail`)
      }
    } else if (type !== 'sequence') {
      const maxEdgesForNodes = nodes.length * 2 + 2
      if (edges.length > maxEdgesForNodes) {
        problems.push(`关系太多（${edges.length} 条，${nodes.length} 个节点最多 ${maxEdgesForNodes} 条）：请把次要关系写进 detail，或拆成另一张图`)
      }
      const outCount = new Map()
      const inCount = new Map()
      for (const e of edges) {
        outCount.set(e.from, (outCount.get(e.from) || 0) + 1)
        inCount.set(e.to, (inCount.get(e.to) || 0) + 1)
      }
      for (const n of nodes) {
        if (!n.id) continue
        const out = outCount.get(n.id) || 0
        const inc = inCount.get(n.id) || 0
        if (out > 6) problems.push(`节点 ${n.id}（${n.label || '未命名'}）有 ${out} 条出边（最多 6 条）：请拆成另一张图，或把次要关系写进 detail`)
        if (inc > 6) problems.push(`节点 ${n.id}（${n.label || '未命名'}）有 ${inc} 条入边（最多 6 条）：请合并上游，或把次要关系写进 detail`)
      }
    }
  }

  // ── palette (可选配色；画布始终白底，配色只影响色相家族) ──
  let palette = null
  if (raw.palette != null) {
    if (!isObj(raw.palette)) problems.push('palette 必须是对象，如 {preset:"ocean"}；不传就用默认清爽配色')
    else {
      const presetRaw = text(raw.palette.preset)
      if (presetRaw && !PALETTE_PRESETS[presetRaw]) problems.push(`palette.preset 只能是：${PALETTE_NAMES.join(' / ')}`)
      let accent = ''
      if (raw.palette.accent != null && raw.palette.accent !== '') {
        accent = normalizeHex(raw.palette.accent)
        if (!accent) problems.push('palette.accent 必须是 #rgb 或 #rrggbb 颜色值')
      }
      const kinds = []
      if (raw.palette.kinds != null) {
        if (!Array.isArray(raw.palette.kinds)) problems.push('palette.kinds 必须是颜色数组')
        else if (raw.palette.kinds.length > 9) problems.push('palette.kinds 最多 9 个颜色')
        else {
          for (const c of raw.palette.kinds) {
            const hex = normalizeHex(c)
            if (!hex) problems.push(`palette.kinds 里有无效颜色：${String(c)}`)
            else kinds.push(hex)
          }
        }
      }
      palette = { preset: presetRaw && PALETTE_PRESETS[presetRaw] ? presetRaw : DEFAULT_PALETTE, accent, kinds }
    }
  }

  if (problems.length) throw fail(problems)
  return { type, title, summary, nodes, edges, groups, fragments, palette }
}

/**
 * Resolve a user/model supplied relative path strictly inside `root`.
 * Returns the absolute path and a normalized `/` relative path, or null when
 * the path is absolute, escapes `root` with `..`, or is empty/malformed.
 */
export function resolveWithin(root, rel) {
  if (typeof root !== 'string' || !root.trim() || typeof rel !== 'string') return null
  const raw = rel.replace(/\\/g, '/').trim()
  if (!raw || raw.includes('\u0000')) return null
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return null
  const rootAbs = path.resolve(root)
  const abs = path.resolve(rootAbs, raw)
  const relOut = path.relative(rootAbs, abs)
  if (!relOut || relOut === '..' || relOut.startsWith('..' + path.sep) || path.isAbsolute(relOut)) return null
  return { abs, rel: relOut.split(path.sep).join('/') }
}

export function hashText(value) {
  return crypto.createHash('sha1').update(String(value), 'utf8').digest('hex')
}

export function newMapId(now = Date.now()) {
  return `cm_${Number(now).toString(36)}_${crypto.randomBytes(3).toString('hex')}`
}

/** Extend a definition line into its likely block range (brace matching, then indentation). */
function blockEnd(lines, start) {
  const limit = Math.min(lines.length - 1, start + 300)
  const first = lines[start] || ''
  // 1) brace block: count braces on the start line and keep going until balanced
  let depth = 0
  let sawBrace = false
  for (let i = start; i <= limit; i++) {
    const line = lines[i] || ''
    let inSingle = false
    let inDouble = false
    for (let c = 0; c < line.length; c++) {
      const ch = line[c]
      if (ch === "'" && !inDouble) inSingle = !inSingle
      else if (ch === '"' && !inSingle) inDouble = !inDouble
      else if (!inSingle && !inDouble && ch === '{') { depth++; sawBrace = true }
      else if (!inSingle && !inDouble && ch === '}') depth--
    }
    if (sawBrace && depth <= 0) return i
  }
  if (sawBrace) return limit
  // 2) indentation block (Python and similar)
  const indentOf = (line) => { const m = /^[ \t]*/.exec(line); return m ? m[0].length : 0 }
  const baseIndent = indentOf(first)
  if (/(^\s*)(async\s+)?(def|class|function|fn|func|impl|interface|struct|enum)\b/.test(first)) {
    let last = start
    for (let i = start + 1; i <= limit; i++) {
      const line = lines[i] || ''
      if (!line.trim()) continue
      if (indentOf(line) <= baseIndent) break
      last = i
    }
    return last
  }
  return start
}

/**
 * Locate a symbol's definition range in source text.
 * Prefers a line that looks like a definition; falls back to the first occurrence.
 * Returns 1-based inclusive line numbers, or null when the symbol is absent.
 */
export function findSymbolRange(source, symbol) {
  const sourceText = typeof source === 'string' ? source : ''
  const sym = text(symbol)
  if (!sourceText || !sym) return null
  const lines = sourceText.split(/\r?\n/)
  const escaped = sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let occ
  try {
    occ = new RegExp(`(^|[^A-Za-z0-9_$])${escaped}([^A-Za-z0-9_$]|$)`)
  } catch {
    return null
  }
  const defHint = /(^|[^A-Za-z0-9_$])(function|class|def|fn|func|interface|struct|type|const|let|var|export|async|impl|enum|method|public|private|protected|static)\b/
  // Method / arrow-property definitions: `loadOrder(id) {`, `async run(): Promise<void> {`,
  // `handleClick = (e) => {`. Without this a call site earlier in the file wins as "first occurrence".
  const methodHint = /^\s*(?:(?:public|private|protected|static|async|readonly|override|export|get|set)\s+)*[A-Za-z_$][A-Za-z0-9_$]*\s*\([^;]*\)\s*(?::\s*[^{}\n]+)?\{\s*$/
  const arrowHint = /^\s*(?:(?:public|private|protected|static|readonly)\s+)*[A-Za-z_$][A-Za-z0-9_$]*\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/
  let first = -1
  let def = -1
  for (let i = 0; i < lines.length; i++) {
    if (occ.test(lines[i])) {
      if (first < 0) first = i
      if (def < 0 && (defHint.test(lines[i]) || methodHint.test(lines[i]) || arrowHint.test(lines[i]))) def = i
    }
  }
  if (first < 0) return null
  const start = def >= 0 ? def : first
  return { startLine: start + 1, endLine: blockEnd(lines, start) + 1 }
}

// ───────────────── automatic rename sync (改名自动联动) ─────────────────
const ID_START = /[A-Za-z_$]/
const ID_PART = /[A-Za-z0-9_$]/
const CODE_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'switch', 'case', 'return', 'throw', 'try', 'catch', 'finally',
  'new', 'typeof', 'instanceof', 'in', 'of', 'do', 'break', 'continue', 'yield', 'await',
  'function', 'class', 'const', 'let', 'var', 'import', 'export', 'default', 'from', 'as',
  'def', 'lambda', 'pass', 'raise', 'with', 'elif', 'except', 'and', 'or', 'not', 'is',
  'public', 'private', 'protected', 'static', 'async', 'get', 'set', 'readonly', 'override',
  'true', 'false', 'null', 'undefined', 'this', 'self', 'super', 'void', 'string', 'number', 'boolean',
])

function languageOfPath(rel) {
  const m = /\.([A-Za-z0-9]+)$/.exec(rel || '')
  return m ? m[1].toLowerCase() : ''
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Split a code block into identifier tokens plus a "skeleton" where every
 * identifier is replaced by one placeholder. A pure rename keeps the skeleton
 * identical and only changes the token at each position, so comparing the old
 * token list with the new one gives the exact old→new mapping — class names,
 * method names, property names and local variables alike.
 * Comments are stripped (comment-only edits must not look like code changes).
 */
function scanCodeBlock(source, lang) {
  const text = String(source == null ? '' : source)
  const tokens = []
  const skeleton = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++
      skeleton.push(' ')
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++
      i = Math.min(text.length, i + 2)
      skeleton.push(' ')
      continue
    }
    if (lang === 'py' && ch === '#') {
      while (i < text.length && text[i] !== '\n') i++
      skeleton.push(' ')
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      let j = i + 1
      while (j < text.length) {
        if (text[j] === '\\') { j += 2; continue }
        if (text[j] === quote) { j++; break }
        j++
      }
      skeleton.push(text.slice(i, j))
      i = j
      continue
    }
    if (ID_START.test(ch)) {
      let j = i + 1
      while (j < text.length && ID_PART.test(text[j])) j++
      tokens.push(text.slice(i, j))
      skeleton.push('\u0000')
      i = j
      continue
    }
    skeleton.push(ch)
    i++
  }
  return { tokens, skeleton: skeleton.join('') }
}

const shapeOf = (skeleton) => skeleton.replace(/\s+/g, ' ').trim()

function describeBlock(blockText, lang) {
  const scan = scanCodeBlock(blockText, lang)
  return { tokens: scan.tokens, shapeHash: hashText(shapeOf(scan.skeleton)) }
}

/** Replace whole identifier tokens using a one-pass old→new mapping (swaps stay safe). */
function replaceIdentifiersIn(value, mapping) {
  if (typeof value !== 'string' || !value || !mapping || !mapping.size) return value
  const keys = [...mapping.keys()].filter((k) => k && k !== mapping.get(k)).sort((a, b) => b.length - a.length)
  if (!keys.length) return value
  const re = new RegExp(`(^|[^A-Za-z0-9_$])(${keys.map(escapeRegex).join('|')})(?=[^A-Za-z0-9_$]|$)`, 'g')
  return value.replace(re, (_m, pre, tok) => pre + mapping.get(tok))
}

/** All old→new identifier pairs when the token sequences line up; null when they differ structurally. */
function pairIdentifiers(oldTokens, newTokens) {
  if (!Array.isArray(oldTokens) || !Array.isArray(newTokens) || oldTokens.length !== newTokens.length) return null
  const mapping = new Map()
  for (let i = 0; i < oldTokens.length; i++) {
    const from = oldTokens[i]
    const to = newTokens[i]
    if (from === to) continue
    if (mapping.has(from) && mapping.get(from) !== to) return null
    mapping.set(from, to)
  }
  return mapping
}

/** Names that look like definitions in a file — candidates for a renamed symbol. */
function definitionNamesOf(text) {
  const names = new Set()
  const add = (re) => {
    let m
    while ((m = re.exec(text))) if (m[1] && !CODE_KEYWORDS.has(m[1])) names.add(m[1])
  }
  add(/(?:^|[^A-Za-z0-9_$])(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/g)
  add(/(?:^|[^A-Za-z0-9_$])class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)
  add(/(?:^|[^A-Za-z0-9_$])(?:const|let|var|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)
  add(/(?:^|[^A-Za-z0-9_$])(?:def|func|fn|struct|impl)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)
  add(/^\s*(?:(?:public|private|protected|static|async|readonly|override|export|get|set)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^;]*\)\s*(?::\s*[^{}\n]+)?\{\s*$/gm)
  add(/^\s*(?:(?:public|private|protected|static|readonly)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/gm)
  add(/^\s*(?:(?:public|private|protected|static|readonly)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*[A-Za-z_$][A-Za-z0-9_$<>\[\]| ]*\s*(?:;|$)/gm)
  return [...names]
}

function applyIdentifierMappingToValue(value, mapping) {
  if (Array.isArray(value)) {
    let changed = false
    for (let i = 0; i < value.length; i++) {
      const item = value[i]
      if (typeof item === 'string') {
        const next = replaceIdentifiersIn(item, mapping)
        if (next !== item) { value[i] = next; changed = true }
      } else if (item && typeof item === 'object') {
        if (applyIdentifierMappingToValue(item, mapping)) changed = true
      }
    }
    return changed
  }
  if (value && typeof value === 'object') {
    let changed = false
    for (const key of ['label', 'signature', 'detail', 'technology', 'responsibility', 'entry', 'exit', 'params', 'condition', 'guard', 'action', 'description', 'name', 'type', 'note']) {
      if (typeof value[key] === 'string') {
        const next = replaceIdentifiersIn(value[key], mapping)
        if (next !== value[key]) { value[key] = next; changed = true }
      }
    }
    for (const key of ['spec', 'members']) {
      if (value[key]) {
        if (applyIdentifierMappingToValue(value[key], mapping)) changed = true
      }
    }
    return changed
  }
  return false
}

function applyIdentifierMappingToMap(map, mapping, nodeId) {
  let changed = false
  for (const n of map.nodes || []) {
    // Scope the rename to the element whose code changed: another class with a
    // member of the same name must not be rewritten by this node's mapping.
    if (n.id !== nodeId) continue
    if (applyIdentifierMappingToValue(n, mapping)) changed = true
    if (n.symbol && typeof n.symbol === 'string') {
      const next = replaceIdentifiersIn(n.symbol, mapping)
      if (next !== n.symbol) { n.symbol = next; changed = true }
    }
  }
  for (const e of map.edges || []) {
    if (e.from === nodeId || e.to === nodeId) {
      if (applyIdentifierMappingToValue(e, mapping)) changed = true
    }
  }
  // `id` fields are internal identifiers; never rewrite them (only text fields above are touched).
  return changed
}

/**
 * Follow pure identifier renames (class/function/method/property/local names)
 * in the source files a diagram references and update the diagram in place.
 * Only runs when the code's structural skeleton is unchanged; any real edit
 * (added/removed code, changed literals, …) is left for normal drift detection.
 * Nodes written by older versions lack the token snapshot, so their first
 * successful check backfills it without touching the picture.
 *
 * Returns `{ changed, renames }`; mutate `map` in place.
 */
export function syncRenamedNodes(map, io) {
  const result = { changed: false, renames: [] }
  if (!map || !map.cwd || !Array.isArray(map.nodes)) return result
  const cache = new Map()
  const readState = (rel) => {
    if (cache.has(rel)) return cache.get(rel)
    let state = null
    const loc = resolveWithin(map.cwd, rel)
    if (loc) {
      try {
        const st = io.statSync(loc.abs)
        if (st && typeof st.isFile === 'function' && st.isFile()) {
          const source = io.readFileSync(loc.abs, 'utf8')
          state = { text: source, hash: hashText(source), lineCount: source.split(/\r?\n/).length }
        }
      } catch { state = null }
    }
    cache.set(rel, state)
    return state
  }
  for (const n of map.nodes) {
    const s = n && n.source
    if (!s || typeof s.path !== 'string' || !s.path) continue
    const state = readState(s.path)
    if (!state) continue
    const lang = languageOfPath(s.path)
    const lines = state.text.split(/\r?\n/)
    const tokensOld = typeof s.tokenSig === 'string' ? (s.tokenSig ? s.tokenSig.split(' ') : []) : null
    const hasSnapshot = !!(s.skeletonHash && tokensOld)

    let range = null
    if (s.symbol) range = findSymbolRange(state.text, s.symbol)
    else if (s.startLine != null) {
      const end = s.endLine == null ? s.startLine : s.endLine
      if (s.startLine >= 1 && end <= state.lineCount) range = { startLine: s.startLine, endLine: end }
    }

    let blockText = null
    let described = null
    let mapping = null

    if (range) {
      blockText = lines.slice(range.startLine - 1, range.endLine).join('\n')
      described = describeBlock(blockText, lang)
      if (hasSnapshot) {
        // Structural changes keep the old hash/snapshot so drift marks the node stale.
        if (described.shapeHash !== s.skeletonHash) continue
        mapping = pairIdentifiers(tokensOld, described.tokens)
        if (!mapping) continue
      } else {
        // Legacy node: backfill metadata when its code is exactly as recorded.
        // Very old diagrams have no snippet hash at all; the symbol resolving is
        // the only evidence they carry, which matches computeDrift's legacy rule.
        if (s.snippetHash && snippetHashOf(state.text, range.startLine, range.endLine) !== s.snippetHash) continue
        mapping = new Map()
      }
    } else if (s.symbol && hasSnapshot) {
      // The old symbol is gone. Look for a definition whose structure is identical
      // and maps the old name to exactly one new name.
      const matches = []
      for (const name of definitionNamesOf(state.text)) {
        if (name === s.symbol) continue
        const r = findSymbolRange(state.text, name)
        if (!r) continue
        const textBlock = lines.slice(r.startLine - 1, r.endLine).join('\n')
        const desc = describeBlock(textBlock, lang)
        if (desc.shapeHash !== s.skeletonHash) continue
        const candidate = pairIdentifiers(tokensOld, desc.tokens)
        if (!candidate || candidate.get(s.symbol) !== name) continue
        matches.push({ range: r, blockText: textBlock, described: desc, mapping: candidate })
        if (matches.length > 1) break
      }
      if (matches.length !== 1) continue
      range = matches[0].range
      blockText = matches[0].blockText
      described = matches[0].described
      mapping = matches[0].mapping
    } else {
      continue
    }

    let nodeChanged = false
    if (mapping && mapping.size) {
      if (applyIdentifierMappingToMap(map, mapping, n.id)) nodeChanged = true
      for (const [from, to] of mapping) result.renames.push({ nodeId: n.id, from, to })
    }

    const oldSymbol = s.symbol
    const newSymbol = oldSymbol && mapping && mapping.has(oldSymbol) ? mapping.get(oldSymbol) : oldSymbol
    if (oldSymbol !== newSymbol) { s.symbol = newSymbol; nodeChanged = true }

    const next = {
      startLine: range.startLine,
      endLine: range.endLine,
      fileHash: state.hash,
      lineCount: state.lineCount,
      snippetHash: snippetHashOf(state.text, range.startLine, range.endLine),
      skeletonHash: described.shapeHash,
      tokenSig: described.tokens.join(' '),
    }
    for (const [key, value] of Object.entries(next)) {
      if (s[key] !== value) { s[key] = value; nodeChanged = true }
    }
    if (nodeChanged) result.changed = true
  }
  return result
}

/**
 * Validate + resolve a tool call into a complete map record.
 * `io` needs `{ readFileSync(abs, 'utf8'), statSync(abs) }`; tests inject a fake one.
 */
export function buildMap(rawArgs, opts, io) {
  const limits = opts.limits ? { ...LIMITS, ...opts.limits } : LIMITS
  const args = normalizeArgs(rawArgs, limits)
  const cwd = path.resolve(opts.cwd || process.cwd())
  const problems = []
  const fileCache = new Map()

  const loadFile = (inputPath) => {
    const loc = resolveWithin(cwd, inputPath)
    const key = loc ? loc.abs : `\u0000${inputPath}`
    if (fileCache.has(key)) return fileCache.get(key)
    let out
    if (!loc) out = { error: `路径越出工作目录或格式不对：「${inputPath}」（请使用相对工作目录的路径）` }
    else {
      let st = null
      try { st = io.statSync(loc.abs) } catch { st = null }
      if (!st || typeof st.isFile !== 'function' || !st.isFile()) out = { error: `文件不存在：${loc.rel}` }
      else if (st.size > limits.maxFileBytes) out = { error: `文件过大（超过 ${Math.round(limits.maxFileBytes / 1024 / 1024)}MB），无法核对：${loc.rel}` }
      else {
        let source = null
        try { source = io.readFileSync(loc.abs, 'utf8') } catch { source = null }
        if (typeof source !== 'string') out = { error: `文件读取失败：${loc.rel}` }
        else out = { loc, text: source, lineCount: source.split(/\r?\n/).length, hash: hashText(source) }
      }
    }
    fileCache.set(key, out)
    return out
  }

  const nodes = []
  for (const n of args.nodes) {
    const base = {
      id: n.id, label: n.label, kind: n.kind, stereotype: n.stereotype, detail: n.detail,
      symbol: n.symbol || '', file: n.file || '', signature: n.signature || '',
      members: n.members, spec: n.spec, entry: n.entry, exit: n.exit,
      technology: n.technology, responsibility: n.responsibility, group: n.group || null,
    }
    if (!n.source) {
      nodes.push({ ...base, inferred: !!n.inferred, status: 'unlinked', source: null })
      continue
    }
    const file = loadFile(n.source.path)
    if (file.error) {
      problems.push(`节点 ${n.id}（${n.label}）：${file.error}`)
      continue
    }
    let { startLine, endLine, symbol } = n.source
    if (startLine == null) {
      if (!symbol) {
        // path-only reference: link to the file top, no line highlight
        nodes.push({
          ...base, inferred: false, status: 'file', symbol: n.symbol || '',
          source: { path: file.loc.rel, symbol: null, startLine: null, endLine: null, fileHash: file.hash, lineCount: file.lineCount, snippetHash: null },
        })
        continue
      }
      const range = findSymbolRange(file.text, symbol)
      if (!range) {
        problems.push(`节点 ${n.id}（${n.label}）：在 ${file.loc.rel} 里找不到符号「${symbol}」。请先读文件，补上准确的 symbol 或 startLine/endLine；没有源码依据就省略 source`)
        continue
      }
      startLine = range.startLine
      endLine = range.endLine
    }
    if (endLine == null) endLine = startLine
    if (startLine > file.lineCount || endLine > file.lineCount) {
      problems.push(`节点 ${n.id}（${n.label}）：行号 ${startLine}${endLine !== startLine ? '-' + endLine : ''} 超出 ${file.loc.rel} 的总行数 ${file.lineCount}`)
      continue
    }
    const blockText = file.text.split(/\r?\n/).slice(startLine - 1, endLine).join('\n')
    const described = describeBlock(blockText, languageOfPath(file.loc.rel))
    nodes.push({
      ...base, inferred: false, status: 'verified', symbol: symbol || n.symbol || '',
      source: {
        path: file.loc.rel, symbol: symbol || null, startLine, endLine,
        fileHash: file.hash, lineCount: file.lineCount,
        snippetHash: snippetHashOf(file.text, startLine, endLine),
        skeletonHash: described.shapeHash,
        tokenSig: described.tokens.join(' '),
      },
    })
  }

  if (problems.length) throw fail(problems)

  const now = opts.now == null ? Date.now() : opts.now
  return {
    version: 2,
    id: opts.id || newMapId(now),
    sessionId: opts.sessionId || '',
    title: args.title,
    summary: args.summary,
    type: args.type,
    cwd,
    createdAt: now,
    nodes,
    edges: args.edges,
    groups: args.groups,
    fragments: args.fragments,
    palette: args.palette,
  }
}

/** Hash of an exact line range, so drift only fires when a node's own code changed. */
export function snippetHashOf(text, startLine, endLine) {
  const lines = String(text == null ? '' : text).split(/\r?\n/)
  const start = Math.max(1, startLine == null ? 1 : startLine)
  const end = Math.max(start, endLine == null ? start : endLine)
  return hashText(lines.slice(start - 1, end).join('\n'))
}

/**
 * Compare each node's recorded snippet with the code on disk right now.
 * Symbol-anchored nodes are located again first, so unrelated edits elsewhere in
 * the file (or plain line shifts) do not mark every element of that file stale.
 * Missing or unreadable files count as stale.
 * Returns the node ids whose own code changed plus the repaired line ranges.
 */
export function computeDrift(map, io) {
  const cache = new Map()
  const stale = new Set()
  const staleFiles = new Set()
  const relocated = {}
  const stateOf = (rel) => {
    let state = cache.get(rel)
    if (state) return state
    const loc = resolveWithin(map.cwd, rel)
    if (!loc) state = { missing: true }
    else {
      try {
        const st = io.statSync(loc.abs)
        if (!st || !st.isFile()) state = { missing: true }
        else {
          const source = io.readFileSync(loc.abs, 'utf8')
          state = { text: source, hash: hashText(source), lineCount: source.split(/\r?\n/).length }
        }
      } catch { state = { missing: true } }
    }
    cache.set(rel, state)
    return state
  }
  for (const n of map.nodes || []) {
    const s = n.source
    if (!s || !s.path) continue
    const state = stateOf(s.path)
    let changed = !!state.missing
    if (!changed && s.symbol) {
      // The symbol is the node's identity: follow it, then compare its code.
      const range = findSymbolRange(state.text, s.symbol)
      if (!range) changed = true
      else {
        // Always report where the symbol lives now, even when its code also changed,
        // so the card and inspector never point at a range that moved away.
        if (range.startLine !== s.startLine || range.endLine !== s.endLine) {
          relocated[n.id] = { startLine: range.startLine, endLine: range.endLine }
        }
        if (s.snippetHash && snippetHashOf(state.text, range.startLine, range.endLine) !== s.snippetHash) changed = true
      }
    }
    if (!changed && !s.symbol) {
      if (s.snippetHash) {
        const end = s.endLine == null ? s.startLine : s.endLine
        if (s.startLine == null || s.startLine > state.lineCount || end > state.lineCount) changed = true
        else if (snippetHashOf(state.text, s.startLine, end) !== s.snippetHash) changed = true
      } else {
        // Legacy diagram (no snippet hash, no symbol): the whole-file hash cannot
        // tell whether this element's own code changed, so only flag it when the
        // file is gone or the recorded range no longer exists. The next AI redraw
        // writes a snippet hash and precise detection takes over.
        if (s.startLine != null && (s.startLine > state.lineCount || (s.endLine != null && s.endLine > state.lineCount))) changed = true
      }
    }
    if (changed) { stale.add(n.id); staleFiles.add(s.path) }
  }
  return { staleNodeIds: [...stale], staleFiles: [...staleFiles], relocated }
}

export function mapTypeOf(map) {
  if (!map) return 'flow'
  if (oneOf(DIAGRAM_TYPES, map.type)) return map.type
  if (oneOf(DIAGRAM_TYPES, map.kind)) return map.kind
  return 'flow'
}

/** Stable file stem for a diagram: explicit `slug` first, then its title. */
export function diagramSlugOf(map) {
  if (map && typeof map.slug === 'string' && map.slug.trim()) return designSlug(map.slug)
  return designSlug((map && map.title) || '')
}

/** Workspace-relative file path of a diagram's `.dshmap.json` source file. */
export function diagramFileOf(map) {
  if (map && typeof map.diagramFile === 'string' && map.diagramFile.trim()) {
    const clean = map.diagramFile.replace(/\\/g, '/').replace(/^\.\//, '')
    if (clean.startsWith(DOCS_DIR + '/') && clean.endsWith(DIAGRAM_FILE_EXT)) return clean
  }
  return DOCS_DIR + '/' + diagramSlugOf(map) + DIAGRAM_FILE_EXT
}

export function publicMap(map, drift) {
  const staleIds = new Set(drift ? drift.staleNodeIds : [])
  // Line ranges the drift check just re-located: show where the symbol lives now
  // so a pure line shift never looks like the diagram text is out of date.
  const relocated = (drift && drift.relocated) || {}
  const type = mapTypeOf(map)
  const nodes = (map.nodes || []).map((n) => {
    let status = n.status
    if (status === 'design' || status === 'inferred') status = 'unlinked'
    if (status !== 'verified' && status !== 'file') status = 'unlinked'
    const moved = relocated[n.id] || null
    return {
      id: n.id,
      label: n.label,
      kind: n.kind || (n.source ? 'step' : 'step'),
      stereotype: n.stereotype || '',
      detail: n.detail || '',
      inferred: !!n.inferred,
      status,
      stale: staleIds.has(n.id),
      symbol: n.symbol || (n.source && n.source.symbol) || '',
      file: n.file || '',
      signature: n.signature || '',
      members: Array.isArray(n.members) ? n.members : [],
      spec: Array.isArray(n.spec) ? n.spec : [],
      entry: n.entry || '',
      exit: n.exit || '',
      technology: n.technology || '',
      responsibility: n.responsibility || '',
      group: n.group || null,
      source: n.source ? {
        path: n.source.path,
        symbol: n.source.symbol || null,
        startLine: moved ? moved.startLine : (n.source.startLine ?? null),
        endLine: moved ? moved.endLine : (n.source.endLine ?? null),
        lineCount: n.source.lineCount ?? null,
      } : null,
      relocated: !!moved,
    }
  })
  const edges = (map.edges || []).map((e, i) => ({
    id: e.id || (type === 'sequence' ? 'm' + (i + 1) : ''),
    from: e.from,
    to: e.to,
    label: e.label || '',
    kind: e.kind || (type === 'sequence' ? 'sync' : 'normal'),
    relation: e.relation || '',
    detail: e.detail || '',
    order: e.order ?? null,
    params: e.params || '',
    condition: e.condition || '',
    guard: e.guard || '',
    action: e.action || '',
    fromCardinality: e.fromCardinality || '',
    toCardinality: e.toCardinality || '',
  }))
  const fragments = (map.fragments || []).map((f, i) => ({
    kind: f.kind || 'opt',
    label: f.label || '',
    fromMessage: f.fromMessage || (edges[f.fromIndex] ? edges[f.fromIndex].id : ''),
    toMessage: f.toMessage || (edges[f.toIndex] ? edges[f.toIndex].id : ''),
  }))
  return {
    id: map.id,
    sessionId: map.sessionId,
    title: map.title,
    summary: map.summary,
    type,
    slug: diagramSlugOf(map),
    diagramFile: diagramFileOf(map),
    createdAt: map.createdAt,
    nodes,
    edges,
    groups: (map.groups || []).map((g) => ({
      id: g.id, label: g.label, kind: g.kind || 'zone', parent: g.parent || null, description: g.description || '',
    })),
    fragments,
    palette: resolvePalette(map.palette),
    counts: countNodes(map),
    drift: drift ? { staleNodeIds: drift.staleNodeIds, staleFiles: drift.staleFiles } : null,
  }
}

export function countNodes(map) {
  const out = { total: 0, verified: 0, file: 0, unlinked: 0, inferred: 0 }
  for (const n of map.nodes || []) {
    out.total += 1
    if (n.status === 'verified') out.verified += 1
    else if (n.status === 'file') out.file += 1
    else {
      out.unlinked += 1
      if (n.inferred) out.inferred += 1
    }
  }
  return out
}

export function metaOf(map) {
  return {
    id: map.id,
    title: map.title,
    summary: map.summary || '',
    createdAt: map.createdAt,
    nodeCount: (map.nodes || []).length,
    edgeCount: (map.edges || []).length,
    type: mapTypeOf(map),
    slug: diagramSlugOf(map),
    diagramFile: diagramFileOf(map),
  }
}

/** Safe, stable file name for a design document (Chinese titles are kept as-is). */
export function designSlug(title) {
  const raw = text(title) || 'design-map'
  let slug = raw
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/[\u0000-\u001f]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 60)
  if (!slug || slug === '.' || slug === '..') slug = 'design-map'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug)) slug = 'design-' + slug
  return slug
}

// ───────────────────────── Markdown / Mermaid export ─────────────────────────

function mermaidText(value) {
  return String(value == null ? '' : value)
    .replace(/\r?\n/g, ' ')
    .replace(/"/g, "'")
    .replace(/\|/g, '/')
    .replace(/`/g, "'")
    .trim()
}

function statusLabel(n) {
  if (n.status === 'verified') return '已关联源码'
  if (n.status === 'file') return '已关联文件'
  return n.inferred ? '未关联源码（推断）' : '未关联源码'
}

function memberText(m) {
  const vis = m.visibility || ''
  if (m.kind === 'method') {
    const sig = m.signature || (m.name + '()')
    return `${vis}${sig}`
  }
  const typePart = m.type ? ': ' + m.type : ''
  return `${vis}${m.name}${typePart}`
}

function memberBadges(m) {
  const badges = []
  if (m.pk) badges.push('PK')
  if (m.fk) badges.push('FK')
  if (m.unique) badges.push('UNIQUE')
  if (m.nullable) badges.push('NULL')
  if (m.static) badges.push('static')
  if (m.abstract) badges.push('abstract')
  if (m.note) badges.push(m.note)
  return badges
}

function nodeMermaidCard(type, n) {
  const label = mermaidText((n.stereotype ? '«' + n.stereotype + '» ' : '') + n.label)
  if (type === 'flow') {
    if (n.kind === 'decision') return `{"${label}"}`
    if (n.kind === 'entry' || n.kind === 'end') return `(["${label}"])`
    if (n.kind === 'store' || n.kind === 'database') return `[("${label}")]`
    if (n.kind === 'external') return `["${label}"]`
    return `["${label}"]`
  }
  if (type === 'usecase') {
    if (n.kind === 'actor') return `(("${label}"))`
    if (n.kind === 'system') return `["${label}"]`
    return `(["${label}"])`
  }
  if (type === 'er') return `["${label}"]`
  if (n.kind === 'database' || n.kind === 'datastore' || n.kind === 'store') return `[("${label}")]`
  if (n.kind === 'actor') return `(("${label}"))`
  if (n.kind === 'usecase') return `(["${label}"])`
  if (n.kind === 'decision' || n.kind === 'choice') return `{"${label}"}`
  if (n.kind === 'initial' || n.kind === 'final') return `(("${label}"))`
  return `["${label}"]`
}

function flowchartText(type, n) {
  let label = mermaidText(n.label)
  if (n.stereotype) label = '«' + mermaidText(n.stereotype) + '» ' + label
  if (n.technology) label += ' · ' + mermaidText(n.technology)
  return label
}

function edgeLabelText(e) {
  const parts = []
  if (e.label) parts.push(e.label)
  if (e.relation) parts.push('«' + e.relation + '»')
  return mermaidText(parts.join(' '))
}

function relationMermaidClass(e) {
  const from = 'C' + e._fromIndex
  const to = 'C' + e._toIndex
  const rel = e.relation || 'association'
  const arrows = {
    inheritance: '--|>', implementation: '..|>', composition: '*--', aggregation: 'o--',
    dependency: '..>', association: '-->', include: '..>', extend: '..>',
    generalization: '--|>', data: '-->', deploy: '-->',
  }
  let label = e.label || ''
  if (e.fromCardinality || e.toCardinality) {
    label = (e.fromCardinality || '') + ' ' + label + ' ' + (e.toCardinality || '')
  }
  return `  ${from} ${arrows[rel] || '-->'} ${to}${label.trim() ? ' : ' + mermaidText(label) : ''}`
}

function stateLabel(e) {
  const parts = []
  if (e.label) parts.push(e.label)
  if (e.guard) parts.push('[' + e.guard + ']')
  if (e.action) parts.push('/ ' + e.action)
  if (e.condition) parts.push('[' + e.condition + ']')
  return mermaidText(parts.join(' '))
}

function sequenceLabel(e, index) {
  let label = (e.label || '').trim()
  if (e.params) label += '(' + e.params + ')'
  const cond = e.condition || e.guard
  if (cond) label = '[' + cond + '] ' + label
  const num = e.order != null ? e.order : index + 1
  return mermaidText(num + '. ' + label)
}

function erCardToken(card, side) {
  const c = String(card || '').trim().toLowerCase().replace(/\s+/g, '')
  let kind = 'one'
  if (!c || c === '1' || c === '1..1') kind = 'one'
  else if (c === '0..1' || c === '0-1' || c === '?' ) kind = 'zero-one'
  else if (c === '0..*' || c === '0..n' || c === '*' || c === 'n' || c === 'many') kind = 'zero-many'
  else if (c === '1..*' || c === '1..n' || c === '1+') kind = 'one-many'
  else if (c === '2' || c === '2..*') kind = 'one-many'
  if (side === 'left') {
    if (kind === 'zero-one') return '|o'
    if (kind === 'zero-many') return '}o'
    if (kind === 'one-many') return '}|'
    return '||'
  }
  if (kind === 'zero-one') return 'o|'
  if (kind === 'zero-many') return 'o{'
  if (kind === 'one-many') return '|{'
  return '||'
}

function erSafeName(value) {
  return String(value || 'x').replace(/[^A-Za-z0-9_]/g, '_')
}

function erSafeType(value) {
  const s = String(value || 'any').replace(/[^A-Za-z0-9_<>\[\],.]/g, '_')
  return s || 'any'
}

function renderMermaid(map) {
  const type = mapTypeOf(map)
  const nodes = map.nodes || []
  const edges = map.edges || []
  const indexById = new Map(nodes.map((n, i) => [n.id, i]))
  for (const e of edges) {
    e._fromIndex = indexById.has(e.from) ? indexById.get(e.from) + 1 : 0
    e._toIndex = indexById.has(e.to) ? indexById.get(e.to) + 1 : 0
  }
  const lines = []

  if (type === 'sequence') {
    lines.push('sequenceDiagram')
    nodes.forEach((n, i) => {
      const label = mermaidText(n.label)
      lines.push(`  participant P${i + 1} as ${label || 'P' + (i + 1)}`)
    })
    const ordered = edges.map((e, i) => ({ e, i })).sort((a, b) => {
      const oa = a.e.order != null ? a.e.order : a.i
      const ob = b.e.order != null ? b.e.order : b.i
      return oa - ob || a.i - b.i
    })
    const posByEdge = new Map(ordered.map((x, pos) => [x.i, pos]))
    const frags = (map.fragments || []).map((f) => {
      let from = map.edges.findIndex((e) => e.id === f.fromMessage)
      let to = map.edges.findIndex((e) => e.id === f.toMessage)
      if (from < 0) from = 0
      if (to < 0) to = edges.length - 1
      if (from > to) [from, to] = [to, from]
      return { ...f, fromPos: posByEdge.get(from) ?? from, toPos: posByEdge.get(to) ?? to }
    }).sort((a, b) => a.fromPos - b.fromPos || b.toPos - a.toPos)
    const starting = new Map()
    const ending = new Map()
    for (const f of frags) {
      if (!starting.has(f.fromPos)) starting.set(f.fromPos, [])
      if (!ending.has(f.toPos)) ending.set(f.toPos, [])
      starting.get(f.fromPos).push(f)
      ending.get(f.toPos).push(f)
    }
    const arrowOf = (kind) => kind === 'reply' ? '-->>' : (kind === 'async' ? '-)' : '->>')
    ordered.forEach(({ e, i }, pos) => {
      for (const f of (starting.get(pos) || []).slice().sort((a, b) => b.toPos - a.toPos)) {
        lines.push('  ' + f.kind + ' ' + mermaidText(f.label || ''))
      }
      const from = 'P' + (indexById.get(e.from) != null ? indexById.get(e.from) + 1 : 1)
      const to = 'P' + (indexById.get(e.to) != null ? indexById.get(e.to) + 1 : 1)
      lines.push(`  ${from}${arrowOf(e.kind)}${to}: ${sequenceLabel(e, i)}`)
      for (const f of (ending.get(pos) || []).slice().sort((a, b) => b.fromPos - a.fromPos)) {
        lines.push('  end')
      }
    })
    return lines
  }

  if (type === 'class') {
    lines.push('classDiagram')
    nodes.forEach((n, i) => {
      const label = mermaidText((n.stereotype ? '«' + n.stereotype + '» ' : '') + n.label)
      lines.push(`  class C${i + 1}["${label}"] {`)
      for (const m of n.members || []) {
        const member = mermaidText(memberText(m))
        if (member) lines.push(`    ${member}`)
      }
      lines.push('  }')
    })
    for (const e of edges) {
      if (!e._fromIndex || !e._toIndex) continue
      lines.push(relationMermaidClass(e))
    }
    return lines
  }

  if (type === 'er') {
    lines.push('erDiagram')
    const ids = nodes.map((n, i) => 'E' + (i + 1) + '_' + erSafeName(n.id))
    nodes.forEach((n, i) => {
      lines.push(`  %% ${i + 1}. ${mermaidText(n.label)}`)
      lines.push(`  ${ids[i]} {`)
      for (const m of n.members || []) {
        const badges = memberBadges(m)
        const suffix = badges.length ? ' "' + mermaidText(badges.join(', ')) + '"' : ''
        lines.push(`    ${erSafeType(m.type)} ${erSafeName(m.name)}${m.pk ? ' PK' : ''}${m.fk ? ' FK' : ''}${suffix}`)
      }
      lines.push('  }')
    })
    for (const e of edges) {
      if (!e._fromIndex || !e._toIndex) continue
      const label = mermaidText(e.label || (e.relation ? '«' + e.relation + '»' : '关联'))
      const left = erCardToken(e.fromCardinality, 'left')
      const right = erCardToken(e.toCardinality, 'right')
      lines.push(`  ${ids[e._fromIndex - 1]} ${left}--${right} ${ids[e._toIndex - 1]} : "${label}"`)
    }
    return lines
  }

  if (type === 'state') {
    lines.push('stateDiagram-v2')
    const stateNodes = nodes.map((n, i) => ({ ...n, _sid: 's' + (i + 1), _i: i })).filter((n) => n.kind !== 'initial' && n.kind !== 'final')
    for (const n of stateNodes) lines.push(`  state "${mermaidText(n.label)}" as ${n._sid}`)
    for (const e of edges) {
      if (!e._fromIndex || !e._toIndex) continue
      const fromNode = nodes[e._fromIndex - 1]
      const toNode = nodes[e._toIndex - 1]
      const from = fromNode.kind === 'initial' ? '[*]' : 's' + e._fromIndex
      const to = toNode.kind === 'final' ? '[*]' : 's' + e._toIndex
      const label = stateLabel(e)
      lines.push(`  ${from} --> ${to}${label ? ' : ' + label : ''}`)
    }
    return lines
  }

  // flow + component + deployment + usecase + dataflow → flowchart
  const direction = type === 'flow' ? 'TD' : 'LR'
  lines.push(`flowchart ${direction}`)
  const uid = new Map(nodes.map((n, i) => [n.id, 'n' + (i + 1)]))
  const groups = map.groups || []
  const groupById = new Map(groups.map((g) => [g.id, g]))
  const nodeByGroup = new Map()
  for (const n of nodes) {
    const g = n.group || ''
    if (!nodeByGroup.has(g)) nodeByGroup.set(g, [])
    nodeByGroup.get(g).push(n)
  }
  const emitGroup = (g, depth) => {
    const pad = '  '.repeat(depth + 1)
    lines.push(`${pad}subgraph ${erSafeName('g_' + g.id)}["${mermaidText(g.label)}"]`)
    const children = groups.filter((x) => (x.parent || '') === g.id)
    for (const child of children) emitGroup(child, depth + 1)
    for (const n of nodeByGroup.get(g.id) || []) {
      lines.push(`${pad}  ${uid.get(n.id)}${nodeMermaidCard(type, n)}`)
    }
    lines.push(`${pad}end`)
  }
  for (const g of groups.filter((x) => !x.parent)) emitGroup(g, 0)
  for (const n of nodes) {
    if (!n.group || !groupById.has(n.group)) lines.push(`  ${uid.get(n.id)}${nodeMermaidCard(type, n)}`)
  }
  for (const e of edges) {
    const from = uid.get(e.from)
    const to = uid.get(e.to)
    if (!from || !to) continue
    const label = edgeLabelText(e)
    const connector = e.kind === 'error' || e.kind === 'async' || e.relation === 'dependency' || e.relation === 'include' || e.relation === 'extend'
      ? '-.->' : '-->'
    lines.push(`  ${from} ${connector}${label ? '|' + label + '|' : ''} ${to}`)
  }
  return lines
}

/** Human-readable Markdown (Mermaid + detailed element/relation notes) written next to the JSON. */
export function renderDesignMarkdown(map) {
  const type = mapTypeOf(map)
  const typeLabel = DIAGRAM_TYPE_LABELS[type] || type
  const nodes = map.nodes || []
  const edges = map.edges || []
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const lines = []
  lines.push('# ' + (map.title || '设计图'))
  lines.push('')
  if (map.summary) { lines.push('> ' + map.summary); lines.push('') }
  lines.push('- 图种：' + typeLabel + '（`' + type + '`）')
  lines.push('- 元素 ' + nodes.length + ' 个 · 关系 ' + edges.length + ' 条')
  lines.push('- 生成时间：' + new Date(map.createdAt || Date.now()).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'))
  lines.push('- 来源：dsh-code-map `show_code_map`')
  lines.push('')
  lines.push('## 图')
  lines.push('')
  lines.push('```mermaid')
  for (const line of renderMermaid(map)) lines.push(line)
  lines.push('```')
  lines.push('')

  lines.push('## 元素')
  lines.push('')
  nodes.forEach((n, i) => {
    const st = statusLabel(n)
    lines.push(`### ${i + 1}. ${n.label || n.id}`)
    lines.push('')
    const kindLine = '`' + (n.kind || 'step') + '`' + (n.stereotype ? ' · «' + n.stereotype + '»' : '')
    lines.push('- 类型：' + kindLine + ' · ' + st)
    if (n.detail) lines.push('- 说明：' + n.detail)
    if (n.source && n.source.path) {
      const range = n.source.startLine != null ? ':' + n.source.startLine + (n.source.endLine != null && n.source.endLine !== n.source.startLine ? '-' + n.source.endLine : '') : ''
      lines.push('- 源码：`' + n.source.path + range + '`' + (n.source.symbol ? ' · `' + n.source.symbol + '`' : ''))
    } else {
      if (n.file) lines.push('- 计划文件：`' + n.file + '`')
      if (n.symbol) lines.push('- 符号：`' + n.symbol + '`')
    }
    if (n.signature) lines.push('- 签名：`' + n.signature + '`')
    if (n.technology) lines.push('- 技术：' + n.technology)
    if (n.responsibility) lines.push('- 职责：' + n.responsibility)
    if (n.entry) lines.push('- 进入动作：' + n.entry)
    if (n.exit) lines.push('- 退出动作：' + n.exit)
    if (n.group && byId.size) {
      const g = (map.groups || []).find((x) => x.id === (n.group || n.parent))
      if (g) lines.push('- 所属分组：' + g.label)
    }
    if (Array.isArray(n.members) && n.members.length) {
      lines.push('- 成员：')
      for (const m of n.members) {
        const badges = memberBadges(m)
        const kindTag = m.kind === 'method' ? '方法' : (m.kind === 'column' ? '列' : (m.kind === 'constant' ? '常量' : '字段'))
        lines.push('  - `' + memberText(m) + '`（' + kindTag + (badges.length ? '；' + badges.join('，') : '') + '）')
      }
    }
    if (Array.isArray(n.spec) && n.spec.length) {
      lines.push('- 要点：')
      for (const point of n.spec) lines.push('  - ' + point)
    }
    lines.push('')
  })

  lines.push('## 关系')
  lines.push('')
  if (!edges.length) lines.push('- 无')
  edges.forEach((e, i) => {
    const a = byId.get(e.from)
    const b = byId.get(e.to)
    const bits = []
    if (e.relation) bits.push('`' + e.relation + '`')
    if (e.kind) bits.push('`' + e.kind + '`')
    let label = e.label || ''
    if (type === 'sequence') label = sequenceLabel(e, i)
    else if (type === 'state') label = stateLabel(e)
    if (e.params && type !== 'sequence') bits.push('参数 `' + e.params + '`')
    if (e.condition && type !== 'sequence' && type !== 'state') bits.push('条件 `' + e.condition + '`')
    if (e.fromCardinality || e.toCardinality) bits.push('基数 ' + (e.fromCardinality || '?') + ' → ' + (e.toCardinality || '?'))
    if (e.detail) bits.push(e.detail)
    lines.push(`${i + 1}. **${a ? a.label : e.from}** → **${b ? b.label : e.to}**` +
      (label ? '：' + label : '') + (bits.length ? '（' + bits.join('；') + '）' : ''))
  })
  lines.push('')

  if ((map.groups || []).length) {
    lines.push('## 分组 / 边界')
    lines.push('')
    for (const g of map.groups) {
      const members = nodes.filter((n) => n.group === g.id).map((n) => n.label)
      lines.push(`- **${g.label}**（\`${g.kind || 'zone'}\`${g.parent ? '，父分组 `' + g.parent + '`' : ''}）` + (g.description ? '：' + g.description : '') + (members.length ? ' · 包含：' + members.join('、') : ''))
    }
    lines.push('')
  }

  if ((map.fragments || []).length) {
    lines.push('## 时序控制片段')
    lines.push('')
    for (const f of map.fragments) {
      lines.push(`- **${f.kind}** ${f.label ? '「' + f.label + '」' : ''}（消息 ${f.fromMessage || '?'} → ${f.toMessage || '?'}）`)
    }
    lines.push('')
  }

  lines.push('---')
  lines.push('')
  lines.push('> 这张图由 `show_code_map` 生成：调整内容后重新生成会覆盖本文件；带源码位置的元素可直接在插件里点击跳转。')
  lines.push('')
  return lines.join('\n')
}

// Backwards-compatible alias used by older docs/tests.
export { normalizeArgs }
