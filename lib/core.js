/**
 * dsh-code-map — pure core logic (no DSH imports).
 *
 * Takes the arguments of the `show_code_map` tool, validates them, resolves
 * every node's source reference against real files under the session cwd,
 * and builds a map record that the host persists. Also detects drift when
 * files change after a map was generated.
 *
 * Everything here is deterministic except map ids (random suffix) and can be
 * unit tested with a small injected `io` (readFileSync/statSync) instead of
 * the real filesystem.
 */
import path from 'node:path'
import crypto from 'node:crypto'

export const LIMITS = {
  maxNodes: 18,
  maxEdges: 32,
  maxLabel: 28,
  maxDetail: 160,
  maxEdgeLabel: 24,
  maxTitle: 60,
  maxSummary: 200,
  maxPath: 260,
  maxSymbol: 120,
  maxSignature: 160,
  maxFileHint: 160,
  maxSpecItems: 6,
  maxSpecItem: 120,
  maxFileBytes: 2 * 1024 * 1024,
  maxHistory: 10,
}

export const NODE_KINDS = ['entry', 'step', 'decision', 'store', 'async', 'external', 'end']
export const EDGE_KINDS = ['normal', 'error', 'async']
export const NODE_STATUS = ['verified', 'file', 'inferred']

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const integer = (v) => (typeof v === 'number' && Number.isInteger(v) ? v : null)

function fail(problems) {
  const err = new Error(problems.join('\n'))
  err.problems = problems
  return err
}

export function normalizeArgs(raw, limits = LIMITS, mode = 'code') {
  if (!isObj(raw)) throw fail(['参数必须是一个对象'])
  const problems = []

  const title = text(raw.title)
  if (!title) problems.push('title 不能为空')
  else if (title.length > limits.maxTitle) problems.push(`title 不能超过 ${limits.maxTitle} 个字`)

  const summary = text(raw.summary)
  if (!summary) problems.push('summary 不能为空（用一句话说清这个功能做什么）')
  else if (summary.length > limits.maxSummary) problems.push(`summary 不能超过 ${limits.maxSummary} 个字`)

  const kind = raw.kind == null ? 'flow' : String(raw.kind)
  if (kind !== 'flow') problems.push('kind 目前只支持 "flow"（流程图）')

  const nodesIn = Array.isArray(raw.nodes) ? raw.nodes : []
  if (nodesIn.length === 0) problems.push('nodes 至少要有 1 个节点')
  if (nodesIn.length > limits.maxNodes) problems.push(`nodes 最多 ${limits.maxNodes} 个（当前 ${nodesIn.length} 个），请合并或删减步骤`)

  const nodes = []
  const ids = new Set()
  nodesIn.forEach((n, i) => {
    const tag = `nodes[${i}]`
    if (!isObj(n)) {
      problems.push(`${tag} 必须是对象`)
      return
    }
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

    const nodeKind = n.kind == null ? 'step' : String(n.kind)
    if (!NODE_KINDS.includes(nodeKind)) problems.push(`节点 ${id || tag} 的 kind 只能是：${NODE_KINDS.join(' / ')}`)

    // Design-friendly details: planned function/class name, planned file, signature and key spec points.
    const topSymbol = text(n.symbol)
    if (topSymbol.length > limits.maxSymbol) problems.push(`节点 ${id || tag} 的 symbol 过长`)
    let fileHint = text(n.file).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/')
    if (fileHint) {
      if (fileHint.length > limits.maxFileHint) problems.push(`节点 ${id || tag} 的 file 过长`)
      if (fileHint.startsWith('/') || /^[A-Za-z]:/.test(fileHint) || fileHint.split('/').includes('..')) {
        problems.push(`节点 ${id || tag} 的 file 必须是相对工作目录的计划文件路径（不能是绝对路径或包含 ..）`)
      }
    }
    const signature = text(n.signature)
    if (signature.length > limits.maxSignature) problems.push(`节点 ${id || tag} 的 signature 不能超过 ${limits.maxSignature} 个字`)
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

    const inferred = n.inferred === true
    let source = null
    if (n.source != null) {
      if (!isObj(n.source)) {
        problems.push(`节点 ${id || tag} 的 source 必须是对象（或省略 source 并设 inferred:true）`)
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
    } else if (!inferred && mode !== 'design') {
      problems.push(`节点 ${id || tag} 没有 source：请给出真实源码位置（path + symbol 或行号）；事前设计请用 mode:"design"（节点会标为待实现），code 模式下没有源码依据的步骤要显式写 inferred:true`)
    }
    // A top-level symbol on a sourced node is treated as the source symbol (and can locate lines).
    if (source && !source.symbol && topSymbol) source.symbol = topSymbol

    nodes.push({
      id, label, detail, kind: nodeKind, inferred: source ? false : mode !== 'design', source,
      symbol: source ? (source.symbol || '') : topSymbol,
      file: fileHint || '',
      signature,
      spec,
    })
  })

  const edgesIn = Array.isArray(raw.edges) ? raw.edges : []
  if (edgesIn.length > limits.maxEdges) problems.push(`edges 最多 ${limits.maxEdges} 条（当前 ${edgesIn.length} 条）`)
  const edges = []
  const edgeKeys = new Set()
  edgesIn.forEach((e, i) => {
    const tag = `edges[${i}]`
    if (!isObj(e)) {
      problems.push(`${tag} 必须是对象`)
      return
    }
    const from = text(e.from)
    const to = text(e.to)
    if (!from || !to) {
      problems.push(`${tag} 需要 from 和 to`)
      return
    }
    if (!ids.has(from)) problems.push(`${tag}.from 指向不存在的节点：${from}`)
    if (!ids.has(to)) problems.push(`${tag}.to 指向不存在的节点：${to}`)
    if (from === to) problems.push(`${tag} 不能自己指向自己（${from}）`)
    const edgeKind = e.kind == null ? 'normal' : String(e.kind)
    if (!EDGE_KINDS.includes(edgeKind)) problems.push(`${tag}.kind 只能是：${EDGE_KINDS.join(' / ')}`)
    const label = text(e.label)
    if (label.length > limits.maxEdgeLabel) problems.push(`${tag}.label 不能超过 ${limits.maxEdgeLabel} 个字`)
    const key = `${from}\u0000${to}\u0000${label}`
    if (edgeKeys.has(key)) problems.push(`重复的连线：${from} → ${to}${label ? '（' + label + '）' : ''}`)
    else edgeKeys.add(key)
    edges.push({ from, to, label, kind: edgeKind })
  })

  // Layout density guards. A map with too many connectors or fan-in/fan-out becomes a
  // pile of overlapping lines; rejecting it here returns concrete fix suggestions to the
  // model (merge steps, serialize branches, move weak relations into detail).
  if (nodes.length > 0) {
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
      if (out > 2) problems.push(`节点 ${n.id}（${n.label || '未命名'}）有 ${out} 条出边（最多 2 条）：请合并分支，或把分支改成串行步骤`)
      if (inc > 2) problems.push(`节点 ${n.id}（${n.label || '未命名'}）有 ${inc} 条入边（最多 2 条）：请把多个上游先合并成一个节点再指向它，或把次要关系写进 detail`)
    }
  }

  if (problems.length) throw fail(problems)
  return { title, summary, kind, nodes, edges }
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
  let first = -1
  let def = -1
  for (let i = 0; i < lines.length; i++) {
    if (occ.test(lines[i])) {
      if (first < 0) first = i
      if (def < 0 && defHint.test(lines[i])) def = i
    }
  }
  if (first < 0) return null
  const start = def >= 0 ? def : first
  return { startLine: start + 1, endLine: blockEnd(lines, start) + 1 }
}

/**
 * Validate + resolve a tool call into a complete map record.
 * `io` needs `{ readFileSync(abs, 'utf8'), statSync(abs) }`; tests inject a fake one.
 * Throws an Error listing every problem when any node cannot be grounded.
 */
export function buildMap(rawArgs, opts, io) {
  const limits = opts.limits ? { ...LIMITS, ...opts.limits } : LIMITS
  const requestedMode = rawArgs && typeof rawArgs === 'object' && rawArgs.mode != null ? String(rawArgs.mode) : (opts.mode === 'design' ? 'design' : 'code')
  if (requestedMode !== 'code' && requestedMode !== 'design') throw fail(['mode 只能是 "code"（读现有代码，默认）或 "design"（事前设计）'])
  const mode = requestedMode
  const args = normalizeArgs(rawArgs, limits, mode)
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
    if (!n.source) {
      nodes.push({
        id: n.id, label: n.label, detail: n.detail, kind: n.kind,
        inferred: mode === 'design' ? false : true,
        status: mode === 'design' ? 'design' : 'inferred',
        source: null,
        symbol: n.symbol || '', file: n.file || '', signature: n.signature || '', spec: Array.isArray(n.spec) ? n.spec : [],
      })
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
          id: n.id, label: n.label, detail: n.detail, kind: n.kind, inferred: false, status: 'file',
          source: { path: file.loc.rel, symbol: null, startLine: null, endLine: null, fileHash: file.hash, lineCount: file.lineCount },
          symbol: n.symbol || '', file: n.file || '', signature: n.signature || '', spec: Array.isArray(n.spec) ? n.spec : [],
        })
        continue
      }
      const range = findSymbolRange(file.text, symbol)
      if (!range) {
        problems.push(`节点 ${n.id}（${n.label}）：在 ${file.loc.rel} 里找不到符号「${symbol}」。请先读文件，补上准确的 symbol 或 startLine/endLine；确实找不到依据就改成 inferred:true 并去掉 source`)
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
    nodes.push({
      id: n.id, label: n.label, detail: n.detail, kind: n.kind, inferred: false, status: 'verified',
      source: { path: file.loc.rel, symbol: symbol || null, startLine, endLine, fileHash: file.hash, lineCount: file.lineCount },
      symbol: symbol || n.symbol || '', file: n.file || '', signature: n.signature || '', spec: Array.isArray(n.spec) ? n.spec : [],
    })
  }

  if (problems.length) throw fail(problems)

  const now = opts.now == null ? Date.now() : opts.now
  return {
    version: 1,
    id: opts.id || newMapId(now),
    sessionId: opts.sessionId || '',
    title: args.title,
    summary: args.summary,
    kind: args.kind,
    mode,
    cwd,
    createdAt: now,
    nodes,
    edges: args.edges,
  }
}

/**
 * Compare each node's recorded file hash with the file on disk right now.
 * Missing or unreadable files count as stale.
 */
export function computeDrift(map, io) {
  const cache = new Map()
  const stale = new Set()
  const staleFiles = new Set()
  for (const n of map.nodes || []) {
    const s = n.source
    if (!s || !s.path) continue
    let state = cache.get(s.path)
    if (!state) {
      const loc = resolveWithin(map.cwd, s.path)
      if (!loc) state = { missing: true }
      else {
        try {
          const st = io.statSync(loc.abs)
          if (!st || !st.isFile()) state = { missing: true }
          else {
            const source = io.readFileSync(loc.abs, 'utf8')
            state = { hash: hashText(source), lineCount: source.split(/\r?\n/).length }
          }
        } catch { state = { missing: true } }
      }
      cache.set(s.path, state)
    }
    let changed = !!state.missing
    if (!changed && s.fileHash && state.hash !== s.fileHash) changed = true
    if (!changed && s.startLine != null && (s.startLine > state.lineCount || (s.endLine != null && s.endLine > state.lineCount))) changed = true
    if (changed) { stale.add(n.id); staleFiles.add(s.path) }
  }
  return { staleNodeIds: [...stale], staleFiles: [...staleFiles] }
}

export function publicMap(map, drift) {
  const staleIds = new Set(drift ? drift.staleNodeIds : [])
  const nodes = (map.nodes || []).map((n) => ({
    id: n.id,
    label: n.label,
    detail: n.detail || '',
    kind: n.kind || 'step',
    inferred: !!n.inferred,
    status: n.status || (n.source ? 'verified' : 'inferred'),
    stale: staleIds.has(n.id),
    symbol: n.symbol || (n.source && n.source.symbol) || '',
    file: n.file || '',
    signature: n.signature || '',
    spec: Array.isArray(n.spec) ? n.spec : [],
    source: n.source ? {
      path: n.source.path,
      symbol: n.source.symbol || null,
      startLine: n.source.startLine ?? null,
      endLine: n.source.endLine ?? null,
      lineCount: n.source.lineCount ?? null,
    } : null,
  }))
  return {
    id: map.id,
    sessionId: map.sessionId,
    title: map.title,
    summary: map.summary,
    kind: map.kind || 'flow',
    mode: map.mode || 'code',
    createdAt: map.createdAt,
    nodes,
    edges: (map.edges || []).map((e) => ({ from: e.from, to: e.to, label: e.label || '', kind: e.kind || 'normal' })),
    counts: countNodes(map),
    drift: drift ? { staleNodeIds: drift.staleNodeIds, staleFiles: drift.staleFiles } : null,
  }
}

export function countNodes(map) {
  const out = { total: 0, verified: 0, file: 0, inferred: 0, design: 0 }
  for (const n of map.nodes || []) {
    out.total += 1
    if (n.status === 'verified') out.verified += 1
    else if (n.status === 'file') out.file += 1
    else if (n.status === 'design') out.design += 1
    else out.inferred += 1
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
    mode: map.mode || 'code',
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

/** Human-readable Markdown (Mermaid flowchart + step list) written next to the JSON for Git-friendly design docs. */
export function renderDesignMarkdown(map) {
  const isDesign = (map.mode || 'code') === 'design'
  const lines = []
  lines.push('# ' + (map.title || '设计图'))
  lines.push('')
  if (map.summary) { lines.push('> ' + map.summary); lines.push('') }
  lines.push('- 类型：' + (isDesign ? '设计图（事前设计，待实现节点为计划步骤）' : '流程图'))
  lines.push('- 生成时间：' + new Date(map.createdAt || Date.now()).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'))
  lines.push('- 来源：dsh-code-map（`show_code_map`）')
  lines.push('')
  lines.push('```mermaid')
  lines.push('flowchart TD')
  const idOf = new Map()
  ;(map.nodes || []).forEach((n, i) => {
    const mid = 'n' + (i + 1)
    idOf.set(n.id, mid)
    const label = String(n.label || '').replace(/"/g, "'").replace(/\s*\n\s*/g, ' ')
    if (n.kind === 'decision') lines.push('  ' + mid + '{"' + label + '"}')
    else lines.push('  ' + mid + '["' + label + '"]')
  })
  for (const e of map.edges || []) {
    const a = idOf.get(e.from)
    const b = idOf.get(e.to)
    if (!a || !b) continue
    const lab = String(e.label || '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ')
    lines.push('  ' + a + ' -->' + (lab ? '|' + lab + '|' : '') + ' ' + b)
  }
  lines.push('```')
  lines.push('')
  lines.push('## 步骤')
  lines.push('')
  const statusText = (n) => {
    if (n.status === 'design') return '待实现'
    if (n.status === 'verified') return '已核验'
    if (n.status === 'file') return '已关联文件'
    return '推断'
  }
  ;(map.nodes || []).forEach((n, i) => {
    const bits = []
    if (n.source) {
      bits.push('`' + n.source.path + (n.source.startLine != null ? ':' + n.source.startLine + (n.source.endLine != null && n.source.endLine !== n.source.startLine ? '-' + n.source.endLine : '') : '') + '`')
      const sym = n.source.symbol || n.symbol
      if (sym) bits.push('`' + sym + '`')
    } else {
      if (n.file) bits.push('计划文件 `' + n.file + '`')
      if (n.symbol) bits.push('`' + n.symbol + '`')
      if (!n.file && !n.symbol) bits.push(n.status === 'design' ? '尚未实现' : '无源码依据')
    }
    if (n.signature) bits.push('签名 `' + n.signature + '`')
    lines.push((i + 1) + '. **' + (n.label || '') + '**（' + statusText(n) + '；' + bits.join('；') + '）' + (n.detail ? '：' + n.detail : ''))
    for (const point of n.spec || []) lines.push('   - ' + point)
  })
  lines.push('')
  lines.push('---')
  lines.push('')
  lines.push('> 这张图由 `show_code_map` 生成：调整设计后可以重新生成并覆盖本文件；实现后给节点补上源码位置即可点击跳转。')
  lines.push('')
  return lines.join('\n')
}
