/**
 * dsh-code-map — browser half.
 *
 * Surfaces:
 *   1. 「代码地图」 right-sidebar page (tab kind `code-map`, one per session):
 *      a validated flow map rendered as node cards + SVG connectors. Clicking a
 *      node opens an inspector (description, source location, upstream/downstream);
 *      「查看源码」 opens a source tab at the exact line range.
 *   2. 源码 page (tab kind `code-map-file`, multiple): read-only code with line
 *      numbers, lightweight syntax highlighting, target lines highlighted and
 *      scrolled into view, and a 「返回地图」 button.
 *   3. Header utility button 「代码地图」 to reopen the current session's map, and
 *      a compact chip above the composer once a map exists.
 *   4. A watcher that polls the host every 1.5s and auto-opens the map page when
 *      the model produces a new map (`activeId` changes).
 *
 * Protocol: classic script, window.__ModuleLoader__.load({ id, factory });
 * factory returns { inject, apply }. Pure helpers are exposed on `__cm` for tests.
 */
window.__ModuleLoader__.load({
  id: 'dsh-code-map',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo, useCallback } = React

    const API_BASE = '/api/dsh-code-map'
    const MAP_KIND = 'code-map'
    const MAP_ID = 'dsh-code-map'
    const FILE_KIND = 'code-map-file'
    const FILE_ID = 'dsh-code-map/file'

    // ───────────────────────── i18n ─────────────────────────
    const zh = {
      'tab.title': '代码地图',
      'tab.fileTitle': '代码',
      'guide.title': '代码地图',
      'guide.description': '把功能流程画成可点击的图，点节点看源码',
      'header.label': '代码地图',
      'header.title': '查看本会话的代码地图',
      'dock.label': '代码地图',
      'dock.open': '打开代码地图',
      'dock.stale': '有变动',
      'kind.flow': '流程图',
      'mode.design': '设计图',
      'kind.entry': '入口',
      'kind.step': '步骤',
      'kind.decision': '判断',
      'kind.store': '存储',
      'kind.async': '异步',
      'kind.external': '外部',
      'kind.end': '结束',
      'node.noSource': '推断 · 无源码位置',
      'node.planned': '待实现',
      'node.inferredShort': '推断',
      'node.staleShort': '已变动',
      'status.verified': '已核验源码位置',
      'status.file': '仅定位到文件',
      'status.inferred': 'AI 推断 · 无源码位置',
      'status.design': '设计节点 · 待实现',
      'status.stale': '源码已变动，定位可能不准',
      'meta.nodes': '{n} 个节点',
      'meta.verified': '{n} 处已核验',
      'meta.inferred': '{n} 处推断',
      'meta.planned': '{n} 个待实现',
      'meta.edges': '{n} 条连线',
      'meta.created': '生成于 {time}',
      'toolbar.zoomIn': '放大',
      'toolbar.zoomOut': '缩小',
      'toolbar.fit': '适应窗口',
      'toolbar.history': '历史版本',
      'toolbar.tidy': '整理布局（清除手动拖动的位置）',
      'node.dragHint': '拖动可移动位置',
      'canvas.panHint': '拖动空白处平移画布',
      'stale.banner': '源码在生成后有变化：{n} 个节点引用的位置可能已过期，打开前请留意。',
      'error.retry': '重试',
      'empty.title': '还没有代码地图',
      'empty.text': '在对话里问「XXX 功能是怎么实现的」，AI 会把流程画在这里；点图上的节点就能打开对应源码。',
      'empty.hint': '例如：订单超时取消是怎么实现的？',
      'loading': '正在读取代码地图…',
      'loadError': '地图加载失败：{msg}',
      'inspector.close': '关闭',
      'inspector.what': '这一步做什么',
      'inspector.source': '源码位置',
      'inspector.openCode': '查看源码',
      'inspector.openFile': '打开文件',
      'inspector.noSource': '这是 AI 推断的步骤，没有源码依据，无法跳转。',
      'inspector.plannedNote': '这是设计步骤，还没有对应源码；实现后可让 AI 补上源码位置。',
      'inspector.plannedTitle': '计划实现',
      'inspector.symbol': '函数 / 类',
      'inspector.signature': '签名',
      'inspector.spec': '实现要点',
      'inspector.details': '实现细节',
      'inspector.noDetail': '这一步没有补充说明。',
      'inspector.upstream': '上游',
      'inspector.downstream': '下游',
      'code.back': '返回地图',
      'code.loading': '正在读取源码…',
      'code.error': '无法读取源码：{msg}',
      'code.stale': '源码在生成地图后有改动，行号可能不准',
      'code.clippedTop': '已省略前 {n} 行（全文共 {total} 行）',
      'code.clippedBottom': '已省略后 {n} 行（全文共 {total} 行）',
      'code.symbol': '符号 {name}',
      'history.title': '历史版本',
      'history.current': '当前',
      'history.design': '设计',
      'history.meta': '{n} 个节点 · {time}',
    }
    const en = {
      'tab.title': 'Code map',
      'tab.fileTitle': 'Code',
      'guide.title': 'Code map',
      'guide.description': 'A clickable flow map that opens the source behind each node',
      'header.label': 'Code map',
      'header.title': "Open this session's code map",
      'dock.label': 'Code map',
      'dock.open': 'Open the code map',
      'dock.stale': 'stale',
      'kind.flow': 'Flow',
      'mode.design': 'Design map',
      'kind.entry': 'Entry',
      'kind.step': 'Step',
      'kind.decision': 'Branch',
      'kind.store': 'Data',
      'kind.async': 'Async',
      'kind.external': 'External',
      'kind.end': 'End',
      'node.noSource': 'Inferred · no source',
      'node.planned': 'Planned',
      'node.inferredShort': 'Inferred',
      'node.staleShort': 'Changed',
      'status.verified': 'Verified source location',
      'status.file': 'File reference only',
      'status.inferred': 'Inferred by AI · no source location',
      'status.design': 'Design step · planned',
      'status.stale': 'Source changed; location may be off',
      'meta.nodes': '{n} nodes',
      'meta.verified': '{n} verified',
      'meta.inferred': '{n} inferred',
      'meta.planned': '{n} planned',
      'meta.edges': '{n} links',
      'meta.created': 'Created {time}',
      'toolbar.zoomIn': 'Zoom in',
      'toolbar.zoomOut': 'Zoom out',
      'toolbar.fit': 'Fit to width',
      'toolbar.history': 'History',
      'toolbar.tidy': 'Tidy layout (clear manual drag positions)',
      'node.dragHint': 'Drag to move',
      'canvas.panHint': 'Drag empty space to pan',
      'stale.banner': 'Source changed since this map was created: {n} node locations may be stale.',
      'error.retry': 'Retry',
      'empty.title': 'No code map yet',
      'empty.text': 'Ask how a feature is implemented in the chat; the flow will appear here and each node opens its source.',
      'empty.hint': 'e.g. How does the order timeout cancellation work?',
      'loading': 'Loading code map…',
      'loadError': 'Failed to load map: {msg}',
      'inspector.close': 'Close',
      'inspector.what': 'What this step does',
      'inspector.source': 'Source',
      'inspector.openCode': 'View source',
      'inspector.openFile': 'Open file',
      'inspector.noSource': 'Inferred step without a source location; it cannot jump to code.',
      'inspector.plannedNote': 'Planned design step without source yet; after implementing, ask the AI to add the source location.',
      'inspector.plannedTitle': 'Planned implementation',
      'inspector.symbol': 'Function / class',
      'inspector.signature': 'Signature',
      'inspector.spec': 'Implementation notes',
      'inspector.details': 'Details',
      'inspector.noDetail': 'No extra detail for this step.',
      'inspector.upstream': 'Upstream',
      'inspector.downstream': 'Downstream',
      'code.back': 'Back to map',
      'code.loading': 'Loading source…',
      'code.error': 'Cannot load source: {msg}',
      'code.stale': 'Source changed since the map was created; line numbers may be off.',
      'code.clippedTop': '{n} earlier lines omitted ({total} total)',
      'code.clippedBottom': '{n} later lines omitted ({total} total)',
      'code.symbol': 'symbol {name}',
      'history.title': 'History',
      'history.current': 'Current',
      'history.design': 'Design',
      'history.meta': '{n} nodes · {time}',
    }
    function makeT(locale) {
      const isZh = !locale || String(locale).toLowerCase().startsWith('zh')
      const dict = isZh ? zh : en
      return (key, params) => {
        let s = dict[key] || zh[key] || key
        if (params) for (const [k, v] of Object.entries(params)) s = s.split('{' + k + '}').join(String(v))
        return s
      }
    }
    function currentT() {
      return makeT(typeof document !== 'undefined' ? document.documentElement.lang : 'zh')
    }

    async function api(path) {
      const r = await fetch(API_BASE + path)
      let d = {}
      try { d = await r.json() } catch { /* ignore */ }
      if (!r.ok || d.ok === false) throw new Error((d && d.error) || ('HTTP ' + r.status))
      return d
    }

    // ───────────────────────── pure helpers (exported for tests) ─────────────────────────
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

    function basename(p) {
      const s = String(p || '').replace(/\\/g, '/')
      const i = s.lastIndexOf('/')
      return i >= 0 ? s.slice(i + 1) : s
    }

    function dirnameOf(p) {
      const s = String(p || '').replace(/\\/g, '/')
      const i = s.lastIndexOf('/')
      return i > 0 ? s.slice(0, i) : ''
    }

    function pad2(n) { return n < 10 ? '0' + n : String(n) }

    function formatTime(ts) {
      if (!ts) return ''
      const d = new Date(ts)
      const now = new Date()
      const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes())
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return hm
      return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm
    }

    function formatLines(start, end) {
      if (start == null) return ''
      if (end == null || end === start) return 'L' + start
      return 'L' + start + '–' + end
    }

    /** Node / flow geometry (px at zoom 1). */
    const NODE_W = 164
    const NODE_H = 90
    const COL_GAP = 16
    const ROW_GAP = 48
    const PAD = 22
    const GUTTER = 64
    const TOP_PAD = 30
    const MAX_PER_ROW = 3

    /** Smooth rounded-corner path through axis-aligned waypoints (a soft metro-line look). */
    function roundedPath(points, radius) {
      const r0 = radius == null ? 16 : radius
      let d = `M ${points[0].x} ${points[0].y}`
      for (let i = 1; i < points.length - 1; i++) {
        const prev = points[i - 1]
        const cur = points[i]
        const next = points[i + 1]
        const l1 = Math.hypot(cur.x - prev.x, cur.y - prev.y) || 1
        const l2 = Math.hypot(next.x - cur.x, next.y - cur.y) || 1
        const r = Math.min(r0, l1 / 2, l2 / 2)
        const p1 = { x: cur.x + (prev.x - cur.x) * (r / l1), y: cur.y + (prev.y - cur.y) * (r / l1) }
        const p2 = { x: cur.x + (next.x - cur.x) * (r / l2), y: cur.y + (next.y - cur.y) * (r / l2) }
        d += ` L ${p1.x} ${p1.y} Q ${cur.x} ${cur.y} ${p2.x} ${p2.y}`
      }
      const last = points[points.length - 1]
      return d + ` L ${last.x} ${last.y}`
    }

    /**
     * Layered top-down layout with smooth lane-routed connectors.
     *
     * - DFS marks back edges so layers follow the main flow; wide layers wrap at MAX_PER_ROW.
     * - Adjacent rows are joined by a soft S-curve when nodes line up, or by a rounded elbow
     *   through the gap between rows when they sit side by side.
     * - Long edges and back edges never cross node cards: they leave the source from its bottom,
     *   flow through the row gap to a side gutter lane, travel outside every row, then enter the
     *   target from the top. Every such edge gets its own lane; corners are rounded for a soft look.
     * - `overrides` ({ [id]: { x, y } }) moves nodes by hand (drag); edges re-route to follow.
     */
    function layoutFlow(nodes, edges, overrides) {
      const list = Array.isArray(nodes) ? nodes : []
      const ids = list.map((n) => n.id)
      const known = new Set(ids)
      const outEdges = new Map(ids.map((id) => [id, []]))
      const validEdges = []
      for (const e of Array.isArray(edges) ? edges : []) {
        if (!e || !known.has(e.from) || !known.has(e.to) || e.from === e.to) continue
        validEdges.push(e)
        outEdges.get(e.from).push(e)
      }

      // 1) DFS: classify back edges so the remaining graph is a DAG
      const state = new Map()
      const backEdgeIndexes = new Set()
      const edgeIndex = new Map(validEdges.map((e, i) => [e, i]))
      const dfs = (u) => {
        state.set(u, 1)
        for (const e of outEdges.get(u)) {
          const s = state.get(e.to) || 0
          if (s === 1) backEdgeIndexes.add(edgeIndex.get(e))
          else if (s === 0) dfs(e.to)
        }
        state.set(u, 2)
      }
      for (const id of ids) if (!state.get(id)) dfs(id)

      // 2) longest-path layering over the DAG
      const forwardAdj = new Map(ids.map((id) => [id, []]))
      const indeg = new Map(ids.map((id) => [id, 0]))
      validEdges.forEach((e, i) => {
        if (backEdgeIndexes.has(i)) return
        forwardAdj.get(e.from).push(e.to)
        indeg.set(e.to, indeg.get(e.to) + 1)
      })
      const layer = new Map(ids.map((id) => [id, 0]))
      const queue = ids.filter((id) => indeg.get(id) === 0)
      while (queue.length) {
        const u = queue.shift()
        for (const v of forwardAdj.get(u)) {
          const cand = layer.get(u) + 1
          if (cand > layer.get(v)) layer.set(v, cand)
          indeg.set(v, indeg.get(v) - 1)
          if (indeg.get(v) === 0) queue.push(v)
        }
      }

      // 3) rows (wide layers wrap); fixed left/right gutters stay free for detour lanes
      const byLayer = new Map()
      for (const id of ids) {
        const l = layer.get(id)
        if (!byLayer.has(l)) byLayer.set(l, [])
        byLayer.get(l).push(id)
      }
      const rows = []
      for (const l of [...byLayer.keys()].sort((a, b) => a - b)) {
        const arr = byLayer.get(l)
        for (let i = 0; i < arr.length; i += MAX_PER_ROW) rows.push(arr.slice(i, i + MAX_PER_ROW))
      }
      const rowWidth = (row) => row.length * NODE_W + (row.length - 1) * COL_GAP
      const maxRowW = Math.max(NODE_W, ...rows.map(rowWidth))
      const baseW = Math.max(maxRowW + GUTTER * 2, 300)
      const pos = new Map()
      rows.forEach((row, ri) => {
        const w = rowWidth(row)
        const startX = (baseW - w) / 2
        row.forEach((id, ci) => {
          pos.set(id, { x: startX + ci * (NODE_W + COL_GAP), y: TOP_PAD + ri * (NODE_H + ROW_GAP), row: ri, col: ci })
        })
      })

      // manual positions (drag) live in the same coordinate space as the default layout,
      // so the canvas never shifts under the pointer while a node is moving
      if (overrides && typeof overrides === 'object') {
        for (const id of ids) {
          const o = overrides[id]
          if (o && Number.isFinite(o.x) && Number.isFinite(o.y)) {
            const p = pos.get(id)
            p.x = Math.min(Math.max(o.x, 8), 6000)
            p.y = Math.min(Math.max(o.y, 8), 6000)
            p.moved = true
          }
        }
      }

      // 4) classify edges by actual geometry (manual moves keep routing sane)
      const descriptors = []
      validEdges.forEach((e, i) => {
        const a = pos.get(e.from)
        const b = pos.get(e.to)
        if (!a || !b) return
        const x1 = a.x + NODE_W / 2
        const y1 = a.y + NODE_H
        const x2 = b.x + NODE_W / 2
        const y2 = b.y
        const span = y2 - y1
        const dx = Math.abs(x2 - x1)
        const kind = e.kind === 'error' || e.kind === 'async' ? e.kind : 'normal'
        const base = { from: e.from, to: e.to, label: e.label || '', kind, index: i, x1, y1, x2, y2 }
        if (span >= -4 && span <= ROW_GAP + 36) {
          if (dx <= 28) {
            const midY = (y1 + y2) / 2
            descriptors.push({ ...base, mode: 'direct', back: false, labelX: x1, labelY: midY })
          } else {
            const gapY = y1 + Math.max(10, span / 2)
            descriptors.push({ ...base, mode: 'elbow', back: false, gapY, labelX: (x1 + x2) / 2, labelY: gapY })
          }
        } else {
          const side = (x1 + x2) / 2 < baseW / 2 ? 'left' : 'right'
          descriptors.push({
            ...base, mode: 'detour', back: true, side,
            g1: y1 + ROW_GAP / 2, g2: y2 - ROW_GAP / 2,
          })
        }
      })

      // 5) gutter lanes: nodes never move here, only lane x extends outward as needed
      const counts = { left: 0, right: 0 }
      for (const d of descriptors) if (d.mode === 'detour') d.laneIndex = counts[d.side]++
      let minX = Infinity
      let maxX = -Infinity
      for (const id of ids) {
        const p = pos.get(id)
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x + NODE_W)
      }
      for (const d of descriptors) {
        if (d.mode !== 'detour') continue
        if (d.side === 'left') {
          d.laneX = Math.max(6, minX - 14 - d.laneIndex * 10)
          d.labelX = Math.max(60, d.laneX)
        } else {
          d.laneX = maxX + 14 + d.laneIndex * 10
          d.labelX = d.laneX
        }
        // stagger labels along the vertical lane so neighbours do not sit on top of each other
        const frac = [0.28, 0.52, 0.76][d.laneIndex % 3]
        d.labelY = d.g1 + (d.g2 - d.g1) * frac
      }

      // 6) canvas bounds: fixed origin, grows with dragged nodes / lanes, never shifts nodes
      let width = baseW
      let height = TOP_PAD + rows.length * NODE_H + Math.max(0, rows.length - 1) * ROW_GAP + PAD
      for (const id of ids) {
        const p = pos.get(id)
        width = Math.max(width, p.x + NODE_W + 28)
        height = Math.max(height, p.y + NODE_H + PAD)
      }
      for (const d of descriptors) {
        if (d.mode !== 'detour') continue
        if (d.side === 'right') width = Math.max(width, d.laneX + 62)
        height = Math.max(height, d.g1 + 12, d.g2 + 12)
        width = Math.max(width, d.labelX + 58)
      }

      // 7) SVG path data
      const routes = descriptors.map((d) => {
        let path
        if (d.mode === 'direct') {
          const midY = (d.y1 + d.y2) / 2
          path = `M ${d.x1} ${d.y1} C ${d.x1} ${midY}, ${d.x2} ${midY}, ${d.x2} ${d.y2}`
        } else if (d.mode === 'elbow') {
          path = roundedPath([{ x: d.x1, y: d.y1 }, { x: d.x1, y: d.gapY }, { x: d.x2, y: d.gapY }, { x: d.x2, y: d.y2 }], 16)
        } else {
          path = roundedPath([
            { x: d.x1, y: d.y1 }, { x: d.x1, y: d.g1 }, { x: d.laneX, y: d.g1 },
            { x: d.laneX, y: d.g2 }, { x: d.x2, y: d.g2 }, { x: d.x2, y: d.y2 },
          ], 18)
        }
        return {
          from: d.from, to: d.to, label: d.label, kind: d.kind, index: d.index, back: d.mode === 'detour',
          mode: d.mode, d: path, labelX: d.labelX, labelY: d.labelY,
        }
      })

      return {
        width, height, nodeW: NODE_W, nodeH: NODE_H,
        nodes: list.map((n) => ({ ...n, pos: pos.get(n.id) || { x: PAD, y: PAD, row: 0, col: 0 } })),
        edges: routes,
        rowCount: rows.length,
      }
    }

    const KEYWORDS = [
      'function', 'const', 'let', 'var', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue',
      'class', 'extends', 'new', 'import', 'export', 'from', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw',
      'typeof', 'instanceof', 'null', 'undefined', 'true', 'false', 'this', 'super', 'yield', 'delete', 'in', 'of', 'void',
      'def', 'elif', 'with', 'as', 'lambda', 'self', 'None', 'True', 'False', 'and', 'or', 'not', 'is', 'pass', 'raise', 'global',
      'public', 'private', 'protected', 'static', 'final', 'abstract', 'int', 'float', 'string', 'bool', 'boolean', 'char',
      'struct', 'enum', 'interface', 'type', 'package', 'implements', 'throws', 'func', 'go', 'defer', 'chan', 'map', 'range', 'select',
      'impl', 'fn', 'pub', 'use', 'mod', 'match', 'crate', 'mut', 'where', 'trait', 'print', 'println',
    ]
    const HASHLIKE = new Set(['py', 'python', 'sh', 'bash', 'zsh', 'rb', 'ruby', 'yaml', 'yml', 'toml', 'ps1', 'powershell', 'r', 'perl', 'pl', 'conf'])
    const tokenRe = (hash) => new RegExp(
      hash
        ? '(?<com>#.*$|\\/\\/.*$|\\/\\*.*?\\*\\/|<!--.*?-->)|(?<str>"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)|(?<num>\\b\\d+(?:\\.\\d+)?\\b)|(?<kw>\\b(?:' + KEYWORDS.join('|') + ')\\b)|(?<tag><\\/?[A-Za-z][\\w:-]*)'
        : '(?<com>\\/\\/.*$|\\/\\*.*?\\*\\/|<!--.*?-->)|(?<str>"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)|(?<num>\\b\\d+(?:\\.\\d+)?\\b)|(?<kw>\\b(?:' + KEYWORDS.join('|') + ')\\b)|(?<tag><\\/?[A-Za-z][\\w:-]*)',
      'g',
    )
    const RE_SLASH = tokenRe(false)
    const RE_HASH = tokenRe(true)

    /**
     * Split one source line into highlighted spans. Generic and deliberately small:
     * comments (//, #, /* *\/, <!-- --> for hash-like languages), strings, numbers, keywords, tags.
     */
    function tokenizeLine(line, language) {
      const out = []
      if (!line) return out
      const re = HASHLIKE.has(String(language || '').toLowerCase()) ? RE_HASH : RE_SLASH
      re.lastIndex = 0
      let last = 0
      let m
      while ((m = re.exec(line)) !== null) {
        if (m.index > last) out.push({ t: 'txt', s: line.slice(last, m.index) })
        const g = m.groups || {}
        let t = 'txt'
        if (g.com) t = 'com'
        else if (g.str) t = 'str'
        else if (g.num) t = 'num'
        else if (g.kw) t = 'kw'
        else if (g.tag) t = 'tag'
        out.push({ t, s: m[0] })
        last = m.index + m[0].length
        if (m[0].length === 0) re.lastIndex++
      }
      if (last < line.length) out.push({ t: 'txt', s: line.slice(last) })
      return out
    }

    /** Pick the slice of lines shown in the source tab. Large files show a window around the target. */
    function codeWindow(lineCount, startLine, endLine, max = 1800) {
      const total = Math.max(1, lineCount || 1)
      if (total <= max) return { from: 1, to: total, clippedTop: false, clippedBottom: false }
      const anchor = startLine && startLine >= 1 ? Math.min(startLine, total) : 1
      let from = Math.max(1, anchor - 500)
      let to = Math.min(total, from + max - 1)
      if (to === total) from = Math.max(1, total - max + 1)
      return { from, to, clippedTop: from > 1, clippedBottom: to < total }
    }

    // ───────────────────────── per-session store ─────────────────────────
    const STATES = new Map()
    function newState() {
      return {
        loaded: false, loading: true, error: '', activeMap: null, history: [], activeId: '', viewingId: '',
        inflight: false, timer: null, refs: 0, listeners: new Set(), selectedId: null, zoom: null, showHistory: false,
        positions: {},
      }
    }
    function getState(sessionId) {
      if (!sessionId) return newState()
      let st = STATES.get(sessionId)
      if (!st) { st = newState(); STATES.set(sessionId, st) }
      return st
    }
    function subscribe(sessionId, fn) {
      const st = getState(sessionId)
      st.listeners.add(fn)
      return () => { st.listeners.delete(fn) }
    }
    function notify(sessionId) {
      const st = STATES.get(sessionId)
      if (!st) return
      for (const fn of Array.from(st.listeners)) { try { fn() } catch { /* one bad subscriber must not break the rest */ } }
    }

    async function refresh(sessionId) {
      const st = getState(sessionId)
      if (!sessionId || st.inflight) return
      st.inflight = true
      try {
        const q = new URLSearchParams({ sessionId })
        if (st.viewingId) q.set('mapId', st.viewingId)
        const d = await api('/state?' + q.toString())
        const prevActive = st.activeId
        st.activeId = d.activeId || ''
        st.history = Array.isArray(d.history) ? d.history : []
        let freshMap = false
        if (d.activeId && d.activeId !== prevActive) {
          // a new map arrived: follow it and clear per-map view state
          freshMap = true
          st.viewingId = ''
          st.selectedId = null
          st.zoom = null
          st.showHistory = false
        }
        if (d.activeMap) {
          if (st.selectedId && !d.activeMap.nodes.some((n) => n.id === st.selectedId)) st.selectedId = null
          st.activeMap = d.activeMap
          // open with the entry step selected: its connectors light up, the rest fades back
          if (freshMap) {
            const entry = d.activeMap.nodes.find((n) => n.kind === 'entry') || d.activeMap.nodes[0] || null
            st.selectedId = entry ? entry.id : null
          }
        } else {
          st.activeMap = null
          st.viewingId = ''
        }
        st.error = ''
        st.loaded = true
        st.loading = false
        notify(sessionId)
      } catch (e) {
        st.error = String((e && e.message) || e)
        st.loading = false
        notify(sessionId)
      } finally { st.inflight = false }
    }

    function retain(sessionId) {
      if (!sessionId) return
      const st = getState(sessionId)
      st.refs++
      if (!st.timer) {
        refresh(sessionId)
        st.timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) refresh(sessionId)
        }, 1500)
      }
    }
    function release(sessionId) {
      const st = STATES.get(sessionId)
      if (!st) return
      st.refs = Math.max(0, st.refs - 1)
      if (st.refs === 0 && st.timer) { clearInterval(st.timer); st.timer = null }
    }
    function useMapState(sessionId) {
      const [, force] = useState(0)
      useEffect(() => {
        if (!sessionId) return undefined
        const unsub = subscribe(sessionId, () => force((n) => n + 1))
        retain(sessionId)
        return () => { unsub(); release(sessionId) }
      }, [sessionId])
      return getState(sessionId)
    }

    function selectNode(sessionId, id) {
      const st = getState(sessionId)
      st.selectedId = st.selectedId === id ? null : id
      notify(sessionId)
    }
    function selectMap(sessionId, mapId) {
      const st = getState(sessionId)
      st.viewingId = mapId === st.activeId ? '' : mapId
      st.selectedId = null
      st.zoom = null
      st.showHistory = false
      refresh(sessionId)
      notify(sessionId)
    }
    function setZoom(sessionId, zoom) {
      const st = getState(sessionId)
      st.zoom = zoom
      notify(sessionId)
    }
    /** Manual node positions per map, in layout coordinates (same space at every zoom level). */
    function moveNode(sessionId, mapId, nodeId, x, y) {
      const st = getState(sessionId)
      if (!mapId || !nodeId) return
      const prev = st.positions[mapId] || {}
      st.positions[mapId] = { ...prev, [nodeId]: { x, y } }
      notify(sessionId)
    }
    /** Drop manual positions so the layered auto layout takes over again. */
    function resetLayout(sessionId, mapId) {
      const st = getState(sessionId)
      if (!mapId || !st.positions[mapId]) return
      delete st.positions[mapId]
      notify(sessionId)
    }
    function toggleHistory(sessionId) {
      const st = getState(sessionId)
      st.showHistory = !st.showHistory
      notify(sessionId)
    }

    // ───────────────────────── navigation ─────────────────────────
    function openMapTab(right, sessionId) {
      if (!right || !sessionId) return
      try {
        if (typeof right.openTabIn === 'function') {
          right.openTabIn(sessionId, MAP_KIND, { params: { sessionId } })
          return
        }
      } catch { /* fall through */ }
      try { if (typeof right.openTab === 'function') right.openTab(MAP_KIND, { params: { sessionId } }) } catch { /* ignore */ }
    }

    function openCodeTab(right, sessionId, map, node) {
      if (!right || !sessionId || !map || !node || !node.source) return false
      const params = {
        sessionId, mapId: map.id, path: node.source.path,
        startLine: node.source.startLine ?? null,
        endLine: node.source.endLine ?? null,
        symbol: node.source.symbol || '',
        label: node.label || '',
      }
      try {
        if (typeof right.openTabIn === 'function') {
          right.openTabIn(sessionId, FILE_KIND, { params })
          return true
        }
      } catch { /* fall through */ }
      try { if (typeof right.openTab === 'function') { right.openTab(FILE_KIND, { params }); return true } } catch { /* ignore */ }
      return false
    }

    // ───────────────────────── styles ─────────────────────────
    const css = `
.cm-root, .cm-root *, .cm-root *::before, .cm-root *::after,
.cm-code-root, .cm-code-root *, .cm-code-root *::before, .cm-code-root *::after,
.cm-dock, .cm-dock *, .cm-header-btn, .cm-header-btn * { box-sizing: border-box; }
.cm-root { display:flex; flex-direction:column; width:100%; height:100%; min-height:0; overflow:hidden; color:var(--dsw-alias-label-primary); font-size:13px; line-height:1.5; background:var(--dsw-alias-bg-base); }
.cm-topbar { flex:none; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px 9px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base); }
.cm-topbar-title { display:flex; align-items:center; gap:6px; min-width:0; font-size:12.5px; font-weight:650; letter-spacing:.02em; color:var(--dsw-alias-label-primary); }
.cm-topbar-sub { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; color:var(--dsw-alias-label-secondary); padding-left:6px; border-left:1px solid var(--dsw-alias-border-l1); }
.cm-toolbar { flex:none; display:flex; align-items:center; gap:2px; }
.cm-icon-btn { appearance:none; display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; padding:0; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; font:inherit; }
.cm-icon-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.cm-icon-btn:focus-visible, .cm-btn:focus-visible, .cm-chip:focus-visible, .cm-header-btn:focus-visible, .cm-back-btn:focus-visible, .cm-history-item:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
.cm-icon-btn:disabled { opacity:.4; cursor:default; }
.cm-zoom-label { min-width:36px; text-align:center; font-size:11px; color:var(--dsw-alias-label-secondary); font-variant-numeric:tabular-nums; user-select:none; }
.cm-tool-sep { width:1px; height:16px; margin:0 4px; background:var(--dsw-alias-border-l1); }
.cm-history { position:relative; }
.cm-history-pop { position:absolute; right:0; top:calc(100% + 6px); z-index:30; min-width:232px; max-width:300px; max-height:320px; overflow:auto; padding:4px; display:flex; flex-direction:column; gap:2px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-overlay); box-shadow:0 10px 30px rgba(0,0,0,.24); }
.cm-history-item { appearance:none; display:flex; flex-direction:column; align-items:flex-start; gap:2px; width:100%; padding:7px 8px; border:none; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; text-align:left; cursor:pointer; }
.cm-history-item:hover { background:var(--dsw-alias-bg-layer-2); }
.cm-history-item.cm-current { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); }
.cm-history-title { display:flex; align-items:center; gap:6px; max-width:100%; font-size:12px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-history-now { flex:none; font-size:10px; font-weight:600; padding:0 5px; border-radius:999px; color:var(--dsw-alias-brand-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
.cm-history-meta { font-size:10.5px; color:var(--dsw-alias-label-secondary); }
.cm-error-banner { flex:none; display:flex; align-items:center; justify-content:space-between; gap:8px; margin:8px 12px 0; padding:7px 10px; font-size:12px; line-height:1.45; border-radius:8px; color:var(--dsw-alias-state-error-primary); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); border:1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); }
.cm-map-head { flex:none; padding:12px 14px 10px; display:flex; flex-direction:column; gap:4px; }
.cm-map-title-row { display:flex; align-items:center; gap:8px; min-width:0; }
.cm-map-title { margin:0; font-size:16px; font-weight:650; line-height:1.3; letter-spacing:.01em; color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
.cm-kind-badge { flex:none; font-size:10.5px; font-weight:600; line-height:18px; padding:0 8px; border-radius:999px; color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); white-space:nowrap; }
.cm-map-summary { margin:0; font-size:12.5px; line-height:1.55; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.cm-map-meta { display:flex; flex-wrap:wrap; align-items:center; gap:4px 6px; font-size:11px; color:var(--dsw-alias-label-secondary); opacity:.92; }
.cm-meta-dot { opacity:.55; }
.cm-stale-banner { flex:none; margin:0 12px 8px; padding:6px 10px; display:flex; align-items:flex-start; gap:6px; font-size:11.5px; line-height:1.5; border-radius:8px; color:var(--dsw-alias-state-warn-primary); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 11%, transparent); border:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); }
.cm-stale-banner svg { flex:none; margin-top:2px; }
.cm-body { position:relative; flex:1; min-height:0; display:flex; }
.cm-canvas-wrap { flex:1; min-width:0; overflow:auto; padding:4px 0 18px; cursor:grab; user-select:none; -webkit-user-select:none; touch-action:none; background-color:var(--dsw-alias-bg-base); background-image:radial-gradient(circle, color-mix(in srgb, var(--dsw-alias-label-secondary) 16%, transparent) 1px, transparent 1px); background-size:18px 18px; background-position:0 0; }
.cm-canvas-wrap.cm-grabbing { cursor:grabbing; }
.cm-canvas-box { position:relative; }
.cm-canvas { position:absolute; left:0; top:0; transform-origin:0 0; }
.cm-edges { position:absolute; left:0; top:0; overflow:visible; pointer-events:none; }
.cm-edge { fill:none; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; transition:opacity .15s ease, stroke-width .15s ease; }
.cm-edge.cm-hot { stroke-width:2.2; }
.cm-edge.cm-dim { opacity:.09; }
.cm-edge-normal { stroke:color-mix(in srgb, var(--dsw-alias-label-secondary) 62%, transparent); }
.cm-edge-error { stroke:var(--dsw-alias-state-error-primary); stroke-dasharray:5 4; }
.cm-edge-async { stroke:var(--dsw-alias-label-secondary); stroke-dasharray:2 4; opacity:.8; }
.cm-arrow-normal { fill:color-mix(in srgb, var(--dsw-alias-label-secondary) 62%, transparent); }
.cm-arrow-error { fill:var(--dsw-alias-state-error-primary); }
.cm-arrow-async { fill:var(--dsw-alias-label-secondary); }
.cm-edge-label { position:absolute; transform:translate(-50%,-50%); max-width:112px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:1px 6px; font-size:10px; line-height:14px; font-weight:550; border-radius:999px; color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l1); pointer-events:none; transition:opacity .15s ease, color .15s ease, border-color .15s ease; }
.cm-edge-label.cm-dim { opacity:.07; }
.cm-edge-label.cm-hot { color:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-border-l2); }
.cm-edge-label.cm-edge-label-error { color:var(--dsw-alias-state-error-primary); border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, var(--dsw-alias-border-l1)); }
.cm-node { --cm-accent:var(--dsw-alias-border-l2); appearance:none; position:absolute; display:flex; flex-direction:column; align-items:stretch; padding:8px 9px 7px 11px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font:inherit; text-align:left; cursor:grab; touch-action:none; user-select:none; -webkit-user-select:none; overflow:hidden; box-shadow:0 1px 2px rgba(0,0,0,.06), 0 4px 12px rgba(0,0,0,.05); transition:border-color .15s ease, box-shadow .15s ease, transform .15s ease, background .15s ease, opacity .15s ease; }
.cm-node:active { cursor:grabbing; }
.cm-node.cm-dim { opacity:.42; }
.cm-node.cm-dim:hover { opacity:.88; }
.cm-node.cm-dragging { transform:none; z-index:3; border-color:var(--dsw-alias-brand-primary); box-shadow:0 10px 26px rgba(0,0,0,.22); }
.cm-node::before { content:""; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--cm-accent); opacity:.9; }
.cm-node:hover { border-color:var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-2); transform:translateY(-1px); box-shadow:0 2px 4px rgba(0,0,0,.08), 0 8px 18px rgba(0,0,0,.12); }
.cm-node.cm-selected { border-color:var(--dsw-alias-brand-primary); background:var(--dsw-alias-bg-layer-2); box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent), 0 8px 20px rgba(0,0,0,.14); }
.cm-node:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.cm-kind-entry { --cm-accent:var(--dsw-alias-brand-primary); }
.cm-kind-decision { --cm-accent:var(--dsw-alias-state-warn-primary); }
.cm-kind-store { --cm-accent:var(--dsw-alias-state-success-primary); }
.cm-kind-async { --cm-accent:var(--dsw-alias-state-idle-primary); }
.cm-kind-external { --cm-accent:var(--dsw-alias-state-error-primary); }
.cm-kind-end { --cm-accent:var(--dsw-alias-label-secondary); }
.cm-kind-step { --cm-accent:color-mix(in srgb, var(--dsw-alias-label-secondary) 55%, transparent); }
.cm-node.cm-inferred { border-style:dashed; background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 6%, var(--dsw-alias-bg-layer-1)); --cm-accent:var(--dsw-alias-state-warn-primary); }
.cm-node.cm-stale { border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 58%, var(--dsw-alias-border-l1)); }
.cm-node-top { display:flex; align-items:center; justify-content:space-between; gap:4px; height:13px; margin-bottom:3px; flex:none; }
.cm-node-kind { font-size:10px; line-height:13px; font-weight:650; letter-spacing:.05em; color:color-mix(in srgb, var(--cm-accent) 82%, var(--dsw-alias-label-primary)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-flag { flex:none; font-size:9.5px; line-height:13px; font-weight:600; color:var(--dsw-alias-state-warn-primary); white-space:nowrap; }
.cm-node-flag.cm-node-flag-planned { color:var(--dsw-alias-brand-primary); font-weight:650; }
.cm-node-dot { flex:none; width:6px; height:6px; border-radius:50%; background:var(--dsw-alias-state-success-primary); opacity:.85; }
.cm-node-label { flex:1 1 auto; min-height:0; font-size:12.5px; font-weight:600; line-height:1.24; color:var(--dsw-alias-label-primary); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cm-node-symbol { flex:none; margin-top:1px; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10.5px; line-height:13px; font-weight:600; color:color-mix(in srgb, var(--dsw-alias-brand-primary) 78%, var(--dsw-alias-label-primary)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-src { flex:none; margin-top:2px; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10px; line-height:12px; color:var(--dsw-alias-label-secondary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-src.cm-node-src-none { font-family:inherit; font-style:italic; color:var(--dsw-alias-state-warn-primary); opacity:.9; }
.cm-node-src.cm-node-src-planned { font-family:inherit; font-style:italic; color:var(--dsw-alias-label-secondary); opacity:.9; }
.cm-node.cm-planned { border-style:dashed; }
.cm-inspector { flex:none; width:288px; display:flex; flex-direction:column; min-height:0; border-left:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-1); overflow:hidden; }
.cm-inspector.cm-sheet { position:absolute; left:0; right:0; bottom:0; width:auto; max-height:62%; z-index:6; border-left:none; border-top:1px solid var(--dsw-alias-border-l1); border-radius:14px 14px 0 0; box-shadow:0 -12px 32px rgba(0,0,0,.28); }
.cm-sheet-backdrop { position:absolute; inset:0; z-index:5; border:none; padding:0; background:rgba(0,0,0,.18); cursor:pointer; }
.cm-insp-head { flex:none; display:flex; align-items:flex-start; gap:8px; padding:11px 10px 10px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.cm-insp-heading { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.cm-insp-title { font-size:14px; font-weight:650; line-height:1.35; overflow-wrap:anywhere; }
.cm-insp-body { flex:1; min-height:0; overflow:auto; padding:12px 14px 14px; display:flex; flex-direction:column; gap:12px; }
.cm-insp-section { display:flex; flex-direction:column; gap:4px; }
.cm-insp-kicker { font-size:10.5px; font-weight:650; letter-spacing:.06em; color:var(--dsw-alias-label-secondary); }
.cm-insp-text { font-size:12.5px; line-height:1.55; color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
.cm-insp-text.cm-muted { color:var(--dsw-alias-label-secondary); }
.cm-insp-src { display:flex; flex-direction:column; gap:3px; padding:8px 10px; border:1px solid var(--dsw-alias-border-l1); border-radius:9px; background:var(--dsw-alias-bg-layer-2); font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:11.5px; line-height:1.5; overflow-wrap:anywhere; }
.cm-insp-src-path { color:var(--dsw-alias-label-primary); }
.cm-insp-src-meta { color:var(--dsw-alias-label-secondary); font-size:11px; }
.cm-insp-src-meta.cm-insp-sig { font-family:ui-monospace,"Cascadia Code",Consolas,monospace; color:var(--dsw-alias-label-primary); font-size:11px; line-height:1.5; overflow-wrap:anywhere; }
.cm-insp-spec { display:flex; flex-direction:column; gap:4px; }
.cm-insp-spec-item { display:flex; gap:6px; font-size:12px; line-height:1.55; color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
.cm-insp-bullet { flex:none; color:var(--dsw-alias-brand-primary); font-weight:700; line-height:1.55; }
.cm-status-pill { display:inline-flex; align-items:center; gap:4px; align-self:flex-start; height:19px; padding:0 8px; border-radius:999px; font-size:10.5px; font-weight:600; line-height:1; white-space:nowrap; }
.cm-status-pill.cm-verified { color:var(--dsw-alias-state-success-primary); background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
.cm-status-pill.cm-file { color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); }
.cm-status-pill.cm-inferred { color:var(--dsw-alias-state-warn-primary); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.cm-status-pill.cm-design { color:var(--dsw-alias-brand-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); }
.cm-status-pill.cm-stale { color:var(--dsw-alias-state-warn-primary); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.cm-status-pill svg { flex:none; }
.cm-insp-actions { display:flex; flex-wrap:wrap; gap:8px; }
.cm-btn { appearance:none; display:inline-flex; align-items:center; justify-content:center; gap:5px; height:30px; padding:0 12px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; font-weight:550; line-height:1; white-space:nowrap; cursor:pointer; transition:background .15s ease, border-color .15s ease; }
.cm-btn:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, var(--dsw-alias-bg-layer-2)); }
.cm-btn:disabled { opacity:.45; cursor:default; }
.cm-btn.cm-btn-primary { border-color:transparent; background:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); font-weight:650; }
.cm-btn.cm-btn-primary:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 88%, var(--dsw-alias-label-primary)); }
.cm-btn.cm-btn-sm { height:24px; padding:0 8px; font-size:11px; border-radius:6px; }
.cm-related { display:flex; flex-direction:column; gap:2px; }
.cm-related-item { appearance:none; display:flex; align-items:center; gap:6px; width:100%; padding:5px 6px; border:none; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; text-align:left; cursor:pointer; }
.cm-related-item:hover { background:var(--dsw-alias-bg-layer-2); }
.cm-related-arrow { flex:none; color:var(--dsw-alias-label-secondary); font-size:11px; width:12px; text-align:center; }
.cm-related-label { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-related-edge { flex:none; font-size:10.5px; color:var(--dsw-alias-label-secondary); max-width:100px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-dot-sm { flex:none; width:6px; height:6px; border-radius:50%; background:var(--cm-accent,var(--dsw-alias-border-l2)); }
.cm-empty { flex:1; min-height:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; padding:28px 24px 36px; text-align:center; color:var(--dsw-alias-label-secondary); overflow:auto; }
.cm-empty-art { width:164px; height:106px; margin-bottom:4px; }
.cm-art-node { fill:var(--dsw-alias-bg-layer-2); stroke:var(--dsw-alias-border-l2); stroke-width:1.2; }
.cm-art-accent { fill:color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, var(--dsw-alias-bg-layer-1)); stroke:var(--dsw-alias-brand-primary); }
.cm-art-line { fill:none; stroke:color-mix(in srgb, var(--dsw-alias-label-secondary) 55%, transparent); stroke-width:1.3; stroke-linecap:round; stroke-linejoin:round; }
.cm-empty-title { font-size:14px; font-weight:650; color:var(--dsw-alias-label-primary); }
.cm-empty-text { max-width:300px; font-size:12.5px; line-height:1.65; }
.cm-empty-hint { margin-top:4px; padding:5px 10px; font-size:11.5px; color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-1); border:1px dashed var(--dsw-alias-border-l2); border-radius:8px; max-width:100%; overflow-wrap:anywhere; }
.cm-loading { padding:18px 16px; font-size:12px; color:var(--dsw-alias-label-secondary); }
.cm-dock { display:flex; align-items:center; padding:0 0 2px; }
.cm-chip { appearance:none; display:inline-flex; align-items:center; gap:6px; max-width:100%; height:26px; padding:0 10px; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; line-height:1; cursor:pointer; }
.cm-chip:hover { border-color:var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); }
.cm-chip-title { flex:none; font-weight:650; color:var(--dsw-alias-label-primary); }
.cm-chip-map { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-chip-stale { flex:none; font-size:10px; font-weight:600; color:var(--dsw-alias-state-warn-primary); }
.cm-header-btn { appearance:none; display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 9px; border:1px solid transparent; border-radius:7px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; line-height:1; white-space:nowrap; cursor:pointer; }
.cm-header-btn:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.cm-header-btn.cm-has { color:var(--dsw-alias-label-primary); }
.cm-header-dot { flex:none; width:5px; height:5px; border-radius:50%; background:var(--dsw-alias-brand-primary); }
.cm-tab-title { display:inline-flex; align-items:center; gap:4px; min-width:0; }
.cm-code-root { display:flex; flex-direction:column; width:100%; height:100%; min-height:0; overflow:hidden; color:var(--dsw-alias-label-primary); font-size:13px; background:var(--dsw-alias-bg-base); }
.cm-code-head { flex:none; display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-1); }
.cm-back-btn { appearance:none; flex:none; display:inline-flex; align-items:center; gap:4px; height:26px; padding:0 8px 0 6px; border:1px solid var(--dsw-alias-border-l1); border-radius:7px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); font:inherit; font-size:11.5px; line-height:1; white-space:nowrap; cursor:pointer; }
.cm-back-btn:hover { border-color:var(--dsw-alias-border-l2); }
.cm-code-file { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cm-code-name { font-size:12.5px; font-weight:650; line-height:1.3; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-code-path { font-size:10.5px; line-height:1.3; color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-code-badges { flex:none; display:flex; align-items:center; gap:5px; flex-wrap:wrap; justify-content:flex-end; max-width:55%; }
.cm-code-chip { flex:none; font-size:10.5px; font-weight:600; line-height:18px; padding:0 7px; border-radius:999px; color:var(--dsw-alias-brand-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); white-space:nowrap; }
.cm-code-chip.cm-mute { color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); font-weight:500; }
.cm-code-chip.cm-warn { color:var(--dsw-alias-state-warn-primary); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.cm-code-note { flex:none; padding:5px 12px; font-size:11.5px; line-height:1.5; color:var(--dsw-alias-state-warn-primary); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); border-bottom:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent); }
.cm-code-scroll { position:relative; flex:1; min-height:0; overflow:auto; padding:6px 0 28px; background:var(--dsw-alias-bg-base); font-family:ui-monospace,"Cascadia Code",Consolas,"Courier New",monospace; font-size:12px; line-height:20px; tab-size:4; }
.cm-code-line { display:flex; align-items:stretch; min-height:20px; white-space:pre; }
.cm-ln { flex:none; width:48px; padding-right:12px; text-align:right; color:color-mix(in srgb, var(--dsw-alias-label-secondary) 62%, transparent); font-size:11px; line-height:20px; user-select:none; font-variant-numeric:tabular-nums; }
.cm-lc { flex:1; min-width:0; padding:0 14px 0 6px; white-space:pre; }
.cm-code-line.cm-code-hl { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary); }
.cm-code-line.cm-code-hl .cm-ln { color:var(--dsw-alias-label-primary); font-weight:600; }
.cm-gap { padding:5px 14px 5px 60px; font-family:inherit; font-size:11px; color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-1); border-top:1px solid var(--dsw-alias-border-l1); border-bottom:1px solid var(--dsw-alias-border-l1); white-space:normal; }
.cm-tok-kw { color:var(--dsw-alias-brand-primary); font-weight:550; }
.cm-tok-str { color:var(--dsw-alias-state-success-primary); }
.cm-tok-num { color:var(--dsw-alias-state-warn-primary); }
.cm-tok-com { color:var(--dsw-alias-label-secondary); font-style:italic; opacity:.88; }
.cm-tok-tag { color:var(--dsw-alias-state-error-primary); }
.cm-code-state { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:28px 22px; text-align:center; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:1.6; }
.cm-code-state .cm-empty-title { font-size:13.5px; }
@media (prefers-reduced-motion: reduce) {
  .cm-node, .cm-btn { transition:none; }
}
`
    function injectStyles() {
      if (typeof document === 'undefined' || !document.head) return () => {}
      const old = document.getElementById('cm-style')
      if (old && old.parentNode) old.parentNode.removeChild(old)
      const el = document.createElement('style')
      el.id = 'cm-style'
      el.textContent = css
      document.head.appendChild(el)
      return () => { if (el.parentNode) el.parentNode.removeChild(el) }
    }

    // ───────────────────────── icons ─────────────────────────
    function Svg(props) {
      const p = { width: props.size || 14, height: props.size || 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
      return h('svg', p, props.children)
    }
    function MapIcon(props) {
      return h(Svg, { size: props.size },
        h('rect', { x: 3, y: 3.5, width: 7, height: 6, rx: 2 }),
        h('rect', { x: 14, y: 14.5, width: 7, height: 6, rx: 2 }),
        h('path', { d: 'M6.5 9.5v3a2 2 0 0 0 2 2h5.5' }))
    }
    function CodeIcon(props) {
      return h(Svg, { size: props.size },
        h('path', { d: 'M8.5 7 4 12l4.5 5' }),
        h('path', { d: 'M15.5 7 20 12l-4.5 5' }),
        h('path', { d: 'M13.5 5l-3 14' }))
    }
    function PlusIcon(props) { return h(Svg, { size: props.size || 13 }, h('path', { d: 'M12 5v14M5 12h14' })) }
    function MinusIcon(props) { return h(Svg, { size: props.size || 13 }, h('path', { d: 'M5 12h14' })) }
    function FitIcon(props) {
      return h(Svg, { size: props.size || 13 },
        h('path', { d: 'M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4' }))
    }
    function TidyIcon(props) {
      return h(Svg, { size: props.size || 13 },
        h('rect', { x: 4, y: 4, width: 6, height: 5, rx: 1.4 }),
        h('rect', { x: 14, y: 4, width: 6, height: 5, rx: 1.4 }),
        h('rect', { x: 9, y: 15, width: 6, height: 5, rx: 1.4 }),
        h('path', { d: 'M7 9v2.5h10V9M12 11.5V15' }))
    }
    function CloseIcon(props) { return h(Svg, { size: props.size || 14 }, h('path', { d: 'M6 6l12 12M18 6 6 18' })) }
    function BackIcon(props) { return h(Svg, { size: props.size || 13 }, h('path', { d: 'M14.5 6 8.5 12l6 6' })) }
    function ClockIcon(props) {
      return h(Svg, { size: props.size || 13 },
        h('circle', { cx: 12, cy: 12, r: 8 }),
        h('path', { d: 'M12 7.5V12l3 2' }))
    }
    function CheckIcon(props) { return h(Svg, { size: props.size || 11 }, h('path', { d: 'M5 12.5l4.5 4.5L19 7' })) }
    function WarnIcon(props) {
      return h(Svg, { size: props.size || 12 },
        h('path', { d: 'M12 4.5 21 19H3L12 4.5Z' }),
        h('path', { d: 'M12 10v4.2M12 16.6v.2' }))
    }
    function ArrowIcon(props) { return h(Svg, { size: props.size || 11 }, h('path', { d: 'M5 12h13M13 7l5 5-5 5' })) }

    // ───────────────────────── map page ─────────────────────────
    function MapTitle() {
      const t = currentT()
      return h('span', { className: 'cm-tab-title' }, h(MapIcon, { size: 13 }), h('span', null, t('tab.title')))
    }

    function CodeTitle(props) {
      const t = currentT()
      const info = props.useTabInfo ? props.useTabInfo() : null
      const params = (info && info.tab && info.tab.navigation && info.tab.navigation.params) || {}
      const name = basename(params.path || '')
      const line = params.startLine != null ? ':' + params.startLine : ''
      return h('span', { className: 'cm-tab-title' }, h(CodeIcon, { size: 13 }), h('span', null, (name || t('tab.fileTitle')) + line))
    }

    function NodeCard(props) {
      const { node, selected, dim, t, onSelect, onMove, onHover, zoom } = props
      const p = node.pos
      const dragRef = useRef(null)
      const suppressClick = useRef(false)
      const [dragging, setDragging] = useState(false)
      const planned = node.status === 'design'
      const cls = 'cm-node cm-kind-' + (node.kind || 'step') + (selected ? ' cm-selected' : '') + (dim ? ' cm-dim' : '') + (dragging ? ' cm-dragging' : '') + (planned ? ' cm-planned' : '') + (node.inferred || node.status === 'inferred' ? ' cm-inferred' : '') + (node.stale ? ' cm-stale' : '')
      let srcText = ''
      if (node.source && node.source.path) {
        const range = formatLines(node.source.startLine, node.source.endLine)
        srcText = basename(node.source.path) + (range ? ':' + range.replace('L', '') : '')
      } else if (planned && node.file) {
        srcText = node.file
      }
      const srcCls = srcText ? '' : planned ? ' cm-node-src-planned' : ' cm-node-src-none'
      const srcLabel = srcText || (planned ? t('node.planned') : t('node.noSource'))
      const symbol = (node.source && node.source.symbol) || node.symbol || ''
      const scale = zoom > 0 ? zoom : 1
      const onPointerDown = (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: p.x, y: p.y, moved: false }
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      }
      const onPointerMove = (e) => {
        const d = dragRef.current
        if (!d || d.pointerId !== e.pointerId) return
        const dx = (e.clientX - d.startX) / scale
        const dy = (e.clientY - d.startY) / scale
        if (!d.moved) {
          // a small dead zone keeps normal clicks from micro-moving a node
          if (Math.hypot(dx, dy) * scale < 5) return
          d.moved = true
          setDragging(true)
          if (onHover) onHover(node.id)
        }
        if (onMove) onMove(node.id, Math.min(Math.max(d.x + dx, 8), 6000), Math.min(Math.max(d.y + dy, 8), 6000))
      }
      const endDrag = (e) => {
        const d = dragRef.current
        if (!d || d.pointerId !== e.pointerId) return
        dragRef.current = null
        try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
        if (d.moved) {
          suppressClick.current = true
          // browsers fire click right after pointerup; clear the guard even if they do not
          setTimeout(() => { suppressClick.current = false }, 0)
          setDragging(false)
        }
      }
      const onClick = () => {
        if (suppressClick.current) { suppressClick.current = false; return }
        onSelect(node.id)
      }
      return h('button', {
        type: 'button', className: cls,
        style: { left: p.x, top: p.y, width: props.w, height: props.h },
        onClick, onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag,
        onMouseEnter: () => { if (onHover && !(dragRef.current && dragRef.current.moved)) onHover(node.id) },
        onMouseLeave: () => { if (onHover && !(dragRef.current && dragRef.current.moved)) onHover(null) },
        'aria-pressed': selected ? 'true' : 'false',
        title: node.label + (symbol ? ' · ' + symbol : '') + ' · ' + t('node.dragHint'),
      },
      h('span', { className: 'cm-node-top' },
        h('span', { className: 'cm-node-kind' }, t('kind.' + (node.kind || 'step'))),
        node.stale ? h('span', { className: 'cm-node-flag' }, t('node.staleShort'))
          : planned ? h('span', { className: 'cm-node-flag cm-node-flag-planned' }, t('node.planned'))
            : (node.inferred || node.status === 'inferred')
              ? h('span', { className: 'cm-node-flag' }, t('node.inferredShort'))
              : h('span', { className: 'cm-node-dot', title: t('status.verified') })
      ),
      h('span', { className: 'cm-node-label' }, node.label),
      symbol ? h('span', { className: 'cm-node-symbol', title: symbol }, symbol) : null,
      h('span', { className: 'cm-node-src' + srcCls }, srcLabel))
    }

    function Inspector(props) {
      const { node, map, compact, onClose, onOpenCode, onSelect, t } = props
      const byId = new Map(map.nodes.map((n) => [n.id, n]))
      const up = map.edges.filter((e) => e.to === node.id && byId.has(e.from)).map((e) => ({ edge: e, node: byId.get(e.from) }))
      const down = map.edges.filter((e) => e.from === node.id && byId.has(e.to)).map((e) => ({ edge: e, node: byId.get(e.to) }))
      const stale = !!node.stale
      const planned = node.status === 'design'
      const statusKey = stale ? 'status.stale' : (node.status === 'verified' ? 'status.verified' : (node.status === 'file' ? 'status.file' : (planned ? 'status.design' : 'status.inferred')))
      const pillCls = 'cm-status-pill ' + (stale ? 'cm-stale' : (node.status === 'verified' ? 'cm-verified' : (node.status === 'file' ? 'cm-file' : (planned ? 'cm-design' : 'cm-inferred'))))
      const src = node.source
      const symbol = (src && src.symbol) || node.symbol || ''
      const plannedFile = !src && planned ? (node.file || '') : ''
      const signature = node.signature || ''
      const spec = Array.isArray(node.spec) ? node.spec : []
      const specList = spec.length ? h('div', { className: 'cm-insp-spec' }, ...spec.map((point, i) => h('div', { key: i, className: 'cm-insp-spec-item' },
        h('span', { className: 'cm-insp-bullet' }, '•'), h('span', null, point)))) : null
      const plannedBlock = planned && !src ? h('div', { className: 'cm-insp-section' },
        h('div', { className: 'cm-insp-kicker' }, t('inspector.plannedTitle')),
        (plannedFile || symbol || signature) ? h('div', { className: 'cm-insp-src', title: plannedFile || symbol || '' },
          plannedFile ? h('span', { className: 'cm-insp-src-path' }, plannedFile) : null,
          symbol ? h('span', { className: 'cm-insp-src-meta' }, t('inspector.symbol') + ' · ' + symbol) : null,
          signature ? h('span', { className: 'cm-insp-src-meta cm-insp-sig', title: t('inspector.signature') }, signature) : null
        ) : null,
        specList
      ) : null
      const extraBlock = src && (signature || specList) ? h('div', { className: 'cm-insp-section' },
        h('div', { className: 'cm-insp-kicker' }, t('inspector.details')),
        signature ? h('div', { className: 'cm-insp-text cm-insp-sig', title: t('inspector.signature') }, signature) : null,
        specList
      ) : null
      const related = (title, items) => items.length === 0 ? null : h('div', { className: 'cm-insp-section' },
        h('div', { className: 'cm-insp-kicker' }, title),
        h('div', { className: 'cm-related' }, ...items.map(({ edge, node: other }) => h('button', {
          key: title + other.id + edge.label, type: 'button', className: 'cm-related-item',
          onClick: () => onSelect(other.id), title: other.label,
        },
        h('span', { className: 'cm-related-arrow' }, '↗'),
        h('span', { className: 'cm-related-label' }, other.label),
        edge.label ? h('span', { className: 'cm-related-edge' }, edge.label) : null))))
      return h('aside', { className: 'cm-inspector' + (compact ? ' cm-sheet' : ''), 'aria-label': node.label },
        h('div', { className: 'cm-insp-head' },
          h('div', { className: 'cm-insp-heading' },
            h('div', { className: 'cm-insp-title' }, node.label),
            h('span', { className: pillCls }, stale ? h(WarnIcon, { size: 10 }) : (node.status === 'verified' ? h(CheckIcon, { size: 10 }) : null), t(statusKey))
          ),
          h('button', { type: 'button', className: 'cm-icon-btn', onClick: onClose, title: t('inspector.close'), 'aria-label': t('inspector.close') }, h(CloseIcon))
        ),
        h('div', { className: 'cm-insp-body' },
          h('div', { className: 'cm-insp-section' },
            h('div', { className: 'cm-insp-kicker' }, t('inspector.what')),
            h('div', { className: 'cm-insp-text' + (node.detail ? '' : ' cm-muted') }, node.detail || t('inspector.noDetail'))
          ),
          plannedBlock,
          h('div', { className: 'cm-insp-section' },
            h('div', { className: 'cm-insp-kicker' }, t('inspector.source')),
            src ? h('div', { className: 'cm-insp-src' },
              h('span', { className: 'cm-insp-src-path' }, src.path),
              h('span', { className: 'cm-insp-src-meta' }, [
                src.startLine != null ? formatLines(src.startLine, src.endLine) : null,
                src.symbol ? t('code.symbol', { name: src.symbol }) : null,
                src.lineCount ? '共 ' + src.lineCount + ' 行' : null,
              ].filter(Boolean).join(' · '))
            ) : h('div', { className: 'cm-insp-text cm-muted' }, t(planned ? 'inspector.plannedNote' : 'inspector.noSource')),
            src ? h('div', { className: 'cm-insp-actions' },
              h('button', { type: 'button', className: 'cm-btn cm-btn-primary', onClick: () => onOpenCode(node) }, h(CodeIcon, { size: 13 }), t('inspector.openCode'))
            ) : null
          ),
          extraBlock,
          related(t('inspector.upstream'), up),
          related(t('inspector.downstream'), down)
        )
      )
    }

    function EmptyState(props) {
      const { t, kind } = props
      return h('div', { className: 'cm-empty' },
        h('svg', { className: 'cm-empty-art', viewBox: '0 0 168 106', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 54, y: 6, width: 60, height: 20, rx: 6, className: 'cm-art-node cm-art-accent' }),
          h('rect', { x: 12, y: 44, width: 60, height: 20, rx: 6, className: 'cm-art-node' }),
          h('rect', { x: 96, y: 44, width: 60, height: 20, rx: 6, className: 'cm-art-node' }),
          h('rect', { x: 54, y: 82, width: 60, height: 20, rx: 6, className: 'cm-art-node cm-art-accent' }),
          h('path', { d: 'M84 26v10M84 36H42v8M84 36h42v8M42 64v8h42v10M126 64v8h-42', className: 'cm-art-line' })
        ),
        h('div', { className: 'cm-empty-title' }, kind === 'error' ? t('loadError', { msg: props.message || '' }) : kind === 'loading' ? t('loading') : t('empty.title')),
        kind === 'empty' ? h('div', { className: 'cm-empty-text' }, t('empty.text')) : null,
        kind === 'empty' ? h('div', { className: 'cm-empty-hint' }, t('empty.hint')) : null
      )
    }

    function HistoryMenu(props) {
      const { st, sessionId, t } = props
      if (!st.showHistory) return null
      const items = st.history || []
      return h('div', { className: 'cm-history-pop', role: 'menu', onMouseLeave: () => st.showHistory && toggleHistory(sessionId) },
        h('div', { className: 'cm-insp-kicker', style: { padding: '4px 8px 2px' } }, t('history.title')),
        items.length === 0 ? h('div', { className: 'cm-history-meta', style: { padding: '6px 8px' } }, '—') : null,
        items.map((m) => {
          const current = st.activeMap && st.activeMap.id === m.id
          return h('button', { key: m.id, type: 'button', className: 'cm-history-item' + (current ? ' cm-current' : ''), role: 'menuitemradio', 'aria-checked': current ? 'true' : 'false', onClick: () => selectMap(sessionId, m.id) },
            h('span', { className: 'cm-history-title' }, m.title, m.mode === 'design' ? h('span', { className: 'cm-history-now' }, t('history.design')) : null, current ? h('span', { className: 'cm-history-now' }, t('history.current')) : null),
            h('span', { className: 'cm-history-meta' }, t('history.meta', { n: m.nodeCount, time: formatTime(m.createdAt) })))
        })
      )
    }

    function MapPanel(props) {
      const t = currentT()
      const sessionId = props.sessionId || ''
      const st = useMapState(sessionId)
      const right = props._right || null
      const rootRef = useRef(null)
      const wrapRef = useRef(null)
      const [rootW, setRootW] = useState(0)
      const [wrapW, setWrapW] = useState(0)
      const [hoverId, setHoverId] = useState(null)
      const panRef = useRef(null)
      const [grabbing, setGrabbing] = useState(false)

      useEffect(() => {
        if (typeof ResizeObserver === 'undefined') return undefined
        const targets = [[rootRef, setRootW], [wrapRef, setWrapW]]
        const ros = []
        for (const [ref, setter] of targets) {
          const el = ref.current
          if (!el) continue
          const ro = new ResizeObserver(() => setter(el.clientWidth))
          ro.observe(el)
          setter(el.clientWidth)
          ros.push(ro)
        }
        return () => { for (const ro of ros) ro.disconnect() }
      }, [st.activeMap ? st.activeMap.id : '', st.loaded])

      const map = st.activeMap
      const overrides = map ? st.positions[map.id] : null
      const layout = useMemo(() => map ? layoutFlow(map.nodes, map.edges, overrides) : null, [map, overrides])
      const compact = rootW > 0 && rootW < 660
      const fitZoom = layout ? clamp((Math.max(wrapW, 200) - 10) / layout.width, 0.45, 1) : 1
      const zoom = st.zoom != null ? clamp(st.zoom, 0.4, 1.6) : fitZoom
      const selected = map && st.selectedId ? map.nodes.find((n) => n.id === st.selectedId) || null : null
      const staleCount = map && map.drift ? map.drift.staleNodeIds.length : 0
      const counts = map ? map.counts : null
      const hasCustom = !!(overrides && Object.keys(overrides).length)
      // Focus = hovered node, else the selected node. Incident edges stay bright; everything else fades.
      const focusId = hoverId && map && map.nodes.some((n) => n.id === hoverId) ? hoverId
        : (st.selectedId && map && map.nodes.some((n) => n.id === st.selectedId) ? st.selectedId : null)
      const focus = useMemo(() => {
        if (!focusId || !layout) return null
        const nodes = new Set([focusId])
        const edges = new Set()
        for (const e of layout.edges) {
          if (e.from === focusId || e.to === focusId) { edges.add(e.index); nodes.add(e.from); nodes.add(e.to) }
        }
        return { nodeId: focusId, nodes, edges }
      }, [focusId, layout])

      useEffect(() => {
        if (!st.showHistory) return undefined
        const close = () => { if (getState(sessionId).showHistory) { toggleHistory(sessionId) } }
        const onKey = (e) => { if (e.key === 'Escape') close() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [st.showHistory, sessionId])

      useEffect(() => {
        if (!selected) return undefined
        const onKey = (e) => {
          if (e.key !== 'Escape') return
          const target = e.target
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
          const cur = getState(sessionId)
          if (cur.selectedId) { cur.selectedId = null; notify(sessionId) } else if (cur.showHistory) { cur.showHistory = false; notify(sessionId) }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [!!selected, st.showHistory, sessionId])

      const onOpenCode = useCallback((node) => {
        if (map && node) openCodeTab(right, sessionId, map, node)
      }, [map && map.id, sessionId, right])

      // Panning: drag on empty canvas scrolls the viewport; node cards handle their own drag.
      const onWrapPointerDown = (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        if (e.target && e.target.closest && e.target.closest('.cm-node')) return
        const el = wrapRef.current
        if (!el) return
        panRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
        setGrabbing(true)
        try { el.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      }
      const onWrapPointerMove = (e) => {
        const p = panRef.current
        if (!p || p.pointerId !== e.pointerId) return
        const el = wrapRef.current
        if (!el) return
        el.scrollLeft = p.left - (e.clientX - p.x)
        el.scrollTop = p.top - (e.clientY - p.y)
      }
      const onWrapPointerEnd = (e) => {
        const p = panRef.current
        if (!p || p.pointerId !== e.pointerId) return
        panRef.current = null
        setGrabbing(false)
        try { if (wrapRef.current) wrapRef.current.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
      }

      const toolbar = map ? h('div', { className: 'cm-toolbar' },
        h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => setZoom(sessionId, clamp(zoom - 0.1, 0.4, 1.6)), title: t('toolbar.zoomOut'), 'aria-label': t('toolbar.zoomOut') }, h(MinusIcon)),
        h('span', { className: 'cm-zoom-label', 'aria-hidden': true }, Math.round(zoom * 100) + '%'),
        h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => setZoom(sessionId, clamp(zoom + 0.1, 0.4, 1.6)), title: t('toolbar.zoomIn'), 'aria-label': t('toolbar.zoomIn') }, h(PlusIcon)),
        h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => setZoom(sessionId, null), title: t('toolbar.fit'), 'aria-label': t('toolbar.fit'), disabled: st.zoom == null ? false : Math.abs(zoom - fitZoom) < 0.005 }, h(FitIcon)),
        hasCustom ? h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => resetLayout(sessionId, map.id), title: t('toolbar.tidy'), 'aria-label': t('toolbar.tidy') }, h(TidyIcon)) : null,
        st.history && st.history.length > 1 ? h('span', { className: 'cm-tool-sep', 'aria-hidden': true }) : null,
        st.history && st.history.length > 1 ? h('div', { className: 'cm-history' },
          h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => toggleHistory(sessionId), title: t('toolbar.history'), 'aria-label': t('toolbar.history'), 'aria-expanded': st.showHistory ? 'true' : 'false' }, h(ClockIcon)),
          h(HistoryMenu, { st, sessionId, t })
        ) : null
      ) : null

      const body = []
      body.push(h('div', { key: 'topbar', className: 'cm-topbar' },
        h('div', { className: 'cm-topbar-title' }, h(MapIcon, { size: 15 }), h('span', null, t('tab.title')), map ? h('span', { className: 'cm-topbar-sub' }, map.title) : null),
        toolbar))

      if (st.error) {
        body.push(h('div', { key: 'err', className: 'cm-error-banner', role: 'alert' },
          h('span', null, t('loadError', { msg: st.error })),
          h('button', { type: 'button', className: 'cm-btn cm-btn-sm', onClick: () => refresh(sessionId) }, t('error.retry'))))
      }

      if (!st.loaded && !map) {
        body.push(h('div', { key: 'loading', className: 'cm-loading' }, t('loading')))
      } else if (!map) {
        body.push(h('div', { key: 'empty', style: { display: 'flex', flex: 1, minHeight: 0 } }, h(EmptyState, { t, kind: st.error ? 'error' : 'empty', message: st.error })))
      } else {
        body.push(h('div', { key: 'head', className: 'cm-map-head' },
          h('div', { className: 'cm-map-title-row' },
            h('h2', { className: 'cm-map-title' }, map.title),
            h('span', { className: 'cm-kind-badge' }, map.mode === 'design' ? t('mode.design') : t('kind.' + (map.kind || 'flow')))),
          map.summary ? h('p', { className: 'cm-map-summary' }, map.summary) : null,
          h('div', { className: 'cm-map-meta' },
            h('span', null, t('meta.nodes', { n: counts.total })),
            counts.verified ? h('span', { className: 'cm-meta-dot' }, '·') : null,
            counts.verified ? h('span', null, t('meta.verified', { n: counts.verified })) : null,
            counts.inferred ? h('span', { className: 'cm-meta-dot' }, '·') : null,
            counts.inferred ? h('span', null, t('meta.inferred', { n: counts.inferred })) : null,
            counts.design ? h('span', { className: 'cm-meta-dot' }, '·') : null,
            counts.design ? h('span', null, t('meta.planned', { n: counts.design })) : null,
            h('span', { className: 'cm-meta-dot' }, '·'),
            h('span', null, t('meta.created', { time: formatTime(map.createdAt) })))
        ))
        if (staleCount > 0) {
          body.push(h('div', { key: 'stale', className: 'cm-stale-banner', role: 'status' },
            h(WarnIcon, { size: 13 }),
            h('span', null, t('stale.banner', { n: staleCount }))))
        }
        body.push(h('div', { key: 'body', className: 'cm-body' },
          h('div', {
            className: 'cm-canvas-wrap' + (grabbing ? ' cm-grabbing' : ''),
            ref: wrapRef, tabIndex: -1, title: t('canvas.panHint'),
            onPointerDown: onWrapPointerDown, onPointerMove: onWrapPointerMove,
            onPointerUp: onWrapPointerEnd, onPointerCancel: onWrapPointerEnd,
          },
            layout && layout.nodes.length ? h('div', { className: 'cm-canvas-box', style: { width: Math.round(layout.width * zoom), height: Math.round(layout.height * zoom), margin: '0 auto' } },
              h('div', { className: 'cm-canvas', style: { width: layout.width, height: layout.height, transform: 'scale(' + zoom.toFixed(3) + ')' } },
                h('svg', { className: 'cm-edges', width: layout.width, height: layout.height, viewBox: '0 0 ' + layout.width + ' ' + layout.height, 'aria-hidden': true },
                  h('defs', null,
                    ['normal', 'error', 'async'].map((k) => h('marker', { key: k, id: 'cm-arrow-' + k, viewBox: '0 0 10 8', refX: 8.6, refY: 4, markerWidth: 8, markerHeight: 8, orient: 'auto-start-reverse' },
                      h('path', { d: 'M0 0 L10 4 L0 8 Z', className: 'cm-arrow-' + k })))
                  ),
                  layout.edges.map((e) => {
                    const hot = !!(focus && focus.edges.has(e.index))
                    const dimEdge = !!(focus && !hot)
                    return h('path', {
                      key: 'e' + e.index, d: e.d,
                      className: 'cm-edge cm-edge-' + e.kind + (hot ? ' cm-hot' : '') + (dimEdge ? ' cm-dim' : ''),
                      markerEnd: dimEdge ? undefined : 'url(#cm-arrow-' + e.kind + ')',
                    })
                  })
                ),
                layout.edges.filter((e) => e.label).map((e) => {
                  const hot = !!(focus && focus.edges.has(e.index))
                  return h('span', {
                    key: 'l' + e.index,
                    className: 'cm-edge-label' + (e.kind === 'error' ? ' cm-edge-label-error' : '') + (hot ? ' cm-hot' : (focus ? ' cm-dim' : '')),
                    style: { left: e.labelX, top: e.labelY },
                  }, e.label)
                }),
                layout.nodes.map((n) => h(NodeCard, {
                  key: n.id, node: n, w: layout.nodeW, h: layout.nodeH, t, zoom,
                  selected: st.selectedId === n.id,
                  dim: !!(focus && !focus.nodes.has(n.id)),
                  onSelect: (id) => selectNode(sessionId, id),
                  onMove: (id, x, y) => moveNode(sessionId, map.id, id, x, y),
                  onHover: (id) => setHoverId(id),
                }))
              )
            ) : h('div', { className: 'cm-empty' }, h('div', { className: 'cm-empty-title' }, t('empty.title')))
          ),
          selected ? h(Inspector, {
            node: selected, map, compact, t,
            onClose: () => { getState(sessionId).selectedId = null; notify(sessionId) },
            onOpenCode,
            onSelect: (id) => { const cur = getState(sessionId); cur.selectedId = id; notify(sessionId) },
          }) : null,
          selected && compact ? h('button', { type: 'button', className: 'cm-sheet-backdrop', 'aria-label': t('inspector.close'), onClick: () => { getState(sessionId).selectedId = null; notify(sessionId) } }) : null
        ))
      }
      return h('div', { className: 'cm-root', ref: rootRef }, ...body)
    }

    // ───────────────────────── source page ─────────────────────────
    function CodePanel(props) {
      const t = currentT()
      const info = props.useTabInfo ? props.useTabInfo() : null
      const params = (info && info.tab && info.tab.navigation && info.tab.navigation.params) || {}
      const sessionId = props.sessionId || params.sessionId || ''
      const mapId = params.mapId || ''
      const filePath = params.path || ''
      const startLine = Number.isInteger(params.startLine) && params.startLine > 0 ? params.startLine : null
      const endLine = Number.isInteger(params.endLine) && params.endLine > 0 ? params.endLine : startLine
      const symbol = typeof params.symbol === 'string' ? params.symbol : ''
      const right = props._right || null
      const scrollRef = useRef(null)
      const [state, setState] = useState({ loading: true, error: '', data: null })
      const [reloadKey, setReloadKey] = useState(0)

      useEffect(() => {
        let alive = true
        if (!sessionId || !filePath) { setState({ loading: false, error: '缺少文件路径', data: null }); return undefined }
        setState({ loading: true, error: '', data: null })
        const q = new URLSearchParams({ sessionId, mapId, path: filePath })
        api('/file?' + q.toString()).then((d) => {
          if (alive) setState({ loading: false, error: '', data: d })
        }).catch((e) => {
          if (alive) setState({ loading: false, error: String((e && e.message) || e), data: null })
        })
        return () => { alive = false }
      }, [sessionId, mapId, filePath, reloadKey])

      const data = state.data
      const lines = useMemo(() => data ? String(data.text || '').split(/\r?\n/) : [], [data])
      const win = useMemo(() => data ? codeWindow(lines.length, startLine, endLine) : null, [data, lines.length, startLine, endLine])

      useEffect(() => {
        if (!data || startLine == null) return undefined
        let raf = 0
        let raf2 = 0
        raf = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            const box = scrollRef.current
            if (!box) return
            const el = box.querySelector('[data-cm-target="1"]')
            if (!el) return
            const top = el.offsetTop - Math.round(box.clientHeight * 0.3)
            box.scrollTop = Math.max(0, top)
          })
        })
        return () => { cancelAnimationFrame(raf); cancelAnimationFrame(raf2) }
      }, [data, startLine, endLine, reloadKey])

      const back = () => openMapTab(right, sessionId)
      const head = h('div', { className: 'cm-code-head' },
        h('button', { type: 'button', className: 'cm-back-btn', onClick: back, title: t('code.back') }, h(BackIcon, { size: 12 }), t('code.back')),
        h('div', { className: 'cm-code-file' },
          h('div', { className: 'cm-code-name' }, basename(filePath) || '—'),
          h('div', { className: 'cm-code-path', title: filePath }, dirnameOf(filePath) || filePath || '—')),
        h('div', { className: 'cm-code-badges' },
          startLine != null ? h('span', { className: 'cm-code-chip' }, formatLines(startLine, endLine)) : null,
          symbol ? h('span', { className: 'cm-code-chip cm-mute', title: symbol }, symbol) : null,
          data && data.stale ? h('span', { className: 'cm-code-chip cm-warn', title: t('code.stale') }, t('node.staleShort')) : null)
      )

      if (state.loading) {
        return h('div', { className: 'cm-code-root' }, head, h('div', { className: 'cm-code-state' }, t('code.loading')))
      }
      if (state.error || !data) {
        return h('div', { className: 'cm-code-root' }, head,
          h('div', { className: 'cm-code-state' },
            h('div', null, t('code.error', { msg: state.error || '—' })),
            h('button', { type: 'button', className: 'cm-btn cm-btn-sm', onClick: () => setReloadKey((n) => n + 1) }, t('error.retry'))))
      }

      const from = win ? win.from : 1
      const to = win ? win.to : lines.length
      const rows = []
      if (win && win.clippedTop) rows.push(h('div', { key: 'gap-top', className: 'cm-gap' }, t('code.clippedTop', { n: from - 1, total: lines.length })))
      for (let ln = from; ln <= to; ln++) {
        const text = lines[ln - 1] == null ? '' : lines[ln - 1]
        const isTarget = startLine != null && ln >= startLine && ln <= (endLine || startLine)
        const isFirst = startLine != null && ln === startLine
        const toks = tokenizeLine(text, data.language)
        rows.push(h('div', {
          key: ln, className: 'cm-code-line' + (isTarget ? ' cm-code-hl' : ''), 'data-cm-target': isFirst ? '1' : undefined, 'data-line': ln,
        },
        h('span', { className: 'cm-ln', 'aria-hidden': true }, ln),
        h('span', { className: 'cm-lc' }, toks.length ? toks.map((tk, i) => tk.t === 'txt' ? tk.s : h('span', { key: i, className: 'cm-tok-' + tk.t }, tk.s)) : '')))
      }
      if (win && win.clippedBottom) rows.push(h('div', { key: 'gap-bottom', className: 'cm-gap' }, t('code.clippedBottom', { n: lines.length - to, total: lines.length })))

      return h('div', { className: 'cm-code-root' },
        head,
        data.stale ? h('div', { className: 'cm-code-note', role: 'status' }, t('code.stale')) : null,
        h('div', { className: 'cm-code-scroll', ref: scrollRef, tabIndex: 0, role: 'region', 'aria-label': basename(filePath) || t('tab.fileTitle') }, ...rows)
      )
    }

    // ───────────────────────── small chrome components ─────────────────────────
    function MapWatcher(props) {
      const sessionId = props.sessionId || ''
      const st = useMapState(sessionId)
      const right = props._right || null
      const t = currentT()
      const openedRef = useRef('')

      useEffect(() => {
        const activeId = st.activeId
        if (!sessionId || !activeId) { if (!activeId) openedRef.current = ''; return }
        const key = sessionId + ':' + activeId
        if (openedRef.current === key) return
        openedRef.current = key
        let seen = false
        try { seen = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('cm-auto-opened:' + activeId) === '1' } catch { /* ignore */ }
        if (seen) return
        try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('cm-auto-opened:' + activeId, '1') } catch { /* ignore */ }
        openMapTab(right, sessionId)
      }, [st.activeId, sessionId, right])

      if (!st.activeMap) return null
      const stale = st.activeMap.drift && st.activeMap.drift.staleNodeIds && st.activeMap.drift.staleNodeIds.length > 0
      return h('div', { className: 'cm-dock' },
        h('button', { type: 'button', className: 'cm-chip', onClick: () => openMapTab(right, sessionId), title: t('dock.open') },
          h(MapIcon, { size: 13 }),
          h('span', { className: 'cm-chip-title' }, t('dock.label')),
          h('span', { className: 'cm-chip-sep', style: { opacity: .5 } }, '·'),
          h('span', { className: 'cm-chip-map' }, st.activeMap.title),
          stale ? h('span', { className: 'cm-chip-stale' }, t('dock.stale')) : null))
    }

    function HeaderButton(props) {
      const t = currentT()
      const sessionId = props.sessionId || ''
      const st = useMapState(sessionId)
      const right = props._right || null
      return h('button', {
        type: 'button', className: 'cm-header-btn' + (st.activeMap ? ' cm-has' : ''),
        title: t('header.title'), 'aria-label': t('header.title'),
        onClick: () => openMapTab(right, sessionId),
      },
      h(MapIcon, { size: 14 }),
      h('span', null, t('header.label')),
      st.activeMap ? h('span', { className: 'cm-header-dot', 'aria-hidden': true }) : null)
    }

    // ───────────────────────── registration ─────────────────────────
    function apply(ctx) {
      const styleDispose = injectStyles()
      const slots = ctx.slots || (typeof ctx.get === 'function' ? ctx.get('slots') : null)
      if (!slots || typeof slots.inject !== 'function') { styleDispose(); return }
      const right = ctx.sidebarRight || (typeof ctx.get === 'function' ? ctx.get('sidebarRight') : null)
      const tabs = ctx.sidebarRightTabs || (typeof ctx.get === 'function' ? ctx.get('sidebarRightTabs') : null)

      if (tabs && typeof tabs.register === 'function') {
        ctx.effect(() => {
          try {
            return tabs.register({
              id: MAP_ID, kind: MAP_KIND, multiple: false, keepMounted: true,
              title: () => currentT()('tab.title'),
              guide: [{
                id: 'code-map',
                order: 55,
                title: () => currentT()('guide.title'),
                description: () => currentT()('guide.description'),
              }],
            })
          } catch { return () => {} }
        }, 'code-map: map tab type')
        ctx.effect(() => {
          try {
            return tabs.register({
              id: FILE_ID, kind: FILE_KIND, multiple: true, keepMounted: false,
              title: () => currentT()('tab.fileTitle'),
            })
          } catch { return () => {} }
        }, 'code-map: file tab type')
      }

      ctx.effect(() => slots.inject('sidebar.right.pane.tab', () => slots.register({
        name: 'sidebar.right.pane.tab', key: MAP_ID, inject: () => ({ _right: right }),
      }, MapPanel)), 'code-map: map tab body')
      ctx.effect(() => slots.inject('sidebar.right.pane.tab.title', () => slots.register({
        name: 'sidebar.right.pane.tab.title', key: MAP_ID,
      }, MapTitle)), 'code-map: map tab title')
      ctx.effect(() => slots.inject('sidebar.right.pane.tab', () => slots.register({
        name: 'sidebar.right.pane.tab', key: FILE_ID, inject: () => ({ _right: right }),
      }, CodePanel)), 'code-map: file tab body')
      ctx.effect(() => slots.inject('sidebar.right.pane.tab.title', () => slots.register({
        name: 'sidebar.right.pane.tab.title', key: FILE_ID,
      }, CodeTitle)), 'code-map: file tab title')

      // always-mounted per-session watcher: polls state and auto-opens new maps; shows a chip when a map exists
      ctx.effect(() => slots.inject('conversation.composer.dock', () => slots.register({
        name: 'conversation.composer.dock', id: 'code-map-chip', order: 96,
        label: () => currentT()('dock.label'),
        inject: () => ({ _right: right }),
      }, MapWatcher)), 'code-map: composer chip')
      ctx.effect(() => slots.inject('conversation.session.header.utilities', () => slots.register({
        name: 'conversation.session.header.utilities', id: 'code-map-open', order: 95,
        label: () => currentT()('header.label'),
        inject: () => ({ _right: right }),
      }, HeaderButton)), 'code-map: header button')
      ctx.effect(() => styleDispose, 'code-map: styles')
    }

    const exports = {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply,
      __cm: {
        makeT, basename, dirnameOf, formatTime, formatLines, layoutFlow, roundedPath, tokenizeLine, codeWindow,
        openMapTab, openCodeTab, getState, refresh, selectNode, selectMap, setZoom, toggleHistory, moveNode, resetLayout,
        MAP_KIND, MAP_ID, FILE_KIND, FILE_ID, API_BASE,
      },
    }
    return exports
  },
})
