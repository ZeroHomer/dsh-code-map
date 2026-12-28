/**
 * dsh-code-map — host half.
 *
 * 1. Registers the `show_code_map` tool: the model sends a small flow map
 *    (nodes + edges, each grounded in real source positions). The host
 *    validates every path/line/symbol against the session workspace, stores
 *    the map under DSH_HOME/code-map/sessions, and the client opens it in the
 *    right sidebar.
 * 2. Injects a short system-prompt section telling the model when and how to
 *    draw a code map (read first, citable sources, mark guesses).
 * 3. Loopback-only REST routes used by the client half:
 *      GET /api/dsh-code-map/state?sessionId=  → active map + history + drift
 *      GET /api/dsh-code-map/file?sessionId=&mapId=&path= → source text
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildMap, computeDrift, publicMap, metaOf, countNodes, hashText, designSlug, renderDesignMarkdown, LIMITS } from './core.js'

export const name = 'code-map'
export const inject = ['tools', 'webServer', 'systemPrompt']

const API_BASE = '/api/dsh-code-map'
const MAX_FILE_BYTES = 1.5 * 1024 * 1024

const GUIDANCE = `【代码地图】当用户问「XXX 功能/流程是怎么实现的」「调用链是什么」「某状态怎么流转」「画个流程图/代码地图」之类、需要弄清一段实现时：先读相关代码，再用 show_code_map 生成右侧可点击的代码地图（点节点直接看对应源码）。简单的一句话问答不需要画图。

【事前设计】用户说「画个设计图 / 先设计一下流程 / 规划一下再做 / 还没写代码，先把流程画出来」时，同样调用 show_code_map，但传 mode:"design"：节点可以不带 source（状态是「待实现」，不需要写 inferred:true），已有可复用的代码位置也可以照常给 source。每个设计节点尽量写清落点：symbol 填计划函数/类名（如 formatReadout）、file 填计划文件路径（如 src/readout.ts）、signature 填签名/接口（如 formatReadout(view): string）、spec 填实现要点或验收点（字符串数组，最多 6 条）；这些会直接显示在节点卡片、说明面板和生成的 Markdown 里，detail 保持一句话概述。设计图会额外保存一份到当前工作目录的 docs/code-map/<标题>.md（Mermaid 流程图 + 步骤说明，含函数名/文件/签名/要点）和同名 .json，随 Git 提交，跨会话可读。实现完成后再用 mode:"design" 提交一次、给节点补上 source，同一个设计文档会被覆盖更新，带源码的节点就能点开跳转。

写图的硬要求（版面要清爽：线少、不交叉、不重叠）：
- 每个节点必须能对回真实代码：source.path 是相对当前会话工作目录的路径；有函数/类/方法名就带上 symbol（source.symbol 或节点顶层 symbol，会显示在节点卡片上），并尽量同时给刚读到的 startLine/endLine。没在源码里找到依据的步骤不要编路径或行号：要么删掉，要么省略 source 并设 inferred:true。
- 画成一条自上而下的主链：主链节点尽量只有 1 个上游、1 个下游；只有 decision 节点才分叉（最多 2 条出边，如「是/否」），分支尽快汇合或结束。不要画多个节点都指向同一个深处节点的「扇入蜘蛛网」——例如把拖拽、滚轮、键盘、按钮分别画成 4 个节点再各拉一条长线汇到主循环；应合并成一个「用户交互」节点（或串成一条线）再指过去。
- 控制规模（硬限制，超过会被拒绝）：节点 5–10 个为宜（最多 ${LIMITS.maxNodes}）；总连线不超过「节点数 + 2」；每个节点入边 ≤ 2、出边 ≤ 2。关系画不下就合并节点，或把次要关系（谁影响谁、谁读取谁）写进节点 detail，不要都画成线。
- 长线和回边是版面变乱的主因：跨层的长线和回边加起来尽量不超过 2 条（比如只留一条「下一帧」回边）；不要让多个节点各自拉长线去同一个节点。
- 边上的 label 只给判断分支的边（如「是」「否」「失败」），一张图最多 4 条边带 label、每条不超过 6 字；普通流转不写 label。
- 节点 label 简短（不超过 12 字），detail 一句话（不超过 60 字）；只画与这个问题相关的主链。kind：entry 入口 · step 普通步骤 · decision 判断/分支 · store 存储/数据 · async 异步/消息 · external 外部系统 · end 结束/返回。edge.kind：normal 正常流转 · error 失败分支 · async 异步。
- 图标题 title 简短（如「订单超时取消」），summary 一句话说清这个功能做什么。全部用用户提问时使用的语言。
- 工具会核对文件、行号、symbol 以及连线密度（总边数、每点入/出度）；失败会返回具体问题，按提示合并或删减后重新调用。成功后右侧会自动打开地图，聊天里用一两句话说明即可，不要重复贴大段流程。`

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  })
  res.end(payload)
}

/** Same loopback + same-origin guard the typing-coding plugin uses. */
function isLoopbackRequest(req) {
  const a = req.socket?.remoteAddress
  if (a !== '127.0.0.1' && a !== '::1' && a !== '::ffff:127.0.0.1') return false
  const host = req.headers?.host
  if (typeof host !== 'string' || host === '') return false
  let hostUrl
  try { hostUrl = new URL('http://' + host) } catch { return false }
  const hn = hostUrl.hostname
  if (hn !== '127.0.0.1' && hn !== 'localhost' && hn !== '[::1]') return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  if (String(origin) === 'null') return false
  try { return new URL(origin).host === hostUrl.host } catch { return false }
}

const IO = {
  readFileSync: (file, enc) => fs.readFileSync(file, enc),
  statSync: (file) => fs.statSync(file),
}

function sessionsDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'code-map', 'sessions')
}

function sessionFile(sessionId) {
  return path.join(sessionsDir(), String(sessionId).replace(/[^A-Za-z0-9_-]/g, '_') + '.json')
}

function extensionOf(p) {
  const m = /\.([A-Za-z0-9]+)$/.exec(p || '')
  return m ? m[1].toLowerCase() : 'text'
}

function renderResult(_args, value) {
  const kindLabel = value.mode === 'design' ? '设计图' : '代码地图'
  const detail = []
  if (value.verified) detail.push(`${value.verified} 个已核验源码位置`)
  if (value.fileOnly) detail.push(`${value.fileOnly} 个仅定位到文件`)
  if (value.planned) detail.push(`${value.planned} 个待实现`)
  if (value.inferred) detail.push(`${value.inferred} 个标注为推断`)
  const head = `已生成${kindLabel}《${value.title}》：${value.nodes} 个节点` + (detail.length ? `（${detail.join('，')}）` : '') + `，${value.edges} 条连线。`
  const repo = value.repoDoc ? `设计文档已写入 ${value.repoDoc}（同目录 ${value.repoJson}）。` : ''
  const warn = value.repoWarning ? `（设计文档写入工作目录失败：${value.repoWarning}）` : ''
  const tail = value.mode === 'design'
    ? '右侧「代码地图」已打开；没有源码的节点标为「待实现」，实现后补上 source 再提交一次即可点击跳转。'
    : '右侧「代码地图」已打开，点节点旁的「查看源码」可跳到对应代码位置。'
  return [{ type: 'text', text: head + repo + warn + tail }]
}

export function apply(ctx, rawConfig = {}) {
  const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const limits = { ...LIMITS }
  if (Number.isInteger(cfg.maxNodes) && cfg.maxNodes > 0 && cfg.maxNodes <= 30) limits.maxNodes = cfg.maxNodes
  if (Number.isInteger(cfg.maxHistory) && cfg.maxHistory > 0 && cfg.maxHistory <= 50) limits.maxHistory = cfg.maxHistory

  const stores = new Map() // sessionId -> { version, sessionId, activeMapId, maps: [] }
  const disposers = []

  const loadStore = (sessionId) => {
    if (stores.has(sessionId)) return stores.get(sessionId)
    let store = { version: 1, sessionId, activeMapId: null, maps: [] }
    try {
      const raw = JSON.parse(fs.readFileSync(sessionFile(sessionId), 'utf8'))
      if (raw && typeof raw === 'object' && Array.isArray(raw.maps)) {
        const maps = raw.maps.filter((m) => m && typeof m === 'object' && typeof m.id === 'string' && Array.isArray(m.nodes) && Array.isArray(m.edges) && typeof m.cwd === 'string')
        if (maps.length) store = { version: 1, sessionId, activeMapId: raw.activeMapId || maps[0].id, maps }
      }
    } catch { /* no stored maps yet */ }
    stores.set(sessionId, store)
    return store
  }

  const saveStore = (store) => {
    try {
      const file = sessionFile(store.sessionId)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = file + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
      fs.renameSync(tmp, file)
    } catch { /* persistence is best-effort: the in-memory store still serves this run */ }
  }

  const activeOf = (store) => store.maps.find((m) => m.id === store.activeMapId) || store.maps[0] || null

  // ── system prompt section (always on; explains when/how to use the tool) ──
  const systemPrompt = ctx.systemPrompt || (typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined)
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    try {
      disposers.push(systemPrompt.section({
        name: 'plugin:code-map',
        retirement: '代码地图工具当前不可用。',
        order: typeof systemPrompt.getSectionOrder === 'function' && systemPrompt.getSectionOrder('PLAN_POLICY') != null
          ? systemPrompt.getSectionOrder('PLAN_POLICY') + 6
          : 905,
        text: () => GUIDANCE,
      }))
    } catch { /* prompt section is optional */ }
  }

  // ── tool: show_code_map ──
  const tool = {
    name: 'show_code_map',
    host: 'independent',
    description: '把一段功能的实现流程画成右侧可点击的「代码地图」：AI 回答里不再只贴文字，用户能直接看图并点节点打开对应源码页（定位到行并高亮）。' +
      '什么时候用：用户问「XXX 功能/流程/调用链/状态流转是怎么实现的」「画个流程图/代码地图」，并且确实需要理解多步骤的实现时。先在对话里用普通读文件/搜索工具把相关代码读清楚，再调用本工具；简单的一句话问答不要调用。' +
      '怎么填：title + summary + nodes[] + edges[]。每个节点给 id、label（≤12 字）、detail（可选，一句话 ≤60 字）、kind（entry/step/decision/store/async/external/end）。' +
      '有源码依据的节点必须给 source：{ path（相对当前会话工作目录）、symbol（函数/类/方法名，会显示在节点卡片上）、startLine/endLine（先读文件确认真实行号；已知名称时请把 symbol 和行号一起给）}。symbol 与行号至少给其一：只给 symbol 时宿主会在文件里定位它。' +
      '没有在代码里找到依据的步骤不要编造路径或行号：省略 source 并设 inferred:true（图上会标为推断、不可跳转）。' +
      '版面要求（重要）：画成一条自上而下的主链，节点 4–10 个为宜（硬上限默认 18）；总连线 ≤ 节点数 + 2，每个节点入边 ≤ 2、出边 ≤ 2（超过会被拒绝）。只让 decision 节点分叉（最多 2 条出边），分支尽快汇合；不要画多个节点都指向同一个深处节点的扇入图（如 4 个交互入口各拉一条线汇到主循环）——合并成一个节点，或把「谁影响谁」这类次要关系写进 detail，不画线。跨层长线和回边合计尽量 ≤ 2 条；edge 的 label 只放在判断分支的边上（≤6 字，全图 ≤4 条带 label），普通流转不写 label。edges 用 { from, to, label?, kind? }，kind 用 normal/error/async。' +
      '事前设计：还没写代码、只是先把流程/方案画出来时传 mode:"design"——节点可以省略 source（会标为「待实现」，不要写成 inferred:true）；请尽量用顶层 symbol（计划函数/类名，显示在卡片上）、file（计划文件路径，如 src/readout.ts）、signature（签名/接口，如 formatReadout(view): string）、spec（实现要点数组，最多 6 条）写清设计细节，这些会显示在卡片、说明面板和设计文档里；已有代码可复用的步骤照常给 source。设计图会额外写入当前工作目录的 docs/code-map/<标题>.md 与同名 .json（随 Git 提交），实现后再用 mode:"design" 给节点补上 source 即可更新同一份文档。' +
      '工具会严格校验路径越界、文件存在、行号越界、symbol 是否可定位以及连线密度（总边数、每点入/出度），失败会列出每个问题并让你修正后重试。成功后右侧会自动打开地图页，你用一两句话总结即可，不要重复整张图的内容。' +
      'Triggers: 代码地图、流程图、怎么实现、实现原理、调用链、数据流、状态流转、控制流、show_code_map。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', description: '地图标题，简短，如「订单超时取消」' },
        summary: { type: 'string', description: '一句话说清这个功能/流程做什么' },
        kind: { type: 'string', enum: ['flow'], description: '图类型，目前只支持 flow（流程图）；可省略' },
        mode: { type: 'string', enum: ['code', 'design'], description: '可选：code（默认，读现有代码，节点必须有源码依据）；design（事前设计：节点可以没有 source，显示为「待实现」，并自动写入工作目录 docs/code-map/<标题>.md 与 .json）' },
        nodes: {
          type: 'array',
          maxItems: limits.maxNodes,
          description: '流程节点，按执行顺序排列；6–15 个为宜，最多 ' + limits.maxNodes + ' 个',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', description: '节点标识（字母/数字/下划线/短横线，图内唯一），如 n1 或「check-stock」' },
              label: { type: 'string', description: '节点短标签（≤12 字），如「查库存」' },
              detail: { type: 'string', description: '可选：一句话说清这一步做什么（≤60 字）；次要关系（谁影响谁/读取谁）写在这里，不要画成连线' },
              symbol: { type: 'string', description: '可选：对应的函数/类名（会显示在节点卡片上）。design 模式没有 source 时填计划函数/类名；有 source 时也可写在 source.symbol 里' },
              file: { type: 'string', description: '可选（design 模式）：计划落在哪个文件（相对工作目录，如 src/readout.ts）；文件尚不存在也可以，会显示在卡片底部' },
              signature: { type: 'string', description: '可选：函数签名/接口说明（如 formatReadout(view): string），显示在说明面板和设计文档里' },
              spec: { type: 'array', items: { type: 'string' }, description: '可选：实现细节/验收要点（最多 6 条，每条 ≤120 字），显示在说明面板和设计文档里' },
              kind: { type: 'string', enum: ['entry', 'step', 'decision', 'store', 'async', 'external', 'end'], description: '节点类型，默认 step' },
              source: {
                type: 'object',
                additionalProperties: false,
                description: '源码位置：不写 source 且 inferred:true 表示这是 AI 推断的步骤（无法跳转）',
                properties: {
                  path: { type: 'string', description: '相对当前会话工作目录的文件路径，如 app/services/order.py' },
                  symbol: { type: 'string', description: '可选：函数/类/方法名，会直接显示在节点卡片上；没有给行号时宿主会在文件里定位它' },
                  startLine: { type: 'integer', minimum: 1, description: '可选：起始行号（1 起，含）' },
                  endLine: { type: 'integer', minimum: 1, description: '可选：结束行号（含）；只给 startLine 时等于 startLine' },
                },
                required: ['path'],
              },
              inferred: { type: 'boolean', description: 'true 表示没有源码依据、纯属推断（不写 source 时必填 true）' },
            },
            required: ['id', 'label'],
          },
        },
        edges: {
          type: 'array',
          maxItems: limits.maxEdges,
          description: '节点之间的流向：总条数 ≤ 节点数 + 2，每个节点入边 ≤ 2、出边 ≤ 2；只保留主流程+必要的判断分支，跨层长线和回边尽量 ≤ 2 条',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              from: { type: 'string', description: '起点节点 id' },
              to: { type: 'string', description: '终点节点 id' },
              label: { type: 'string', description: '可选：仅判断分支的边需要（如「是」「否」「失败」，≤6 字）；普通流转不写，全图带 label 的边 ≤ 4 条' },
              kind: { type: 'string', enum: ['normal', 'error', 'async'], description: 'normal 正常流转（默认）· error 失败分支 · async 异步' },
            },
            required: ['from', 'to'],
          },
        },
      },
      required: ['title', 'summary', 'nodes', 'edges'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          mapId: { type: 'string' },
          title: { type: 'string' },
          summary: { type: 'string' },
          mode: { type: 'string' },
          nodes: { type: 'number' },
          verified: { type: 'number' },
          fileOnly: { type: 'number' },
          inferred: { type: 'number' },
          planned: { type: 'number' },
          edges: { type: 'number' },
          repoDoc: { type: 'string' },
          repoJson: { type: 'string' },
          repoWarning: { type: 'string' },
        },
        required: ['ok', 'mapId', 'title', 'summary', 'mode', 'nodes', 'verified', 'fileOnly', 'inferred', 'planned', 'edges', 'repoDoc', 'repoJson', 'repoWarning'],
      },
      render: renderResult,
    },
    async execute(args, exec) {
      const session = exec?.agent?.session
      if (!session || !session.id) throw new Error('show_code_map 需要在一个会话里调用')
      const cwd = session.header?.cwd || process.cwd()
      let map
      try {
        map = buildMap(args, { sessionId: session.id, cwd, limits, now: Date.now() }, IO)
      } catch (e) {
        throw new Error('代码地图没有创建，请按下面每一条修正后重新调用 show_code_map：\n' + String(e?.message || e))
      }
      const store = loadStore(session.id)
      store.maps = [map, ...store.maps.filter((m) => m.id !== map.id)].slice(0, limits.maxHistory)
      store.activeMapId = map.id
      saveStore(store)
      const counts = countNodes(map)

      // Design maps also belong to the repository (docs/code-map/<slug>.{md,json}), not just this session.
      let repoDoc = ''
      let repoJson = ''
      let repoWarning = ''
      if (map.mode === 'design') {
        try {
          const slug = designSlug(map.title)
          const dir = path.join(map.cwd, 'docs', 'code-map')
          fs.mkdirSync(dir, { recursive: true })
          const jsonFile = path.join(dir, slug + '.json')
          const mdFile = path.join(dir, slug + '.md')
          fs.writeFileSync(jsonFile, JSON.stringify(map, null, 2) + '\n', 'utf8')
          fs.writeFileSync(mdFile, renderDesignMarkdown(map), 'utf8')
          repoDoc = 'docs/code-map/' + slug + '.md'
          repoJson = 'docs/code-map/' + slug + '.json'
        } catch (e) { repoWarning = String((e && e.message) || e) }
      }

      return {
        ok: true, mapId: map.id, title: map.title, summary: map.summary, mode: map.mode,
        nodes: counts.total, verified: counts.verified, fileOnly: counts.file, inferred: counts.inferred, planned: counts.design,
        edges: map.edges.length, repoDoc, repoJson, repoWarning,
      }
    },
  }
  disposers.push(ctx.tools.register(tool))

  // ── REST routes (client half) ──
  const routes = []
  const route = (p, handler) => routes.push({
    kind: 'exact', path: API_BASE + p, auth: 'anonymous',
    handler: async (req, res) => {
      if (!isLoopbackRequest(req)) { json(res, 403, { ok: false, error: 'loopback requests only' }); return }
      try { await handler(req, res) } catch (e) { json(res, 500, { ok: false, error: String(e?.message || e) }) }
    },
  })

  route('/state', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    if (!sessionId) { json(res, 400, { ok: false, error: '缺少 sessionId' }); return }
    const store = loadStore(sessionId)
    const active = activeOf(store)
    if (!active) {
      json(res, 200, { ok: true, sessionId, activeId: '', activeMap: null, history: [], serverTime: Date.now() })
      return
    }
    // `mapId` lets the client look back at an older map in the history without changing which map is active.
    const wantedId = String(url.searchParams.get('mapId') || '')
    const viewing = (wantedId && store.maps.find((m) => m.id === wantedId)) || active
    const drift = computeDrift(viewing, IO)
    json(res, 200, {
      ok: true, sessionId,
      activeId: active.id,
      activeMap: publicMap(viewing, drift),
      history: store.maps.map(metaOf),
      serverTime: Date.now(),
    })
  })

  route('/file', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    const mapId = String(url.searchParams.get('mapId') || '')
    const wanted = String(url.searchParams.get('path') || '')
    if (!sessionId || !wanted) { json(res, 400, { ok: false, error: '缺少 sessionId 或 path' }); return }
    const store = loadStore(sessionId)
    const map = store.maps.find((m) => m.id === mapId) || activeOf(store)
    if (!map) { json(res, 404, { ok: false, error: '还没有代码地图' }); return }
    const nodePaths = new Set(map.nodes.filter((n) => n.source && n.source.path).map((n) => n.source.path))
    if (!nodePaths.has(wanted)) { json(res, 403, { ok: false, error: '只能打开地图里引用到的源码文件' }); return }
    const abs = path.resolve(map.cwd, wanted)
    const rel = path.relative(path.resolve(map.cwd), abs)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) { json(res, 403, { ok: false, error: '路径超出工作目录' }); return }
    let st = null
    try { st = fs.statSync(abs) } catch { st = null }
    if (!st || !st.isFile()) { json(res, 404, { ok: false, error: '文件不存在（可能已被移动或删除）' }); return }
    if (st.size > MAX_FILE_BYTES) { json(res, 413, { ok: false, error: '文件过大（超过 1.5MB），无法在代码页展示' }); return }
    let text
    try { text = fs.readFileSync(abs, 'utf8') } catch { json(res, 500, { ok: false, error: '文件读取失败' }); return }
    const hash = hashText(text)
    const anySource = map.nodes.find((n) => n.source && n.source.path === wanted && n.source.fileHash)
    const stale = !!(anySource && anySource.source.fileHash !== hash)
    json(res, 200, { ok: true, path: wanted, text, lineCount: text.split(/\r?\n/).length, stale, language: extensionOf(wanted) })
  })

  if (ctx.webServer && typeof ctx.webServer.register === 'function') {
    for (const r of routes) disposers.push(ctx.webServer.register(r))
  }

  ctx.effect(() => () => {
    for (const d of disposers) { try { d && d() } catch { /* ignore */ } }
    stores.clear()
  }, 'dsh-code-map: lifecycle')

  return {
    getActive: (sessionId) => {
      const map = activeOf(loadStore(sessionId))
      return map ? publicMap(map, computeDrift(map, IO)) : null
    },
  }
}
