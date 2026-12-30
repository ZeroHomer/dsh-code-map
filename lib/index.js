/**
 * dsh-code-map — host half.
 *
 * 1. Registers the `show_code_map` tool: the model submits a software design
 *    diagram (flow / class / sequence / state / ER / component / deployment /
 *    usecase / dataflow). Every node may optionally be grounded in real source
 *    code; there is no separate code/design mode.
 * 2. Validates every path/line/symbol against the session workspace, stores
 *    the diagram under DSH_HOME/code-map/sessions, and writes a per-diagram
 *    file under <cwd>/docs/code-map/<slug>.dshmap.json plus a Markdown twin.
 * 3. Injects a short system-prompt section explaining diagram choice and
 *    details so the model uses the right diagram family.
 * 4. Loopback-only REST routes used by the client half:
 *      GET /api/dsh-code-map/state?sessionId=  → active map + history + drift
 *      GET /api/dsh-code-map/latest?sessionId= → latest saved diagram file
 *      GET /api/dsh-code-map/diagram?sessionId=&cwd=&file= → file-backed map + drift
 *      GET /api/dsh-code-map/file?sessionId=&mapId=&path= → source text
 *      POST /api/dsh-code-map/redraw?sessionId=&cwd=&file= → queue one AI redraw
 *      POST /api/dsh-code-map/auto?sessionId=&cwd=&file=&enabled= → automatic redraw switch
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import {
  LIMITS, DIAGRAM_TYPES, DIAGRAM_TYPE_LABELS, NODE_KINDS, EDGE_KINDS, RELATIONS,
  MEMBER_KINDS, GROUP_KINDS, FRAGMENT_KINDS, DOCS_DIR, DIAGRAM_FILE_EXT,
  buildMap, computeDrift, publicMap, metaOf, countNodes, hashText, designSlug, renderDesignMarkdown,
  mapTypeOf, diagramSlugOf, diagramFileOf, resolveWithin, findSymbolRange,
  snippetHashOf, syncRenamedNodes,
  PALETTE_NAMES, PALETTE_PRESETS,
} from './core.js'

export const name = 'code-map'
export const inject = ['tools', 'webServer', 'systemPrompt', 'agents']

const API_BASE = '/api/dsh-code-map'
const MAX_FILE_BYTES = 1.5 * 1024 * 1024
const MAX_DIAGRAM_FILE_BYTES = 4 * 1024 * 1024
const REDRAW_INTERVAL_MS = 1500

const TYPE_GUIDE = `- 执行顺序 / 判断 / 异常 → flow（流程图）：entry/step/decision/store/async/external/end；分支用 kind="error"。
- 对象、接口、字段方法、继承实现 → class（类图）：class/interface/enum/abstract/service + members（field/method，visibility 用 + - # ~）；relation 用 inheritance（子→父）、implementation（实现→接口）、composition/aggregation（整体→部分）、association、dependency。
- 多处协作、调用往返、异步与条件 → sequence（时序图）：节点是参与者（participant/actor/service/store/queue/external）；每条边是一条消息，label 写消息名，params 写参数，order 按调用顺序从 1 递增，kind 用 sync / reply / async；用 fragments（alt/loop/opt/par/break，fromMessage/toMessage 引用边 id）包住一段消息。
- 生命周期 / 状态迁移 → state（状态图）：initial/state/choice/final；边的 label 写 trigger，guard 写 [条件]，action 写 / 动作；节点的 entry/exit 写入进入/退出动作。
- 表 / 实体 / 字段 / 主外键 / 关系 → er（ER 图）：kind="entity"；members 用 kind="column"（type、pk、fk、nullable、unique、note）；边写 label 和 fromCardinality/toCardinality（1、0..1、0..*、1..*）。
- 模块 / 服务 / 分层 / 依赖 → component（组件/架构图）：component/module/package/service/interface/database/queue/external，写 technology、responsibility；分层/边界放 groups，节点用 group 指向分组 id。
- 机器 / 环境 / 部署单元 → deployment（部署图）：node/server/container/artifact/database/external；环境用 groups 包住。
- 角色 / 功能边界 → usecase（用例图）：actor/usecase/system；系统边界的用例放 groups；relation 用 include / extend / association。
- 数据从哪来到哪去 → dataflow（数据流图）：external/process/datastore/store；边 label 写“什么数据”，detail 可补充说明。`

const GUIDANCE = `【设计图】当用户问「XXX 功能/流程/调用链/状态流转/数据流/表结构/类关系/架构/部署是怎么实现的」，或说「画个图 / 设计一下 / 规划一下 / 先出个方案」这类需要看懂多步骤实现或方案的问题时：先读相关代码（如果已有代码），再用 show_code_map 画成右侧可交互的设计图。简单的一句话问答不需要画图。只传一张图，不要在聊天里贴大段 ASCII/Mermaid 文本。

【先读代码，再画图（手读级准确性）】
- 只要工作区有对应代码，动手前必须先用读文件/搜索工具读真实源码，不要凭文件名、函数名或记忆猜结构：先找入口（路由、导出函数、命令、表定义），再顺着调用链把相关函数/类型/分支读到底。
- 图里的名称尽量来自源码原文：函数、类、字段、状态、错误信息、条件表达式都写代码里的真实标识符；行号必须来自你刚读到的行号。不确定行号时就只写 symbol（宿主会按符号定位）或只写 path，宁可少写也不要写错。
- 读到什么画什么：关键错误分支、边界条件、异步/重试、事务边界、守卫条件都要画出来；纯推测的步骤要么不画，要么明确加 inferred:true，不要伪装成代码事实。
- 各图种的读法：
  - flow：从入口顺着分支读，判断节点 label 用真实条件（如「库存不足」「token 过期」），失败/异常路径用 kind="error"。
  - sequence：从入口函数逐行追调用与返回，label 写真实方法名，params 写真实参数，同步调用 sync / 返回 reply / 异步或回调 async；条件或循环调用用 fragments 的 alt/opt/loop。
  - class：从类/接口/类型定义提取字段与方法（真实名称、类型、可见性、签名），继承、实现、组合/聚合按代码里的真实关系连边。
  - er：从 schema、migration 或 model 定义提取列、类型、主键、外键、可空、唯一；关系基数按外键语义写。
  - state：找状态枚举/常量以及所有赋值/迁移处，边 label 写触发事件，guard 写条件，action 写动作。
  - component / deployment / dataflow / usecase：从目录结构、入口依赖、配置文件、Dockerfile、路由中提取；technology 写真实框架或中间件。
- 已有功能的实现图应让大部分元素带 source；画完后对照源码自检：节点名称、箭头方向、分支条件是否和代码一致，不一致先改图再回答。

【选图种】没有“代码模式 / 设计模式”之分，也不要向用户确认模式；根据要回答的问题直接选 type：
${TYPE_GUIDE}

【文件与更新】
- 每张图保存为工作区文件 docs/code-map/<slug>.dshmap.json，同时写一份同名 .md 供外部查看。新图省略 slug（默认由标题生成）；重画或更新已有图时，先读现有 .dshmap.json，并在调用时传 slug（文件名去掉 .dshmap.json），让它覆盖同一个文件并通过 title 保持标题。不要用新 slug 重画同一张图。
- 只有在用户明确要求“自动重画”时才需要在更新时说明；自动重画开关由用户在文件页里控制，不要把模式写进 args。

【配色】
- 画布固定纯白、没有点阵底纹，卡片和连线用浅灰描边，默认就很素净；配色只用来区分元素类型，不要用高饱和撞色，也不要用大面积深色填充。
- 新图必须由你自主设计一套配色并传 palette.preset（从 ${PALETTE_NAMES.join(' / ')} 里选，依次是 ${PALETTE_NAMES.map((n) => PALETTE_PRESETS[n].label).join('、')}），或只给 palette.accent 一个主色（#rrggbb）。不要省略 palette——省略会落成默认清爽蓝，所有图都一个样。不要用高饱和撞色或大面积深色填充；拿不准时按图的内容选一套符合语境的预设。
- 更新或重画已有图时不要传 palette：不传会自动沿用这张图原来的配色。若图里原本没有 palette（历史图），只有用户明确要求换配色时才传 palette 覆盖。

【统一表达：源码 + 设计细节】
- 任何元素有真实源码就配 source：{ path（相对当前会话工作目录）, symbol?, startLine?, endLine? }。行号要来自你刚读过的文件；只写 symbol 时宿主会找定义，找不到会拒绝。源码是“什么已经存在”的证据，能点开跳转。
- 没有源码的元素不要编造 source：原样省略，它会显示为「未关联源码」；设计阶段还没实现的东西也一样，只需写清 symbol、file、signature、members、spec 等落点。仅当内容属于推测而非明确设计/事实时才加 inferred:true。
- 细节要让人能读懂代码与设计，而不是堆名词：
  - 类/接口：members 写字段（kind="field"，type）和方法（kind="method"，signature）；节点 stereotype 写角色（如 service、Aggregate Root）。
  - ER：members 写列（name/type/pk/fk/nullable），关系写基数；不要把列写在 spec 里。
  - 时序：消息顺序、参数、返回/异步、条件要准确；不要用组/边代替“谁调用谁”。
  - 状态：迁移条件写 guard、动作写 action；不要只写“改为已支付”而漏掉触发和条件。
  - 节点可写 detail（一句话职责/行为）、spec（最多 6 条实现要点/验收点）、technology、responsibility、entry/exit。
- 关系边上也可以写 detail 解释协议/数据/约束；不要把所有解释都塞进节点。
- 分组（groups）用来表达系统边界、层、包或环境：同一分组的元素尽量在关系里连续出现，避免两个分组的成员在同一层互相穿插；需要可嵌套的边界时用 parent。
- 复杂度与观感：一张图只回答一个主题，宁可拆成多张按主题分开的图（不同 slug，可同时打开对照），也不要把很多模块和连线塞进一张图；每张建议 5–12 个元素，最多 ${LIMITS.maxNodes} 个节点、${LIMITS.maxEdges} 条边。节点 label 简短（≤ ${LIMITS.maxLabel} 字，流程图建议 ≤ 12 字），detail 一句话（≤ ${LIMITS.maxDetail} 字）。连线上的 label 要写清分支/消息/数据且完整可读，建议 ≤ 20 字（流程图分支用「是 / 否 / 失败」这类短词，最长不超过 ${LIMITS.maxEdgeLabel} 字）；画布会完整显示边标签不省略，详细解释放边的 detail。
- 让线条和元素舒展开：优先清晰的树状/链式主链和少量分支，同一对节点只连一条边，避免多对节点之间来回交叉、多条边汇到同一处；跨层回边和异常路径只画关键几条，用短 label 区分。画布会自动放大并拉开间距、错开平行连线，节点和标签不要靠堆挤来省空间；确实内容多时按上面拆图或用 groups 分层表达。流程图维持低干扰：总边数 ≤ 节点数 + 2、每点出入度 ≤ 2；其他图最多每点 6 条关系；时序图不要超过 12 条消息为佳。
- 用用户提问时的语言写标题、标签和说明。
- 工具会核对文件、行号、symbol、分组引用、时序片段和规模；校验失败会返回逐条可修正的问题，按提示改完再调用。成功后图文件写入 docs/code-map/<slug>.dshmap.json 与 .md，并在右侧按文件打开；同一文件更新后，已打开的图页会自动刷新。chat 里用一两句话说明结论和怎么读即可，不要重复整张图。`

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

function safeDiagramSlug(value) {
  let raw = String(value == null ? '' : value).trim().replace(/\\/g, '/')
  raw = raw.split('/').pop() || ''
  raw = raw.replace(/\.dshmap\.json$/i, '').replace(/\.json$/i, '')
  return designSlug(raw)
}

function atomicWriteFile(file, content) {
  const tmp = file + '.' + process.pid + '.' + crypto.randomBytes(3).toString('hex') + '.tmp'
  try {
    fs.writeFileSync(tmp, content, 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw e
  }
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch { return null }
}

function diagramPaths(cwd, slug) {
  const root = path.resolve(cwd)
  const dirAbs = path.join(root, 'docs', 'code-map')
  const fileRel = path.posix.join(DOCS_DIR, slug + DIAGRAM_FILE_EXT)
  return {
    dirAbs,
    fileRel,
    mdRel: path.posix.join(DOCS_DIR, slug + '.md'),
    legacyJsonRel: path.posix.join(DOCS_DIR, slug + '.json'),
    fileAbs: path.join(root, ...fileRel.split('/')),
    mdAbs: path.join(root, ...path.posix.join(DOCS_DIR, slug + '.md').split('/')),
    legacyJsonAbs: path.join(root, ...path.posix.join(DOCS_DIR, slug + '.json').split('/')),
  }
}

/** Read and lightly validate one file-backed diagram under <cwd>/docs/code-map. */
function readDiagramFile(cwd, relFile) {
  const root = path.resolve(cwd)
  const loc = resolveWithin(root, relFile)
  if (!loc) return { error: '图文件路径越界或格式不对' }
  const rel = loc.rel
  if (!rel.startsWith(DOCS_DIR + '/') || !rel.endsWith(DIAGRAM_FILE_EXT)) {
    return { error: '只能打开 docs/code-map 下的 .dshmap.json 图文件' }
  }
  let st = null
  try { st = fs.statSync(loc.abs) } catch { st = null }
  if (!st || !st.isFile()) return { error: '图文件不存在（可能已被移动或删除）' }
  if (st.size > MAX_DIAGRAM_FILE_BYTES) return { error: '图文件过大，无法打开' }
  let text = ''
  try { text = fs.readFileSync(loc.abs, 'utf8') } catch { return { error: '图文件读取失败' } }
  let raw = null
  try { raw = JSON.parse(text) } catch { return { error: '图文件不是有效的 JSON' } }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges) || typeof raw.title !== 'string') {
    return { error: '图文件结构不完整' }
  }
  raw.type = mapTypeOf(raw)
  raw.cwd = root
  raw.diagramFile = rel
  raw.slug = path.posix.basename(rel).slice(0, -DIAGRAM_FILE_EXT.length)
  raw.autoRedraw = raw.autoRedraw === true
  return { raw, abs: loc.abs, rel, text, hash: hashText(text) }
}

/**
 * Pure identifier renames in the referenced source (class / method / property /
 * local names) are linked straight into the diagram file: no AI redraw, no
 * model call. Structural edits are deliberately left alone so normal drift
 * detection (and optional auto redraw) still sees them.
 */
function syncDiagramRenames(d) {
  if (!d || d.error) return false
  let changed = false
  try {
    changed = syncRenamedNodes(d.raw, IO).changed
  } catch { return false }
  if (!changed) return false
  const text = JSON.stringify(d.raw, null, 2) + '\n'
  try {
    atomicWriteFile(d.abs, text)
    const mdAbs = d.abs.slice(0, -DIAGRAM_FILE_EXT.length) + '.md'
    try { atomicWriteFile(mdAbs, renderDesignMarkdown(d.raw)) } catch { /* markdown twin is best-effort */ }
  } catch { return false }
  d.text = text
  d.hash = hashText(text)
  return true
}

/** Atomically write the diagram file and its Markdown twin, preserving the file's auto-redraw flag. */
function writeDiagramArtifacts(cwd, slug, map, now) {
  const p = diagramPaths(cwd, slug)
  fs.mkdirSync(p.dirAbs, { recursive: true })
  const old = readJsonFile(p.fileAbs)
  const autoRedraw = !!(old && typeof old === 'object' && old.autoRedraw === true)
  // A redraw/update keeps the palette already stored in the file; only a model
  // that explicitly passes `palette` re-hues an existing diagram.
  const storedPalette = old && typeof old === 'object' && old.palette && typeof old.palette === 'object' ? old.palette : null
  const palette = map.palette && typeof map.palette === 'object' ? map.palette : storedPalette
  const raw = {
    ...map,
    type: mapTypeOf(map),
    slug,
    diagramFile: p.fileRel,
    autoRedraw,
    updatedAt: now,
  }
  if (palette) raw.palette = palette
  else delete raw.palette
  atomicWriteFile(p.fileAbs, JSON.stringify(raw, null, 2) + '\n')
  atomicWriteFile(p.mdAbs, renderDesignMarkdown(raw))
  // Drop the old plain JSON twin for this slug when it was one of our maps (pre-file-format installs).
  if (fs.existsSync(p.legacyJsonAbs)) {
    const legacy = readJsonFile(p.legacyJsonAbs)
    if (legacy && Array.isArray(legacy.nodes) && Array.isArray(legacy.edges)) {
      try { fs.rmSync(p.legacyJsonAbs, { force: true }) } catch { /* ignore */ }
    }
  }
  return { raw, repoDoc: p.mdRel, repoJson: p.fileRel, slug, autoRedraw }
}

function currentSourceHash(cwd, rel, cache) {
  const key = path.resolve(cwd) + '|' + rel
  if (cache && cache.has(key)) return cache.get(key)
  let out = 'missing'
  const loc = resolveWithin(cwd, rel)
  if (loc) {
    try {
      const st = fs.statSync(loc.abs)
      if (st.isFile() && st.size <= 8 * 1024 * 1024) out = hashText(fs.readFileSync(loc.abs, 'utf8'))
    } catch { out = 'missing' }
  }
  if (cache) cache.set(key, out)
  return out
}

function redrawPromptFor(target) {
  return '【更新设计图】请重新读取相关源码和现有图文件 ' + target.file + '，按当前代码更新这张图，并调用 show_code_map 提交：title 保持「' + target.title + '」不变，slug 传 "' + target.slug + '"，type 保持 "' + target.type + '"，不要传 palette（沿用原配色，画布保持纯白）。即使内容没有变化也请提交一次以更新时间戳；完成后用一句话说明改了什么，不要贴整张图。'
}

function redrawMessage(target) {
  return {
    id: crypto.randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: redrawPromptFor(target) }],
    source: { kind: 'user' },
  }
}

/**
 * After an AI redraw rewrites a diagram, align recorded source hashes and
 * symbol line ranges with the files on disk. Models often paste old line
 * numbers from the previous diagram; without this the "source changed" banner
 * stays on even though the redraw succeeded.
 */
function refreshRedrawnHashes(raw, cwd) {
  const cache = new Map()
  let changed = false
  for (const n of raw.nodes || []) {
    const s = n && n.source
    if (!s || !s.path) continue
    let entry = cache.get(s.path)
    if (!entry) {
      const loc = resolveWithin(cwd, s.path)
      let text = null
      if (loc) { try { text = fs.readFileSync(loc.abs, 'utf8') } catch { /* ignore */ } }
      entry = typeof text === 'string'
        ? { text, hash: hashText(text), lineCount: text.split(/\r?\n/).length }
        : { missing: true }
      cache.set(s.path, entry)
    }
    if (entry.missing) continue
    if (s.fileHash !== entry.hash) { s.fileHash = entry.hash; changed = true }
    if (s.lineCount !== entry.lineCount) { s.lineCount = entry.lineCount; changed = true }
    if (s.symbol && s.startLine != null) {
      const range = findSymbolRange(entry.text, s.symbol)
      if (range && (s.startLine !== range.startLine || s.endLine !== range.endLine)) {
        s.startLine = range.startLine
        s.endLine = range.endLine
        changed = true
      }
    }
    // Keep the per-node snippet hash in step with the range above, so the next
    // drift check compares only this element's own code.
    if (s.startLine != null) {
      const next = snippetHashOf(entry.text, s.startLine, s.endLine == null ? s.startLine : s.endLine)
      if (s.snippetHash !== next) { s.snippetHash = next; changed = true }
    }
  }
  return changed
}

/** Bring v1 stored maps (flow-only, design mode) into the unified v2 shape. */
function migrateStoredMap(map) {
  const type = DIAGRAM_TYPES.includes(map.type) ? map.type : (DIAGRAM_TYPES.includes(map.kind) ? map.kind : 'flow')
  const nodes = (map.nodes || []).map((n) => {
    let status = n.status
    if (status === 'design' || status === 'inferred' || (status !== 'verified' && status !== 'file')) status = 'unlinked'
    return { ...n, status, inferred: n.inferred === true }
  })
  return {
    ...map,
    version: 2,
    type,
    nodes,
    edges: (map.edges || []).map((e, i) => ({ ...e, id: e.id || (type === 'sequence' ? 'm' + (i + 1) : '') })),
    groups: Array.isArray(map.groups) ? map.groups : [],
    fragments: Array.isArray(map.fragments) ? map.fragments : [],
  }
}

function renderResult(_args, value) {
  const typeLabel = DIAGRAM_TYPE_LABELS[value.type] || value.type || '设计图'
  const detail = []
  if (value.verified) detail.push(`${value.verified} 个已关联行号`)
  if (value.fileOnly) detail.push(`${value.fileOnly} 个仅关联文件`)
  if (value.unlinked) detail.push(`${value.unlinked} 个未关联源码` + (value.inferred ? `（其中 ${value.inferred} 个标注为推断）` : ''))
  const head = `已生成${typeLabel}《${value.title}》：${value.nodes} 个元素、${value.edges} 条关系` + (detail.length ? `（${detail.join('，')}）` : '') + '。'
  const repo = value.repoJson ? `图文件已写入 ${value.repoJson}（同目录 ${value.repoDoc}）。` : ''
  const warn = value.repoWarning ? `（图文件写入工作目录失败：${value.repoWarning}）` : ''
  const tail = '右侧已按文件打开；同一文件再次提交会原地刷新。'
  const unlinkedHint = value.unlinked > 0
    ? `有 ${value.unlinked} 个元素还没关联源码；如果它们对应真实代码，请读源码后补上 source（path/symbol/startLine/endLine）再调用一次覆盖同一张图（传相同 slug）；纯设计或推测项保持原样。`
    : ''
  return [{ type: 'text', text: head + repo + warn + tail + unlinkedHint }]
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
    let store = { version: 2, sessionId, activeMapId: null, maps: [] }
    try {
      const raw = JSON.parse(fs.readFileSync(sessionFile(sessionId), 'utf8'))
      if (raw && typeof raw === 'object' && Array.isArray(raw.maps)) {
        const maps = raw.maps
          .filter((m) => m && typeof m === 'object' && typeof m.id === 'string' && Array.isArray(m.nodes) && Array.isArray(m.edges) && typeof m.cwd === 'string')
          .map(migrateStoredMap)
        if (maps.length) store = { version: 2, sessionId, activeMapId: raw.activeMapId || maps[0].id, maps }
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

  // ── file-backed diagrams: live redraw state + watchers ──
  const getAgentRegistry = () => (ctx.agents || (typeof ctx.get === 'function' ? ctx.get('agents') : null))
  /**
   * Resolve a live agent that can receive a redraw followup. A diagram tab can
   * carry a different session id from the live agent (file opened through
   * another tab, restored session, etc.), so fall back to an idle agent in the
   * same workspace instead of giving up on the redraw.
   */
  const findRedrawAgent = (registry, sessionId, cwd) => {
    if (!registry) return null
    const direct = typeof registry.get === 'function' && sessionId ? registry.get(sessionId) : null
    if (direct && typeof direct.followup === 'function') return direct
    if (typeof registry.list !== 'function') return null
    const candidates = registry.list().filter((a) => a && typeof a.followup === 'function')
    if (!candidates.length) return null
    const root = path.resolve(cwd || process.cwd()).replace(/\\/g, '/').toLowerCase()
    const sameCwd = candidates.filter((a) => {
      const c = a.session && ((a.session.header && a.session.header.cwd) || a.session.cwd)
      if (!c) return false
      try { return path.resolve(String(c)).replace(/\\/g, '/').toLowerCase() === root } catch { return false }
    })
    const pool = sameCwd.length ? sameCwd : candidates
    return pool.find((a) => a.status !== 'running') || pool[0] || null
  }
  const redrawTargets = new Map()
  const targetKeyOf = (cwd, rel) => path.resolve(cwd).replace(/\\/g, '/') + '|' + rel

  const redrawStatusOf = (target) => {
    if (!target) return { status: 'idle' }
    if (target.pending) return { status: 'pending' }
    if (target.failed) return { status: 'failed', message: target.failed.message }
    return { status: 'idle' }
  }

  /** Attach one session to the watcher state of one diagram file. */
  const registerTarget = (sessionId, cwd, rel) => {
    const root = path.resolve(cwd)
    const d = readDiagramFile(root, rel)
    if (d.error) return null
    const key = targetKeyOf(root, d.rel)
    let target = redrawTargets.get(key)
    if (!target) {
      target = {
        key, cwd: root, file: d.rel, slug: d.raw.slug, title: d.raw.title, type: d.raw.type,
        auto: d.raw.autoRedraw === true, sessions: new Set(), preferredSession: sessionId || '',
        fileHash: d.hash, autoTriggeredFor: '',
        pending: null, failed: null,
      }
      redrawTargets.set(key, target)
    }
    if (sessionId) { target.sessions.add(sessionId); target.preferredSession = sessionId }
    return target
  }

  const persistAutoOff = (target) => {
    if (!target.auto) return
    // A failed redraw turns automatic mode off in the file itself, so an "on"
    // switch never silently skips later changes. The user can re-enable it.
    const d = readDiagramFile(target.cwd, target.file)
    if (d.error) { target.auto = false; return }
    if (d.raw.autoRedraw !== true) { target.auto = false; return }
    d.raw.autoRedraw = false
    const text = JSON.stringify(d.raw, null, 2) + '\n'
    try {
      atomicWriteFile(d.abs, text)
      target.fileHash = hashText(text)
      target.auto = false
      target.title = d.raw.title; target.slug = d.raw.slug; target.type = d.raw.type
    } catch { /* best-effort; the in-memory status still blocks automatic retries */ }
  }

  const failTarget = (target, message) => {
    target.pending = null
    target.failed = { message: String(message || '重画失败'), at: Date.now() }
    persistAutoOff(target)
  }

  /** Which nodes are stale right now, with their current source hashes. Identical state never re-triggers. */
  const staleSignatureOf = (raw, cwd) => {
    const drift = computeDrift(raw, IO)
    if (!drift.staleNodeIds.length) return ''
    const files = drift.staleFiles
      .map((f) => f + '=' + currentSourceHash(cwd, f, null))
      .sort()
      .join('|')
    return drift.staleNodeIds.slice().sort().join(',') + '@' + files
  }

  const triggerTargetRedraw = (target, sessionId, mode) => {
    if (!target) return { ok: false, error: '找不到图文件' }
    if (target.pending) return { ok: true, redraw: redrawStatusOf(target) }
    const d = readDiagramFile(target.cwd, target.file)
    if (d.error) { failTarget(target, d.error); return { ok: false, error: d.error, redraw: redrawStatusOf(target) } }
    const agent = findRedrawAgent(getAgentRegistry(), sessionId, target.cwd)
    if (!agent) {
      failTarget(target, '当前会话没有可用的 AI')
      return { ok: false, error: '当前会话没有可用的 AI', redraw: redrawStatusOf(target) }
    }
    const now = Date.now()
    const running = agent.status === 'running'
    const agentSessionId = (agent.session && agent.session.id) || sessionId
    target.failed = null
    target.pending = { fileHashBefore: d.hash, requestedAt: now, started: running, lastRunningAt: running ? now : 0, sessionId: agentSessionId, mode }
    target.sessions.add(sessionId); target.preferredSession = agentSessionId
    target.slug = d.raw.slug; target.title = d.raw.title; target.type = d.raw.type
    try {
      agent.followup(redrawMessage(target))
    } catch (e) {
      failTarget(target, String((e && e.message) || e))
      return { ok: false, error: target.failed.message, redraw: redrawStatusOf(target) }
    }
    return { ok: true, redraw: redrawStatusOf(target) }
  }

  const tickTarget = (target, now) => {
    const d = readDiagramFile(target.cwd, target.file)
    if (d.error) {
      if (target.pending) failTarget(target, d.error)
      return
    }
    const pending = target.pending
    if (pending) {
      if (d.hash !== pending.fileHashBefore) {
        // One successful rewrite ends this attempt.
        let finalHash = d.hash
        if (refreshRedrawnHashes(d.raw, target.cwd)) {
          const text = JSON.stringify(d.raw, null, 2) + '\n'
          try {
            atomicWriteFile(d.abs, text)
            finalHash = hashText(text)
          } catch { /* keep the AI's version when a refresh write fails */ }
        }
        target.pending = null
        target.failed = null
        target.fileHash = finalHash
        target.auto = d.raw.autoRedraw === true
        target.slug = d.raw.slug; target.title = d.raw.title; target.type = d.raw.type
        target.autoTriggeredFor = staleSignatureOf(d.raw, target.cwd)
        return
      }
      const agent = findRedrawAgent(getAgentRegistry(), pending.sessionId, target.cwd)
      const running = !!(agent && agent.status === 'running')
      if (running) {
        pending.started = true
        pending.lastRunningAt = now
        return
      }
      if (pending.started) {
        if (now - pending.lastRunningAt > 3500) failTarget(target, 'AI 没有更新图文件')
      } else if (now - pending.requestedAt > 12000) {
        failTarget(target, 'AI 没有开始重画')
      }
      return
    }
    // Renames (class / method / property names) update the diagram without a model call.
    if (syncDiagramRenames(d)) {
      target.fileHash = d.hash
      target.auto = d.raw.autoRedraw === true
      target.slug = d.raw.slug; target.title = d.raw.title; target.type = d.raw.type
    }
    if (d.hash !== target.fileHash) {
      target.fileHash = d.hash
      target.auto = d.raw.autoRedraw === true
      target.slug = d.raw.slug; target.title = d.raw.title; target.type = d.raw.type
      target.autoTriggeredFor = ''
      target.failed = null
    }
    if (!target.auto || target.failed) return
    // Auto redraw only when an element's own code really changed (not on unrelated
    // file edits, comment/whitespace-only edits, or pure renames synced above).
    const stale = staleSignatureOf(d.raw, target.cwd)
    if (!stale) { target.autoTriggeredFor = ''; return }
    if (target.autoTriggeredFor === stale) return
    target.autoTriggeredFor = stale
    triggerTargetRedraw(target, target.preferredSession, 'auto')
  }

  const tickTargets = (now) => {
    for (const target of [...redrawTargets.values()]) {
      try { tickTarget(target, now) } catch { /* one bad target must not affect others */ }
    }
  }

  // ── system prompt section (always on; explains when/how to use the tool) ──
  const systemPrompt = ctx.systemPrompt || (typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined)
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    try {
      disposers.push(systemPrompt.section({
        name: 'plugin:code-map',
        retirement: '设计图工具当前不可用。',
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
    description: '画一张右侧可交互的软件工程设计图：支持类图、时序图、状态图、ER 图、组件/架构图、部署图、用例图、数据流图、流程图（type 九选一）。没有模式参数：元素有真实源码就给 source（可点击跳转并看源码片段），没有源码就省略 source 当作未关联/待落地的设计项；仅推测时加 inferred:true。' +
      '什么时候用：用户问「XXX 是怎么实现的 / 调用链 / 状态流转 / 数据流 / 表结构 / 类关系 / 架构 / 部署」，或要求「画个图 / 设计一下 / 先规划」并需要理解多步骤实现或方案时；先用读文件和搜索工具读代码（如有），再调用本工具。简单一句话问答不要画图。' +
      '调用前必读：只要工作区有对应代码，先读真实源码再填参数；名称、分支条件、参数用源码里的真实标识符，startLine/endLine 必须来自你刚读到的行号，不确定行号就只写 symbol 或 path，禁止编造行号、字段或分支；读到的错误路径、边界条件、异步/重试都要体现在图里，纯推测的步骤加 inferred:true 或省略。' +
      '怎么填：type + title + summary + nodes[] + edges[]，可选 slug（重画已有图时传文件名去掉 .dshmap.json，覆盖同一文件）、groups[]、fragments[]。新图必须由你自主选一套 palette（palette.preset 或 palette.accent，画布始终纯白），省略会落成默认蓝色的清爽配色；更新/重画已有图请省略 palette，会自动沿用原配色（用户明确要求换色除外）。选图种和细节规范见【选图种】：' + TYPE_GUIDE.replace(/\n/g, ' ') +
      '元素细节：label（简短）；stereotype；detail（一句话）；source:{path（相对工作目录）,symbol?,startLine?,endLine?}；symbol；file（计划/关联的文件）；signature；members:[{kind:"field"|"method"|"column",name,type?,signature?,visibility?,pk?,fk?,nullable?,unique?,static?,abstract?,note?}]；spec:[最多 6 条要点]；entry；exit；technology；responsibility；group。' +
      '关系：{from,to,label?,kind?,relation?,detail?,fromCardinality?,toCardinality?,order?,params?,condition?,guard?,action?}；from 与 to 可以是同一元素（自消息、自关联、自迁移）。边上的 label 写清分支/消息/数据，尽量 ≤ 20 字（不超过 ' + LIMITS.maxEdgeLabel + ' 字），画布会完整显示、不省略；长解释放边的 detail。' +
      '规模与观感：一张图只回答一个主题，元素多时拆成多张按主题分开的图（不同 slug），不要堆在一张里；每张建议 5–12 个元素，最多 18 个节点、40 条边；流程图总边数 ≤ 节点数+2 且每点出入度 ≤ 2，其他非时序图每点出入度 ≤ 6、总边数 ≤ 节点数×2+2，时序图建议 ≤ 12 条消息。连线保持舒展灵活：优先树状/链式主链与少量分支，同一对节点只连一条边，避免交叉与多条线汇聚；画布会自动放大留白、错开平行连线，不要为省空间压缩元素间距。' +
      '宿主会严格校验路径越界、文件存在、行号越界、symbol 可定位、分组引用、时序片段和规模，失败会列出逐条问题和修正办法。成功后图文件写入 docs/code-map/<slug>.dshmap.json 与同名 .md，并在右侧按文件打开；同一文件后续更新会在已打开的页里实时刷新。chat 里用一两句话说明结论即可，不要重复整张图。' +
      'Triggers: 设计图、代码地图、流程图、类图、时序图、状态图、ER图、架构图、部署图、用例图、数据流图、画个图、先设计一下、怎么实现、调用链、状态流转、show_code_map。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        type: {
          type: 'string',
          enum: DIAGRAM_TYPES,
          description: '图种：flow 流程图 / class 类图 / sequence 时序图 / state 状态图 / er ER 图 / component 组件架构图 / deployment 部署图 / usecase 用例图 / dataflow 数据流图。按要回答的问题选，别默认只画流程图。',
        },
        title: { type: 'string', description: '图标题，简短，如「订单超时取消」' },
        summary: { type: 'string', description: '一句话说清这张图讲什么' },
        slug: { type: 'string', description: '可选：图文件名（去掉 .dshmap.json）。新图省略，默认由 title 生成；重画/修改已有图时传原文件名，覆盖同一个 docs/code-map/<slug>.dshmap.json，保留已打开的图页与自动重画开关。' },
        palette: {
          type: 'object',
          additionalProperties: false,
          description: '配色。画布始终纯白，只影响元素类型的色相。新建图时必须由 AI 自主选择一套（preset 或 accent），不要省略；更新/重画已有图时省略以沿用原配色，用户明确要求换色时除外。',
          properties: {
            preset: { type: 'string', enum: PALETTE_NAMES, description: '预设配色：' + PALETTE_NAMES.map((n) => n + ' ' + PALETTE_PRESETS[n].label).join(' / ') },
            accent: { type: 'string', description: '可选：自定义主色（#rrggbb），覆盖预设主色' },
            kinds: { type: 'array', maxItems: 9, items: { type: 'string' }, description: '可选：按元素语义类型自定义 9 个颜色（#rrggbb），一般不用写' },
          },
        },
        nodes: {
          type: 'array',
          maxItems: limits.maxNodes,
          description: '图里的元素（流程步骤 / 类 / 参与者 / 状态 / 实体 / 组件 / 部署节点 / 角色或用例 / 处理过程）。建议 5–12 个，最多 ' + limits.maxNodes + ' 个。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', description: '元素标识（字母/数字/下划线/短横线，图内唯一），如 order-service 或 m1' },
              label: { type: 'string', description: '元素短标签（≤28 字；流程图建议 ≤12 字），如「OrderService」' },
              kind: { type: 'string', enum: NODE_KINDS, description: '元素语义类型；省略时用该图种默认值。class 用 class/interface/enum/abstract/service；ER 用 entity；时序用 participant/actor/service/store/queue/external；状态用 initial/state/choice/final；组件用 component/module/package/service 等；部署用 node/server/container/artifact 等；用例用 actor/usecase；数据流用 external/process/datastore/store。' },
              stereotype: { type: 'string', description: '可选：角色/构造型，如 service、Aggregate Root、HTTP API、interface' },
              detail: { type: 'string', description: '可选：一句话说明这个元素的职责/行为（≤160 字）' },
              source: {
                type: 'object',
                additionalProperties: false,
                description: '真实源码位置：有源码依据就填；没有源码就整个省略，不要编造。不写 source 且 inferred:true 表示推断。',
                properties: {
                  path: { type: 'string', description: '相对当前会话工作目录的文件路径，如 app/services/order.py' },
                  symbol: { type: 'string', description: '可选：函数/类/接口/方法名，会显示在卡片上并用于定位行' },
                  startLine: { type: 'integer', minimum: 1, description: '可选：起始行号（1 起，含）' },
                  endLine: { type: 'integer', minimum: 1, description: '可选：结束行号（含）；只给 startLine 时等于 startLine' },
                },
                required: ['path'],
              },
              inferred: { type: 'boolean', description: 'true 表示没有源码且属于推断（不是明确设计/事实）；省略视为普通未关联项' },
              symbol: { type: 'string', description: '可选：对应的函数/类/接口名；没有源码时写计划符号' },
              file: { type: 'string', description: '可选：计划或关联的文件（相对工作目录，文件可尚不存在）；有 source 时通常不用重复写' },
              signature: { type: 'string', description: '可选：函数/接口签名，如 cancel(id: string): Promise<Order>' },
              members: {
                type: 'array',
                description: '可选：类/接口的字段和方法，或 ER 实体的列（最多 16 条）。',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    kind: { type: 'string', enum: MEMBER_KINDS, description: 'field 字段 / method 方法 / column 列 / property 属性 / constant 常量；类图常省略（有 signature 或括号自动当 method，否则 field）；ER 省略时为 column' },
                    name: { type: 'string', description: '字段/方法/列名；method 也可把完整签名写在 name' },
                    type: { type: 'string', description: 'field/column 的类型，如 string、bigint' },
                    signature: { type: 'string', description: 'method 的完整签名，如 cancel(id: string): Promise<Order>' },
                    visibility: { type: 'string', enum: ['+', '-', '#', '~'], description: '+ public / - private / # protected / ~ package' },
                    pk: { type: 'boolean', description: 'ER：主键' },
                    fk: { type: 'boolean', description: 'ER：外键' },
                    nullable: { type: 'boolean', description: 'ER：可空' },
                    unique: { type: 'boolean', description: 'ER：唯一' },
                    static: { type: 'boolean', description: '静态成员' },
                    abstract: { type: 'boolean', description: '抽象方法' },
                    note: { type: 'string', description: '可选：成员/列说明' },
                  },
                  required: ['name'],
                },
              },
              spec: { type: 'array', items: { type: 'string' }, description: '可选：实现细节/验收点/约束（最多 6 条，每条 ≤120 字）' },
              entry: { type: 'string', description: '可选（状态图）：进入该状态时的动作' },
              exit: { type: 'string', description: '可选（状态图）：离开该状态时的动作' },
              technology: { type: 'string', description: '可选（组件/部署/数据流）：技术栈、协议或运行环境' },
              responsibility: { type: 'string', description: '可选：这个元素负责什么/不负责什么' },
              group: { type: 'string', description: '可选：所属分组 id（必须在 groups 里）；用于系统边界、分层、环境' },
            },
            required: ['id', 'label'],
          },
        },
        edges: {
          type: 'array',
          maxItems: limits.maxEdges,
          description: '元素之间的关系 / 流程分支 / 状态迁移 / 时序消息。建议 4–14 条，最多 ' + limits.maxEdges + ' 条。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', description: '可选（时序图消息 id，fragments 引用它时很有用），如 m1；省略时按顺序为 m1、m2…' },
              from: { type: 'string', description: '起点元素 id' },
              to: { type: 'string', description: '终点元素 id' },
              label: { type: 'string', description: '关系/消息/触发名（如「发布订单已取消」「contains」「保存订单」）；流程图判断分支写「是/否/失败」。尽量 ≤ 20 字，画布会完整显示不省略，详细说明放 detail' },
              kind: { type: 'string', enum: EDGE_KINDS, description: '时序图：sync 同步调用 / reply 返回（虚线）/ async 异步；其他图：normal 正常 / error 失败或异常（虚线）/ async 异步。默认 flow/class 等为 normal，sequence 为 sync。' },
              relation: { type: 'string', enum: RELATIONS, description: '语义关系：class 用 inheritance（子→父）/ implementation（实现→接口）/ composition、aggregation（整体→部分）/ association / dependency；用例用 include / extend / generalization；组件等可用 dependency / deploy。' },
              detail: { type: 'string', description: '可选：解释协议、数据、边界条件或约束（≤160 字）' },
              fromCardinality: { type: 'string', description: '可选（ER/类）：源端基数，如 1、0..1、0..*、1..*' },
              toCardinality: { type: 'string', description: '可选（ER/类）：目标端基数' },
              order: { type: 'integer', minimum: 0, description: '可选（时序图）：消息顺序，从 1 递增；不写按数组顺序' },
              params: { type: 'string', description: '可选（时序图）：消息参数，如 id, reason' },
              condition: { type: 'string', description: '可选（时序/流程）：触发条件，如 order.expired' },
              guard: { type: 'string', description: '可选（状态图）：迁移守卫条件，如 stock > 0' },
              action: { type: 'string', description: '可选（状态图）：迁移动作，如 reserveStock()' },
            },
            required: ['from', 'to'],
          },
        },
        groups: {
          type: 'array',
          maxItems: limits.maxGroups,
          description: '可选：系统边界 / 分层 / 环境 / 包等分组容器；节点用 group 指向分组 id。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', description: '分组 id' },
              label: { type: 'string', description: '分组显示名，如「订单域」「生产环境」' },
              kind: { type: 'string', enum: GROUP_KINDS, description: 'system 系统边界 / layer 层 / package 包 / module 模块 / environment 环境 / boundary 边界 / zone 区域' },
              parent: { type: 'string', description: '可选：父分组 id（支持嵌套）' },
              description: { type: 'string', description: '可选：一句话说明分组' },
            },
            required: ['id', 'label'],
          },
        },
        fragments: {
          type: 'array',
          maxItems: limits.maxFragments,
          description: '可选（仅时序图）：alt / loop / opt / par / break 控制片段，包住一段连续消息。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', enum: FRAGMENT_KINDS, description: 'alt 分支 / loop 循环 / opt 可选 / par 并行 / break 中断' },
              label: { type: 'string', description: '条件或说明，如「库存充足？」「重试最多 3 次」' },
              fromMessage: { type: 'string', description: '起始消息 id（省略为第一条）' },
              toMessage: { type: 'string', description: '结束消息 id（省略为最后一条）' },
            },
            required: ['kind'],
          },
        },
      },
      required: ['type', 'title', 'summary', 'nodes', 'edges'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          mapId: { type: 'string' },
          type: { type: 'string' },
          title: { type: 'string' },
          summary: { type: 'string' },
          nodes: { type: 'number' },
          verified: { type: 'number' },
          fileOnly: { type: 'number' },
          unlinked: { type: 'number' },
          inferred: { type: 'number' },
          edges: { type: 'number' },
          repoDoc: { type: 'string' },
          repoJson: { type: 'string' },
          repoWarning: { type: 'string' },
        },
        required: ['ok', 'mapId', 'type', 'title', 'summary', 'nodes', 'verified', 'fileOnly', 'unlinked', 'inferred', 'edges', 'repoDoc', 'repoJson', 'repoWarning'],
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
        throw new Error('设计图没有创建，请按下面每一条修正后重新调用 show_code_map：\n' + String(e?.message || e))
      }
      const rawSlug = typeof args.slug === 'string' ? args.slug.trim() : ''
      const slug = rawSlug ? safeDiagramSlug(rawSlug) : designSlug(map.title)
      map.slug = slug
      map.diagramFile = path.posix.join(DOCS_DIR, slug + DIAGRAM_FILE_EXT)
      // An update/redraw that omits `palette` keeps the colours already stored
      // in the diagram file, so AI redraws never re-hue an existing diagram.
      if (map.palette == null) {
        const oldRaw = readJsonFile(diagramPaths(cwd, slug).fileAbs)
        if (oldRaw && oldRaw.palette && typeof oldRaw.palette === 'object') map.palette = oldRaw.palette
      }
      const store = loadStore(session.id)
      store.maps = [map, ...store.maps.filter((m) => m.id !== map.id)].slice(0, limits.maxHistory)
      store.activeMapId = map.id
      saveStore(store)
      const counts = countNodes(map)

      // Every diagram is a workspace file: docs/code-map/<slug>.dshmap.json + <slug>.md.
      let repoDoc = ''
      let repoJson = ''
      let repoWarning = ''
      try {
        const written = writeDiagramArtifacts(map.cwd, slug, map, Date.now())
        repoDoc = written.repoDoc
        repoJson = written.repoJson
        try { registerTarget(session.id, map.cwd, map.diagramFile) } catch { /* watcher is best-effort */ }
      } catch (e) { repoWarning = String((e && e.message) || e) }

      return {
        ok: true, mapId: map.id, type: map.type, title: map.title, summary: map.summary,
        nodes: counts.total, verified: counts.verified, fileOnly: counts.file, unlinked: counts.unlinked, inferred: counts.inferred,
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
    // `mapId` lets the client look back at an older map in history without changing which map is active.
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

  route('/latest', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    if (!sessionId) { json(res, 400, { ok: false, error: '缺少 sessionId' }); return }
    const active = activeOf(loadStore(sessionId))
    if (!active) { json(res, 200, { ok: true, activeId: '', diagramFile: '', title: '', type: '' }); return }
    const file = diagramFileOf(active)
    const exists = !readDiagramFile(active.cwd, file).error
    json(res, 200, {
      ok: true, activeId: active.id,
      cwd: active.cwd,
      diagramFile: exists ? file : '',
      title: active.title || '', type: mapTypeOf(active),
    })
  })

  route('/diagram', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    const cwdRaw = String(url.searchParams.get('cwd') || '')
    const file = String(url.searchParams.get('file') || '')
    if (!sessionId || !cwdRaw || !file) { json(res, 400, { ok: false, error: '缺少 sessionId、cwd 或 file' }); return }
    const cwd = path.resolve(cwdRaw)
    const d = readDiagramFile(cwd, file)
    if (d.error) { json(res, d.error.includes('不存在') ? 404 : 422, { ok: false, error: d.error }); return }
    syncDiagramRenames(d)
    const target = registerTarget(sessionId, cwd, d.rel)
    const drift = computeDrift(d.raw, IO)
    const view = publicMap(d.raw, drift)
    json(res, 200, {
      ok: true, cwd, file: d.rel, slug: d.raw.slug,
      map: view,
      autoRedraw: d.raw.autoRedraw === true,
      redraw: target ? redrawStatusOf(target) : { status: 'idle' },
    })
  })

  route('/auto', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    const cwdRaw = String(url.searchParams.get('cwd') || '')
    const file = String(url.searchParams.get('file') || '')
    const enabled = url.searchParams.get('enabled') === '1' || url.searchParams.get('enabled') === 'true'
    if (!sessionId || !cwdRaw || !file) { json(res, 400, { ok: false, error: '缺少 sessionId、cwd 或 file' }); return }
    const cwd = path.resolve(cwdRaw)
    const d = readDiagramFile(cwd, file)
    if (d.error) { json(res, 404, { ok: false, error: d.error }); return }
    const target = registerTarget(sessionId, cwd, d.rel)
    const raw = d.raw
    raw.autoRedraw = enabled
    const text = JSON.stringify(raw, null, 2) + '\n'
    atomicWriteFile(d.abs, text)
    const hash = hashText(text)
    if (target) {
      target.auto = enabled
      target.fileHash = hash
      target.failed = null
      if (target.pending) target.pending.fileHashBefore = hash
      if (enabled) target.autoTriggeredFor = ''
    }
    json(res, 200, { ok: true, autoRedraw: enabled, redraw: target ? redrawStatusOf(target) : { status: 'idle' } })
  })

  route('/redraw', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    const cwdRaw = String(url.searchParams.get('cwd') || '')
    const file = String(url.searchParams.get('file') || '')
    if (!sessionId || !cwdRaw || !file) { json(res, 400, { ok: false, error: '缺少 sessionId、cwd 或 file' }); return }
    const cwd = path.resolve(cwdRaw)
    const target = registerTarget(sessionId, cwd, file)
    if (!target) { json(res, 404, { ok: false, error: '图文件不存在或无法读取' }); return }
    const result = triggerTargetRedraw(target, sessionId, 'manual')
    json(res, result.ok ? 200 : 503, result.ok ? { ok: true, redraw: result.redraw } : { ok: false, error: result.error, redraw: result.redraw })
  })

  route('/file', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const sessionId = String(url.searchParams.get('sessionId') || '')
    const mapId = String(url.searchParams.get('mapId') || '')
    const cwdParam = String(url.searchParams.get('cwd') || '')
    const diagramFileParam = String(url.searchParams.get('file') || '')
    const wanted = String(url.searchParams.get('path') || '')
    if (!sessionId || !wanted) { json(res, 400, { ok: false, error: '缺少 sessionId 或 path' }); return }
    let map
    if (cwdParam && diagramFileParam) {
      const cwdAbs = path.resolve(cwdParam)
      const d = readDiagramFile(cwdAbs, diagramFileParam)
      if (d.error) { json(res, 404, { ok: false, error: d.error }); return }
      map = d.raw
    } else {
      const store = loadStore(sessionId)
      map = store.maps.find((m) => m.id === mapId) || activeOf(store)
    }
    if (!map) { json(res, 404, { ok: false, error: '还没有设计图' }); return }
    const nodePaths = new Set(map.nodes.filter((n) => n.source && n.source.path).map((n) => n.source.path))
    if (!nodePaths.has(wanted)) { json(res, 403, { ok: false, error: '只能打开设计图里引用到的源码文件' }); return }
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

  ctx.effect(() => {
    const timer = setInterval(() => tickTargets(Date.now()), REDRAW_INTERVAL_MS)
    if (timer && typeof timer.unref === 'function') timer.unref()
    return () => clearInterval(timer)
  }, 'dsh-code-map: redraw watcher')

  return {
    getActive: (sessionId) => {
      const map = activeOf(loadStore(sessionId))
      return map ? publicMap(map, computeDrift(map, IO)) : null
    },
    _tickWatch: (now) => tickTargets(now == null ? Date.now() : now),
  }
}
