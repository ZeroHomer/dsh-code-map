/**
 * dsh-code-map — browser half.
 *
 * One software-design canvas for nine diagram families. The same right-sidebar
 * document works for grounded code maps and ungrounded design sketches: there
 * is no mode switch. Every element can be inspected, linked to source lines,
 * previewed as a snippet and opened in a full read-only source tab.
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
    const useLayoutEffect = React.useLayoutEffect || useEffect

    const API_BASE = '/api/dsh-code-map'
    const MAP_KIND = 'code-map'
    const MAP_ID = 'dsh-code-map'
    const FILE_KIND = 'code-map-file'
    const FILE_ID = 'dsh-code-map/file'
    const MAP_FILE_ID = 'dsh-code-map/diagram-file'
    const FILES_KIND = 'files'
    const DOCS_DIR = 'docs/code-map'
    const DIAGRAM_EXT = '.dshmap.json'
    const DIAGRAM_TYPES = ['flow', 'class', 'sequence', 'state', 'er', 'component', 'deployment', 'usecase', 'dataflow']
    const TYPE_LABELS_ZH = {
      flow: '流程图', class: '类图', sequence: '时序图', state: '状态图', er: 'ER 图',
      component: '组件/架构图', deployment: '部署图', usecase: '用例图', dataflow: '数据流图',
    }

    // ───────────────────────── i18n ─────────────────────────
    const zh = {
      'tab.title': '设计图',
      'tab.fileTitle': '源码',
      'guide.title': '设计图',
      'guide.description': '把代码和软件设计画成可交互的图：点元素读细节、看代码片段、跳源码',
      'header.label': '设计图',
      'header.title': '打开设计图文件夹',
      'dock.label': '设计图',
      'dock.open': '打开设计图文件夹',
      'dock.stale': '有变动',
      'type.flow': '流程图', 'type.class': '类图', 'type.sequence': '时序图', 'type.state': '状态图',
      'type.er': 'ER 图', 'type.component': '组件/架构图', 'type.deployment': '部署图',
      'type.usecase': '用例图', 'type.dataflow': '数据流图',
      'typeDesc.flow': '按执行顺序看分支、异常与异步；边上的文字就是分支条件。',
      'typeDesc.class': '看核心对象、职责、字段与方法，以及继承、实现、组合和依赖。',
      'typeDesc.sequence': '看谁先调用谁：请求、返回、异步消息与 alt/loop 等控制片段。',
      'typeDesc.state': '看对象生命周期：状态、触发事件、守卫条件与迁移动作。',
      'typeDesc.er': '看实体、列、主外键与实体之间的基数关系。',
      'typeDesc.component': '看模块、服务、分层边界、技术栈与依赖方向。',
      'typeDesc.deployment': '看环境、机器、容器、制品与数据库的部署关系。',
      'typeDesc.usecase': '看角色、系统边界与用例之间的包含/扩展关系。',
      'typeDesc.dataflow': '看数据从哪个外部实体流出，经过什么处理，落到哪个存储。',
      'typeTip.flow.1': '菱形是判断，边上写清「是 / 否 / 失败」；虚线是异常或异步。',
      'typeTip.flow.2': '先沿主链从上往下读；红色分叉回答失败后去哪里。',
      'typeTip.class.1': '卡片里字段在上、方法在下；+ - # ~ 分别是公开、私有、保护和包内可见。',
      'typeTip.class.2': '空心三角是继承/实现，实心菱形是组合，空心菱形是聚合，虚线箭头是依赖。',
      'typeTip.sequence.1': '按编号从上往下读；实线是调用，虚线是返回，开放式箭头是异步。',
      'typeTip.sequence.2': '灰框是 alt / loop / opt / par 等控制片段，左上角写着条件。',
      'typeTip.state.1': '实心圆是初态，双圈是终态；边按「事件 [条件] / 动作」读取。',
      'typeTip.state.2': '状态卡片上的 entry / exit 是进入和离开时自动执行的动作。',
      'typeTip.er.1': '每张表的列从上往下读；PK 是主键，FK 是外键；可空、唯一与备注在右侧详情里看。',
      'typeTip.er.2': '连线两端的 1、0..1、0..*、1..* 是关系基数，例如一个订单包含多个订单项。',
      'typeTip.component.1': '背景框是边界或层；框里的方块是组件、服务、模块或数据库。',
      'typeTip.component.2': '连线方向是依赖方向：箭头指向被依赖的一方；标签写协议或用途。',
      'typeTip.deployment.1': '背景框是环境；框里的节点是服务器、容器、制品或数据库。',
      'typeTip.deployment.2': '连线表示部署或通信关系，标签写清协议、端口或部署动作。',
      'typeTip.usecase.1': '小人是用例角色，椭圆是用例，大框是系统边界。',
      'typeTip.usecase.2': '虚线箭头 include 表示必须包含，extend 表示可选扩展。',
      'typeTip.dataflow.1': '方块是外部实体，圆角块是处理过程，圆柱/开口矩形是数据存储。',
      'typeTip.dataflow.2': '箭头上的文字是流动的数据，不是控制流；按数据从哪来到哪去读。',
      'kind.entry': '入口', 'kind.step': '步骤', 'kind.decision': '判断', 'kind.async': '异步', 'kind.end': '结束',
      'kind.store': '存储', 'kind.external': '外部系统', 'kind.process': '处理过程', 'kind.datastore': '数据存储',
      'kind.database': '数据库', 'kind.queue': '消息队列', 'kind.service': '服务', 'kind.class': '类',
      'kind.interface': '接口', 'kind.enum': '枚举', 'kind.abstract': '抽象类', 'kind.component': '组件',
      'kind.module': '模块', 'kind.package': '包', 'kind.participant': '参与者', 'kind.actor': '角色',
      'kind.usecase': '用例', 'kind.system': '系统', 'kind.state': '状态', 'kind.initial': '初态',
      'kind.final': '终态', 'kind.choice': '选择', 'kind.entity': '实体', 'kind.view': '视图', 'kind.node': '节点',
      'kind.server': '服务器', 'kind.artifact': '制品', 'kind.container': '容器',
      'group.system': '系统边界', 'group.layer': '层', 'group.package': '包', 'group.module': '模块',
      'group.environment': '环境', 'group.boundary': '边界', 'group.zone': '区域',
      'fragment.alt': '分支', 'fragment.loop': '循环', 'fragment.opt': '可选', 'fragment.par': '并行', 'fragment.break': '中断',
      'relation.association': '关联', 'relation.inheritance': '继承', 'relation.implementation': '实现',
      'relation.composition': '组合', 'relation.aggregation': '聚合', 'relation.dependency': '依赖',
      'relation.include': '包含', 'relation.extend': '扩展', 'relation.generalization': '泛化',
      'relation.data': '数据流', 'relation.deploy': '部署',
      'member.field': '字段', 'member.method': '方法', 'member.column': '列', 'member.property': '属性', 'member.constant': '常量',
      'status.verified': '已关联源码', 'status.file': '已关联文件', 'status.unlinked': '未关联源码',
      'status.inferred': '未关联源码 · 推断', 'status.stale': '源码已变动，定位可能不准',
      'node.unlinked': '未关联源码', 'node.inferredShort': '推断', 'node.staleShort': '已变动', 'node.fileShort': '文件',
      'node.noSource': '未关联源码', 'node.moreMembers': '还有 {n} 项，点开看全部',
      'meta.nodes': '{n} 个元素', 'meta.links': '{n} 条关系', 'meta.created': '生成于 {time}',
      'meta.linked': '{n} 个已关联源码', 'meta.unlinked': '{n} 个未关联', 'meta.inferred': '{n} 个推断', 'meta.stale': '{n} 个已变动',
      'toolbar.zoomIn': '放大', 'toolbar.zoomOut': '缩小', 'toolbar.fit': '适应窗口（最小 75%，保持文字可读）', 'toolbar.history': '历史版本',
      'toolbar.tidy': '整理布局（清除手动拖动的位置）', 'toolbar.guide': '读图指南', 'toolbar.search': '搜索元素',
      'toolbar.closeSearch': '关闭搜索', 'toolbar.searchPlaceholder': '搜索元素、符号、成员、文件…',
      'search.hint': '输入关键词定位元素；匹配标题、符号、成员、文件和说明。',
      'search.empty': '没有匹配的元素',
      'searchReason.label': '名称', 'searchReason.symbol': '符号', 'searchReason.member': '成员', 'searchReason.file': '文件',
      'searchReason.detail': '说明', 'searchReason.spec': '要点',
      'canvas.panHint': '拖动空白处平移画布；Ctrl/⌘ + 滚轮缩放',
      'canvas.dragHint': '拖动可调整位置', 'canvas.seqDragHint': '左右拖动可调整参与者位置',
      'stale.banner': '源码已变化：{n} 个元素可能已过期。',
      'error.retry': '重试',
      'file.viewerTitle': '设计图',
      'file.redraw': 'AI 重画',
      'file.retry': '重试',
      'file.redrawing': 'AI 正在重画这张图',
      'file.redrawTitle': '重新读取源码并重画这张图',
      'file.auto': '自动重画',
      'file.autoTitle': '源码变化后自动让 AI 重画这张图；失败后不自动重试',
      'file.refreshFailed': '更新失败',
      'file.redrawFailed': 'AI 重画没有成功：{msg}',
      'file.staleRedraw': '让 AI 重画',
      'empty.title': '还没有设计图',
      'empty.text': '在对话里问「订单超时取消怎么实现」「这块的类关系是什么」「帮我先设计一下部署」，AI 会把对应的类图、时序图、状态图、架构图或流程图画在这里。',
      'empty.hint': '例如：订单超时取消的调用链是怎样的？',
      'loading': '正在读取设计图…', 'loadError': '设计图加载失败：{msg}',
      'inspector.close': '关闭', 'inspector.overviewTitle': '怎么读这张图', 'inspector.what': '它是什么',
      'inspector.source': '源码', 'inspector.openCode': '查看完整源码', 'inspector.codePeek': '代码片段',
      'inspector.codePeekLoading': '正在读取代码片段…', 'inspector.codePeekError': '无法读取代码片段：{msg}',
      'inspector.noSource': '这个元素还没有关联源码。可以点其他带绿色标记的元素，或让 AI 补上源码位置。',
      'inspector.inferredNote': '这是推断内容，没有源码依据。',
      'inspector.plannedNote': '这是设计项，还没有对应源码；实现后可以让 AI 补上 source。',
      'inspector.plannedFile': '计划文件', 'inspector.members': '成员与字段', 'inspector.noMembers': '没有列出成员。', 'inspector.lineCount': '共 {n} 行',
      'inspector.signature': '签名', 'inspector.spec': '实现要点', 'inspector.details': '细节', 'inspector.noDetail': '没有补充说明。',
      'inspector.entry': '进入动作', 'inspector.exit': '离开动作', 'inspector.technology': '技术栈',
      'inspector.responsibility': '职责', 'inspector.stereotype': '角色', 'inspector.symbol': '符号', 'inspector.file': '文件',
      'inspector.group': '所属分组', 'inspector.incoming': '指向它', 'inspector.outgoing': '从它出发',
      'inspector.noIncoming': '没有指向它的关系。', 'inspector.noOutgoing': '没有从它出发的关系。',
      'inspector.codePeekFileOnly': '这个元素只关联到文件，下面显示文件开头。',
      'inspector.codePeekMore': '其余 {n} 行在完整源码里', 'inspector.codePeekStale': '文件已变动，片段可能不是生成时的版本。',
      'overview.type': '图种', 'overview.status': '状态', 'overview.lines': '线条', 'overview.ops': '操作', 'overview.tips': '读图要点',
      'overview.statusTitle': '状态图例', 'overview.linesTitle': '线条与关系', 'overview.opsTitle': '基本操作',
      'overview.ops1': '点元素：看职责、成员、源码、代码片段和上下游关系。',
      'overview.ops2': '拖动元素调整位置；拖动空白处平移画布；Ctrl/⌘ + 滚轮缩放。',
      'overview.ops3': '按 / 搜索；方向键切换元素；带源码的元素按 Enter 打开完整源码；Esc 取消选中。',
      'overview.savedNote': '每张图都会写入工作目录 docs/code-map/（Markdown + JSON），随 Git 提交。',
      'legend.normal': '正常流转 / 关联', 'legend.error': '失败 / 异常', 'legend.async': '异步 / 返回',
      'legend.dependency': '依赖 / 实现 / 包含', 'legend.aggregation': '组合 / 聚合',
      'code.back': '返回设计图', 'code.loading': '正在读取源码…', 'code.error': '无法读取源码：{msg}',
      'code.stale': '源码在设计图生成后有改动，行号可能不准',
      'code.clippedTop': '已省略前 {n} 行（全文共 {total} 行）', 'code.clippedBottom': '已省略后 {n} 行（全文共 {total} 行）',
      'code.symbol': '符号 {name}',
      'history.title': '历史版本', 'history.current': '最新', 'history.viewing': '正在看', 'history.meta': '{type} · {n} 个元素 · {time}',
      'history.banner': '正在查看历史版本；最新版本是「{title}」。新图到达时会自动切回最新。',
      'history.goLatest': '返回最新',
    }
    const en = {
      'tab.title': 'Design map',
      'tab.fileTitle': 'Source',
      'guide.title': 'Design map',
      'guide.description': 'Turn code and software design into an interactive diagram: click elements, read code snippets and jump to source',
      'header.label': 'Design map',
      'header.title': 'Open the diagram folder',
      'dock.label': 'Design map',
      'dock.open': 'Open the diagram folder',
      'dock.stale': 'stale',
      'type.flow': 'Flowchart', 'type.class': 'Class', 'type.sequence': 'Sequence', 'type.state': 'State',
      'type.er': 'ER diagram', 'type.component': 'Component / architecture', 'type.deployment': 'Deployment',
      'type.usecase': 'Use case', 'type.dataflow': 'Data flow',
      'typeDesc.flow': 'Read branches, failures and async paths in execution order; edge labels are the conditions.',
      'typeDesc.class': 'Core objects, responsibilities, fields and methods, plus inheritance, implementation, composition and dependencies.',
      'typeDesc.sequence': 'Who calls whom: requests, replies, async messages and alt/loop fragments.',
      'typeDesc.state': 'Lifecycle: states, triggering events, guards and transition actions.',
      'typeDesc.er': 'Entities, columns, primary/foreign keys and cardinality between tables.',
      'typeDesc.component': 'Modules, services, layers, stacks and dependency direction.',
      'typeDesc.deployment': 'Environments, machines, containers, artifacts and databases.',
      'typeDesc.usecase': 'Actors, system boundary, and include/extend relationships between use cases.',
      'typeDesc.dataflow': 'Where data comes from, which process transforms it and which store it lands in.',
      'typeTip.flow.1': 'Diamonds are decisions with yes/no/failure labels; dashed lines mark errors or async work.',
      'typeTip.flow.2': 'Read the main chain top to bottom; follow red branches to see failure handling.',
      'typeTip.class.1': 'Fields sit above methods; + - # ~ mean public, private, protected and package visibility.',
      'typeTip.class.2': 'Hollow triangle = inheritance/implementation, filled diamond = composition, hollow diamond = aggregation, dashed arrow = dependency.',
      'typeTip.sequence.1': 'Read numbered messages top to bottom; solid = call, dashed = reply, open arrow = async.',
      'typeTip.sequence.2': 'Grey frames are alt / loop / opt / par fragments with their condition in the top-left tab.',
      'typeTip.state.1': 'Filled circle = initial, double ring = final; edges read event [guard] / action.',
      'typeTip.state.2': 'entry / exit on a state card are actions run on entering or leaving.',
      'typeTip.er.1': 'Read each table column by column; PK = primary key, FK = foreign key; nullable, unique and notes are shown in the inspector.',
      'typeTip.er.2': '1, 0..1, 0..*, 1..* at line ends are cardinalities, e.g. one order has many order items.',
      'typeTip.component.1': 'Background boxes are boundaries or layers; inner blocks are components, services, modules or databases.',
      'typeTip.component.2': 'Arrows point toward the dependency; labels name the protocol or purpose.',
      'typeTip.deployment.1': 'Background boxes are environments; members are servers, containers, artifacts or databases.',
      'typeTip.deployment.2': 'Edges show deployment or communication with protocol, port or action in the label.',
      'typeTip.usecase.1': 'Stick figures are actors, ovals are use cases, and the large box is the system boundary.',
      'typeTip.usecase.2': 'include means always required; extend marks an optional extension.',
      'typeTip.dataflow.1': 'Squares are external entities, rounded blocks are processes, cylinders/open stores are data stores.',
      'typeTip.dataflow.2': 'Labels on arrows are the data that moves, not control flow.',
      'kind.entry': 'Entry', 'kind.step': 'Step', 'kind.decision': 'Decision', 'kind.async': 'Async', 'kind.end': 'End',
      'kind.store': 'Store', 'kind.external': 'External system', 'kind.process': 'Process', 'kind.datastore': 'Data store',
      'kind.database': 'Database', 'kind.queue': 'Queue', 'kind.service': 'Service', 'kind.class': 'Class',
      'kind.interface': 'Interface', 'kind.enum': 'Enum', 'kind.abstract': 'Abstract class', 'kind.component': 'Component',
      'kind.module': 'Module', 'kind.package': 'Package', 'kind.participant': 'Participant', 'kind.actor': 'Actor',
      'kind.usecase': 'Use case', 'kind.system': 'System', 'kind.state': 'State', 'kind.initial': 'Initial',
      'kind.final': 'Final', 'kind.choice': 'Choice', 'kind.entity': 'Entity', 'kind.view': 'View', 'kind.node': 'Node',
      'kind.server': 'Server', 'kind.artifact': 'Artifact', 'kind.container': 'Container',
      'group.system': 'System boundary', 'group.layer': 'Layer', 'group.package': 'Package', 'group.module': 'Module',
      'group.environment': 'Environment', 'group.boundary': 'Boundary', 'group.zone': 'Zone',
      'fragment.alt': 'alt', 'fragment.loop': 'loop', 'fragment.opt': 'opt', 'fragment.par': 'par', 'fragment.break': 'break',
      'relation.association': 'association', 'relation.inheritance': 'inheritance', 'relation.implementation': 'implementation',
      'relation.composition': 'composition', 'relation.aggregation': 'aggregation', 'relation.dependency': 'dependency',
      'relation.include': 'include', 'relation.extend': 'extend', 'relation.generalization': 'generalization',
      'relation.data': 'data flow', 'relation.deploy': 'deploy',
      'member.field': 'field', 'member.method': 'method', 'member.column': 'column', 'member.property': 'property', 'member.constant': 'constant',
      'status.verified': 'Source linked', 'status.file': 'File linked', 'status.unlinked': 'No source link',
      'status.inferred': 'No source link · inferred', 'status.stale': 'Source changed; location may be off',
      'node.unlinked': 'No source link', 'node.inferredShort': 'Inferred', 'node.staleShort': 'Changed', 'node.fileShort': 'File',
      'node.noSource': 'No source link', 'node.moreMembers': '{n} more — open to see all',
      'meta.nodes': '{n} elements', 'meta.links': '{n} relations', 'meta.created': 'Created {time}',
      'meta.linked': '{n} linked to source', 'meta.unlinked': '{n} unlinked', 'meta.inferred': '{n} inferred', 'meta.stale': '{n} changed',
      'toolbar.zoomIn': 'Zoom in', 'toolbar.zoomOut': 'Zoom out', 'toolbar.fit': 'Fit to width (min 75%, stays readable)', 'toolbar.history': 'History',
      'toolbar.tidy': 'Tidy layout (clear manual positions)', 'toolbar.guide': 'Reading guide', 'toolbar.search': 'Search elements',
      'toolbar.closeSearch': 'Close search', 'toolbar.searchPlaceholder': 'Search elements, symbols, members, files…',
      'search.hint': 'Type to locate an element by label, symbol, member, file or description.',
      'search.empty': 'No matching element',
      'searchReason.label': 'label', 'searchReason.symbol': 'symbol', 'searchReason.member': 'member', 'searchReason.file': 'file',
      'searchReason.detail': 'description', 'searchReason.spec': 'note',
      'canvas.panHint': 'Drag empty space to pan; Ctrl/⌘ + wheel to zoom',
      'canvas.dragHint': 'Drag to move', 'canvas.seqDragHint': 'Drag horizontally to move this participant',
      'stale.banner': 'Source changed: {n} elements may be stale.',
      'error.retry': 'Retry',
      'file.viewerTitle': 'Design map',
      'file.redraw': 'AI redraw',
      'file.retry': 'Retry',
      'file.redrawing': 'AI is redrawing this diagram',
      'file.redrawTitle': 'Read the source again and redraw this diagram',
      'file.auto': 'Auto redraw',
      'file.autoTitle': 'Redraw with AI when source changes; failures are not retried automatically',
      'file.refreshFailed': 'Refresh failed',
      'file.redrawFailed': 'AI redraw did not finish: {msg}',
      'file.staleRedraw': 'Redraw with AI',
      'empty.title': 'No design map yet',
      'empty.text': 'Ask how a feature is implemented, how its classes relate, or to sketch a deployment, and the matching class, sequence, state, architecture or flow diagram will appear here.',
      'empty.hint': 'e.g. What is the call chain for cancelling an expired order?',
      'loading': 'Loading design map…', 'loadError': 'Failed to load map: {msg}',
      'inspector.close': 'Close', 'inspector.overviewTitle': 'How to read this diagram', 'inspector.what': 'What it is',
      'inspector.source': 'Source', 'inspector.openCode': 'Open full source', 'inspector.codePeek': 'Code snippet',
      'inspector.codePeekLoading': 'Loading code snippet…', 'inspector.codePeekError': 'Cannot load code snippet: {msg}',
      'inspector.noSource': 'This element has no linked source yet. Select an element with a green mark, or ask the AI to add a source location.',
      'inspector.inferredNote': 'This is inferred and has no source backing.',
      'inspector.plannedNote': 'This is a design item with no source yet; ask the AI to add source once implemented.',
      'inspector.plannedFile': 'Planned file', 'inspector.members': 'Members & columns', 'inspector.noMembers': 'No members listed.', 'inspector.lineCount': '{n} lines',
      'inspector.signature': 'Signature', 'inspector.spec': 'Implementation notes', 'inspector.details': 'Details', 'inspector.noDetail': 'No extra description.',
      'inspector.entry': 'Entry action', 'inspector.exit': 'Exit action', 'inspector.technology': 'Technology',
      'inspector.responsibility': 'Responsibility', 'inspector.stereotype': 'Stereotype', 'inspector.symbol': 'Symbol', 'inspector.file': 'File',
      'inspector.group': 'Group', 'inspector.incoming': 'Points here', 'inspector.outgoing': 'Starts here',
      'inspector.noIncoming': 'No incoming relations.', 'inspector.noOutgoing': 'No outgoing relations.',
      'inspector.codePeekFileOnly': 'This element links only to a file, showing the top of that file.',
      'inspector.codePeekMore': '{n} more lines in the full source', 'inspector.codePeekStale': 'File changed; the snippet may differ from when the diagram was built.',
      'overview.type': 'Diagram', 'overview.status': 'Status', 'overview.lines': 'Lines', 'overview.ops': 'Controls', 'overview.tips': 'Reading tips',
      'overview.statusTitle': 'Status legend', 'overview.linesTitle': 'Lines & relations', 'overview.opsTitle': 'Controls',
      'overview.ops1': 'Click an element for responsibilities, members, source, a code snippet and neighbours.',
      'overview.ops2': 'Drag elements to arrange; drag empty canvas to pan; Ctrl/⌘ + wheel to zoom.',
      'overview.ops3': 'Press / to search, arrows to move, Enter on a linked element to open source, Esc to deselect.',
      'overview.savedNote': 'Every diagram is saved to docs/code-map/ (Markdown + JSON) in the workspace.',
      'legend.normal': 'Normal flow / association', 'legend.error': 'Failure / error', 'legend.async': 'Async / reply',
      'legend.dependency': 'Dependency / implementation / include', 'legend.aggregation': 'Composition / aggregation',
      'code.back': 'Back to diagram', 'code.loading': 'Loading source…', 'code.error': 'Cannot load source: {msg}',
      'code.stale': 'Source changed since this diagram was created; line numbers may be off.',
      'code.clippedTop': '{n} earlier lines omitted ({total} total)', 'code.clippedBottom': '{n} later lines omitted ({total} total)',
      'code.symbol': 'symbol {name}',
      'history.title': 'History', 'history.current': 'Latest', 'history.viewing': 'Viewing', 'history.meta': '{type} · {n} elements · {time}',
      'history.banner': 'Viewing a history version. Latest is “{title}”. A newly arrived diagram switches back automatically.',
      'history.goLatest': 'Back to latest',
    }
    function makeT(locale) {
      const isZh = !locale || String(locale).toLowerCase().startsWith('zh')
      const dict = isZh ? zh : en
      return (key, params) => {
        let s = dict[key] != null ? dict[key] : (zh[key] != null ? zh[key] : key)
        if (params) for (const [k, v] of Object.entries(params)) s = s.split('{' + k + '}').join(String(v))
        return s
      }
    }
    function currentT() {
      return makeT(typeof document !== 'undefined' ? document.documentElement.lang : 'zh')
    }

    async function api(path, init) {
      const r = await fetch(API_BASE + path, init)
      let d = {}
      try { d = await r.json() } catch { /* ignore */ }
      if (!r.ok || d.ok === false) {
        const err = new Error((d && d.error) || ('HTTP ' + r.status))
        err.body = d
        throw err
      }
      return d
    }

    // ───────────────────────── small helpers ─────────────────────────
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
    const cx = (...parts) => parts.filter(Boolean).join(' ')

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
    function typeOf(map) {
      return map && DIAGRAM_TYPES.includes(map.type) ? map.type : 'flow'
    }
    /** Palette colours chosen by the AI; the canvas itself always stays white. */
    function paletteStyle(map) {
      const p = map && map.palette
      return p && p.colors ? p.colors : undefined
    }
    function statusKeyOf(node) {
      if (!node) return 'unlinked'
      if (node.stale) return 'stale'
      if (node.status === 'verified') return 'verified'
      if (node.status === 'file') return 'file'
      if (node.inferred) return 'inferred'
      return 'unlinked'
    }
    function textWidthPx(value, px) {
      const s = String(value || '')
      let units = 0
      for (const ch of s) units += ch.codePointAt(0) > 0x2e7f ? 1.85 : 1
      return units * ((px || 12) * 0.53)
    }
    function labelLines(value, width, px) {
      const inner = Math.max(40, width - 26)
      return clamp(Math.ceil(textWidthPx(value, px || 13) / inner), 1, 2)
    }
    function memberMainText(m) {
      const vis = m.visibility || ''
      if (m.kind === 'method') return vis + (m.signature || (m.name + '()'))
      return vis + m.name + (m.type ? ': ' + m.type : '')
    }
    function memberShortText(m) {
      if (m.kind === 'method') return m.signature || (m.name + '()')
      return m.name
    }
    function nodeSubText(node) {
      const sym = (node.source && node.source.symbol) || node.symbol || ''
      if (node.source && node.source.path) {
        const range = formatLines(node.source.startLine, node.source.endLine)
        const file = basename(node.source.path) + (range ? ':' + range.replace('L', '') : '')
        return [sym, file].filter(Boolean).join(' · ')
      }
      return [sym, node.file || ''].filter(Boolean).join(' · ')
    }
    function edgeStateText(e) {
      const parts = []
      if (e.label) parts.push(e.label)
      if (e.guard) parts.push('[' + e.guard + ']')
      if (e.action) parts.push('/ ' + e.action)
      return parts.join(' ')
    }
    function messageText(e) {
      let label = String(e.label || '').trim()
      if (e.params) label += '(' + e.params + ')'
      const cond = e.condition || e.guard
      if (cond) label = '[' + cond + '] ' + label
      return label
    }
    function edgeText(type, e) {
      if (type === 'sequence') return messageText(e)
      if (type === 'state') return edgeStateText(e)
      let text = e.label || ''
      if (e.condition) text += (text ? ' ' : '') + '[' + e.condition + ']'
      return text
    }
    function visibleMembers(node, shape) {
      const members = Array.isArray(node.members) ? node.members : []
      if (shape === 'entity') {
        const columns = members.slice(0, 6)
        return { columns, fields: [], methods: [], hidden: Math.max(0, members.length - columns.length) }
      }
      if (shape === 'class') {
        const fields = members.filter((m) => m.kind !== 'method').slice(0, 4)
        const methods = members.filter((m) => m.kind === 'method').slice(0, 4)
        return { columns: [], fields, methods, hidden: Math.max(0, members.length - fields.length - methods.length) }
      }
      return { columns: [], fields: [], methods: [], hidden: 0 }
    }

    // ───────────────────────── layout ─────────────────────────
    const GAP_X = 48
    const GAP_Y = 96
    const LEFT_GUTTER = 150
    const RIGHT_GUTTER = 120
    const TOP_PAD = 76
    const BOTTOM_PAD = 44
    const MAX_ROW_W = 900
    const FIT_MIN_ZOOM = 0.75

    function nodeShape(type, node) {
      const kind = node.kind || 'step'
      // Sequence participants are always lifeline headers, even when their role is actor/store/etc.
      if (type === 'sequence') return 'card'
      if (kind === 'initial' || kind === 'final') return 'pseudo'
      if (kind === 'actor') return 'actor'
      if (kind === 'decision' || kind === 'choice') return 'decision'
      if (kind === 'usecase') return 'usecase'
      const members = Array.isArray(node.members) ? node.members : []
      const hasColumn = members.some((m) => m && (m.kind === 'column' || m.pk || m.fk))
      if (type === 'er' || (hasColumn && !members.some((m) => m && m.kind === 'method'))) return 'entity'
      if (type === 'class' || (['class', 'interface', 'enum', 'abstract', 'service'].includes(kind) && members.some((m) => m && m.kind === 'method'))) return 'class'
      if (kind === 'external') return 'external'
      if (kind === 'database' || kind === 'datastore' || kind === 'store') return 'cylinder'
      if (kind === 'queue') return 'queue'
      if (kind === 'node' || kind === 'server' || kind === 'container' || kind === 'artifact') return 'deploy'
      return 'card'
    }

    function sequenceSubText(node) {
      return node.stereotype || node.symbol || (node.source && node.source.symbol) || basename(node.source && node.source.path) || node.file || ''
    }
    function sequenceNodeSize(node) {
      const label = String(node.label || '')
      const sub = sequenceSubText(node)
      const w = clamp(Math.round(Math.max(textWidthPx(label, 13), textWidthPx(sub, 10.5)) + 34), 124, 224)
      const labelH = labelLines(label, w, 13) > 1 ? 30 : 15
      const detail = String(node.detail || '').trim()
      const detailLines = detail ? clamp(Math.ceil(textWidthPx(detail, 10.5) / Math.max(40, w - 26)), 1, 2) : 0
      const detailH = detail ? 3 + detailLines * 14 : 0
      const h = 19 + 18 + labelH + (sub ? 18 : 0) + detailH
      return { w, h }
    }

    /** CSS-pixel size of a node card (also decides how many members to show). */
    function nodeSize(type, node) {
      if (type === 'sequence') {
        const sz = sequenceNodeSize(node)
        return { w: sz.w, h: sz.h, shape: 'card' }
      }
      const shape = nodeShape(type, node)
      if (shape === 'pseudo') return { w: 46, h: 46, shape }
      if (shape === 'actor') return { w: 104, h: 108, shape }
      if (shape === 'decision') return { w: 190, h: 112, shape }
      if (shape === 'usecase') return { w: 186, h: 78, shape }
      if (shape === 'class') {
        const vis = visibleMembers(node, 'class')
        const detailH = String(node.detail || '').trim() ? 15 : 0
        const footH = nodeSubText(node) ? 21 : 0
        const h = 66 + detailH + footH + (vis.fields.length ? 10 + vis.fields.length * 17 : 0) +
          (vis.methods.length ? 10 + vis.methods.length * 17 : 0) + (vis.hidden ? 18 : 0)
        return { w: 252, h, shape }
      }
      if (shape === 'entity') {
        const vis = visibleMembers(node, 'entity')
        const detailH = String(node.detail || '').trim() ? 15 : 0
        const footH = nodeSubText(node) ? 21 : 0
        const h = 66 + detailH + footH + (vis.columns.length ? 10 + vis.columns.length * 17 : 0) + (vis.hidden ? 18 : 0)
        return { w: 252, h, shape }
      }
      const w = type === 'flow' ? 182 : (type === 'state' ? 198 : ((type === 'component' || type === 'deployment') ? 206 : ((type === 'dataflow' || type === 'usecase') ? 186 : 188)))
      const lines = labelLines(node.label, w, 13)
      let extras = 0
      if (type === 'state') extras += (node.entry ? 1 : 0) + (node.exit ? 1 : 0)
      if (node.technology) extras += 1
      let rich = 0
      if (node.signature) rich += 18
      const detail = String(node.detail || '').trim()
      if (detail) rich += 3 + clamp(Math.ceil(textWidthPx(detail, 10.5) / Math.max(40, w - 28)), 1, 2) * 14
      const h = (lines > 1 ? 92 : 78) + extras * 16 + rich
      return { w, h, shape }
    }

    /** Smooth rounded-corner path through axis-aligned waypoints (a soft metro-line look). */
    function roundedPath(points, radius) {
      const r0 = radius == null ? 16 : radius
      if (!points || !points.length) return ''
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

    function edgeLineStyle(type, e) {
      if (e.kind === 'error') return 'error'
      if (e.kind === 'async') return 'async'
      if (e.kind === 'reply') return 'reply'
      if (['implementation', 'dependency', 'include', 'extend'].includes(e.relation)) return 'dashed'
      if (type === 'state' && e.relation === 'dependency') return 'dashed'
      return 'normal'
    }
    function edgeMarkers(type, e) {
      const rel = e.relation || ''
      if (rel === 'inheritance' || rel === 'generalization') return { end: 'triangle' }
      if (rel === 'implementation') return { end: 'triangle' }
      if (rel === 'composition') return { start: 'diamond-filled-start' }
      if (rel === 'aggregation') return { start: 'diamond-hollow-start' }
      if (rel === 'dependency' || rel === 'include' || rel === 'extend' || rel === 'association') return { end: 'open' }
      if (e.kind === 'error') return { end: 'error' }
      if (e.kind === 'async') return { end: 'async' }
      return { end: 'normal' }
    }

    /**
     * Layered layout for the eight graph-like families (everything except
     * sequence): variable-size cards, adaptive row wrapping, barycenter ordering
     * within layers, per-edge ports, side-gutter lanes for long/back edges, and
     * group boxes around leaf elements.
     */
    function layoutGraph(map, overrides) {
      const type = typeOf(map)
      const list = (Array.isArray(map && map.nodes) ? map.nodes : []).map((n, i) => {
        const sz = n.__sz || nodeSize(type, n)
        return { ...n, _i: i, _w: sz.w, _h: sz.h, _shape: sz.shape }
      })
      const byId = new Map(list.map((n) => [n.id, n]))
      const validEdges = []
      ;(Array.isArray(map && map.edges) ? map.edges : []).forEach((e, i) => {
        if (!e || !byId.has(e.from) || !byId.has(e.to)) return
        validEdges.push({ ...e, _ei: i })
      })

      // 1) DFS back edges so the forward graph is a DAG.
      const outAdj = new Map(list.map((n) => [n.id, []]))
      for (const e of validEdges) outAdj.get(e.from).push(e)
      const state = new Map()
      const backSet = new Set()
      const dfs = (u) => {
        state.set(u, 1)
        for (const e of outAdj.get(u)) {
          const s = state.get(e.to) || 0
          if (s === 1) backSet.add(e._ei)
          else if (s === 0) dfs(e.to)
        }
        state.set(u, 2)
      }
      for (const n of list) if (!state.get(n.id)) dfs(n.id)

      // 2) Longest-path layering on the DAG.
      const fwd = new Map(list.map((n) => [n.id, []]))
      const indeg = new Map(list.map((n) => [n.id, 0]))
      const preds = new Map(list.map((n) => [n.id, []]))
      const succs = new Map(list.map((n) => [n.id, []]))
      for (const e of validEdges) {
        if (backSet.has(e._ei)) continue
        fwd.get(e.from).push(e.to)
        indeg.set(e.to, indeg.get(e.to) + 1)
        preds.get(e.to).push(e.from)
        succs.get(e.from).push(e.to)
      }
      const layer = new Map(list.map((n) => [n.id, 0]))
      const queue = list.filter((n) => indeg.get(n.id) === 0).map((n) => n.id)
      while (queue.length) {
        const u = queue.shift()
        for (const v of fwd.get(u)) {
          if (layer.get(u) + 1 > layer.get(v)) layer.set(v, layer.get(u) + 1)
          indeg.set(v, indeg.get(v) - 1)
          if (indeg.get(v) === 0) queue.push(v)
        }
      }

      // 3) Layer ordering (group members first, then barycenter sweeps).
      const layers = new Map()
      for (const n of list) {
        const l = layer.get(n.id) || 0
        if (!layers.has(l)) layers.set(l, [])
        layers.get(l).push(n)
      }
      const layerKeys = [...layers.keys()].sort((a, b) => a - b)
      const groupIndex = new Map((map.groups || []).map((g, i) => [g.id, i]))
      for (const l of layerKeys) {
        layers.get(l).sort((a, b) => ((groupIndex.get(a.group || '') ?? -1) - (groupIndex.get(b.group || '') ?? -1)) || a._i - b._i)
      }
      const avgRank = (ids, rank) => {
        const vals = (ids || []).map((id) => rank.get(id)).filter((v) => v != null)
        if (!vals.length) return Infinity
        return vals.reduce((s, v) => s + v, 0) / vals.length
      }
      const rankMap = () => {
        const r = new Map()
        for (const l of layerKeys) layers.get(l).forEach((n, i) => r.set(n.id, i))
        return r
      }
      for (let iter = 0; iter < 3; iter++) {
        let rank = rankMap()
        for (let li = 1; li < layerKeys.length; li++) {
          const arr = layers.get(layerKeys[li])
          arr.sort((a, b) => (avgRank(preds.get(a.id), rank) - avgRank(preds.get(b.id), rank)) || (rank.get(a.id) - rank.get(b.id)))
          arr.forEach((n, i) => rank.set(n.id, i))
        }
        rank = rankMap()
        for (let li = layerKeys.length - 2; li >= 0; li--) {
          const arr = layers.get(layerKeys[li])
          arr.sort((a, b) => (avgRank(succs.get(a.id), rank) - avgRank(succs.get(b.id), rank)) || (rank.get(a.id) - rank.get(b.id)))
          arr.forEach((n, i) => rank.set(n.id, i))
        }
      }

      // 4) Adaptive rows inside each layer.
      const rows = []
      for (const l of layerKeys) {
        let row = []
        let rowW = 0
        for (const n of layers.get(l)) {
          const add = row.length ? GAP_X + n._w : n._w
          if (row.length && rowW + add > MAX_ROW_W) {
            rows.push({ layer: l, nodes: row })
            row = []
            rowW = 0
          }
          row.push(n)
          rowW += (row.length > 1 ? GAP_X : 0) + n._w
        }
        if (row.length) rows.push({ layer: l, nodes: row })
      }
      const maxRowW = Math.max(220, ...rows.map((r) => r.nodes.reduce((s, n, i) => s + n._w + (i ? GAP_X : 0), 0)))
      const baseW = Math.max(maxRowW + LEFT_GUTTER + RIGHT_GUTTER, 360)
      const pos = new Map()
      let y = TOP_PAD
      rows.forEach((row, ri) => {
        const rw = row.nodes.reduce((s, n, i) => s + n._w + (i ? GAP_X : 0), 0)
        const rowH = Math.max(...row.nodes.map((n) => n._h))
        const contentW = Math.max(baseW - LEFT_GUTTER - RIGHT_GUTTER, rw)
        let x = LEFT_GUTTER + (contentW - rw) / 2
        row.nodes.forEach((n, ci) => {
          pos.set(n.id, { x, y: y + (rowH - n._h) / 2, row: ri, col: ci, layer: row.layer, w: n._w, h: n._h })
          x += n._w + GAP_X
        })
        y += rowH + GAP_Y
      })
      if (overrides && typeof overrides === 'object') {
        for (const n of list) {
          const o = overrides[n.id]
          if (o && Number.isFinite(o.x) && Number.isFinite(o.y)) {
            const p = pos.get(n.id)
            p.x = clamp(o.x, 8, 8000)
            p.y = clamp(o.y, 8, 9000)
            p.moved = true
          }
        }
      }

      // 5) Group boxes (nested groups union leaves and child boxes).
      const groupsIn = Array.isArray(map.groups) ? map.groups : []
      const groupById = new Map(groupsIn.map((g) => [g.id, g]))
      const depthOf = (id) => {
        let d = 0
        let cur = groupById.get(id)
        const seen = new Set()
        while (cur && cur.parent && groupById.has(cur.parent) && !seen.has(cur.parent)) {
          seen.add(cur.parent)
          d++
          cur = groupById.get(cur.parent)
        }
        return d
      }
      const bboxMemo = new Map()
      const bboxFor = (gid) => {
        if (bboxMemo.has(gid)) return bboxMemo.get(gid)
        let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity
        for (const n of list) {
          if (n.group !== gid) continue
          const p = pos.get(n.id)
          if (!p) continue
          minX = Math.min(minX, p.x); minY = Math.min(minY, p.y)
          maxX = Math.max(maxX, p.x + p.w); maxY = Math.max(maxY, p.y + p.h)
        }
        for (const child of groupsIn.filter((g) => g.parent === gid)) {
          const b = bboxFor(child.id)
          if (!b) continue
          minX = Math.min(minX, b.x); minY = Math.min(minY, b.y)
          maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h)
        }
        let out = null
        if (Number.isFinite(minX)) out = { x: minX - 16, y: minY - 34, w: maxX - minX + 32, h: maxY - minY + 34 + 14 }
        bboxMemo.set(gid, out)
        return out
      }
      const groupBoxes = []
      for (const g of groupsIn) {
        const b = bboxFor(g.id)
        if (b) groupBoxes.push({ ...g, ...b, depth: depthOf(g.id) })
      }
      groupBoxes.sort((a, b) => a.depth - b.depth || a.y - b.y || a.x - b.x)
      // Mark partially overlapping sibling boxes so the renderer can calm their fills down.
      const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      const contains = (outer, inner) => outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h
      for (let i = 0; i < groupBoxes.length; i++) {
        for (let j = i + 1; j < groupBoxes.length; j++) {
          const a = groupBoxes[i]; const b = groupBoxes[j]
          if (overlaps(a, b) && !contains(a, b) && !contains(b, a)) {
            a.partialOverlap = true
            b.partialOverlap = true
          }
        }
      }

      // 6) Edge ports, routing, labels.
      const outList = new Map(list.map((n) => [n.id, []]))
      const inList = new Map(list.map((n) => [n.id, []]))
      for (const e of validEdges) {
        if (e.from === e.to) continue
        outList.get(e.from).push(e); inList.get(e.to).push(e)
      }
      for (const arr of outList.values()) arr.sort((a, b) => pos.get(a.to).x - pos.get(b.to).x)
      for (const arr of inList.values()) arr.sort((a, b) => pos.get(a.from).x - pos.get(b.from).x)
      const portFactor = (arr, edge) => arr.length <= 1 ? 0.5 : (arr.indexOf(edge) + 1) / (arr.length + 1)
      let minNodeX = Infinity; let maxNodeX = -Infinity
      for (const p of pos.values()) { minNodeX = Math.min(minNodeX, p.x); maxNodeX = Math.max(maxNodeX, p.x + p.w) }
      const contentMinX = Math.min(minNodeX, ...groupBoxes.map((g) => g.x))
      const contentMaxX = Math.max(maxNodeX, ...groupBoxes.map((g) => g.x + g.w))
      const laneCounts = { left: 0, right: 0 }
      const elbowCounts = new Map()
      const selfCounts = new Map()
      const edges = validEdges.map((e, index) => {
        if (e.from === e.to) {
          // Self relations / transitions / messages on a graph: a small loop above the card's top edge.
          const p = pos.get(e.from)
          const k = selfCounts.get(e.from) || 0
          selfCounts.set(e.from, k + 1)
          const seg = k % 3
          const x1 = p.x + p.w * (0.46 + seg * 0.14)
          const x2 = x1 + p.w * 0.14
          const lift = 26 + Math.floor(k / 3) * 12 + seg * 3
          const top = p.y
          const d = `M ${x1} ${top} C ${x1} ${top - lift}, ${x2} ${top - lift}, ${x2} ${top}`
          const markers = edgeMarkers(type, e)
          return {
            ...e, index, d, mode: 'loop', back: false, labelX: (x1 + x2) / 2, labelY: Math.max(10, top - lift - 8),
            x1, y1: top, x2, y2: top, style: edgeLineStyle(type, e),
            markerEnd: markers.end || null, markerStart: markers.start || null,
            fromCardX: x1, fromCardY: top, toCardX: x2, toCardY: top,
          }
        }
        const a = pos.get(e.from)
        const b = pos.get(e.to)
        const x1 = a.x + a.w * portFactor(outList.get(e.from), e)
        const x2 = b.x + b.w * portFactor(inList.get(e.to), e)
        const y1 = a.y + a.h
        const y2 = b.y
        const span = y2 - y1
        const dx = Math.abs(x2 - x1)
        let mode = 'direct'; let d = ''; let labelX = 0; let labelY = 0
        if (span >= -4 && span <= GAP_Y + 40) {
          if (dx <= 34) {
            const my = (y1 + y2) / 2
            d = `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`
            labelX = (x1 + x2) / 2; labelY = my
          } else {
            mode = 'elbow'
            const key = pos.get(e.from).row + '->' + pos.get(e.to).row
            const k = elbowCounts.get(key) || 0
            elbowCounts.set(key, k + 1)
            // Stagger horizontal segments between two rows so parallel edges do not merge into one line.
            const gapY = y1 + clamp(22 + (k % 3) * 24, 18, Math.max(18, span - 14))
            d = roundedPath([{ x: x1, y: y1 }, { x: x1, y: gapY }, { x: x2, y: gapY }, { x: x2, y: y2 }], 16)
            labelX = (x1 + x2) / 2; labelY = gapY
          }
        } else {
          mode = 'detour'
          // Spread detour lanes across both sides so many back/cross edges never bunch up.
          let side = (x1 + x2) / 2 < baseW / 2 ? 'left' : 'right'
          if (laneCounts[side] >= 3) side = side === 'left' ? 'right' : 'left'
          const idx = laneCounts[side]++
          let laneX
          if (side === 'left') laneX = Math.max(16, contentMinX - 36 - idx * 32)
          else laneX = Math.max(contentMaxX + 36, maxNodeX + 36) + idx * 32
          const pad = Math.max(14, Math.min(26, Math.abs(span) / 4))
          const g1 = y1 + pad
          const g2 = y2 - pad
          d = roundedPath([{ x: x1, y: y1 }, { x: x1, y: g1 }, { x: laneX, y: g1 }, { x: laneX, y: g2 }, { x: x2, y: g2 }, { x: x2, y: y2 }], 18)
          labelX = side === 'left' ? Math.max(44, laneX) : laneX
          labelY = g1 + (g2 - g1) * Math.min(0.78, 0.18 + idx * 0.26)
        }
        const markers = edgeMarkers(type, e)
        return {
          ...e, index, d, mode, back: mode === 'detour', labelX, labelY, x1, y1, x2, y2,
          style: edgeLineStyle(type, e), markerEnd: markers.end || null, markerStart: markers.start || null,
          fromCardX: x1, fromCardY: y1 + 15, toCardX: x2, toCardY: y2 - 13,
        }
      })

      // 7) Bounds — leave room for larger, fully visible edge labels (including wrap).
      let width = baseW
      let height = y - GAP_Y + BOTTOM_PAD
      for (const p of pos.values()) {
        width = Math.max(width, p.x + p.w + RIGHT_GUTTER)
        height = Math.max(height, p.y + p.h + BOTTOM_PAD)
      }
      for (const g of groupBoxes) {
        width = Math.max(width, g.x + g.w + 32)
        height = Math.max(height, g.y + g.h + 32)
      }
      for (const e of edges) {
        const text = edgeText(type, e)
        if (e.mode === 'detour') width = Math.max(width, e.labelX + 24)
        if (!text && !e.relation) continue
        const half = Math.min(132, Math.max(32, text.length * 6.2 + 12))
        e.labelX = Math.max(half + 6, e.labelX)
        e.labelY = Math.max(20, e.labelY)
        width = Math.max(width, e.labelX + half + 12)
        height = Math.max(height, e.labelY + 28)
      }
      return {
        kind: 'graph', type, width: Math.ceil(width), height: Math.ceil(height),
        nodes: list.map((n) => ({ ...n, pos: pos.get(n.id) })),
        edges, groups: groupBoxes, rowCount: rows.length, nodeW: 182, nodeH: 78,
      }
    }

    /** Keep a three-argument flow-layout helper for pure tests and older callers. */
    function layoutFlow(nodes, edges, overrides) {
      return layoutGraph({ type: 'flow', nodes: nodes || [], edges: edges || [], groups: [] }, overrides)
    }

    /**
     * Sequence layout: participants along the top, lifelines downward, messages
     * ordered by `order` (fallback: array index), self messages as loops,
     * fragments as boxes spanning their message range, activation bars derived
     * from sync/reply messages.
     */
    function layoutSequence(map, overrides) {
      const rawNodes = Array.isArray(map && map.nodes) ? map.nodes : []
      const nodes = rawNodes.map((n, i) => {
        const sz = sequenceNodeSize(n)
        return { ...n, _i: i, _w: sz.w, _h: sz.h, _shape: 'card' }
      })
      const margin = 84
      const gap = 48
      const top = 34
      const boxH = Math.max(48, ...nodes.map((n) => n._h))
      let x = margin
      const centers = new Map()
      for (const n of nodes) {
        n.pos = { x, y: top, w: n._w, h: boxH, cx: x + n._w / 2, row: 0, col: n._i }
        centers.set(n.id, n.pos.cx)
        x += n._w + gap
      }
      let width = Math.max(440, x - gap + margin)
      if (overrides && typeof overrides === 'object') {
        for (const n of nodes) {
          const o = overrides[n.id]
          if (o && Number.isFinite(o.x)) {
            n.pos.x = clamp(o.x, 12, 8000)
            n.pos.cx = n.pos.x + n._w / 2
            centers.set(n.id, n.pos.cx)
            n.pos.moved = true
          }
        }
        width = Math.max(width, ...nodes.map((n) => n.pos.x + n._w + margin))
      }
      const nodeById = new Map(nodes.map((n) => [n.id, n]))
      const valid = []
      ;(Array.isArray(map && map.edges) ? map.edges : []).forEach((e, i) => {
        if (!e || !nodeById.has(e.from) || !nodeById.has(e.to)) return
        valid.push({ ...e, _i: i })
      })
      valid.sort((a, b) => (a.order != null ? a.order : a._i) - (b.order != null ? b.order : b._i) || a._i - b._i)
      const yStart = top + boxH + 52
      let y = yStart
      const messages = valid.map((e, i) => {
        const fromX = centers.get(e.from)
        const toX = centers.get(e.to)
        const self = e.from === e.to
        const h = self ? 78 : 64
        const msg = {
          ...e, index: i, self, height: h, fromX, toX,
          labelX: self ? fromX + 40 : clamp((fromX + toX) / 2, 138, Math.max(138, width - 138)),
          labelY: self ? y + 12 : y - 10,
        }
        if (self) {
          msg.d = roundedPath([{ x: fromX, y }, { x: fromX + 38, y }, { x: fromX + 38, y: y + 28 }, { x: fromX + 2, y: y + 28 }], 8)
        } else {
          const dir = toX >= fromX ? 1 : -1
          msg.d = `M ${fromX + dir * 5} ${y} L ${toX - dir * 3} ${y}`
        }
        msg.y = y
        y += h
        return msg
      })
      const lastY = messages.length ? messages[messages.length - 1].y + (messages[messages.length - 1].self ? 24 : 0) : yStart
      const height = Math.max(top + boxH + 120, lastY + 52)

      // Activation bars: open on a sync call to the target, close on its reply.
      const bars = []
      const open = new Map()
      for (const m of messages) {
        if (m.kind === 'reply') {
          if (open.has(m.from)) {
            bars.push({ nodeId: m.from, x: centers.get(m.from), y1: open.get(m.from), y2: m.y })
            open.delete(m.from)
          }
        } else if (m.kind !== 'async' && !m.self) {
          if (!open.has(m.to)) open.set(m.to, m.y)
        }
      }
      for (const [id, y1] of open) bars.push({ nodeId: id, x: centers.get(id), y1, y2: height - 26 })

      // Fragments span their message range; nested fragments are inset by depth.
      const posById = new Map(valid.map((e, i) => [e.id, i]))
      const rawFrags = []
      for (const f of (Array.isArray(map.fragments) ? map.fragments : [])) {
        let a = posById.has(f.fromMessage) ? posById.get(f.fromMessage) : 0
        let b = posById.has(f.toMessage) ? posById.get(f.toMessage) : valid.length - 1
        if (a > b) [a, b] = [b, a]
        if (a < 0 || !messages[a] || !messages[b]) continue
        rawFrags.push({ ...f, _a: a, _b: b, kind: f.kind || 'opt', label: f.label || '' })
      }
      const fragments = rawFrags.map((f) => {
        let depth = 0
        for (const other of rawFrags) {
          if (other === f) continue
          if (other._a <= f._a && f._b <= other._b && (other._a < f._a || f._b < other._b)) depth++
        }
        const first = messages[f._a]
        const last = messages[f._b]
        const x0 = Math.max(8, Math.min(...nodes.map((n) => n.pos.x)) - 12) + depth * 8
        const x1 = Math.max(...nodes.map((n) => n.pos.x + n._w)) + 12 - depth * 8
        const y1 = first.y - 32
        const y2 = last.y + (last.self ? 36 : 28)
        return { ...f, depth, x: x0, y: y1, w: Math.max(80, x1 - x0), h: y2 - y1 }
      }).sort((a, b) => a.depth - b.depth || a.y - b.y)

      return {
        kind: 'sequence', type: 'sequence', width: Math.ceil(Math.max(width, 360)), height: Math.ceil(height),
        nodes, edges: messages, fragments, bars, groups: [], rowCount: 1, nodeW: 0, nodeH: 0,
      }
    }

    function layoutFor(map, overrides) {
      if (!map) return null
      return typeOf(map) === 'sequence' ? layoutSequence(map, overrides) : layoutGraph(map, overrides)
    }

    /** Auto-fit never shrinks text below a readable size; the user can still zoom out manually. */
    function fitZoomFor(wrapWidth, contentWidth) {
      return clamp((Math.max(wrapWidth || 0, 200) - 18) / Math.max(contentWidth || 1, 1), FIT_MIN_ZOOM, 1)
    }

    // ───────────────────────── search & code helpers ─────────────────────────
    function searchNodes(nodes, query) {
      const q = String(query || '').trim().toLowerCase()
      if (!q) return []
      const out = []
      for (const n of Array.isArray(nodes) ? nodes : []) {
        const groups = [
          ['searchReason.label', 0, [n.label]],
          ['searchReason.symbol', 1, [n.symbol, n.source && n.source.symbol]],
          ['searchReason.member', 2, (n.members || []).flatMap((m) => [m && m.name, m && m.type, m && m.signature, m && m.note])],
          ['searchReason.file', 3, [n.file, n.source && n.source.path]],
          ['searchReason.detail', 4, [n.detail, n.signature, n.stereotype, n.technology, n.responsibility]],
          ['searchReason.spec', 5, n.spec || []],
        ]
        let hit = null
        for (const [reasonKey, base, values] of groups) {
          const match = values.find((v) => v && String(v).toLowerCase().includes(q))
          if (match) {
            const start = String(match).toLowerCase().startsWith(q) ? -0.4 : 0
            hit = { reasonKey, score: base + start }
            break
          }
        }
        if (hit) out.push({ node: n, ...hit })
      }
      return out.sort((a, b) => a.score - b.score || String(a.node.label).localeCompare(String(b.node.label))).slice(0, 24)
    }

    /** The slice of lines shown in the inspector code peek (default: 14 lines around the target). */
    function codeSnippetWindow(lineCount, startLine, endLine, max = 14) {
      const total = Math.max(1, lineCount || 1)
      const limit = Math.max(1, max || 14)
      const size = Math.min(total, limit)
      if (startLine == null || startLine < 1) {
        return { from: 1, to: size, clippedTop: false, clippedBottom: size < total }
      }
      const targetStart = clamp(startLine, 1, total)
      const targetEnd = clamp(endLine != null && endLine >= startLine ? endLine : startLine, targetStart, total)
      const targetLen = Math.min(size, targetEnd - targetStart + 1)
      let from = Math.max(1, targetStart - Math.floor((size - targetLen) / 2))
      let to = Math.min(total, from + size - 1)
      if (to === total) from = Math.max(1, total - size + 1)
      return { from, to, clippedTop: from > 1, clippedBottom: to < total }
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
    /** Split one source line into highlighted spans. */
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

    /** Pick the slice of lines shown in the full source tab. Large files show a window around the target. */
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
        inflight: false, pending: false, timer: null, refs: 0, listeners: new Set(), selectedId: null, zoom: null, showHistory: false,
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
      if (!sessionId) return
      if (st.inflight) { st.pending = true; return }
      st.inflight = true
      const requestedViewing = st.viewingId
      try {
        const q = new URLSearchParams({ sessionId })
        if (requestedViewing) q.set('mapId', requestedViewing)
        const d = await api('/state?' + q.toString())
        // The user switched history while this request was in flight; discard the stale
        // response and immediately fetch the version they are looking at now.
        if (st.viewingId !== requestedViewing) { st.pending = true; return }
        const prevActive = st.activeId
        st.activeId = d.activeId || ''
        st.history = Array.isArray(d.history) ? d.history : []
        const activeChanged = !!d.activeId && d.activeId !== prevActive
        const genuinelyNew = activeChanged && !!prevActive
        if (genuinelyNew) {
          // A newer diagram arrived: leave history and follow it, even if an older request
          // was the one that just returned. If that request pinned a mapId, refetch the new one.
          st.viewingId = ''
          st.selectedId = null
          st.zoom = null
          st.showHistory = false
          if (requestedViewing) { st.pending = true; return }
        } else if (!requestedViewing && activeChanged) {
          // First load (there was no previous active id).
          st.viewingId = ''
          st.selectedId = null
          st.zoom = null
          st.showHistory = false
        }
        if (d.activeMap) {
          if (st.selectedId && !d.activeMap.nodes.some((n) => n.id === st.selectedId)) st.selectedId = null
          st.activeMap = d.activeMap
        } else {
          st.activeMap = null
          st.viewingId = ''
          st.selectedId = null
        }
        st.error = ''
        st.loaded = true
        st.loading = false
        notify(sessionId)
      } catch (e) {
        st.error = String((e && e.message) || e)
        st.loaded = true
        st.loading = false
        notify(sessionId)
      } finally {
        st.inflight = false
        if (st.pending) { st.pending = false; refresh(sessionId) }
      }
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
    function chooseNode(sessionId, id) {
      const st = getState(sessionId)
      if (!id) return
      st.selectedId = id
      notify(sessionId)
    }
    function clearSelection(sessionId) {
      const st = getState(sessionId)
      if (!st.selectedId) return
      st.selectedId = null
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
    /** Manual element positions per map, in layout coordinates (same space at every zoom level). */
    function moveNode(sessionId, mapId, nodeId, x, y) {
      const st = getState(sessionId)
      if (!mapId || !nodeId) return
      const prev = st.positions[mapId] || {}
      st.positions[mapId] = { ...prev, [nodeId]: { x, y } }
      notify(sessionId)
    }
    /** Drop manual positions so the automatic layout takes over again. */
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

    // ───────────────────────── workspace diagram files & native tabs ─────────────────────────
    function addressSegment(value) {
      return encodeURIComponent(String(value)).replace(/%3A/gi, ':')
    }
    /** Same shape DSH builds for `dsh-resource://file/session/<sid>/<path>` addresses. */
    function sessionFileAddress(sessionId, filePath) {
      const normalized = String(filePath || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
      return 'dsh-resource://file/session/' + addressSegment(sessionId) + '/' + normalized.split('/').map(addressSegment).join('/')
    }
    function absolutePathOf(cwd, rel) {
      const base = String(cwd || '').replace(/\\/g, '/').replace(/\/+$/, '')
      const tail = String(rel || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
      return base + '/' + tail
    }
    /**
     * Locate `<workspace>/docs/code-map/<name>.dshmap.json` from the document
     * tab's resource address, its host metadata, or the session cwd.
     */
    function diagramLocation(resourceAddress, metadataAbsolutePath, sessionCwd, fallbackSessionId) {
      const address = String(resourceAddress || '')
      let sessionId = fallbackSessionId || ''
      let addressPath = ''
      const match = /^dsh-resource:\/\/file\/session\/([^/]+)\/(.+?)(?:[?#].*)?$/.exec(address)
      if (match) {
        try { sessionId = decodeURIComponent(match[1]) || sessionId } catch { /* keep fallback */ }
        addressPath = match[2].split('/').map((seg) => {
          try { return decodeURIComponent(seg) } catch { return seg }
        }).join('/')
      }
      const marker = '/' + DOCS_DIR + '/'
      const locate = (input, sid, fallbackCwd) => {
        const clean = String(input || '').replace(/\\/g, '/').split(/[?#]/)[0]
        if (!clean.endsWith(DIAGRAM_EXT)) return null
        const idx = clean.lastIndexOf(marker)
        if (idx >= 0) {
          const root = clean.slice(0, idx) || (clean.startsWith('/') ? '/' : '')
          if (!root) return null
          const file = clean.slice(idx + 1)
          return { sessionId: sid, cwd: root, file, slug: file.slice(DOCS_DIR.length + 1, -DIAGRAM_EXT.length) }
        }
        const relMarker = DOCS_DIR + '/'
        const ridx = clean.lastIndexOf(relMarker)
        if (ridx >= 0 && fallbackCwd) {
          const file = clean.slice(ridx)
          return {
            sessionId: sid,
            cwd: String(fallbackCwd).replace(/\\/g, '/').replace(/\/+$/, ''),
            file,
            slug: file.slice(relMarker.length, -DIAGRAM_EXT.length),
          }
        }
        return null
      }
      return locate(metadataAbsolutePath, sessionId, '') || locate(addressPath, sessionId, sessionCwd)
    }
    function openDiagramsFolder(right, sessionId) {
      if (!right || !sessionId) return false
      try {
        if (typeof right.openTabIn === 'function') {
          right.openTabIn(sessionId, FILES_KIND, { params: { path: DOCS_DIR } })
          return true
        }
      } catch { /* fall through */ }
      try {
        if (typeof right.openTab === 'function') {
          right.openTab(FILES_KIND, { params: { path: DOCS_DIR } })
          return true
        }
      } catch { /* ignore */ }
      return false
    }
    function openDiagramFileTab(right, sessionId, file, cwd) {
      if (!right || !sessionId || !file) return false
      // DSH's workspaceFiles.read requires an absolute path; a workspace-relative
      // address would show an unreadable file instead of the diagram.
      const address = sessionFileAddress(sessionId, cwd ? absolutePathOf(cwd, file) : file)
      try {
        if (typeof right.openResourceIn === 'function') { right.openResourceIn(sessionId, address); return true }
      } catch { /* fall through */ }
      try {
        if (typeof right.openResource === 'function') { right.openResource(address); return true }
      } catch { /* ignore */ }
      return false
    }
    function openSourceInViewer(right, tab, sessionId, cwd, node) {
      if (!node || !node.source || !sessionId || !cwd) return false
      const address = sessionFileAddress(sessionId, absolutePathOf(cwd, node.source.path))
      const line = node.source.startLine != null ? node.source.startLine : null
      const options = line != null ? { params: { line } } : {}
      try {
        if (right && typeof right.openResourceIn === 'function') { right.openResourceIn(sessionId, address, options); return true }
      } catch { /* fall through */ }
      try {
        const actions = tab && tab.actions
        if (actions && typeof actions.openResource === 'function') { actions.openResource(address, options); return true }
      } catch { /* ignore */ }
      return false
    }

    // ───────────────────────── styles ─────────────────────────
    const css = `
.cm-root, .cm-root *, .cm-root *::before, .cm-root *::after,
.cm-code-root, .cm-code-root *, .cm-code-root *::before, .cm-code-root *::after,
.cm-dock, .cm-dock *, .cm-header-btn, .cm-header-btn * { box-sizing:border-box; }
.cm-root { --cm-canvas:#ffffff; --cm-card:#ffffff; --cm-ink:#1f2933; --cm-ink-soft:#5b6b7a; --cm-line:#dde3ea; --cm-accent:#3d7ea6; --cm-focus:#3d7ea6; --cm-k1:#3d7ea6; --cm-k2:#7b6cb4; --cm-k3:#2f8f74; --cm-k4:#4a7bbd; --cm-k5:#b8862a; --cm-k6:#2e8b62; --cm-k7:#5a70b8; --cm-k8:#c0645b; --cm-k9:#5b7f96; position:relative; display:flex; flex-direction:column; width:100%; height:100%; min-height:0; overflow:hidden; color:var(--cm-ink); font-family:var(--dsw-font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif); font-size:13px; line-height:1.5; white-space:normal; color-scheme:light; background:var(--cm-canvas); }
.cm-topbar { flex:none; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px 8px 13px; border-bottom:1px solid var(--cm-line); background:var(--cm-card); }
.cm-topbar-title { display:flex; align-items:center; gap:6px; min-width:0; font-size:12.5px; font-weight:650; letter-spacing:.02em; color:var(--cm-ink); }
.cm-topbar-sub { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; color:var(--cm-ink-soft); padding-left:7px; border-left:1px solid var(--cm-line); }
.cm-tool-wrap { position:relative; flex:none; display:flex; align-items:center; gap:2px; }
.cm-toolbar { display:flex; align-items:center; gap:1px; }
.cm-icon-btn { appearance:none; display:inline-flex; align-items:center; justify-content:center; width:27px; height:27px; padding:0; border:1px solid transparent; border-radius:7px; background:transparent; color:var(--cm-ink-soft); cursor:pointer; font:inherit; }
.cm-icon-btn:hover:not(:disabled) { background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); color:var(--cm-ink); }
.cm-icon-btn:disabled { opacity:.36; cursor:default; }
.cm-icon-btn.cm-active { background:color-mix(in srgb, var(--cm-accent) 12%, transparent); color:var(--cm-accent); }
.cm-icon-btn:focus-visible, .cm-btn:focus-visible, .cm-chip:focus-visible, .cm-header-btn:focus-visible, .cm-back-btn:focus-visible, .cm-history-item:focus-visible, .cm-search-item:focus-visible, .cm-related-item:focus-visible, .cm-node:focus-visible, .cm-canvas-wrap:focus-visible { outline:2px solid var(--cm-accent); outline-offset:1px; }
.cm-zoom-label { min-width:38px; text-align:center; font-size:10.5px; color:var(--cm-ink-soft); font-variant-numeric:tabular-nums; user-select:none; }
.cm-tool-sep { width:1px; height:16px; margin:0 4px; background:var(--cm-line); }
.cm-history { position:relative; }
.cm-history-pop { position:absolute; right:0; top:calc(100% + 7px); z-index:46; min-width:248px; max-width:320px; max-height:340px; overflow:auto; padding:5px; display:flex; flex-direction:column; gap:2px; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:11px; background:var(--cm-card); box-shadow:0 12px 32px color-mix(in srgb, var(--cm-ink) 22%, transparent); }
.cm-history-item { appearance:none; display:flex; flex-direction:column; align-items:flex-start; gap:2px; width:100%; padding:7px 8px; border:none; border-radius:7px; background:transparent; color:var(--cm-ink); font:inherit; text-align:left; cursor:pointer; }
.cm-history-item:hover { background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); }
.cm-history-item.cm-current { background:color-mix(in srgb, var(--cm-accent) 11%, transparent); }
.cm-history-item.cm-viewing { background:color-mix(in srgb, var(--cm-accent) 6%, transparent); }
.cm-history-title { display:flex; align-items:center; gap:6px; max-width:100%; font-size:12px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-history-now { flex:none; font-size:9.5px; font-weight:650; padding:0 5px; border-radius:999px; color:var(--cm-accent); background:color-mix(in srgb, var(--cm-accent) 14%, transparent); }
.cm-history-meta { font-size:10.5px; color:var(--cm-ink-soft); }
.cm-pop-backdrop { position:absolute; inset:0; z-index:48; border:none; padding:0; background:transparent; cursor:default; }
.cm-search-pop { position:absolute; right:8px; top:43px; z-index:50; width:min(348px, calc(100% - 16px)); max-height:min(430px, calc(100% - 54px)); display:flex; flex-direction:column; overflow:hidden; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:12px; background:var(--cm-card); box-shadow:0 14px 36px color-mix(in srgb, var(--cm-ink) 24%, transparent); }
.cm-search-head { flex:none; display:flex; align-items:center; gap:6px; padding:8px 8px 7px 11px; border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); }
.cm-search-input { flex:1; min-width:0; height:28px; padding:0 4px; border:none; outline:none; background:transparent; color:var(--cm-ink); font:inherit; font-size:12.5px; }
.cm-search-input::placeholder { color:var(--cm-ink-soft); opacity:.82; }
.cm-search-body { flex:1; min-height:0; overflow:auto; padding:5px; display:flex; flex-direction:column; gap:2px; }
.cm-search-hint, .cm-search-empty { padding:10px 9px; font-size:11.5px; line-height:1.55; color:var(--cm-ink-soft); }
.cm-search-item { appearance:none; display:flex; align-items:center; gap:7px; width:100%; padding:6px 7px; border:none; border-radius:7px; background:transparent; color:var(--cm-ink); font:inherit; text-align:left; cursor:pointer; }
.cm-search-item:hover { background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); }
.cm-search-item-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cm-search-item-label { font-size:12px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-search-item-meta { display:flex; gap:5px; align-items:center; font-size:10px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-search-item-kind { flex:none; padding:0 4px; border-radius:4px; background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); color:var(--cm-ink-soft); }
.cm-search-item-sub { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.cm-search-item-reason { flex:none; font-size:9.5px; padding:1px 5px; border-radius:999px; color:var(--cm-ink-soft); background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); }
.cm-error-banner { flex:none; display:flex; align-items:center; justify-content:space-between; gap:8px; margin:8px 12px 0; padding:7px 10px; font-size:12px; line-height:1.45; border-radius:8px; color:#c2554c; background:color-mix(in srgb, #c2554c 9%, transparent); border:1px solid color-mix(in srgb, #c2554c 30%, transparent); }
.cm-doc-head { flex:none; padding:10px 14px 9px; display:flex; flex-direction:column; gap:5px; border-bottom:1px solid var(--cm-line); background:var(--cm-card); }
.cm-doc-title-row { display:flex; align-items:flex-start; gap:8px; min-width:0; }
.cm-type-badge { flex:none; display:inline-flex; align-items:center; gap:4px; height:21px; padding:0 8px; border-radius:999px; font-size:10.5px; font-weight:650; line-height:1; white-space:nowrap; color:var(--cm-accent); background:color-mix(in srgb, var(--cm-accent) 13%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 28%, var(--cm-line)); }
.cm-doc-title { margin:0; font-size:16px; font-weight:650; line-height:1.3; letter-spacing:.01em; color:var(--cm-ink); overflow-wrap:anywhere; }
.cm-doc-summary { margin:0; font-size:12px; line-height:1.55; color:var(--cm-ink-soft); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cm-doc-meta { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; font-size:10.5px; line-height:1.5; color:var(--cm-ink-soft); }
.cm-meta-item { display:inline-flex; align-items:center; gap:4px; white-space:nowrap; }
.cm-meta-sep { opacity:.45; }
.cm-dot { flex:none; display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--cm-ink-soft); }
.cm-dot-verified { background:#2b9366; }
.cm-dot-file { background:var(--cm-ink-soft); }
.cm-dot-unlinked { background:transparent; border:1px solid var(--cm-ink-soft); }
.cm-dot-inferred { background:#b8862a; }
.cm-dot-stale { background:#b8862a; }
.cm-stale-banner { flex:none; margin:0 12px 8px; padding:6px 10px; display:flex; align-items:center; gap:6px; font-size:11.5px; line-height:1.5; border-radius:8px; color:#9a6b12; background:color-mix(in srgb, #d69630 9%, var(--cm-card)); border:1px solid color-mix(in srgb, #d69630 30%, var(--cm-line)); }
.cm-stale-banner svg { flex:none; }
.cm-stale-text { flex:1; min-width:0; }
.cm-stale-banner .cm-btn { flex:none; }
.cm-redraw-banner { color:#b0413a; background:color-mix(in srgb, #c2554c 8%, var(--cm-card)); border-color:color-mix(in srgb, #c2554c 30%, var(--cm-line)); }
.cm-redraw-banner .cm-btn { color:#b0413a; border-color:color-mix(in srgb, #c2554c 32%, var(--cm-line)); }
.cm-history-banner { flex:none; margin:0 12px 8px; padding:6px 8px 6px 10px; display:flex; align-items:center; gap:6px; font-size:11.5px; line-height:1.5; border-radius:8px; color:var(--cm-ink); background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 28%, var(--cm-line)); }
.cm-history-banner > svg { flex:none; color:var(--cm-accent); }
.cm-history-banner-text { flex:1; min-width:0; overflow-wrap:anywhere; }
.cm-history-banner .cm-btn { flex:none; }
.cm-file-root { height:100%; min-height:0; }
.cm-file-head { flex:none; display:flex; flex-direction:column; gap:4px; padding:9px 12px 7px; border-bottom:1px solid var(--cm-line); background:var(--cm-card); }
.cm-file-head .cm-doc-title-row { flex-wrap:wrap; align-items:center; gap:6px 8px; }
.cm-file-head .cm-doc-title { font-size:15px; }
.cm-file-head .cm-doc-summary { -webkit-line-clamp:1; }
.cm-file-head .cm-doc-meta { row-gap:2px; }
.cm-file-actions { flex:none; display:flex; align-items:center; gap:6px; margin-left:auto; }
.cm-doc-toolbar { flex:none; display:flex; align-items:center; gap:1px; margin-left:auto; }
.cm-doc-toolbar .cm-icon-btn { width:24px; height:24px; border-radius:6px; }
.cm-doc-toolbar .cm-zoom-label { min-width:34px; }
.cm-ai-btn { height:26px; padding:0 9px; gap:5px; font-size:11.5px; }
.cm-ai-btn.cm-ai-failed { color:#c2554c; border-color:color-mix(in srgb, #c2554c 45%, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line))); background:color-mix(in srgb, #c2554c 8%, color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card))); }
.cm-spinner { flex:none; width:11px; height:11px; border-radius:50%; border:2px solid color-mix(in srgb, var(--cm-accent) 24%, transparent); border-top-color:var(--cm-accent); animation:cm-spin .7s linear infinite; }
.cm-switch { appearance:none; display:inline-flex; align-items:center; gap:6px; height:26px; padding:0 8px 0 7px; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:999px; background:var(--cm-card); color:var(--cm-ink-soft); font:inherit; font-size:11px; line-height:1; white-space:nowrap; cursor:pointer; transition:border-color .15s ease, color .15s ease; }
.cm-switch:hover:not(:disabled) { border-color:color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); color:var(--cm-ink); }
.cm-switch:disabled { opacity:.5; cursor:default; }
.cm-switch:focus-visible { outline:2px solid var(--cm-accent); outline-offset:1px; }
.cm-switch-track { position:relative; flex:none; width:22px; height:12px; border-radius:999px; background:color-mix(in srgb, var(--cm-ink-soft) 28%, transparent); transition:background .15s ease; }
.cm-switch-thumb { position:absolute; left:1px; top:1px; width:10px; height:10px; border-radius:50%; background:var(--cm-card); box-shadow:0 1px 2px color-mix(in srgb, var(--cm-ink) 22%, transparent); transition:transform .15s ease; }
.cm-switch.cm-on { color:var(--cm-ink); border-color:color-mix(in srgb, var(--cm-accent) 36%, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line))); }
.cm-switch.cm-on .cm-switch-track { background:var(--cm-accent); }
.cm-switch.cm-on .cm-switch-thumb { transform:translateX(10px); }
.cm-file-error { flex:none; display:flex; align-items:center; gap:6px; margin:6px 10px 0; padding:5px 7px 5px 9px; font-size:11px; line-height:1.4; color:#c2554c; background:color-mix(in srgb, #c2554c 8%, transparent); border:1px solid color-mix(in srgb, #c2554c 28%, transparent); border-radius:7px; }
.cm-file-error > svg { flex:none; }
.cm-file-error > span { flex:1; min-width:0; overflow-wrap:anywhere; }
@keyframes cm-spin { to { transform:rotate(360deg); } }
.cm-body { position:relative; flex:1; min-height:0; display:flex; }
.cm-canvas-wrap { position:relative; flex:1; min-width:0; overflow:auto; padding:8px 0 20px; cursor:grab; user-select:none; -webkit-user-select:none; touch-action:none; background-color:var(--cm-canvas); scrollbar-width:thin; scrollbar-color:color-mix(in srgb, var(--cm-accent) 34%, transparent) transparent; }
.cm-canvas-wrap.cm-grabbing { cursor:grabbing; }
.cm-canvas-wrap:focus-visible { outline-offset:-2px; }
.cm-canvas-box { position:relative; }
.cm-canvas { position:absolute; left:0; top:0; transform-origin:0 0; }
.cm-groups, .cm-edges { position:absolute; left:0; top:0; pointer-events:none; }
.cm-groups { z-index:0; }
.cm-group { position:absolute; border:1px dashed color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); border-radius:18px; background:color-mix(in srgb, var(--cm-accent) 4%, transparent); pointer-events:none; }
.cm-group-d1 { background:color-mix(in srgb, var(--cm-accent) 5%, transparent); }
.cm-group-d2 { background:transparent; border-style:dotted; }
.cm-group-system, .cm-group-boundary { border-color:color-mix(in srgb, var(--cm-accent) 42%, var(--cm-line)); background:color-mix(in srgb, var(--cm-accent) 6%, transparent); }
.cm-group-layer { border-color:color-mix(in srgb, var(--cm-k4) 34%, transparent); background:color-mix(in srgb, var(--cm-k4) 5%, transparent); }
.cm-group-package, .cm-group-module { border-color:color-mix(in srgb, var(--cm-k2) 34%, transparent); background:color-mix(in srgb, var(--cm-k2) 5%, transparent); }
.cm-group-environment { border-color:color-mix(in srgb, var(--cm-k3) 38%, transparent); background:color-mix(in srgb, var(--cm-k3) 5%, transparent); }
.cm-group-zone { border-style:dashed; }
.cm-group.cm-group-overlap { background:transparent; border-style:dotted; }
.cm-group-label { position:absolute; left:12px; top:-11px; display:flex; align-items:center; gap:5px; max-width:calc(100% - 24px); padding:2px 9px 2px 6px; border-radius:999px; border:1px solid color-mix(in srgb, var(--cm-accent) 26%, var(--cm-line)); background:var(--cm-card); font-size:10.5px; font-weight:650; line-height:15px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; box-shadow:0 1px 3px color-mix(in srgb, var(--cm-accent) 10%, transparent); }
.cm-group-kind { flex:none; font-size:9px; font-weight:650; letter-spacing:.04em; text-transform:uppercase; opacity:.72; padding:0 4px; border-radius:999px; background:color-mix(in srgb, var(--cm-ink-soft) 11%, transparent); }
.cm-group-text { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.cm-edges { z-index:2; overflow:visible; }
.cm-edge { fill:none; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; transition:opacity .15s ease, stroke-width .15s ease, stroke .15s ease; }
.cm-edge.cm-hot { stroke-width:2.2; }
.cm-edge.cm-dim { opacity:.1; }
.cm-edge-normal { stroke:color-mix(in srgb, var(--cm-accent) 44%, var(--cm-ink-soft)); }
.cm-edge-dashed { stroke:color-mix(in srgb, var(--cm-accent) 40%, var(--cm-ink-soft)); stroke-dasharray:6 4; }
.cm-edge-error { stroke:#c2554c; stroke-dasharray:5 4; }
.cm-edge-async { stroke:color-mix(in srgb, var(--cm-ink-soft) 66%, transparent); stroke-dasharray:2 4; }
.cm-edge-reply { stroke:color-mix(in srgb, var(--cm-ink-soft) 66%, transparent); stroke-dasharray:6 4; }
.cm-edge.cm-hot.cm-edge-normal { stroke:color-mix(in srgb, var(--cm-accent) 72%, var(--cm-ink-soft)); }
.cm-edge.cm-hot.cm-edge-dashed, .cm-edge.cm-hot.cm-edge-async, .cm-edge.cm-hot.cm-edge-reply { stroke:color-mix(in srgb, var(--cm-accent) 66%, var(--cm-ink-soft)); }
.cm-mk-arrow { fill:color-mix(in srgb, var(--cm-ink-soft) 68%, transparent); }
.cm-mk-arrow.cm-mk-error { fill:#c2554c; }
.cm-mk-open { fill:none; stroke:color-mix(in srgb, var(--cm-ink-soft) 68%, transparent); stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
.cm-mk-open.cm-mk-error { stroke:#c2554c; }
.cm-mk-triangle { fill:var(--cm-card); stroke:color-mix(in srgb, var(--cm-ink-soft) 72%, transparent); stroke-width:1.3; stroke-linejoin:round; }
.cm-mk-diamond-fill { fill:color-mix(in srgb, var(--cm-ink-soft) 74%, transparent); }
.cm-mk-diamond-open { fill:var(--cm-card); stroke:color-mix(in srgb, var(--cm-ink-soft) 74%, transparent); stroke-width:1.3; stroke-linejoin:round; }
.cm-edge-label { position:absolute; z-index:4; transform:translate(-50%,-50%); max-width:260px; padding:2px 9px; font-size:11.5px; line-height:16px; font-weight:600; border-radius:9px; color:var(--cm-ink); background:color-mix(in srgb, var(--cm-accent) 7%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 28%, var(--cm-line)); white-space:normal; overflow-wrap:anywhere; text-align:center; pointer-events:none; box-shadow:0 1px 3px color-mix(in srgb, var(--cm-accent) 9%, transparent); transition:opacity .15s ease, color .15s ease, border-color .15s ease, box-shadow .15s ease; }
.cm-edge-label.cm-edge-label-error { color:#c2554c; border-color:color-mix(in srgb, #c2554c 40%, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line))); }
.cm-edge-label.cm-dim { opacity:.08; }
.cm-edge-label.cm-hot { color:var(--cm-ink); border-color:color-mix(in srgb, var(--cm-accent) 45%, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line))); box-shadow:0 2px 7px color-mix(in srgb, var(--cm-accent) 16%, transparent); }
.cm-multi { position:absolute; z-index:4; transform:translate(-50%,-50%); padding:1px 5px; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:11px; line-height:15px; font-weight:600; color:var(--cm-ink); background:var(--cm-card); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:5px; white-space:nowrap; pointer-events:none; }
.cm-multi.cm-dim { opacity:.1; }
.cm-multi.cm-hot { border-color:color-mix(in srgb, var(--cm-accent) 45%, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line))); }
.cm-node { appearance:none; position:absolute; z-index:3; display:flex; flex-direction:column; align-items:stretch; padding:10px 12px 9px; border:1px solid color-mix(in srgb, var(--cm-accent) 34%, var(--cm-line)); border-radius:11px; background:color-mix(in srgb, var(--cm-accent) 8%, var(--cm-card)); color:var(--cm-ink); font:inherit; text-align:left; cursor:grab; touch-action:none; user-select:none; -webkit-user-select:none; overflow:hidden; box-shadow:0 2px 8px color-mix(in srgb, var(--cm-accent) 11%, transparent); transition:border-color .15s ease, box-shadow .15s ease, transform .15s ease, background .15s ease, opacity .15s ease; }
.cm-node:active { cursor:grabbing; }
.cm-node.cm-dim { opacity:.38; }
.cm-node.cm-dim:hover { opacity:.9; }
.cm-node.cm-dragging { z-index:6; border-color:var(--cm-accent); box-shadow:0 10px 24px color-mix(in srgb, var(--cm-ink) 22%, transparent); }
.cm-node:hover { border-color:color-mix(in srgb, var(--cm-accent) 68%, var(--cm-line)); background:color-mix(in srgb, var(--cm-accent) 14%, var(--cm-card)); box-shadow:0 4px 14px color-mix(in srgb, var(--cm-accent) 16%, transparent); }
.cm-node.cm-selected { z-index:5; border-color:var(--cm-focus); background:color-mix(in srgb, var(--cm-accent) 17%, var(--cm-card)); box-shadow:0 0 0 3px color-mix(in srgb, var(--cm-focus) 22%, transparent), 0 8px 22px color-mix(in srgb, var(--cm-focus) 16%, transparent); }
.cm-node.cm-unlinked { border-style:dashed; }
.cm-node.cm-inferred { border-style:dashed; border-color:color-mix(in srgb, #d69630 55%, var(--cm-line)); background:color-mix(in srgb, #d69630 7%, var(--cm-card)); }
.cm-node.cm-stale { border-color:color-mix(in srgb, #d69630 68%, var(--cm-line)); }
/* Nine low-saturation hue families (--cm-k1..--cm-k9). A palette only re-hues them; the canvas stays white. */
.cm-kind-entry, .cm-kind-class, .cm-kind-component, .cm-kind-actor, .cm-kind-usecase, .cm-kind-process, .cm-kind-participant, .cm-kind-state { --cm-accent:var(--cm-k1); }
.cm-kind-interface, .cm-kind-abstract { --cm-accent:var(--cm-k2); }
.cm-kind-service { --cm-accent:var(--cm-k3); }
.cm-kind-step { --cm-accent:var(--cm-k4); }
.cm-kind-decision, .cm-kind-choice, .cm-kind-initial { --cm-accent:var(--cm-k5); }
.cm-kind-store, .cm-kind-database, .cm-kind-datastore, .cm-kind-entity, .cm-kind-enum { --cm-accent:var(--cm-k6); }
.cm-kind-async, .cm-kind-queue, .cm-kind-module, .cm-kind-package, .cm-kind-server, .cm-kind-container { --cm-accent:var(--cm-k7); }
.cm-kind-external, .cm-kind-system { --cm-accent:var(--cm-k8); }
.cm-kind-end, .cm-kind-final, .cm-kind-view, .cm-kind-node, .cm-kind-artifact { --cm-accent:var(--cm-k9); }
.cm-node-top { display:flex; align-items:center; justify-content:space-between; gap:5px; flex:none; height:14px; margin-bottom:4px; }
.cm-node-kind { display:inline-flex; align-items:center; gap:5px; min-width:0; font-size:9.5px; line-height:14px; font-weight:650; letter-spacing:.05em; text-transform:uppercase; color:color-mix(in srgb, var(--cm-accent) 78%, var(--cm-ink)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-kind-dot { flex:none; width:6px; height:6px; border-radius:50%; background:var(--cm-accent); }
.cm-node-flag { flex:none; font-size:9px; line-height:14px; font-weight:650; color:#b8862a; white-space:nowrap; }
.cm-node-flag-file { color:var(--cm-ink-soft); }
.cm-node-dot { flex:none; width:6px; height:6px; border-radius:50%; background:#2b9366; opacity:.9; }
.cm-node-label { flex:1 1 auto; min-height:0; font-size:13px; font-weight:600; line-height:15px; color:var(--cm-ink); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cm-node-sub { flex:none; margin-top:4px; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10px; line-height:14px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-sub.cm-muted { font-family:inherit; font-style:italic; opacity:.9; }
.cm-node-extra { flex:none; margin-top:2px; font-size:10px; line-height:14px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-sig { flex:none; margin-top:3px; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10px; line-height:14px; color:color-mix(in srgb, var(--cm-accent) 55%, var(--cm-ink-soft)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node-detail { flex:none; margin-top:3px; font-size:10.5px; line-height:14px; color:var(--cm-ink-soft); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cm-node.cm-shape-decision { padding:0; align-items:center; justify-content:center; overflow:visible; border-color:transparent; background:transparent; box-shadow:none; }
.cm-node.cm-shape-decision::before { display:none; }
.cm-node.cm-shape-decision:hover, .cm-node.cm-shape-decision.cm-selected { background:transparent; border-color:transparent; box-shadow:none; }
.cm-shape-bg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
.cm-shape-bg polygon { fill:color-mix(in srgb, var(--cm-accent) 11%, var(--cm-card)); stroke:color-mix(in srgb, var(--cm-accent) 60%, var(--cm-line)); stroke-width:1.25; vector-effect:non-scaling-stroke; transition:stroke .15s ease, fill .15s ease; }
.cm-node.cm-shape-decision:hover .cm-shape-bg polygon { fill:color-mix(in srgb, var(--cm-accent) 18%, var(--cm-card)); stroke:var(--cm-accent); }
.cm-node.cm-shape-decision.cm-selected .cm-shape-bg polygon { fill:color-mix(in srgb, var(--cm-accent) 20%, var(--cm-card)); stroke:var(--cm-focus); stroke-width:2; }
.cm-node.cm-shape-decision.cm-unlinked .cm-shape-bg polygon { stroke-dasharray:5 4; }
.cm-decision-label { position:relative; z-index:1; width:54%; font-size:12px; font-weight:600; line-height:15px; text-align:center; color:var(--cm-ink); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cm-node.cm-shape-actor { padding:2px 4px 0; align-items:center; justify-content:flex-start; gap:2px; border-color:transparent; background:transparent; box-shadow:none; overflow:visible; }
.cm-node.cm-shape-actor::before { display:none; }
.cm-node.cm-shape-actor:hover, .cm-node.cm-shape-actor.cm-selected { border-color:transparent; box-shadow:none; background:color-mix(in srgb, var(--cm-accent) 8%, transparent); }
.cm-actor-figure { flex:none; width:44px; height:44px; color:var(--cm-accent); }
.cm-actor-figure svg { width:100%; height:100%; display:block; }
.cm-actor-label { flex:none; max-width:100%; font-size:12px; font-weight:600; line-height:15px; text-align:center; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cm-actor-sub { flex:none; max-width:100%; margin-top:2px; font-size:9.5px; line-height:13px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-node.cm-shape-actor.cm-unlinked .cm-actor-figure, .cm-node.cm-shape-actor.cm-inferred .cm-actor-figure { opacity:.7; }
.cm-node.cm-shape-pseudo { padding:0; align-items:center; justify-content:center; border-color:transparent; background:transparent; box-shadow:none; overflow:visible; }
.cm-node.cm-shape-pseudo::before { display:none; }
.cm-node.cm-shape-pseudo:hover, .cm-node.cm-shape-pseudo.cm-selected { border-color:transparent; background:transparent; box-shadow:none; }
.cm-pseudo-dot, .cm-pseudo-ring { display:block; width:30px; height:30px; border-radius:50%; transition:box-shadow .15s ease; }
.cm-pseudo-dot { background:var(--cm-accent); }
.cm-pseudo-ring { background:var(--cm-card); border:2px solid var(--cm-accent); box-shadow:inset 0 0 0 5px var(--cm-card), inset 0 0 0 7px var(--cm-accent); }
.cm-node.cm-shape-pseudo.cm-selected .cm-pseudo-dot, .cm-node.cm-shape-pseudo.cm-selected .cm-pseudo-ring { box-shadow:0 0 0 3px color-mix(in srgb, var(--cm-accent) 26%, transparent); }
.cm-node.cm-shape-usecase { align-items:center; justify-content:center; text-align:center; padding:9px 18px 10px; border-radius:999px; }
.cm-node.cm-shape-usecase .cm-node-top { width:100%; justify-content:center; margin-bottom:1px; }
.cm-node.cm-shape-usecase .cm-node-kind { font-size:9px; }
.cm-node.cm-shape-usecase .cm-node-label { flex:none; max-width:100%; }
.cm-node.cm-shape-external { border-radius:3px; border-width:1.5px; padding-left:14px; }
.cm-node.cm-shape-cylinder { border-radius:50% / 12px; padding-left:15px; padding-right:12px; }
.cm-node.cm-shape-cylinder::after { content:""; position:absolute; left:12px; right:12px; top:2px; height:5px; border-bottom:1px solid color-mix(in srgb, var(--cm-ink-soft) 42%, transparent); border-radius:50%; pointer-events:none; opacity:.7; }
.cm-node.cm-shape-queue { border-radius:5px; border-left-width:5px; border-right-width:5px; border-left-style:double; border-right-style:double; padding-left:11px; padding-right:8px; }
.cm-node.cm-shape-deploy { border-radius:5px; }
.cm-node.cm-shape-deploy::after { content:""; position:absolute; left:11px; right:11px; top:4px; height:1px; background:color-mix(in srgb, var(--cm-ink-soft) 38%, transparent); pointer-events:none; }
.cm-card-class, .cm-card-entity { padding:0; overflow:hidden; }
.cm-card-class::before, .cm-card-entity::before { display:none; }
.cm-card-head { flex:none; min-height:66px; padding:8px 10px 7px 12px; display:flex; flex-direction:column; justify-content:center; gap:2px; border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 26%, var(--cm-line)); background:color-mix(in srgb, var(--cm-accent) 16%, var(--cm-card)); }
.cm-card-head .cm-node-top { margin-bottom:0; }
.cm-class-stereo { font-size:10px; line-height:13px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-class-title { font-size:13px; font-weight:650; line-height:17px; color:var(--cm-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-class-detail { flex:none; font-size:10px; line-height:14px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-card-foot { flex:none; height:21px; padding:0 12px; background:color-mix(in srgb, var(--cm-accent) 11%, var(--cm-card)); font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:9.5px; line-height:21px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-compartment { flex:none; padding:5px 10px 4px 13px; border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 16%, var(--cm-line)); display:flex; flex-direction:column; }
.cm-compartment:last-child { border-bottom:none; }
.cm-member-row { display:flex; align-items:center; gap:4px; flex:none; height:17px; line-height:17px; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10.5px; white-space:nowrap; overflow:hidden; }
.cm-vis { flex:none; width:9px; text-align:center; color:var(--cm-ink-soft); }
.cm-member-name { flex:none; max-width:64%; overflow:hidden; text-overflow:ellipsis; color:var(--cm-ink); }
.cm-member-type { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--cm-ink-soft); }
.cm-member-sig { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--cm-ink); }
.cm-pkbadge { flex:none; font-family:inherit; font-size:8px; line-height:12px; font-weight:700; padding:0 3px; border-radius:3px; color:#b8862a; background:color-mix(in srgb, #b8862a 12%, transparent); }
.cm-pkbadge.cm-pkbadge-fk { color:#5a70b8; background:color-mix(in srgb, #5a70b8 12%, transparent); }
.cm-more-row { flex:none; height:18px; padding:2px 10px 2px 13px; font-size:10px; line-height:14px; color:var(--cm-ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-seq-lifeline { stroke:color-mix(in srgb, var(--cm-ink-soft) 46%, transparent); stroke-width:1.2; stroke-dasharray:3 4; }
.cm-seq-lifeline.cm-dim { opacity:.22; }
.cm-seq-lifeline.cm-hot { stroke:color-mix(in srgb, var(--cm-accent) 60%, var(--cm-ink-soft)); }
.cm-seq-message { fill:none; stroke-width:1.55; stroke-linecap:round; stroke-linejoin:round; transition:opacity .15s ease, stroke-width .15s ease; }
.cm-seq-message.cm-hot { stroke-width:2.2; }
.cm-seq-message.cm-dim { opacity:.12; }
.cm-seq-message-normal { stroke:color-mix(in srgb, var(--cm-ink-soft) 70%, transparent); }
.cm-seq-message-reply { stroke:color-mix(in srgb, var(--cm-ink-soft) 66%, transparent); stroke-dasharray:6 4; }
.cm-seq-message-async { stroke:color-mix(in srgb, var(--cm-ink-soft) 70%, transparent); }
.cm-seq-bar { fill:color-mix(in srgb, var(--cm-accent) 18%, var(--cm-card)); stroke:color-mix(in srgb, var(--cm-accent) 48%, var(--cm-line)); stroke-width:1; }
.cm-seq-bar.cm-dim { opacity:.25; }
.cm-seq-msg-label { position:absolute; z-index:5; transform:translate(-50%,-100%); max-width:260px; padding:2px 8px; border-radius:7px; background:color-mix(in srgb, var(--cm-card) 96%, transparent); border:1px solid color-mix(in srgb, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)) 70%, transparent); font-size:11.5px; line-height:16px; font-weight:600; color:var(--cm-ink); white-space:normal; overflow-wrap:anywhere; text-align:center; pointer-events:none; transition:opacity .15s ease; }
.cm-seq-msg-label.cm-self { transform:translate(0,-50%); max-width:220px; }
.cm-seq-msg-label.cm-dim { opacity:.12; }
.cm-seq-msg-label.cm-hot { color:var(--cm-ink); border-color:color-mix(in srgb, var(--cm-accent) 45%, color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line))); box-shadow:0 2px 7px color-mix(in srgb, var(--cm-accent) 16%, transparent); }
.cm-seq-msg-num { margin-right:4px; font-size:10.5px; font-weight:650; color:var(--cm-ink-soft); }
.cm-seq-frag-rect { fill:color-mix(in srgb, var(--cm-accent) 3%, transparent); stroke:color-mix(in srgb, var(--cm-ink-soft) 48%, transparent); stroke-width:1; stroke-dasharray:4 3; }
.cm-seq-frag-tab { position:absolute; z-index:4; display:flex; align-items:center; gap:5px; max-width:min(300px, 75%); padding:2px 8px 3px 7px; border-radius:5px 5px 5px 0; background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); font-size:10.5px; line-height:15px; color:var(--cm-ink); white-space:normal; overflow-wrap:anywhere; pointer-events:none; }
.cm-seq-frag-kind { flex:none; font-weight:700; text-transform:uppercase; letter-spacing:.04em; color:var(--cm-accent); font-size:9px; }
.cm-inspector { position:relative; z-index:8; flex:none; width:322px; min-height:0; display:flex; flex-direction:column; border-left:1px solid color-mix(in srgb, var(--cm-accent) 22%, var(--cm-line)); background:var(--cm-card); overflow:hidden; }
.cm-inspector.cm-sheet { position:absolute; left:0; right:0; bottom:0; width:auto; max-height:72%; z-index:20; border-left:none; border-top:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:16px 16px 0 0; box-shadow:0 -14px 36px color-mix(in srgb, var(--cm-ink) 22%, transparent); }
.cm-sheet-grip { flex:none; width:36px; height:4px; margin:7px auto 0; border-radius:999px; background:color-mix(in srgb, var(--cm-ink-soft) 40%, transparent); }
.cm-sheet-backdrop { position:absolute; inset:0; z-index:19; border:none; padding:0; background:color-mix(in srgb, var(--cm-ink) 18%, transparent); cursor:pointer; }
.cm-insp-head { flex:none; display:flex; align-items:flex-start; gap:8px; padding:10px 9px 9px 13px; border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); }
.cm-inspector.cm-sheet .cm-insp-head { padding-top:5px; }
.cm-insp-heading { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.cm-kind-chip { display:inline-flex; align-items:center; gap:4px; align-self:flex-start; height:18px; padding:0 6px; border-radius:5px; font-size:9.5px; font-weight:650; line-height:1; letter-spacing:.03em; color:var(--cm-ink-soft); background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); white-space:nowrap; }
.cm-kind-chip-dot { width:5px; height:5px; border-radius:50%; background:var(--cm-accent); }
.cm-insp-title { font-size:14px; font-weight:650; line-height:1.35; overflow-wrap:anywhere; }
.cm-insp-body { flex:1; min-height:0; overflow:auto; padding:11px 13px 14px; display:flex; flex-direction:column; gap:12px; scrollbar-width:thin; scrollbar-color:color-mix(in srgb, var(--cm-ink-soft) 34%, transparent) transparent; }
.cm-insp-section { display:flex; flex-direction:column; gap:5px; min-width:0; }
.cm-insp-kicker { font-size:10px; font-weight:650; letter-spacing:.06em; text-transform:uppercase; color:var(--cm-ink-soft); }
.cm-insp-text { font-size:12px; line-height:1.58; color:var(--cm-ink); overflow-wrap:anywhere; }
.cm-insp-text.cm-muted { color:var(--cm-ink-soft); }
.cm-insp-kv { display:flex; gap:8px; font-size:11.5px; line-height:1.55; }
.cm-insp-k { flex:none; width:66px; color:var(--cm-ink-soft); }
.cm-insp-v { flex:1; min-width:0; overflow-wrap:anywhere; }
.cm-insp-src { display:flex; flex-direction:column; gap:3px; padding:8px 9px; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:9px; background:var(--cm-card); font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:11px; line-height:1.5; overflow-wrap:anywhere; }
.cm-insp-src-path { color:var(--cm-ink); }
.cm-insp-src-meta { color:var(--cm-ink-soft); font-size:10.5px; }
.cm-insp-sig { font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:11px; line-height:1.55; padding:6px 8px; border-radius:7px; background:var(--cm-card); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); color:var(--cm-ink); overflow-wrap:anywhere; }
.cm-status-pill { display:inline-flex; align-items:center; gap:4px; align-self:flex-start; height:19px; padding:0 8px; border-radius:999px; font-size:10px; font-weight:650; line-height:1; white-space:nowrap; }
.cm-status-pill.cm-verified { color:#2b9366; background:color-mix(in srgb, #2b9366 10%, transparent); }
.cm-status-pill.cm-file { color:var(--cm-ink-soft); background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); }
.cm-status-pill.cm-unlinked { color:var(--cm-ink-soft); background:var(--cm-card); border:1px dashed color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); }
.cm-status-pill.cm-inferred { color:#b8862a; background:color-mix(in srgb, #b8862a 10%, transparent); }
.cm-status-pill.cm-stale { color:#b8862a; background:color-mix(in srgb, #b8862a 11%, transparent); }
.cm-insp-actions { display:flex; flex-wrap:wrap; gap:7px; }
.cm-btn { appearance:none; display:inline-flex; align-items:center; justify-content:center; gap:5px; height:30px; padding:0 11px; border:1px solid color-mix(in srgb, var(--cm-accent) 28%, var(--cm-line)); border-radius:8px; background:color-mix(in srgb, var(--cm-accent) 8%, var(--cm-card)); color:var(--cm-ink); font:inherit; font-size:12px; font-weight:550; line-height:1; white-space:nowrap; cursor:pointer; transition:background .15s ease, border-color .15s ease; }
.cm-btn:hover:not(:disabled) { background:color-mix(in srgb, var(--cm-accent) 15%, var(--cm-card)); }
.cm-btn:disabled { opacity:.45; cursor:default; }
.cm-btn.cm-btn-primary { border-color:transparent; background:var(--cm-accent); color:var(--cm-card); font-weight:650; }
.cm-btn.cm-btn-primary:hover:not(:disabled) { background:color-mix(in srgb, var(--cm-accent) 88%, var(--cm-ink)); }
.cm-btn.cm-btn-sm { height:25px; padding:0 8px; font-size:11px; border-radius:6px; }
.cm-insp-member-list { display:flex; flex-direction:column; gap:2px; }
.cm-insp-member { display:flex; align-items:baseline; gap:5px; padding:4px 7px; border-radius:6px; background:var(--cm-card); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10.5px; line-height:1.5; overflow-wrap:anywhere; }
.cm-insp-member-main { flex:1; min-width:0; color:var(--cm-ink); }
.cm-insp-member-meta { flex:none; font-family:inherit; font-size:9.5px; color:var(--cm-ink-soft); }
.cm-insp-spec { display:flex; flex-direction:column; gap:4px; }
.cm-insp-spec-item { display:flex; gap:6px; font-size:12px; line-height:1.55; color:var(--cm-ink); overflow-wrap:anywhere; }
.cm-insp-bullet { flex:none; color:var(--cm-accent); font-weight:700; line-height:1.55; }
.cm-related { display:flex; flex-direction:column; gap:2px; }
.cm-related-item { appearance:none; display:flex; align-items:flex-start; gap:6px; width:100%; padding:5px 6px; border:none; border-radius:6px; background:transparent; color:var(--cm-ink); font:inherit; font-size:12px; text-align:left; cursor:pointer; }
.cm-related-item:hover { background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); }
.cm-related-arrow { flex:none; color:var(--cm-ink-soft); font-size:11px; width:12px; text-align:center; }
.cm-related-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cm-related-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-related-edge { font-size:10.5px; line-height:1.45; color:var(--cm-ink-soft); white-space:normal; overflow-wrap:anywhere; }
.cm-related-detail { font-size:10px; line-height:1.45; color:var(--cm-ink-soft); opacity:.9; white-space:normal; overflow-wrap:anywhere; }
.cm-peek { display:flex; flex-direction:column; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:9px; background:var(--cm-card); overflow:hidden; }
.cm-peek-head { flex:none; display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); font-size:10px; }
.cm-peek-title { font-weight:650; color:var(--cm-ink-soft); letter-spacing:.04em; text-transform:uppercase; }
.cm-peek-meta { color:var(--cm-ink-soft); font-size:9.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cm-peek-body { overflow:auto; padding:5px 0; max-height:230px; scrollbar-width:thin; }
.cm-peek-line { display:flex; align-items:flex-start; min-height:17px; padding:0 8px 0 0; font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:10.5px; line-height:17px; white-space:pre; }
.cm-peek-line.cm-peek-hl { background:color-mix(in srgb, var(--cm-accent) 11%, transparent); box-shadow:inset 2px 0 0 var(--cm-accent); }
.cm-peek-ln { flex:none; width:32px; padding-right:7px; text-align:right; color:color-mix(in srgb, var(--cm-ink-soft) 62%, transparent); user-select:none; font-size:9.5px; }
.cm-peek-code { flex:1; min-width:0; padding-left:4px; }
.cm-peek-note, .cm-peek-state { padding:7px 9px; font-size:11px; line-height:1.5; color:var(--cm-ink-soft); }
.cm-peek-state { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.cm-peek-note.cm-warn { color:#b8862a; background:color-mix(in srgb, #b8862a 9%, transparent); }
.cm-guide { display:flex; flex-direction:column; gap:12px; }
.cm-guide-hero { display:flex; align-items:flex-start; gap:10px; padding:10px; border-radius:11px; border:1px solid color-mix(in srgb, var(--cm-accent) 24%, var(--cm-line)); background:color-mix(in srgb, var(--cm-accent) 7%, var(--cm-card)); }
.cm-guide-icon { flex:none; display:flex; align-items:center; justify-content:center; width:34px; height:34px; border-radius:9px; color:var(--cm-accent); background:color-mix(in srgb, var(--cm-accent) 13%, transparent); border:1px solid color-mix(in srgb, var(--cm-accent) 22%, transparent); }
.cm-guide-title { font-size:13px; font-weight:650; line-height:1.35; }
.cm-guide-desc { margin-top:2px; font-size:11.5px; line-height:1.55; color:var(--cm-ink-soft); }
.cm-guide-list { display:flex; flex-direction:column; gap:5px; }
.cm-guide-tip { display:flex; gap:6px; font-size:11.5px; line-height:1.55; color:var(--cm-ink); }
.cm-guide-bullet { flex:none; color:var(--cm-accent); font-weight:700; }
.cm-guide-icon-number { flex:none; display:inline-flex; align-items:center; justify-content:center; width:15px; height:15px; margin-top:2px; border-radius:50%; font-size:9px; font-weight:700; color:var(--cm-accent); background:color-mix(in srgb, var(--cm-accent) 11%, transparent); }
.cm-status-legend { display:flex; flex-direction:column; gap:5px; }
.cm-status-legend-item { display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--cm-ink); }
.cm-legend-row { display:flex; align-items:center; gap:8px; font-size:11px; color:var(--cm-ink-soft); }
.cm-legend-svg { flex:none; width:46px; height:12px; overflow:visible; }
.cm-legend-stroke { fill:none; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.cm-legend-normal { stroke:color-mix(in srgb, var(--cm-ink-soft) 66%, transparent); }
.cm-legend-error { stroke:#c2554c; stroke-dasharray:4 3; }
.cm-legend-async { stroke:color-mix(in srgb, var(--cm-ink-soft) 66%, transparent); stroke-dasharray:2 3; }
.cm-legend-dependency { stroke:color-mix(in srgb, var(--cm-ink-soft) 66%, transparent); stroke-dasharray:6 4; }
.cm-legend-note { margin:0; padding:8px 9px; font-size:11px; line-height:1.55; color:var(--cm-ink-soft); border-radius:8px; background:var(--cm-card); border:1px dashed color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); }
.cm-empty { flex:1; min-height:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; padding:28px 24px 36px; text-align:center; color:var(--cm-ink-soft); overflow:auto; }
.cm-empty-art { width:164px; height:106px; margin-bottom:4px; }
.cm-art-node { fill:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); stroke:color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); stroke-width:1.2; }
.cm-art-accent { fill:color-mix(in srgb, var(--cm-accent) 16%, var(--cm-card)); stroke:var(--cm-accent); }
.cm-art-line { fill:none; stroke:color-mix(in srgb, var(--cm-ink-soft) 55%, transparent); stroke-width:1.3; stroke-linecap:round; stroke-linejoin:round; }
.cm-empty-title { font-size:14px; font-weight:650; color:var(--cm-ink); }
.cm-empty-text { max-width:310px; font-size:12.5px; line-height:1.65; }
.cm-empty-hint { margin-top:4px; padding:5px 10px; font-size:11.5px; color:var(--cm-ink-soft); background:var(--cm-card); border:1px dashed color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); border-radius:8px; max-width:100%; overflow-wrap:anywhere; }
.cm-loading { padding:18px 16px; font-size:12px; color:var(--cm-ink-soft); }
.cm-dock { display:flex; align-items:center; padding:0 0 2px; }
.cm-chip { appearance:none; display:inline-flex; align-items:center; gap:6px; max-width:100%; height:26px; padding:0 10px; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:999px; background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); color:var(--cm-ink-soft); font:inherit; font-size:11.5px; line-height:1; cursor:pointer; }
.cm-chip:hover { border-color:color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); color:var(--cm-ink); }
.cm-chip-title { flex:none; font-weight:650; color:var(--cm-ink); }
.cm-chip-map { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-chip-stale { flex:none; font-size:10px; font-weight:600; color:#b8862a; }
.cm-header-btn { appearance:none; display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 9px; border:1px solid transparent; border-radius:7px; background:transparent; color:var(--cm-ink-soft); font:inherit; font-size:12px; line-height:1; white-space:nowrap; cursor:pointer; }
.cm-header-btn:hover { background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); color:var(--cm-ink); }
.cm-header-btn.cm-has { color:var(--cm-ink); }
.cm-header-dot { flex:none; width:5px; height:5px; border-radius:50%; background:var(--cm-accent); }
.cm-tab-title { display:inline-flex; align-items:center; gap:4px; min-width:0; }
.cm-code-root { --cm-accent:#3d7ea6; --cm-card:#ffffff; --cm-ink:#1f2933; --cm-ink-soft:#5b6b7a; --cm-line:#dde3ea; color-scheme:light; display:flex; flex-direction:column; width:100%; height:100%; min-height:0; overflow:hidden; color:var(--cm-ink); font-size:13px; background:var(--cm-card); }
.cm-code-head { flex:none; display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); background:var(--cm-card); }
.cm-back-btn { appearance:none; flex:none; display:inline-flex; align-items:center; gap:4px; height:26px; padding:0 8px 0 6px; border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-radius:7px; background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); color:var(--cm-ink); font:inherit; font-size:11.5px; line-height:1; white-space:nowrap; cursor:pointer; }
.cm-back-btn:hover { border-color:color-mix(in srgb, var(--cm-accent) 30%, var(--cm-line)); }
.cm-code-file { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cm-code-name { font-size:12.5px; font-weight:650; line-height:1.3; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-code-path { font-size:10.5px; line-height:1.3; color:var(--cm-ink-soft); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cm-code-badges { flex:none; display:flex; align-items:center; gap:5px; flex-wrap:wrap; justify-content:flex-end; max-width:55%; }
.cm-code-chip { flex:none; font-size:10.5px; font-weight:600; line-height:18px; padding:0 7px; border-radius:999px; color:var(--cm-accent); background:color-mix(in srgb, var(--cm-accent) 12%, transparent); white-space:nowrap; }
.cm-code-chip.cm-mute { color:var(--cm-ink-soft); background:color-mix(in srgb, var(--cm-accent) 9%, var(--cm-card)); border:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); font-weight:500; }
.cm-code-chip.cm-warn { color:#b8862a; background:color-mix(in srgb, #b8862a 10%, transparent); }
.cm-code-note { flex:none; padding:5px 12px; font-size:11.5px; line-height:1.5; color:#b8862a; background:color-mix(in srgb, #b8862a 9%, transparent); border-bottom:1px solid color-mix(in srgb, #b8862a 26%, transparent); }
.cm-code-scroll { position:relative; flex:1; min-height:0; overflow:auto; padding:6px 0 28px; background:var(--cm-card); font-family:ui-monospace,"Cascadia Code",Consolas,"Courier New",monospace; font-size:12px; line-height:20px; tab-size:4; }
.cm-code-line { display:flex; align-items:stretch; min-height:20px; white-space:pre; }
.cm-ln { flex:none; width:48px; padding-right:12px; text-align:right; color:color-mix(in srgb, var(--cm-ink-soft) 62%, transparent); font-size:11px; line-height:20px; user-select:none; font-variant-numeric:tabular-nums; }
.cm-lc { flex:1; min-width:0; padding:0 14px 0 6px; white-space:pre; }
.cm-code-line.cm-code-hl { background:color-mix(in srgb, var(--cm-accent) 11%, transparent); box-shadow:inset 3px 0 0 var(--cm-accent); }
.cm-code-line.cm-code-hl .cm-ln { color:var(--cm-ink); font-weight:600; }
.cm-gap { padding:5px 14px 5px 60px; font-family:inherit; font-size:11px; color:var(--cm-ink-soft); background:var(--cm-card); border-top:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); border-bottom:1px solid color-mix(in srgb, var(--cm-accent) 18%, var(--cm-line)); white-space:normal; }
.cm-tok-kw { color:var(--cm-accent); font-weight:550; }
.cm-tok-str { color:#2b9366; }
.cm-tok-num { color:#b8862a; }
.cm-tok-com { color:var(--cm-ink-soft); font-style:italic; opacity:.88; }
.cm-tok-tag { color:#c2554c; }
.cm-code-state { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:28px 22px; text-align:center; color:var(--cm-ink-soft); font-size:12.5px; line-height:1.6; }
.cm-code-state .cm-empty-title { font-size:13.5px; }
@media (prefers-reduced-motion: reduce) {
  .cm-node, .cm-btn, .cm-edge, .cm-edge-label, .cm-seq-message, .cm-seq-msg-label, .cm-switch, .cm-switch-track, .cm-switch-thumb { transition:none; }
  .cm-spinner { animation:none; }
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
      const p = {
        width: props.size || 14, height: props.size || 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: props.strokeWidth || 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }
      if (props.className) p.className = props.className
      return h('svg', p, props.children)
    }
    function MapIcon(props) {
      return h(Svg, { size: props.size },
        h('rect', { x: 3, y: 3.5, width: 7, height: 6, rx: 2 }),
        h('rect', { x: 14, y: 14.5, width: 7, height: 6, rx: 2 }),
        h('path', { d: 'M6.5 9.5v3a2 2 0 0 0 2 2h5.5' }))
    }
    function TypeIcon(props) {
      const size = props.size || 14
      switch (props.type) {
        case 'class':
          return h(Svg, { size },
            h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }),
            h('path', { d: 'M4 9h16M4 13h16M9 13v7' }))
        case 'sequence':
          return h(Svg, { size },
            h('path', { d: 'M6 4v16M18 4v16', strokeDasharray: '2 3' }),
            h('path', { d: 'M6 8h11M17 8l-3-2.5M17 8l-3 2.5M18 15H7M7 15l3-2.5M7 15l3 2.5' }))
        case 'state':
          return h(Svg, { size },
            h('circle', { cx: 6.5, cy: 16.5, r: 2.4 }),
            h('circle', { cx: 17, cy: 7.5, r: 4.2 }),
            h('path', { d: 'M9 15c2.8-1 5.6-3.2 7.4-5.8M14.2 8.2l3.2 1.2-.8-3.4' }))
        case 'er':
          return h(Svg, { size },
            h('rect', { x: 3, y: 4, width: 7.5, height: 6.5, rx: 1.2 }),
            h('rect', { x: 13.5, y: 13.5, width: 7.5, height: 6.5, rx: 1.2 }),
            h('path', { d: 'M10.5 7.2h3.2a2 2 0 0 1 2 2v4.3' }))
        case 'component':
          return h(Svg, { size },
            h('rect', { x: 3, y: 5, width: 8, height: 6.5, rx: 1.5 }),
            h('rect', { x: 13, y: 12.5, width: 8, height: 6.5, rx: 1.5 }),
            h('path', { d: 'M7 11.5v4h6M13 9h5' }))
        case 'deployment':
          return h(Svg, { size },
            h('rect', { x: 5, y: 3.5, width: 14, height: 5.5, rx: 1.4 }),
            h('rect', { x: 5, y: 9.3, width: 14, height: 5.5, rx: 1.4 }),
            h('rect', { x: 5, y: 15.1, width: 14, height: 5.5, rx: 1.4 }),
            h('path', { d: 'M8 6.2h.2M8 12h.2M8 17.8h.2' }))
        case 'usecase':
          return h(Svg, { size },
            h('circle', { cx: 6.5, cy: 7, r: 2.5 }),
            h('path', { d: 'M6.5 9.5v6M2.8 12h7.4M6.5 15.5l-2.5 4M6.5 15.5l2.5 4' }),
            h('ellipse', { cx: 16.5, cy: 11.5, rx: 4.7, ry: 3 }))
        case 'dataflow':
          return h(Svg, { size },
            h('circle', { cx: 12, cy: 12, r: 4 }),
            h('path', { d: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 8l2-2M12 8l-2-2' }))
        default:
          return h(Svg, { size },
            h('rect', { x: 3, y: 3.5, width: 7, height: 6, rx: 2 }),
            h('rect', { x: 14, y: 14.5, width: 7, height: 6, rx: 2 }),
            h('path', { d: 'M6.5 9.5v3a2 2 0 0 0 2 2h5.5' }))
      }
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
    function SearchIcon(props) {
      return h(Svg, { size: props.size || 13 },
        h('circle', { cx: 10.5, cy: 10.5, r: 6 }),
        h('path', { d: 'M15.2 15.2 20 20' }))
    }
    function InfoIcon(props) {
      return h(Svg, { size: props.size || 13 },
        h('circle', { cx: 12, cy: 12, r: 8 }),
        h('path', { d: 'M12 10.8v5M12 7.8v.2' }))
    }
    function CheckIcon(props) { return h(Svg, { size: props.size || 10, strokeWidth: 2 }, h('path', { d: 'M5 12.5l4.5 4.5L19 7' })) }
    function WarnIcon(props) {
      return h(Svg, { size: props.size || 12 },
        h('path', { d: 'M12 4.5 21 19H3L12 4.5Z' }),
        h('path', { d: 'M12 10v4.2M12 16.6v.2' }))
    }
    function ArrowIcon(props) { return h(Svg, { size: props.size || 11 }, h('path', { d: 'M5 12h13M13 7l5 5-5 5' })) }

    // ───────────────────────── legend / guide ─────────────────────────
    function StatusPill(props) {
      const { node, t } = props
      const k = statusKeyOf(node)
      return h('span', { className: 'cm-status-pill cm-' + k },
        k === 'verified' ? h(CheckIcon, { size: 10 }) : (k === 'stale' ? h(WarnIcon, { size: 10 }) : null),
        t('status.' + k))
    }
    function NodeFlag(props) {
      const { node, t } = props
      const k = statusKeyOf(node)
      if (k === 'verified') return h('span', { className: 'cm-node-dot', title: t('status.verified') })
      if (k === 'stale') return h('span', { className: 'cm-node-flag', title: t('status.stale') }, t('node.staleShort'))
      if (k === 'inferred') return h('span', { className: 'cm-node-flag' }, t('node.inferredShort'))
      if (k === 'file') return h('span', { className: 'cm-node-flag cm-node-flag-file' }, t('node.fileShort'))
      return h('span', { className: 'cm-node-flag' }, t('node.unlinked'))
    }
    function LegendLine(props) {
      const cls = 'cm-legend-stroke cm-legend-' + props.style
      return h('svg', { className: 'cm-legend-svg', viewBox: '0 0 46 12', 'aria-hidden': true },
        h('line', { x1: 1, y1: 6, x2: 39, y2: 6, className: cls }),
        h('path', { d: 'M38 2 L45 6 L38 10', className: cls, fill: 'none' }))
    }
    function StatusLegend(props) {
      const { t, hasStale } = props
      const keys = ['verified', 'file', 'unlinked', 'inferred']
      if (hasStale) keys.push('stale')
      return h('div', { className: 'cm-status-legend' },
        keys.map((k) => h('div', { key: k, className: 'cm-status-legend-item' },
          h('span', { className: 'cm-dot cm-dot-' + k }),
          h('span', null, t('status.' + k)))))
    }
    function TypeBadge(props) {
      const { type, t } = props
      return h('span', { className: 'cm-type-badge' },
        h(TypeIcon, { type, size: 12 }),
        h('span', null, t('type.' + type)))
    }
    function OverviewPanel(props) {
      const { map, t, compact, onClose, hasStale, showSavedNote = true } = props
      const type = typeOf(map)
      const header = h('div', { className: 'cm-insp-head' },
        h('div', { className: 'cm-insp-heading' },
          h('div', { className: 'cm-insp-title' }, t('inspector.overviewTitle'))),
        onClose ? h('button', { type: 'button', className: 'cm-icon-btn', onClick: onClose, title: t('inspector.close'), 'aria-label': t('inspector.close') }, h(CloseIcon)) : null)
      const body = h('div', { className: 'cm-insp-body' },
        h('div', { className: 'cm-guide' },
          h('div', { className: 'cm-guide-hero' },
            h('span', { className: 'cm-guide-icon' }, h(TypeIcon, { type, size: 18 })),
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'cm-guide-title' }, t('type.' + type)),
              h('div', { className: 'cm-guide-desc' }, t('typeDesc.' + type)))),
          h('div', { className: 'cm-insp-section' },
            h('div', { className: 'cm-insp-kicker' }, t('overview.tips')),
            h('div', { className: 'cm-guide-list' },
              ['1', '2'].map((n) => h('div', { key: n, className: 'cm-guide-tip' },
                h('span', { className: 'cm-guide-bullet' }, '•'),
                h('span', null, t('typeTip.' + type + '.' + n)))))),
          h('div', { className: 'cm-insp-section' },
            h('div', { className: 'cm-insp-kicker' }, t('overview.statusTitle')),
            h(StatusLegend, { t, hasStale })),
          h('div', { className: 'cm-insp-section' },
            h('div', { className: 'cm-insp-kicker' }, t('overview.linesTitle')),
            h('div', { className: 'cm-guide-list' },
              ['normal', 'error', 'async', 'dependency'].map((style) => h('div', { key: style, className: 'cm-legend-row' },
                h(LegendLine, { style }),
                h('span', null, t('legend.' + style)))))),
          h('div', { className: 'cm-insp-section' },
            h('div', { className: 'cm-insp-kicker' }, t('overview.opsTitle')),
            h('div', { className: 'cm-guide-list' },
              ['1', '2', '3'].map((n) => h('div', { key: n, className: 'cm-guide-tip' },
                h('span', { className: 'cm-guide-icon-number' }, n),
                h('span', null, t('overview.ops' + n)))))),
          showSavedNote ? h('div', { className: 'cm-guide-note' }, t('overview.savedNote')) : null))
      return h('aside', { className: 'cm-inspector' + (compact ? ' cm-sheet' : ''), 'aria-label': t('inspector.overviewTitle') },
        compact ? h('span', { className: 'cm-sheet-grip' }) : null,
        header, body)
    }

    // ───────────────────────── code peek ─────────────────────────
    function CodePeek(props) {
      const { sessionId, codeContext, node, t } = props
      const context = codeContext || { mapId: props.mapId || '' }
      const contextMapId = context.mapId || ''
      const contextCwd = context.cwd || ''
      const contextFile = context.file || ''
      const source = node && node.source
      const pathKey = source ? source.path : ''
      const startLine = source ? source.startLine : null
      const endLine = source ? source.endLine : null
      const [reloadKey, setReloadKey] = useState(0)
      const reqKey = [sessionId, contextMapId, contextCwd, contextFile, pathKey, startLine, endLine, reloadKey].join('|')
      const [state, setState] = useState({ key: '', loading: true, error: '', data: null })
      useEffect(() => {
        if (!pathKey || !sessionId || (!contextMapId && (!contextCwd || !contextFile))) { setState({ key: reqKey, loading: false, error: '', data: null }); return undefined }
        let alive = true
        setState({ key: reqKey, loading: true, error: '', data: null })
        const q = new URLSearchParams({ sessionId, path: pathKey })
        if (contextMapId) q.set('mapId', contextMapId)
        else { q.set('cwd', contextCwd); q.set('file', contextFile) }
        api('/file?' + q.toString()).then((d) => {
          if (alive) setState({ key: reqKey, loading: false, error: '', data: d })
        }).catch((e) => {
          if (alive) setState({ key: reqKey, loading: false, error: String((e && e.message) || e), data: null })
        })
        return () => { alive = false }
      }, [reqKey])
      if (!source) return null
      const head = h('div', { className: 'cm-peek-head' },
        h('span', { className: 'cm-peek-title' }, t('inspector.codePeek')),
        startLine != null ? h('span', { className: 'cm-peek-meta' }, formatLines(startLine, endLine)) : null)
      const awaiting = state.key !== reqKey || state.loading
      if (awaiting) {
        return h('div', { className: 'cm-peek' }, head, h('div', { className: 'cm-peek-state' }, t('inspector.codePeekLoading')))
      }
      if (state.error || !state.data) {
        return h('div', { className: 'cm-peek' }, head,
          h('div', { className: 'cm-peek-state' },
            h('span', null, t('inspector.codePeekError', { msg: state.error || '—' })),
            h('button', { type: 'button', className: 'cm-btn cm-btn-sm', onClick: () => setReloadKey((n) => n + 1) }, t('error.retry'))))
      }
      const data = state.data
      const lines = String(data.text || '').split(/\r?\n/)
      const win = codeSnippetWindow(lines.length, startLine, endLine, 14)
      const body = []
      for (let ln = win.from; ln <= win.to; ln++) {
        const text = lines[ln - 1] == null ? '' : lines[ln - 1]
        const target = startLine != null && ln >= startLine && ln <= (endLine || startLine)
        const toks = tokenizeLine(text, data.language)
        body.push(h('div', { key: ln, className: 'cm-peek-line' + (target ? ' cm-peek-hl' : '') },
          h('span', { className: 'cm-peek-ln', 'aria-hidden': true }, ln),
          h('span', { className: 'cm-peek-code' }, toks.length ? toks.map((tk, i) => tk.t === 'txt' ? tk.s : h('span', { key: i, className: 'cm-tok-' + tk.t }, tk.s)) : '')))
      }
      return h('div', { className: 'cm-peek' },
        head,
        data.stale ? h('div', { className: 'cm-peek-note cm-warn' }, t('inspector.codePeekStale')) : null,
        startLine == null ? h('div', { className: 'cm-peek-note' }, t('inspector.codePeekFileOnly')) : null,
        h('div', { className: 'cm-peek-body' }, body),
        win.clippedBottom ? h('div', { className: 'cm-peek-note' }, t('inspector.codePeekMore', { n: Math.max(0, lines.length - win.to) })) : null)
    }

    // ───────────────────────── inspector ─────────────────────────
    function edgeDisplayLabel(type, e, t) {
      let text = edgeText(type, e)
      if (!text && e.relation) text = t('relation.' + e.relation)
      if (type === 'er' && (e.fromCardinality || e.toCardinality)) {
        text = (e.fromCardinality || '?') + ' → ' + (e.toCardinality || '?') + (text ? ' · ' + text : '')
      }
      return text
    }

    function Inspector(props) {
      const { node, map, sessionId, t, compact, onClose, onOpenCode, onSelect, codeContext } = props
      const type = typeOf(map)
      const byId = new Map(map.nodes.map((n) => [n.id, n]))
      const up = map.edges.filter((e) => e.to === node.id && e.from !== node.id && byId.has(e.from)).map((e) => ({ edge: e, node: byId.get(e.from) }))
      const down = map.edges.filter((e) => e.from === node.id && byId.has(e.to)).map((e) => ({ edge: e, node: byId.get(e.to) }))
      const src = node.source || null
      const planned = !src
      const group = node.group ? (map.groups || []).find((g) => g.id === node.group) : null
      let sectionSeq = 0
      const section = (kicker, content) => h('div', { key: 'sec-' + (++sectionSeq), className: 'cm-insp-section' },
        h('div', { className: 'cm-insp-kicker' }, kicker), content)

      const sections = []
      sections.push(section(t('inspector.what'),
        h('div', { className: 'cm-insp-text' + (node.detail ? '' : ' cm-muted') }, node.detail || t('inspector.noDetail'))))

      const kvRows = []
      if (node.stereotype) kvRows.push(['stereotype', '«' + node.stereotype + '»'])
      if (node.technology) kvRows.push(['technology', node.technology])
      if (node.responsibility) kvRows.push(['responsibility', node.responsibility])
      if (node.entry) kvRows.push(['entry', node.entry])
      if (node.exit) kvRows.push(['exit', node.exit])
      if (group) kvRows.push(['group', group.label + ' · ' + t('group.' + (group.kind || 'zone'))])
      if (kvRows.length) {
        sections.push(section(t('inspector.details'),
          h('div', { className: 'cm-insp-section', style: { gap: '3px' } },
            ...kvRows.map(([key, value]) => h('div', { key, className: 'cm-insp-kv' },
              h('span', { className: 'cm-insp-k' }, t('inspector.' + key)),
              h('span', { className: 'cm-insp-v' }, value))))))
      }

      const members = Array.isArray(node.members) ? node.members : []
      if (members.length) {
        sections.push(section(t('inspector.members'),
          h('div', { className: 'cm-insp-member-list' },
            ...members.map((m, i) => {
              const badges = []
              if (m.pk) badges.push('PK')
              if (m.fk) badges.push('FK')
              if (m.unique) badges.push('UNIQUE')
              if (m.nullable) badges.push('NULL')
              if (m.static) badges.push('static')
              if (m.abstract) badges.push('abstract')
              if (m.note) badges.push(m.note)
              const main = (m.visibility || '') + (m.kind === 'method' ? (m.signature || (m.name + '()')) : (m.name + (m.type ? ': ' + m.type : '')))
              return h('div', { key: i, className: 'cm-insp-member' },
                h('span', { className: 'cm-insp-member-main' }, main),
                h('span', { className: 'cm-insp-member-meta' }, [t('member.' + (m.kind || 'field'))].concat(badges).join(' · ')))
            }))))
      }
      if (node.signature) sections.push(section(t('inspector.signature'), h('div', { className: 'cm-insp-sig' }, node.signature)))
      if (node.spec && node.spec.length) {
        sections.push(section(t('inspector.spec'),
          h('div', { className: 'cm-insp-spec' },
            ...node.spec.map((point, i) => h('div', { key: i, className: 'cm-insp-spec-item' },
              h('span', { className: 'cm-insp-bullet' }, '•'),
              h('span', null, point))))))
      }

      if (src) {
        const metaBits = []
        if (src.startLine != null) metaBits.push(formatLines(src.startLine, src.endLine))
        if (src.symbol) metaBits.push(t('code.symbol', { name: src.symbol }))
        if (src.lineCount != null) metaBits.push(t('inspector.lineCount', { n: src.lineCount }))
        sections.push(section(t('inspector.source'),
          h('div', null,
            h('div', { className: 'cm-insp-src' },
              h('span', { className: 'cm-insp-src-path' }, src.path),
              metaBits.length ? h('span', { className: 'cm-insp-src-meta' }, metaBits.join(' · ')) : null),
            h('div', { className: 'cm-insp-actions', style: { marginTop: '7px' } },
              h('button', { type: 'button', className: 'cm-btn cm-btn-primary', onClick: () => onOpenCode(node) },
                h(CodeIcon, { size: 13 }), t('inspector.openCode'))),
            h('div', { style: { marginTop: '8px' } },
              h(CodePeek, { sessionId, codeContext: codeContext || { mapId: map.id }, node, t })))))
      } else {
        const plannedBits = []
        if (node.file) plannedBits.push(h('span', { key: 'f', className: 'cm-insp-src-path' }, node.file))
        if (node.symbol) plannedBits.push(h('span', { key: 's', className: 'cm-insp-src-meta' }, t('inspector.symbol') + ' · ' + node.symbol))
        sections.push(section(t('inspector.source'),
          h('div', null,
            h('div', { className: 'cm-insp-text cm-muted' }, t(node.inferred ? 'inspector.inferredNote' : 'inspector.plannedNote')),
            plannedBits.length ? h('div', { className: 'cm-insp-src', style: { marginTop: '7px' } }, ...plannedBits) : null)))
      }

      const relatedSection = (title, items, emptyKey) => section(title,
        items.length
          ? h('div', { className: 'cm-related' }, ...items.map(({ edge, node: other }) => {
            const label = edgeDisplayLabel(type, edge, t)
            return h('button', {
              key: title + other.id + (edge.id || edge.from + edge.to),
              type: 'button', className: 'cm-related-item',
              onClick: () => onSelect(other.id),
              title: edge.detail || (other.label + (label ? ' · ' + label : '')),
            },
            h('span', { className: 'cm-related-arrow' }, '↗'),
            h('span', { className: 'cm-related-main' },
              h('span', { className: 'cm-related-label' }, other.label),
              label ? h('span', { className: 'cm-related-edge' }, label) : null,
              edge.detail ? h('span', { className: 'cm-related-detail' }, edge.detail) : null))
          }))
          : h('div', { className: 'cm-insp-text cm-muted' }, t(emptyKey)))
      sections.push(relatedSection(t('inspector.incoming'), up, 'inspector.noIncoming'))
      sections.push(relatedSection(t('inspector.outgoing'), down, 'inspector.noOutgoing'))

      const k = statusKeyOf(node)
      return h('aside', { className: 'cm-inspector' + (compact ? ' cm-sheet' : ''), 'aria-label': node.label },
        compact ? h('span', { className: 'cm-sheet-grip' }) : null,
        h('div', { className: 'cm-insp-head' },
          h('div', { className: 'cm-insp-heading' },
            h('span', { className: 'cm-kind-chip cm-kind-' + (node.kind || 'step') },
              h('span', { className: 'cm-kind-chip-dot', style: { background: 'var(--cm-accent)' } }),
              t('kind.' + (node.kind || 'step'))),
            h('div', { className: 'cm-insp-title' }, node.label),
            h(StatusPill, { node, t })),
          h('button', { type: 'button', className: 'cm-icon-btn', onClick: onClose, title: t('inspector.close'), 'aria-label': t('inspector.close') }, h(CloseIcon))),
        h('div', { className: 'cm-insp-body' }, sections))
    }

    // ───────────────────────── node card ─────────────────────────
    function NodeCard(props) {
      const { node, type, selected, dim, t, onSelect, onMove, onHover, zoom, w: width, h: height, axis } = props
      const p = node.pos
      const dragRef = useRef(null)
      const suppressClick = useRef(false)
      const [dragging, setDragging] = useState(false)
      const shape = node._shape || node.__shape || nodeShape(type, node)
      const linked = node.status === 'verified' || node.status === 'file'
      const scaled = zoom > 0 ? zoom : 1
      const cls = cx(
        'cm-node', 'cm-kind-' + (node.kind || 'step'), 'cm-shape-' + shape, 'cm-card-' + shape,
        selected && 'cm-selected', dim && 'cm-dim', dragging && 'cm-dragging',
        !linked && 'cm-unlinked', node.inferred && 'cm-inferred', node.stale && 'cm-stale',
      )
      const onPointerDown = (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: p.x, y: p.y, moved: false }
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      }
      const onPointerMove = (e) => {
        const d = dragRef.current
        if (!d || d.pointerId !== e.pointerId) return
        const dx = (e.clientX - d.startX) / scaled
        const dy = (e.clientY - d.startY) / scaled
        if (!d.moved) {
          if (Math.hypot(dx, dy) * scaled < 5) return
          d.moved = true
          setDragging(true)
          if (onHover) onHover(node.id)
        }
        if (onMove) {
          if (axis === 'x') onMove(node.id, clamp(d.x + dx, 8, 8000), d.y)
          else onMove(node.id, clamp(d.x + dx, 8, 8000), clamp(d.y + dy, 8, 9000))
        }
      }
      const endDrag = (e) => {
        const d = dragRef.current
        if (!d || d.pointerId !== e.pointerId) return
        dragRef.current = null
        try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
        if (d.moved) {
          suppressClick.current = true
          setTimeout(() => { suppressClick.current = false }, 0)
          setDragging(false)
        }
      }
      const onClick = () => {
        if (suppressClick.current) { suppressClick.current = false; return }
        onSelect(node.id)
      }
      const topRow = h('span', { key: 'top', className: 'cm-node-top' },
        h('span', { className: 'cm-node-kind' },
          h('span', { className: 'cm-node-kind-dot' }),
          t('kind.' + (node.kind || 'step'))),
        h(NodeFlag, { node, t }))
      let content = null
      if (shape === 'pseudo') {
        content = h('span', { className: node.kind === 'final' ? 'cm-pseudo-ring' : 'cm-pseudo-dot' })
      } else if (shape === 'actor') {
        const sub = node.stereotype || node.symbol || (node.source && basename(node.source.path)) || node.file || ''
        content = [
          h('span', { className: 'cm-actor-figure', key: 'fig' },
            h('svg', { viewBox: '0 0 44 44', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
              h('circle', { cx: 22, cy: 10, r: 5.2 }),
              h('path', { d: 'M22 15.5v12.5M11 21h22M22 28l-7 11M22 28l7 11' }))),
          h('span', { className: 'cm-actor-label', key: 'label' }, node.label),
          sub ? h('span', { className: 'cm-actor-sub', key: 'sub' }, sub) : null,
        ]
      } else if (shape === 'decision') {
        content = [
          h('svg', { key: 'bg', className: 'cm-shape-bg', viewBox: '0 0 100 60', preserveAspectRatio: 'none', 'aria-hidden': true },
            h('polygon', { points: '50,1 99,30 50,59 1,30' })),
          h('span', { key: 'label', className: 'cm-decision-label' }, node.label),
        ]
      } else if (shape === 'usecase') {
        content = [topRow, h('span', { key: 'label', className: 'cm-node-label' }, node.label)]
      } else if (shape === 'class') {
        const vis = visibleMembers(node, 'class')
        const fieldRows = vis.fields.map((m, i) => h('span', { key: 'f' + i, className: 'cm-member-row' },
          h('span', { className: 'cm-vis' }, m.visibility || ''),
          h('span', { className: 'cm-member-name' }, m.name),
          m.type ? h('span', { className: 'cm-member-type' }, m.type) : null))
        const methodRows = vis.methods.map((m, i) => h('span', { key: 'm' + i, className: 'cm-member-row' },
          h('span', { className: 'cm-vis' }, m.visibility || ''),
          h('span', { className: 'cm-member-sig' }, m.signature || (m.name + '()'))))
        const detail = String(node.detail || '').trim()
        const footText = nodeSubText(node)
        content = [
          h('div', { key: 'head', className: 'cm-card-head' },
            topRow,
            node.stereotype ? h('span', { className: 'cm-class-stereo' }, '«' + node.stereotype + '»') : null,
            h('span', { className: 'cm-class-title', title: node.label }, node.label),
            detail ? h('span', { key: 'detail', className: 'cm-class-detail', title: detail }, detail) : null),
          fieldRows.length ? h('div', { key: 'fields', className: 'cm-compartment' }, ...fieldRows) : null,
          methodRows.length ? h('div', { key: 'methods', className: 'cm-compartment' }, ...methodRows) : null,
          vis.hidden ? h('span', { key: 'more', className: 'cm-more-row' }, t('node.moreMembers', { n: vis.hidden })) : null,
          footText ? h('span', { key: 'foot', className: 'cm-card-foot', title: footText }, footText) : null,
        ]
      } else if (shape === 'entity') {
        const vis = visibleMembers(node, 'entity')
        const colRows = vis.columns.map((m, i) => h('span', { key: 'c' + i, className: 'cm-member-row' },
          m.pk ? h('span', { className: 'cm-pkbadge' }, 'PK') : null,
          m.fk ? h('span', { className: 'cm-pkbadge cm-pkbadge-fk' }, 'FK') : null,
          h('span', { className: 'cm-member-name' }, m.name),
          h('span', { className: 'cm-member-type' }, m.type || '')))
        const detail = String(node.detail || '').trim()
        const footText = nodeSubText(node)
        content = [
          h('div', { key: 'head', className: 'cm-card-head' },
            topRow,
            node.stereotype ? h('span', { className: 'cm-class-stereo' }, '«' + node.stereotype + '»') : null,
            h('span', { className: 'cm-class-title', title: node.label }, node.label),
            detail ? h('span', { key: 'detail', className: 'cm-class-detail', title: detail }, detail) : null),
          colRows.length ? h('div', { key: 'cols', className: 'cm-compartment' }, ...colRows) : null,
          vis.hidden ? h('span', { key: 'more', className: 'cm-more-row' }, t('node.moreMembers', { n: vis.hidden })) : null,
          footText ? h('span', { key: 'foot', className: 'cm-card-foot', title: footText }, footText) : null,
        ]
      } else {
        const seq = type === 'sequence'
        const sub = seq ? sequenceSubText(node) : nodeSubText(node)
        const extras = []
        if (!seq && type === 'state') {
          if (node.entry) extras.push('entry · ' + node.entry)
          if (node.exit) extras.push('exit · ' + node.exit)
        }
        if (!seq && node.technology) extras.push(node.technology)
        const detail = String(node.detail || '').trim()
        content = [
          topRow,
          h('span', { key: 'label', className: 'cm-node-label' }, node.label),
          sub ? h('span', { key: 'sub', className: 'cm-node-sub' }, sub)
            : (!seq ? h('span', { key: 'sub', className: 'cm-node-sub cm-muted' }, t('node.noSource')) : null),
          node.signature && !seq ? h('span', { key: 'sig', className: 'cm-node-sig', title: node.signature }, node.signature) : null,
          detail ? h('span', { key: 'detail', className: 'cm-node-detail', title: detail }, detail) : null,
          ...extras.map((x, i) => h('span', { key: 'x' + i, className: 'cm-node-extra' }, x)),
        ]
      }
      return h('button', {
        type: 'button', className: cls, 'data-cm-node': node.id,
        style: { left: p.x, top: p.y, width: width || p.w, height: height || p.h },
        onClick, onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag,
        onMouseEnter: () => { if (onHover && !(dragRef.current && dragRef.current.moved)) onHover(node.id) },
        onMouseLeave: () => { if (onHover && !(dragRef.current && dragRef.current.moved)) onHover(null) },
        'aria-pressed': selected ? 'true' : 'false',
        'aria-label': node.label + ' · ' + t('kind.' + (node.kind || 'step')),
        title: node.label + (node.stereotype ? ' · ' + node.stereotype : '') + ' · ' + t(axis === 'x' ? 'canvas.seqDragHint' : 'canvas.dragHint'),
      }, content)
    }

    // ───────────────────────── empty / history ─────────────────────────
    function EmptyState(props) {
      const { t, kind, message } = props
      return h('div', { className: 'cm-empty' },
        h('svg', { className: 'cm-empty-art', viewBox: '0 0 168 106', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 54, y: 6, width: 60, height: 20, rx: 6, className: 'cm-art-node cm-art-accent' }),
          h('rect', { x: 12, y: 44, width: 60, height: 20, rx: 6, className: 'cm-art-node' }),
          h('rect', { x: 96, y: 44, width: 60, height: 20, rx: 6, className: 'cm-art-node' }),
          h('rect', { x: 54, y: 82, width: 60, height: 20, rx: 6, className: 'cm-art-node cm-art-accent' }),
          h('path', { d: 'M84 26v10M84 36H42v8M84 36h42v8M42 64v8h42v10M126 64v8h-42', className: 'cm-art-line' })),
        h('div', { className: 'cm-empty-title' }, kind === 'error' ? t('loadError', { msg: message || '' }) : kind === 'loading' ? t('loading') : t('empty.title')),
        kind === 'empty' ? h('div', { className: 'cm-empty-text' }, t('empty.text')) : null,
        kind === 'empty' ? h('div', { className: 'cm-empty-hint' }, t('empty.hint')) : null)
    }

    function HistoryMenu(props) {
      const { st, sessionId, t } = props
      if (!st.showHistory) return null
      const items = st.history || []
      return h('div', { className: 'cm-history-pop', role: 'menu', onMouseLeave: () => st.showHistory && toggleHistory(sessionId) },
        h('div', { className: 'cm-insp-kicker', style: { padding: '4px 8px 2px' } }, t('history.title')),
        items.length === 0 ? h('div', { className: 'cm-history-meta', style: { padding: '6px 8px' } }, '—') : null,
        items.map((m) => {
          const current = m.id === st.activeId
          const viewed = !!(st.activeMap && st.activeMap.id === m.id)
          const type = DIAGRAM_TYPES.includes(m.type) ? m.type : 'flow'
          return h('button', {
            key: m.id, type: 'button',
            className: 'cm-history-item' + (current ? ' cm-current' : '') + (viewed && !current ? ' cm-viewing' : ''),
            role: 'menuitemradio', 'aria-checked': viewed ? 'true' : 'false',
            onClick: () => selectMap(sessionId, m.id),
          },
          h('span', { className: 'cm-history-title' },
            m.title,
            viewed && !current ? h('span', { className: 'cm-history-now' }, t('history.viewing')) : null,
            current ? h('span', { className: 'cm-history-now' }, t('history.current')) : null),
          h('span', { className: 'cm-history-meta' }, t('history.meta', { type: t('type.' + type), n: m.nodeCount, time: formatTime(m.createdAt) })))
        }))
    }

    // ───────────────────────── canvas renderers ─────────────────────────
    function markerPrefix(map) {
      return 'cm-m-' + String((map && map.id) || 'map').replace(/[^A-Za-z0-9_-]/g, '')
    }
    function MarkerDefs(props) {
      const p = props.prefix
      const marker = (name, extra, children) => h('marker', {
        key: name, id: p + '-' + name, viewBox: '0 0 10 8', markerWidth: 9, markerHeight: 8,
        orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse', ...extra,
      }, children)
      return h('defs', null,
        marker('normal', { refX: 9, refY: 4 }, h('path', { d: 'M0 0 L10 4 L0 8 Z', className: 'cm-mk-arrow' })),
        marker('error', { refX: 9, refY: 4 }, h('path', { d: 'M0 0 L10 4 L0 8 Z', className: 'cm-mk-arrow cm-mk-error' })),
        marker('async', { refX: 9, refY: 4 }, h('path', { d: 'M1 1 L9 4 L1 7', className: 'cm-mk-open' })),
        marker('open', { refX: 9, refY: 4 }, h('path', { d: 'M1 1 L9 4 L1 7', className: 'cm-mk-open' })),
        marker('triangle', { refX: 9, refY: 4 }, h('path', { d: 'M0.5 0.5 L9.5 4 L0.5 7.5 Z', className: 'cm-mk-triangle' })),
        marker('diamond-filled-start', { refX: 0, refY: 4 }, h('path', { d: 'M0 4 L5 0 L10 4 L5 8 Z', className: 'cm-mk-diamond-fill' })),
        marker('diamond-hollow-start', { refX: 0, refY: 4 }, h('path', { d: 'M0 4 L5 0 L10 4 L5 8 Z', className: 'cm-mk-diamond-open' })))
    }
    function graphEdgeLabel(type, e, t) {
      let text = edgeText(type, e)
      if (!text && e.relation) text = t('relation.' + e.relation)
      return text
    }
    function GroupBoxes(props) {
      const { groups, t } = props
      if (!groups || !groups.length) return null
      return h('div', { className: 'cm-groups' },
        ...groups.map((g) => h('div', {
          key: g.id, className: 'cm-group cm-group-' + (g.kind || 'zone') + ' cm-group-d' + Math.min(g.depth || 0, 2) + (g.partialOverlap ? ' cm-group-overlap' : ''),
          style: { left: g.x, top: g.y, width: g.w, height: g.h }, title: g.description || '',
        },
        h('span', { className: 'cm-group-label' },
          h('span', { className: 'cm-group-kind' }, t('group.' + (g.kind || 'zone'))),
          h('span', { className: 'cm-group-text' }, g.label)))))
    }
    function GraphCanvas(props) {
      const { layout, map, zoom, selectedId, focus, t, onSelect, onMove, onHover } = props
      const type = typeOf(map)
      const prefix = markerPrefix(map)
      const labeled = layout.edges.filter((e) => graphEdgeLabel(type, e, t))
      const withCards = layout.edges.filter((e) => e.fromCardinality || e.toCardinality)
      return h('div', { className: 'cm-canvas', style: { width: layout.width, height: layout.height, transform: 'scale(' + zoom.toFixed(3) + ')' } },
        h(GroupBoxes, { groups: layout.groups, t }),
        h('svg', { className: 'cm-edges', width: layout.width, height: layout.height, viewBox: '0 0 ' + layout.width + ' ' + layout.height, 'aria-hidden': true },
          h(MarkerDefs, { prefix }),
          ...layout.edges.map((e) => {
            const hot = !!(focus && focus.edges.has(e.index))
            const dim = !!(focus && !hot)
            return h('path', {
              key: 'e' + e.index, d: e.d,
              className: 'cm-edge cm-edge-' + e.style + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''),
              markerEnd: e.markerEnd && !dim ? 'url(#' + prefix + '-' + e.markerEnd + ')' : undefined,
              markerStart: e.markerStart && !dim ? 'url(#' + prefix + '-' + e.markerStart + ')' : undefined,
            })
          })),
        ...labeled.map((e) => {
          const hot = !!(focus && focus.edges.has(e.index))
          const dim = !!(focus && !hot)
          const text = graphEdgeLabel(type, e, t)
          return h('span', {
            key: 'l' + e.index, className: 'cm-edge-label' + (e.style === 'error' ? ' cm-edge-label-error' : '') + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''),
            style: { left: e.labelX, top: e.labelY }, title: e.detail || text,
          }, text)
        }),
        ...withCards.flatMap((e) => {
          const hot = !!(focus && focus.edges.has(e.index))
          const dim = !!(focus && !hot)
          const out = []
          if (e.fromCardinality) out.push(h('span', { key: 'cf' + e.index, className: 'cm-multi' + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''), style: { left: e.fromCardX, top: e.fromCardY } }, e.fromCardinality))
          if (e.toCardinality) out.push(h('span', { key: 'ct' + e.index, className: 'cm-multi' + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''), style: { left: e.toCardX, top: e.toCardY } }, e.toCardinality))
          return out
        }),
        ...layout.nodes.map((n) => h(NodeCard, {
          key: n.id, node: n, type, w: n.pos.w, h: n.pos.h, zoom, t,
          selected: selectedId === n.id,
          dim: !!(focus && !focus.nodes.has(n.id)),
          onSelect, onMove, onHover,
        })))
    }

    function SequenceCanvas(props) {
      const { layout, map, zoom, selectedId, focus, t, onSelect, onMove, onHover } = props
      const prefix = markerPrefix(map)
      const boxBottom = layout.nodes.length ? layout.nodes[0].pos.y + layout.nodes[0].pos.h : 74
      const firstMessageY = layout.edges.length ? layout.edges[0].y : boxBottom + 40
      const bottom = layout.height - 14
      const msgStyle = (e) => e.kind === 'reply' ? 'reply' : (e.kind === 'async' ? 'async' : 'normal')
      const msgMarker = (e) => e.kind === 'reply' || e.kind === 'async' ? 'open' : (e.kind === 'error' ? 'error' : 'normal')
      return h('div', { className: 'cm-canvas', style: { width: layout.width, height: layout.height, transform: 'scale(' + zoom.toFixed(3) + ')' } },
        h('svg', { className: 'cm-edges', width: layout.width, height: layout.height, viewBox: '0 0 ' + layout.width + ' ' + layout.height, 'aria-hidden': true },
          h(MarkerDefs, { prefix }),
          ...layout.nodes.map((n) => {
            const hot = !!(focus && focus.nodeId === n.id)
            const dim = !!(focus && !focus.nodes.has(n.id))
            return h('line', {
              key: 'life' + n.id, x1: n.pos.cx, y1: boxBottom, x2: n.pos.cx, y2: bottom,
              className: 'cm-seq-lifeline' + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''),
            })
          }),
          ...layout.fragments.map((f, i) => h('rect', {
            key: 'frag' + i, x: f.x, y: f.y, width: f.w, height: f.h, rx: 7, className: 'cm-seq-frag-rect',
          })),
          ...layout.bars.map((b, i) => h('rect', {
            key: 'bar' + i, x: b.x - 3.5, y: b.y1, width: 7, height: Math.max(8, b.y2 - b.y1), rx: 2,
            className: 'cm-seq-bar' + (focus && !focus.nodes.has(b.nodeId) ? ' cm-dim' : ''),
          })),
          ...layout.edges.map((e) => {
            const hot = !!(focus && focus.edges.has(e.index))
            const dim = !!(focus && !hot)
            return h('path', {
              key: 'msg' + e.index, d: e.d,
              className: 'cm-seq-message cm-seq-message-' + msgStyle(e) + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''),
              markerEnd: dim ? undefined : 'url(#' + prefix + '-' + msgMarker(e) + ')',
            })
          })),
        ...layout.fragments.map((f, i) => h('div', {
          key: 'ft' + i, className: 'cm-seq-frag-tab', style: { left: f.x + 9, top: f.y + 6 },
        },
        h('span', { className: 'cm-seq-frag-kind' }, t('fragment.' + (f.kind || 'opt'))),
        f.label ? h('span', null, f.label) : null)),
        ...layout.edges.map((e) => {
          const hot = !!(focus && focus.edges.has(e.index))
          const dim = !!(focus && !hot)
          const text = messageText(e)
          const num = e.order != null ? e.order : e.index + 1
          return h('div', {
            key: 'ml' + e.index, className: 'cm-seq-msg-label' + (e.self ? ' cm-self' : '') + (hot ? ' cm-hot' : '') + (dim ? ' cm-dim' : ''),
            style: { left: e.labelX, top: e.labelY }, title: e.detail || text, 'data-cm-edge-label': '1',
          },
          h('span', { className: 'cm-seq-msg-num' }, String(num) + '.'),
          text || t('kind.async'))
        }),
        ...layout.nodes.map((n) => h(NodeCard, {
          key: n.id, node: n, type: 'sequence', w: n.pos.w, h: n.pos.h, zoom, t, axis: 'x',
          selected: selectedId === n.id,
          dim: !!(focus && !focus.nodes.has(n.id)),
          onSelect, onMove, onHover,
        })))
    }

    // ───────────────────────── source page ─────────────────────────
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
          data && data.stale ? h('span', { className: 'cm-code-chip cm-warn', title: t('code.stale') }, t('node.staleShort')) : null))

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
      const right = props._right || null
      const t = currentT()
      const lastRef = useRef('')

      useEffect(() => {
        if (!sessionId) return undefined
        let alive = true
        let inflight = false
        const check = async () => {
          if (inflight) return
          inflight = true
          try {
            const d = await api('/latest?' + new URLSearchParams({ sessionId }).toString())
            if (!alive) return
            const file = d.diagramFile || ''
            const key = file ? sessionId + ':' + file : ''
            if (!key) { lastRef.current = ''; return }
            if (key === lastRef.current) return
            lastRef.current = key
            let seen = false
            try { seen = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('cm-tab-opened:' + key) === '1' } catch { /* ignore */ }
            if (seen) return
            try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('cm-tab-opened:' + key, '1') } catch { /* ignore */ }
            if (!openDiagramFileTab(right, sessionId, file, d.cwd)) openDiagramsFolder(right, sessionId)
          } catch { /* ignore */ } finally { inflight = false }
        }
        check()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) check()
        }, 1500)
        return () => { alive = false; clearInterval(timer) }
      }, [sessionId, right])

      return h('div', { className: 'cm-dock' },
        h('button', { type: 'button', className: 'cm-chip', onClick: () => openDiagramsFolder(right, sessionId), title: t('dock.open') },
          h(MapIcon, { size: 13 }),
          h('span', { className: 'cm-chip-title' }, t('dock.label'))))
    }

    function HeaderButton(props) {
      const t = currentT()
      const sessionId = props.sessionId || ''
      const right = props._right || null
      return h('button', {
        type: 'button', className: 'cm-header-btn',
        title: t('header.title'), 'aria-label': t('header.title'),
        onClick: () => openDiagramsFolder(right, sessionId),
      },
      h(MapIcon, { size: 14 }),
      h('span', null, t('header.label')))
    }

    // ───────────────────────── map page ─────────────────────────
    function MapPanel(props) {
      const t = currentT()
      const sessionId = props.sessionId || ''
      const st = useMapState(sessionId)
      const right = props._right || null
      const rootRef = useRef(null)
      const wrapRef = useRef(null)
      const boxRef = useRef(null)
      const searchInputRef = useRef(null)
      const panRef = useRef(null)
      const zoomRef = useRef(1)
      const anchorRef = useRef(null)
      const [sizes, setSizes] = useState({ root: 0, wrap: 0 })
      const [hoverId, setHoverId] = useState(null)
      const [searchOpen, setSearchOpen] = useState(false)
      const [searchQuery, setSearchQuery] = useState('')
      const [guideOpen, setGuideOpen] = useState(false)
      const [revealTick, setRevealTick] = useState(0)
      const [grabbing, setGrabbing] = useState(false)

      const map = st.activeMap
      const mapId = map ? map.id : ''
      const overrides = map ? st.positions[map.id] : null
      const layout = useMemo(() => map ? layoutFor(map, overrides) : null, [map, overrides])
      const compact = sizes.root > 0 && sizes.root < 760
      const fitZoom = layout ? fitZoomFor(sizes.wrap, layout.width) : 1
      const zoom = st.zoom != null ? clamp(st.zoom, 0.35, 1.6) : fitZoom
      zoomRef.current = zoom
      const selected = map && st.selectedId ? (map.nodes.find((n) => n.id === st.selectedId) || null) : null
      const staleCount = map && map.drift && Array.isArray(map.drift.staleNodeIds) ? map.drift.staleNodeIds.length : 0
      const counts = map ? (map.counts || { total: map.nodes.length, verified: 0, file: 0, unlinked: 0, inferred: 0 }) : null
      const hasCustom = !!(overrides && Object.keys(overrides).length)
      const searchMatches = useMemo(() => searchNodes(map ? map.nodes : [], searchQuery), [map, searchQuery])
      const guideShown = !!map && !selected && (!compact || guideOpen)

      // Focus = hovered element, else the selected one. Incident connectors stay bright, the rest fades.
      const focusId = hoverId && map && map.nodes.some((n) => n.id === hoverId)
        ? hoverId
        : (st.selectedId && map && map.nodes.some((n) => n.id === st.selectedId) ? st.selectedId : null)
      const focus = useMemo(() => {
        if (!focusId || !layout) return null
        const nodes = new Set([focusId])
        const edges = new Set()
        for (const e of layout.edges) {
          if (e.from === focusId || e.to === focusId) {
            edges.add(e.index)
            if (e.from) nodes.add(e.from)
            if (e.to) nodes.add(e.to)
          }
        }
        return { nodeId: focusId, nodes, edges }
      }, [focusId, layout])

      // Reset transient view state when a new diagram arrives.
      useEffect(() => {
        setHoverId(null)
        setSearchOpen(false)
        setSearchQuery('')
        setGuideOpen(false)
      }, [mapId])

      // Resize tracking for the root (to choose persistent vs sheet inspector) and the canvas width (fit zoom).
      useEffect(() => {
        const measure = () => {
          setSizes({
            root: rootRef.current ? rootRef.current.clientWidth : 0,
            wrap: wrapRef.current ? wrapRef.current.clientWidth : 0,
          })
        }
        measure()
        if (typeof ResizeObserver === 'undefined') return undefined
        const ro = new ResizeObserver((entries) => {
          setSizes((prev) => {
            const next = { ...prev }
            for (const entry of entries) {
              if (entry.target === rootRef.current) next.root = Math.round(entry.contentRect.width)
              else if (entry.target === wrapRef.current) next.wrap = Math.round(entry.contentRect.width)
            }
            return next.root === prev.root && next.wrap === prev.wrap ? prev : next
          })
        })
        if (rootRef.current) ro.observe(rootRef.current)
        if (wrapRef.current) ro.observe(wrapRef.current)
        return () => ro.disconnect()
      }, [st.loaded, mapId])

      // Ctrl/⌘ + wheel zooms; plain wheel keeps scrolling the canvas. Native listener so preventDefault works.
      useEffect(() => {
        const el = wrapRef.current
        if (!el) return undefined
        const onWheel = (e) => {
          if (!e.ctrlKey && !e.metaKey) return
          e.preventDefault()
          const cur = zoomRef.current
          const dir = e.deltaY < 0 ? 1 : -1
          const next = clamp(cur + dir * 0.1, 0.35, 1.6)
          if (Math.abs(next - cur) < 0.0005) return
          const box = boxRef.current
          if (box) {
            const rect = el.getBoundingClientRect()
            const clientX = e.clientX - rect.left
            const clientY = e.clientY - rect.top
            anchorRef.current = {
              worldX: (el.scrollLeft + clientX - box.offsetLeft) / cur,
              worldY: (el.scrollTop + clientY - box.offsetTop) / cur,
              clientX, clientY,
            }
          }
          setZoom(sessionId, next)
        }
        el.addEventListener('wheel', onWheel, { passive: false })
        return () => el.removeEventListener('wheel', onWheel)
      }, [sessionId, st.loaded, mapId])

      // Keep the world point under the cursor / viewport center stable across zoom changes.
      useLayoutEffect(() => {
        const anchor = anchorRef.current
        if (!anchor) return
        anchorRef.current = null
        const el = wrapRef.current
        const box = boxRef.current
        if (!el || !box) return
        el.scrollLeft = Math.max(0, box.offsetLeft + anchor.worldX * zoom - anchor.clientX)
        el.scrollTop = Math.max(0, box.offsetTop + anchor.worldY * zoom - anchor.clientY)
      }, [zoom])

      // Focus the search field after opening.
      useEffect(() => {
        if (!searchOpen) return undefined
        const timer = setTimeout(() => {
          if (searchInputRef.current) {
            searchInputRef.current.focus()
            if (typeof searchInputRef.current.select === 'function') searchInputRef.current.select()
          }
        }, 0)
        return () => clearTimeout(timer)
      }, [searchOpen])

      // After choosing a search hit / related element, bring it into view.
      useEffect(() => {
        if (!revealTick) return
        const el = wrapRef.current
        const box = boxRef.current
        const id = getState(sessionId).selectedId
        const n = layout && layout.nodes.find((x) => x.id === id)
        if (!el || !box || !n) return
        const targetX = box.offsetLeft + (n.pos.x + n.pos.w / 2) * zoomRef.current
        const targetY = box.offsetTop + (n.pos.y + n.pos.h / 2) * zoomRef.current
        el.scrollTo({
          left: Math.max(0, targetX - el.clientWidth / 2),
          top: Math.max(0, targetY - el.clientHeight / 2),
          behavior: 'smooth',
        })
      }, [revealTick, sessionId])

      const onOpenCode = useCallback((node) => {
        if (map && node) openCodeTab(right, sessionId, map, node)
      }, [map, sessionId, right])

      const chooseAndReveal = useCallback((id) => {
        if (!id) return
        setSearchOpen(false)
        setGuideOpen(false)
        chooseNode(sessionId, id)
        setRevealTick((x) => x + 1)
        // Keep keyboard focus on the newly selected element after arrow-key navigation
        // (or after choosing a search hit / related item).
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            const root = rootRef.current
            if (!root) return
            const el = root.querySelector('[data-cm-node="' + id + '"]')
            if (el && typeof el.focus === 'function') {
              try { el.focus({ preventScroll: true }) } catch { /* ignore */ }
            }
          })
        }
      }, [sessionId])

      /** Remember the layout point under a viewport position before changing zoom. */
      const anchorZoomAt = (clientX, clientY) => {
        const el = wrapRef.current
        const box = boxRef.current
        if (!el || !box) return
        const cur = zoomRef.current
        anchorRef.current = {
          worldX: (el.scrollLeft + clientX - box.offsetLeft) / cur,
          worldY: (el.scrollTop + clientY - box.offsetTop) / cur,
          clientX, clientY,
        }
      }
      const zoomBy = (delta) => {
        const cur = zoomRef.current
        const next = clamp(cur + delta, 0.35, 1.6)
        if (Math.abs(next - cur) < 0.0005) return
        const el = wrapRef.current
        if (el) anchorZoomAt(el.clientWidth / 2, el.clientHeight / 2)
        setZoom(sessionId, next)
      }
      const fitView = () => {
        if (layout && Math.abs(fitZoom - zoomRef.current) >= 0.0005) {
          const el = wrapRef.current
          if (el) anchorZoomAt(el.clientWidth / 2, el.clientHeight / 2)
        }
        setZoom(sessionId, null)
      }

      const closeSearch = useCallback(() => {
        setSearchOpen(false)
        setTimeout(() => {
          if (wrapRef.current && typeof wrapRef.current.focus === 'function') {
            try { wrapRef.current.focus({ preventScroll: true }) } catch { /* ignore */ }
          }
        }, 0)
      }, [])

      // Close the history dropdown when clicking anywhere outside it.
      const onRootPointerDownCapture = (e) => {
        if (!st.showHistory) return
        const target = e.target
        if (target && target.closest && target.closest('.cm-history')) return
        toggleHistory(sessionId)
      }

      const onNodeSelect = useCallback((id) => {
        setGuideOpen(false)
        selectNode(sessionId, id)
      }, [sessionId])

      const closeAside = useCallback(() => {
        clearSelection(sessionId)
        setGuideOpen(false)
      }, [sessionId])

      const toggleGuide = () => {
        if (!map) return
        if (st.selectedId) {
          clearSelection(sessionId)
          setGuideOpen(true)
        } else if (compact) {
          setGuideOpen((v) => !v)
        } else {
          setGuideOpen(true)
        }
      }

      const onRootKeyDown = (e) => {
        const target = e.target
        const typing = !!(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable))
        const inOverlay = !!(target && target.closest && target.closest('[role="menu"], [role="dialog"], .cm-history'))
        if (e.key === 'Escape') {
          if (searchOpen) {
            if (typing) closeSearch()
            else setSearchOpen(false)
            return
          }
          if (typing) return
          if (st.showHistory) { toggleHistory(sessionId); return }
          if (compact && guideOpen && !st.selectedId) { setGuideOpen(false); return }
          if (getState(sessionId).selectedId) { clearSelection(sessionId); return }
          return
        }
        if (typing) return
        if (inOverlay) return
        if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && map) {
          e.preventDefault()
          if (st.showHistory) toggleHistory(sessionId)
          setSearchOpen(true)
          return
        }
        if (map && layout && layout.nodes.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          if (e.ctrlKey || e.metaKey || e.altKey) return
          const ordered = layout.nodes.slice().sort((a, b) => a.pos.y - b.pos.y || a.pos.x - b.pos.x)
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
          const idx = ordered.findIndex((n) => n.id === getState(sessionId).selectedId)
          let next = idx < 0 ? (dir > 0 ? 0 : ordered.length - 1) : idx + dir
          next = clamp(next, 0, ordered.length - 1)
          if (ordered[next]) {
            e.preventDefault()
            chooseAndReveal(ordered[next].id)
          }
          return
        }
        if (e.key === 'Enter' && map) {
          const cur = getState(sessionId).selectedId
          const node = cur ? map.nodes.find((n) => n.id === cur) : null
          const nodeTarget = target && target.closest ? target.closest('.cm-node') : null
          const onSelectedNode = !!(nodeTarget && nodeTarget === target && nodeTarget.getAttribute('data-cm-node') === (node && node.id))
          if (node && node.source && (target === wrapRef.current || onSelectedNode)) {
            e.preventDefault()
            onOpenCode(node)
          }
        }
      }

      // Panning: drag on empty canvas scrolls the viewport; node cards handle their own drag.
      const onWrapPointerDown = (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        if (e.target && e.target.closest && e.target.closest('.cm-node')) return
        const el = wrapRef.current
        if (!el) return
        try { el.focus({ preventScroll: true }) } catch { /* ignore */ }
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

      const type = map ? typeOf(map) : 'flow'
      const showHistory = !!(st.history && st.history.length > 1)
      const toolbar = map ? h('div', { className: 'cm-tool-wrap' },
        h('div', { className: 'cm-toolbar' },
          h('button', {
            type: 'button', className: 'cm-icon-btn' + (searchOpen ? ' cm-active' : ''),
            onClick: () => {
              if (st.showHistory) toggleHistory(sessionId)
              setSearchOpen((v) => !v)
            },
            title: t('toolbar.search'), 'aria-label': t('toolbar.search'), 'aria-expanded': searchOpen ? 'true' : 'false',
          }, h(SearchIcon)),
          h('span', { className: 'cm-tool-sep', 'aria-hidden': true }),
          h('button', {
            type: 'button', className: 'cm-icon-btn' + (guideShown ? ' cm-active' : ''),
            onClick: toggleGuide, title: t('toolbar.guide'), 'aria-label': t('toolbar.guide'),
          }, h(InfoIcon)),
          h('span', { className: 'cm-tool-sep', 'aria-hidden': true }),
          h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => zoomBy(-0.1), title: t('toolbar.zoomOut'), 'aria-label': t('toolbar.zoomOut') }, h(MinusIcon)),
          compact ? null : h('span', { className: 'cm-zoom-label', 'aria-hidden': true }, Math.round(zoom * 100) + '%'),
          h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => zoomBy(0.1), title: t('toolbar.zoomIn'), 'aria-label': t('toolbar.zoomIn') }, h(PlusIcon)),
          h('button', { type: 'button', className: 'cm-icon-btn' + (st.zoom == null ? ' cm-active' : ''), onClick: fitView, title: t('toolbar.fit'), 'aria-label': t('toolbar.fit') }, h(FitIcon)),
          hasCustom ? h('button', { type: 'button', className: 'cm-icon-btn', onClick: () => resetLayout(sessionId, map.id), title: t('toolbar.tidy'), 'aria-label': t('toolbar.tidy') }, h(TidyIcon)) : null,
          showHistory ? h('span', { className: 'cm-tool-sep', 'aria-hidden': true }) : null,
          showHistory ? h('div', { className: 'cm-history' },
            h('button', {
              type: 'button', className: 'cm-icon-btn', onClick: () => { if (searchOpen) setSearchOpen(false); toggleHistory(sessionId) },
              title: t('toolbar.history'), 'aria-label': t('toolbar.history'), 'aria-expanded': st.showHistory ? 'true' : 'false',
            }, h(ClockIcon)),
            h(HistoryMenu, { st, sessionId, t })) : null)) : null

      const body = []
      body.push(h('div', { key: 'topbar', className: 'cm-topbar' },
        h('div', { className: 'cm-topbar-title' },
          h(MapIcon, { size: 15 }),
          h('span', null, t('tab.title')),
          map && !compact ? h('span', { className: 'cm-topbar-sub' }, map.title) : null),
        toolbar))

      if (st.error) {
        body.push(h('div', { key: 'err', className: 'cm-error-banner', role: 'alert' },
          h('span', null, t('loadError', { msg: st.error })),
          h('button', { type: 'button', className: 'cm-btn cm-btn-sm', onClick: () => refresh(sessionId) }, t('error.retry'))))
      }

      if (!st.loaded && !map) {
        body.push(h('div', { key: 'loading', className: 'cm-loading' }, t('loading')))
      } else if (!map) {
        body.push(h('div', { key: 'empty', style: { display: 'flex', flex: 1, minHeight: 0 } },
          h(EmptyState, { t, kind: st.error ? 'error' : 'empty', message: st.error })))
      } else {
        body.push(h('div', { key: 'head', className: 'cm-doc-head' },
          h('div', { className: 'cm-doc-title-row' },
            h(TypeBadge, { type, t }),
            h('h2', { className: 'cm-doc-title' }, map.title)),
          map.summary ? h('p', { className: 'cm-doc-summary' }, map.summary) : null,
          h('div', { className: 'cm-doc-meta' },
            h('span', { className: 'cm-meta-item' }, t('meta.nodes', { n: counts.total })),
            h('span', { className: 'cm-meta-sep' }, '·'),
            h('span', { className: 'cm-meta-item' }, t('meta.links', { n: map.edges.length })),
            counts.verified + counts.file > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-verified' }), t('meta.linked', { n: counts.verified + counts.file })) : null,
            counts.unlinked > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-unlinked' }), t('meta.unlinked', { n: counts.unlinked })) : null,
            counts.inferred > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-inferred' }), t('meta.inferred', { n: counts.inferred })) : null,
            staleCount > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-stale' }), t('meta.stale', { n: staleCount })) : null,
            h('span', { className: 'cm-meta-sep' }, '·'),
            h('span', { className: 'cm-meta-item' }, t('meta.created', { time: formatTime(map.createdAt) })))))
        if (st.viewingId && map.id !== st.activeId) {
          const latestMeta = (st.history || []).find((m) => m.id === st.activeId)
          body.push(h('div', { key: 'history-banner', className: 'cm-history-banner', role: 'status' },
            h(InfoIcon, { size: 13 }),
            h('span', { className: 'cm-history-banner-text' }, t('history.banner', { title: latestMeta ? latestMeta.title : '' })),
            h('button', {
              type: 'button', className: 'cm-btn cm-btn-sm',
              onClick: () => selectMap(sessionId, st.activeId),
            }, t('history.goLatest'))))
        }
        if (staleCount > 0) {
          body.push(h('div', { key: 'stale', className: 'cm-stale-banner', role: 'status' },
            h(WarnIcon, { size: 13 }), h('span', null, t('stale.banner', { n: staleCount }))))
        }
        const aside = selected
          ? h(Inspector, {
            node: selected, map, sessionId, t, compact, codeContext: { mapId: map.id },
            onClose: closeAside, onOpenCode, onSelect: chooseAndReveal,
          })
          : (guideShown ? h(OverviewPanel, {
            map, t, compact, hasStale: staleCount > 0,
            onClose: compact ? () => setGuideOpen(false) : null,
          }) : null)
        body.push(h('div', { key: 'body', className: 'cm-body' },
          h('div', {
            className: 'cm-canvas-wrap' + (grabbing ? ' cm-grabbing' : ''),
            ref: wrapRef, tabIndex: 0, role: 'region', 'aria-label': map.title, title: t('canvas.panHint'),
            onPointerDown: onWrapPointerDown, onPointerMove: onWrapPointerMove,
            onPointerUp: onWrapPointerEnd, onPointerCancel: onWrapPointerEnd,
          },
          layout && layout.nodes.length ? h('div', {
            className: 'cm-canvas-box', ref: boxRef,
            style: { width: Math.round(layout.width * zoom), height: Math.round(layout.height * zoom), margin: '0 auto' },
          },
          layout.kind === 'sequence'
            ? h(SequenceCanvas, {
              layout, map, zoom, selectedId: st.selectedId, focus, t,
              onSelect: onNodeSelect,
              onMove: (id, x, y) => moveNode(sessionId, map.id, id, x, y),
              onHover: setHoverId,
            })
            : h(GraphCanvas, {
              layout, map, zoom, selectedId: st.selectedId, focus, t,
              onSelect: onNodeSelect,
              onMove: (id, x, y) => moveNode(sessionId, map.id, id, x, y),
              onHover: setHoverId,
            })) : h('div', { className: 'cm-empty' }, h('div', { className: 'cm-empty-title' }, t('empty.title')))),
        compact && aside ? h('button', { key: 'sheet-backdrop', type: 'button', className: 'cm-sheet-backdrop', 'aria-label': t('inspector.close'), onClick: closeAside }) : null,
        aside ? h('div', { key: 'aside-wrap', style: { display: 'contents' } }, aside) : null))
      }

      const searchNodesUI = searchOpen && map ? h('div', { key: 'search-pop', className: 'cm-search-pop', role: 'dialog', 'aria-label': t('toolbar.search') },
        h('div', { className: 'cm-search-head' },
          h(SearchIcon, { size: 14 }),
          h('input', {
            ref: searchInputRef, type: 'text', className: 'cm-search-input', value: searchQuery,
            placeholder: t('toolbar.searchPlaceholder'), 'aria-label': t('toolbar.searchPlaceholder'),
            onChange: (e) => setSearchQuery(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Enter' && searchMatches.length) {
                e.preventDefault()
                chooseAndReveal(searchMatches[0].node.id)
              }
            },
          }),
          h('button', { type: 'button', className: 'cm-icon-btn', onClick: closeSearch, title: t('toolbar.closeSearch'), 'aria-label': t('toolbar.closeSearch') }, h(CloseIcon))),
        h('div', { className: 'cm-search-body' },
          !String(searchQuery || '').trim()
            ? h('div', { className: 'cm-search-hint' }, t('search.hint'))
            : searchMatches.length === 0
              ? h('div', { className: 'cm-search-empty' }, t('search.empty'))
              : searchMatches.map((m) => {
                const n = m.node
                return h('button', {
                  key: n.id, type: 'button', className: 'cm-search-item', onClick: () => chooseAndReveal(n.id),
                  title: n.detail || n.label,
                },
                h('span', { className: 'cm-search-item-main' },
                  h('span', { className: 'cm-search-item-label' }, n.label),
                  h('span', { className: 'cm-search-item-meta' },
                    h('span', { className: 'cm-search-item-kind' }, t('kind.' + (n.kind || 'step'))),
                    h('span', { className: 'cm-search-item-sub' }, nodeSubText(n) || n.detail || ''))),
                h('span', { className: 'cm-search-item-reason' }, t(m.reasonKey)))
              }))) : null

      return h('div', { className: 'cm-root', ref: rootRef, style: paletteStyle(map), onKeyDown: onRootKeyDown, onPointerDownCapture: onRootPointerDownCapture },
        ...body,
        searchOpen && map ? h('button', { key: 'search-backdrop', type: 'button', className: 'cm-pop-backdrop', 'aria-label': t('toolbar.closeSearch'), onClick: closeSearch }) : null,
        searchNodesUI)
    }

    // ───────────────────────── file-backed diagram view ─────────────────────────
    /**
     * Body registered for `.dshmap.json` files in DSH's document preview.
     * The file itself is the source of truth: DSH reloads its content on change,
     * and this view also polls its own lightweight endpoint so drift, redraw
     * state and source edits stay live while the file is open.
     */
    function FileMapView(props) {
      const t = currentT()
      const { resourceAddress = '', content } = props
      const right = props._right || null
      const slotInfo = typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
      const tab = (slotInfo && slotInfo.tab) || null
      const resourceSnap = typeof props.useResource === 'function' ? props.useResource(resourceAddress) : null
      const metaAbs = resourceSnap && resourceSnap.value && typeof resourceSnap.value.absolutePath === 'string'
        ? resourceSnap.value.absolutePath
        : ''
      const sessionCwd = typeof props.useSession === 'function' ? props.useSession((s) => (s && s.cwd) || '') : ''
      const fallbackSession = props.sessionId || (slotInfo && slotInfo.sessionId) || ''
      const loc = diagramLocation(resourceAddress, metaAbs, sessionCwd, fallbackSession)
      const sessionId = (loc && loc.sessionId) || fallbackSession || ''
      const cwd = loc ? loc.cwd : ''
      const file = loc ? loc.file : ''
      const contentSignal = content && content.kind === 'text'
        ? content.text
        : (content && content.kind === 'renderer' ? 'r' + content.revision : '')

      const [data, setData] = useState({ loading: true, error: '', map: null, redraw: { status: 'idle' }, autoRedraw: false })
      const [reloadKey, setReloadKey] = useState(0)
      const [positions, setPositions] = useState({})
      const [selectedId, setSelectedId] = useState(null)
      const [hoverId, setHoverId] = useState(null)
      const [zoomState, setZoomState] = useState(null)
      const [searchOpen, setSearchOpen] = useState(false)
      const [searchQuery, setSearchQuery] = useState('')
      const [guideOpen, setGuideOpen] = useState(false)
      const [revealTick, setRevealTick] = useState(0)
      const [grabbing, setGrabbing] = useState(false)
      const [redrawBusy, setRedrawBusy] = useState(false)
      const [autoBusy, setAutoBusy] = useState(false)
      const [sizes, setSizes] = useState({ root: 0, wrap: 0 })
      const rootRef = useRef(null)
      const wrapRef = useRef(null)
      const boxRef = useRef(null)
      const searchInputRef = useRef(null)
      const panRef = useRef(null)
      const zoomRef = useRef(1)
      const anchorRef = useRef(null)

      // Fetch the file-backed map immediately and on every content change; keep the
      // last good map visible when a refresh fails.
      useEffect(() => {
        if (!sessionId || !cwd || !file) return undefined
        let alive = true
        let inflight = false
        const load = async () => {
          if (inflight) return
          inflight = true
          try {
            const q = new URLSearchParams({ sessionId, cwd, file })
            const d = await api('/diagram?' + q.toString())
            if (!alive) return
            setData({
              loading: false, error: '', map: d.map,
              autoRedraw: d.autoRedraw === true,
              redraw: d.redraw || { status: 'idle' },
            })
          } catch (e) {
            if (!alive) return
            setData((prev) => ({ ...prev, loading: false, error: String((e && e.message) || e) }))
          } finally { inflight = false }
        }
        load()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) load()
        }, 1500)
        return () => { alive = false; clearInterval(timer) }
      }, [sessionId, cwd, file, contentSignal, reloadKey])

      // A different file tab gets fresh view-local state.
      useEffect(() => {
        setSelectedId(null)
        setHoverId(null)
        setPositions({})
        setZoomState(null)
        setSearchOpen(false)
        setSearchQuery('')
        setGuideOpen(false)
      }, [file])

      const map = data.map
      const layout = useMemo(() => map ? layoutFor(map, positions) : null, [map, positions])
      const compact = sizes.root > 0 && sizes.root < 760
      const fitZoom = layout ? fitZoomFor(sizes.wrap, layout.width) : 1
      const zoom = zoomState != null ? clamp(zoomState, 0.35, 1.6) : fitZoom
      zoomRef.current = zoom
      const selected = map && selectedId ? (map.nodes.find((n) => n.id === selectedId) || null) : null
      const staleCount = map && map.drift && Array.isArray(map.drift.staleNodeIds) ? map.drift.staleNodeIds.length : 0
      const counts = map ? (map.counts || { total: map.nodes.length, verified: 0, file: 0, unlinked: 0, inferred: 0 }) : null
      const hasCustom = Object.keys(positions).length > 0
      const searchMatches = useMemo(() => searchNodes(map ? map.nodes : [], searchQuery), [map, searchQuery])
      const redrawPending = redrawBusy || !!(data.redraw && data.redraw.status === 'pending')
      const redrawFailed = !redrawPending && !!(data.redraw && data.redraw.status === 'failed')
      const focusId = hoverId && map && map.nodes.some((n) => n.id === hoverId)
        ? hoverId
        : (selectedId && map && map.nodes.some((n) => n.id === selectedId) ? selectedId : null)
      const focus = useMemo(() => {
        if (!focusId || !layout) return null
        const nodes = new Set([focusId])
        const edges = new Set()
        for (const e of layout.edges) {
          if (e.from === focusId || e.to === focusId) {
            edges.add(e.index)
            if (e.from) nodes.add(e.from)
            if (e.to) nodes.add(e.to)
          }
        }
        return { nodeId: focusId, nodes, edges }
      }, [focusId, layout])

      // Drop a selection that no longer exists after the file was updated.
      useEffect(() => {
        if (selectedId && map && !map.nodes.some((n) => n.id === selectedId)) setSelectedId(null)
      }, [map, selectedId])

      // Resize tracking for compact layout and fit width.
      useEffect(() => {
        const measure = () => setSizes({
          root: rootRef.current ? rootRef.current.clientWidth : 0,
          wrap: wrapRef.current ? wrapRef.current.clientWidth : 0,
        })
        measure()
        if (typeof ResizeObserver === 'undefined') return undefined
        const ro = new ResizeObserver((entries) => {
          setSizes((prev) => {
            const next = { ...prev }
            for (const entry of entries) {
              if (entry.target === rootRef.current) next.root = Math.round(entry.contentRect.width)
              else if (entry.target === wrapRef.current) next.wrap = Math.round(entry.contentRect.width)
            }
            return next.root === prev.root && next.wrap === prev.wrap ? prev : next
          })
        })
        if (rootRef.current) ro.observe(rootRef.current)
        if (wrapRef.current) ro.observe(wrapRef.current)
        return () => ro.disconnect()
      }, [!!map])

      // Ctrl/⌘ + wheel zooms while keeping the point under the cursor fixed.
      useEffect(() => {
        const el = wrapRef.current
        if (!el) return undefined
        const onWheel = (e) => {
          if (!e.ctrlKey && !e.metaKey) return
          e.preventDefault()
          const cur = zoomRef.current
          const next = clamp(cur + (e.deltaY < 0 ? 0.1 : -0.1), 0.35, 1.6)
          if (Math.abs(next - cur) < 0.0005) return
          const box = boxRef.current
          if (box) {
            const rect = el.getBoundingClientRect()
            const clientX = e.clientX - rect.left
            const clientY = e.clientY - rect.top
            anchorRef.current = {
              worldX: (el.scrollLeft + clientX - box.offsetLeft) / cur,
              worldY: (el.scrollTop + clientY - box.offsetTop) / cur,
              clientX, clientY,
            }
          }
          setZoomState(next)
        }
        el.addEventListener('wheel', onWheel, { passive: false })
        return () => el.removeEventListener('wheel', onWheel)
      }, [sessionId, !!map, file])

      useLayoutEffect(() => {
        const anchor = anchorRef.current
        if (!anchor) return
        anchorRef.current = null
        const el = wrapRef.current
        const box = boxRef.current
        if (!el || !box) return
        el.scrollLeft = Math.max(0, box.offsetLeft + anchor.worldX * zoom - anchor.clientX)
        el.scrollTop = Math.max(0, box.offsetTop + anchor.worldY * zoom - anchor.clientY)
      }, [zoom])

      useEffect(() => {
        if (!searchOpen) return undefined
        const timer = setTimeout(() => {
          if (searchInputRef.current) {
            searchInputRef.current.focus()
            if (typeof searchInputRef.current.select === 'function') searchInputRef.current.select()
          }
        }, 0)
        return () => clearTimeout(timer)
      }, [searchOpen])

      useEffect(() => {
        if (!revealTick) return
        const el = wrapRef.current
        const box = boxRef.current
        const n = layout && layout.nodes.find((x) => x.id === selectedId)
        if (!el || !box || !n) return
        const targetX = box.offsetLeft + (n.pos.x + n.pos.w / 2) * zoomRef.current
        const targetY = box.offsetTop + (n.pos.y + n.pos.h / 2) * zoomRef.current
        el.scrollTo({
          left: Math.max(0, targetX - el.clientWidth / 2),
          top: Math.max(0, targetY - el.clientHeight / 2),
          behavior: 'smooth',
        })
      }, [revealTick, selectedId])

      if (!loc) {
        return h('div', { className: 'cm-root cm-file-root', ref: rootRef },
          h('div', { className: 'cm-empty' },
            h('div', { className: 'cm-empty-title' }, data.error ? data.error : t('loading'))))
      }
      if (!map) {
        return h('div', { className: 'cm-root cm-file-root', ref: rootRef },
          h('div', { className: 'cm-empty' },
            data.error
              ? [
                h('div', { key: 'e', className: 'cm-empty-title', title: data.error }, t('file.refreshFailed')),
                h('button', { key: 'r', type: 'button', className: 'cm-btn cm-btn-sm', onClick: () => setReloadKey((n) => n + 1) }, t('error.retry')),
              ]
              : h('div', { className: 'cm-empty-title' }, t('loading'))))
      }

      const type = typeOf(map)
      const anchorZoomAt = (clientX, clientY) => {
        const el = wrapRef.current
        const box = boxRef.current
        if (!el || !box) return
        const cur = zoomRef.current
        anchorRef.current = {
          worldX: (el.scrollLeft + clientX - box.offsetLeft) / cur,
          worldY: (el.scrollTop + clientY - box.offsetTop) / cur,
          clientX, clientY,
        }
      }
      const zoomBy = (delta) => {
        const cur = zoomRef.current
        const next = clamp(cur + delta, 0.35, 1.6)
        if (Math.abs(next - cur) < 0.0005) return
        const el = wrapRef.current
        if (el) anchorZoomAt(el.clientWidth / 2, el.clientHeight / 2)
        setZoomState(next)
      }
      const fitView = () => {
        if (Math.abs(fitZoom - zoomRef.current) >= 0.0005) {
          const el = wrapRef.current
          if (el) anchorZoomAt(el.clientWidth / 2, el.clientHeight / 2)
        }
        setZoomState(null)
      }
      const closeSearch = () => {
        setSearchOpen(false)
        setTimeout(() => {
          if (wrapRef.current && typeof wrapRef.current.focus === 'function') {
            try { wrapRef.current.focus({ preventScroll: true }) } catch { /* ignore */ }
          }
        }, 0)
      }
      const chooseAndReveal = (id) => {
        if (!id) return
        setSearchOpen(false)
        setGuideOpen(false)
        setSelectedId(id)
        setRevealTick((x) => x + 1)
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            const root = rootRef.current
            if (!root) return
            const el = root.querySelector('[data-cm-node="' + id + '"]')
            if (el && typeof el.focus === 'function') {
              try { el.focus({ preventScroll: true }) } catch { /* ignore */ }
            }
          })
        }
      }
      const onNodeSelect = (id) => {
        setGuideOpen(false)
        setSelectedId((prev) => (prev === id ? null : id))
      }
      const closeAside = () => { setSelectedId(null); setGuideOpen(false) }
      const toggleGuide = () => {
        if (selectedId) { setSelectedId(null); setGuideOpen(true) }
        else setGuideOpen((v) => !v)
      }
      const openSource = (node) => openSourceInViewer(right, tab, sessionId, cwd, node)
      const requestRedraw = () => {
        if (redrawPending) return
        setRedrawBusy(true)
        const q = new URLSearchParams({ sessionId, cwd, file })
        api('/redraw?' + q.toString(), { method: 'POST' }).then((d) => {
          setData((prev) => ({ ...prev, redraw: d.redraw || { status: 'pending' } }))
        }).catch((e) => {
          const maybe = e && e.body && e.body.redraw
          setData((prev) => ({
            ...prev,
            redraw: maybe && maybe.status === 'failed' ? maybe : { status: 'failed', message: String((e && e.message) || e) },
          }))
        }).finally(() => setRedrawBusy(false))
      }
      const requestAuto = () => {
        if (autoBusy || redrawPending) return
        const next = !data.autoRedraw
        setAutoBusy(true)
        const q = new URLSearchParams({ sessionId, cwd, file, enabled: next ? '1' : '0' })
        api('/auto?' + q.toString(), { method: 'POST' }).then((d) => {
          setData((prev) => ({ ...prev, autoRedraw: d.autoRedraw === true, redraw: d.redraw || prev.redraw }))
        }).catch((e) => {
          setData((prev) => ({ ...prev, error: String((e && e.message) || e) }))
        }).finally(() => setAutoBusy(false))
      }
      const onRootKeyDown = (e) => {
        const target = e.target
        const typing = !!(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable))
        const inOverlay = !!(target && target.closest && target.closest('[role="menu"], [role="dialog"]'))
        if (e.key === 'Escape') {
          if (searchOpen) {
            if (typing) closeSearch()
            else setSearchOpen(false)
            return
          }
          if (typing) return
          if (compact && guideOpen && !selectedId) { setGuideOpen(false); return }
          if (selectedId) { setSelectedId(null); return }
          return
        }
        if (typing || inOverlay) return
        if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          setSearchOpen(true)
          return
        }
        if (layout && layout.nodes.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          if (e.ctrlKey || e.metaKey || e.altKey) return
          const ordered = layout.nodes.slice().sort((a, b) => a.pos.y - b.pos.y || a.pos.x - b.pos.x)
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
          const idx = ordered.findIndex((n) => n.id === selectedId)
          const next = idx < 0 ? (dir > 0 ? 0 : ordered.length - 1) : clamp(idx + dir, 0, ordered.length - 1)
          if (ordered[next]) { e.preventDefault(); chooseAndReveal(ordered[next].id) }
          return
        }
        if (e.key === 'Enter') {
          const node = selectedId ? map.nodes.find((n) => n.id === selectedId) : null
          const nodeTarget = target && target.closest ? target.closest('.cm-node') : null
          const onSelectedNode = !!(nodeTarget && nodeTarget === target && nodeTarget.getAttribute('data-cm-node') === (node && node.id))
          if (node && node.source && (target === wrapRef.current || onSelectedNode)) {
            e.preventDefault()
            openSource(node)
          }
        }
      }
      const onWrapPointerDown = (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        if (e.target && e.target.closest && e.target.closest('.cm-node')) return
        const el = wrapRef.current
        if (!el) return
        try { el.focus({ preventScroll: true }) } catch { /* ignore */ }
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

      const redrawLabel = redrawFailed ? t('file.retry') : t('file.redraw')
      const aiButton = h('button', {
        type: 'button', className: 'cm-btn cm-btn-sm cm-ai-btn' + (redrawFailed ? ' cm-ai-failed' : ''),
        disabled: redrawPending, onClick: requestRedraw,
        title: redrawPending ? t('file.redrawing') : (redrawFailed ? (data.redraw.message || t('file.redrawTitle')) : t('file.redrawTitle')),
        'aria-label': redrawFailed ? t('file.retry') : t('file.redraw'), 'aria-busy': redrawPending ? 'true' : 'false',
      },
      redrawPending ? h('span', { className: 'cm-spinner', 'aria-hidden': true }) : null,
      h('span', null, redrawLabel))
      const autoSwitch = h('button', {
        type: 'button', role: 'switch', 'aria-checked': data.autoRedraw ? 'true' : 'false',
        className: 'cm-switch' + (data.autoRedraw ? ' cm-on' : ''),
        disabled: autoBusy || redrawPending, onClick: requestAuto, title: t('file.autoTitle'),
      },
      h('span', { className: 'cm-switch-track', 'aria-hidden': true }, h('span', { className: 'cm-switch-thumb' })),
      h('span', { className: 'cm-switch-label' }, t('file.auto')))

      const guideShown = !!guideOpen && !selected
      const controlButtons = [
        h('button', {
          key: 'search', type: 'button', className: 'cm-icon-btn' + (searchOpen ? ' cm-active' : ''),
          onClick: () => setSearchOpen((v) => !v), title: t('toolbar.search'), 'aria-label': t('toolbar.search'), 'aria-expanded': searchOpen ? 'true' : 'false',
        }, h(SearchIcon)),
        h('span', { key: 'sep1', className: 'cm-tool-sep', 'aria-hidden': true }),
        h('button', {
          key: 'guide', type: 'button', className: 'cm-icon-btn' + (guideShown ? ' cm-active' : ''),
          onClick: toggleGuide, title: t('toolbar.guide'), 'aria-label': t('toolbar.guide'),
        }, h(InfoIcon)),
        h('span', { key: 'sep2', className: 'cm-tool-sep', 'aria-hidden': true }),
        h('button', { key: 'out', type: 'button', className: 'cm-icon-btn', onClick: () => zoomBy(-0.1), title: t('toolbar.zoomOut'), 'aria-label': t('toolbar.zoomOut') }, h(MinusIcon)),
        compact ? null : h('span', { key: 'zlabel', className: 'cm-zoom-label', 'aria-hidden': true }, Math.round(zoom * 100) + '%'),
        h('button', { key: 'in', type: 'button', className: 'cm-icon-btn', onClick: () => zoomBy(0.1), title: t('toolbar.zoomIn'), 'aria-label': t('toolbar.zoomIn') }, h(PlusIcon)),
        h('button', { key: 'fit', type: 'button', className: 'cm-icon-btn' + (zoomState == null ? ' cm-active' : ''), onClick: fitView, title: t('toolbar.fit'), 'aria-label': t('toolbar.fit') }, h(FitIcon)),
        hasCustom ? h('button', { key: 'tidy', type: 'button', className: 'cm-icon-btn', onClick: () => setPositions({}), title: t('toolbar.tidy'), 'aria-label': t('toolbar.tidy') }, h(TidyIcon)) : null,
      ]
      const header = h('div', { className: 'cm-file-head' },
        h('div', { className: 'cm-doc-title-row' },
          h(TypeBadge, { type, t }),
          h('h2', { className: 'cm-doc-title' }, map.title),
          h('div', { className: 'cm-file-actions' }, aiButton, autoSwitch)),
        map.summary ? h('p', { className: 'cm-doc-summary' }, map.summary) : null,
        h('div', { className: 'cm-doc-meta' },
          h('span', { className: 'cm-meta-item' }, t('meta.nodes', { n: counts.total })),
          h('span', { className: 'cm-meta-sep' }, '·'),
          h('span', { className: 'cm-meta-item' }, t('meta.links', { n: map.edges.length })),
          counts.verified + counts.file > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-verified' }), t('meta.linked', { n: counts.verified + counts.file })) : null,
          counts.unlinked > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-unlinked' }), t('meta.unlinked', { n: counts.unlinked })) : null,
          counts.inferred > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-inferred' }), t('meta.inferred', { n: counts.inferred })) : null,
          staleCount > 0 ? h('span', { className: 'cm-meta-item' }, h('span', { className: 'cm-dot cm-dot-stale' }), t('meta.stale', { n: staleCount })) : null,
          h('div', { className: 'cm-doc-toolbar' }, ...controlButtons)))

      const aside = selected
        ? h(Inspector, {
          node: selected, map, sessionId, t, compact, codeContext: { cwd, file },
          onClose: closeAside, onOpenCode: openSource, onSelect: chooseAndReveal,
        })
        : (guideOpen ? h(OverviewPanel, {
          map, t, compact, hasStale: staleCount > 0, showSavedNote: false,
          onClose: compact ? () => setGuideOpen(false) : () => setGuideOpen(false),
        }) : null)

      const searchPop = searchOpen ? h('div', {
        key: 'search', className: 'cm-search-pop', role: 'dialog', 'aria-label': t('toolbar.search'), style: { top: 8 },
      },
      h('div', { className: 'cm-search-head' },
        h(SearchIcon, { size: 14 }),
        h('input', {
          ref: searchInputRef, type: 'text', className: 'cm-search-input', value: searchQuery,
          placeholder: t('toolbar.searchPlaceholder'), 'aria-label': t('toolbar.searchPlaceholder'),
          onChange: (e) => setSearchQuery(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && searchMatches.length) {
              e.preventDefault()
              chooseAndReveal(searchMatches[0].node.id)
            }
          },
        }),
        h('button', { type: 'button', className: 'cm-icon-btn', onClick: closeSearch, title: t('toolbar.closeSearch'), 'aria-label': t('toolbar.closeSearch') }, h(CloseIcon))),
      h('div', { className: 'cm-search-body' },
        !String(searchQuery || '').trim()
          ? h('div', { className: 'cm-search-hint' }, t('search.hint'))
          : searchMatches.length === 0
            ? h('div', { className: 'cm-search-empty' }, t('search.empty'))
            : searchMatches.map((m) => {
              const n = m.node
              return h('button', {
                key: n.id, type: 'button', className: 'cm-search-item', onClick: () => chooseAndReveal(n.id), title: n.detail || n.label,
              },
              h('span', { className: 'cm-search-item-main' },
                h('span', { className: 'cm-search-item-label' }, n.label),
                h('span', { className: 'cm-search-item-meta' },
                  h('span', { className: 'cm-search-item-kind' }, t('kind.' + (n.kind || 'step'))),
                  h('span', { className: 'cm-search-item-sub' }, nodeSubText(n) || n.detail || ''))),
              h('span', { className: 'cm-search-item-reason' }, t(m.reasonKey)))
            }))) : null

      return h('div', { className: 'cm-root cm-file-root', ref: rootRef, style: paletteStyle(map), onKeyDown: onRootKeyDown },
        header,
        data.error ? h('div', { className: 'cm-file-error', role: 'status' },
          h(WarnIcon, { size: 12 }),
          h('span', { title: data.error }, t('file.refreshFailed')),
          h('button', { type: 'button', className: 'cm-btn cm-btn-sm', onClick: () => setReloadKey((n) => n + 1) }, t('error.retry'))) : null,
        redrawFailed ? h('div', { className: 'cm-stale-banner cm-redraw-banner', role: 'status' },
          h(WarnIcon, { size: 13 }),
          h('span', { className: 'cm-stale-text', title: data.redraw.message || '' }, t('file.redrawFailed', { msg: data.redraw.message || t('file.redrawTitle') })),
          h('button', { type: 'button', className: 'cm-btn cm-btn-sm', onClick: requestRedraw }, t('file.retry'))) : null,
        staleCount > 0 ? h('div', { className: 'cm-stale-banner', role: 'status' },
          h(WarnIcon, { size: 13 }),
          h('span', { className: 'cm-stale-text' }, t('stale.banner', { n: staleCount })),
          h('button', { type: 'button', className: 'cm-btn cm-btn-sm', disabled: redrawPending, onClick: requestRedraw }, t('file.staleRedraw'))) : null,
        h('div', { className: 'cm-body' },
          h('div', {
            className: 'cm-canvas-wrap' + (grabbing ? ' cm-grabbing' : ''),
            ref: wrapRef, tabIndex: 0, role: 'region', 'aria-label': map.title, title: t('canvas.panHint'),
            onPointerDown: onWrapPointerDown, onPointerMove: onWrapPointerMove,
            onPointerUp: onWrapPointerEnd, onPointerCancel: onWrapPointerEnd,
          },
          layout && layout.nodes.length ? h('div', {
            className: 'cm-canvas-box', ref: boxRef,
            style: { width: Math.round(layout.width * zoom), height: Math.round(layout.height * zoom), margin: '0 auto' },
          },
          layout.kind === 'sequence'
            ? h(SequenceCanvas, {
              layout, map, zoom, selectedId, focus, t,
              onSelect: onNodeSelect,
              onMove: (id, x, y) => setPositions((prev) => ({ ...prev, [id]: { x, y } })),
              onHover: setHoverId,
            })
            : h(GraphCanvas, {
              layout, map, zoom, selectedId, focus, t,
              onSelect: onNodeSelect,
              onMove: (id, x, y) => setPositions((prev) => ({ ...prev, [id]: { x, y } })),
              onHover: setHoverId,
            })) : h('div', { className: 'cm-empty' }, h('div', { className: 'cm-empty-title' }, t('empty.title')))),
          compact && aside ? h('button', { key: 'sheet-bg', type: 'button', className: 'cm-sheet-backdrop', 'aria-label': t('inspector.close'), onClick: closeAside }) : null,
          aside ? h('div', { key: 'aside', style: { display: 'contents' } }, aside) : null,
          searchOpen ? h('button', { key: 'search-bg', type: 'button', className: 'cm-pop-backdrop', 'aria-label': t('toolbar.closeSearch'), onClick: closeSearch }) : null,
          searchPop))
    }

    // ───────────────────────── registration ─────────────────────────
    function apply(ctx) {
      const styleDispose = injectStyles()
      const slots = ctx.slots || (typeof ctx.get === 'function' ? ctx.get('slots') : null)
      if (!slots || typeof slots.inject !== 'function') { styleDispose(); return }
      const right = ctx.sidebarRight || (typeof ctx.get === 'function' ? ctx.get('sidebarRight') : null)
      const tabs = ctx.sidebarRightTabs || (typeof ctx.get === 'function' ? ctx.get('sidebarRightTabs') : null)
      const previews = ctx.documentPreviews || (typeof ctx.get === 'function' ? ctx.get('documentPreviews') : null)

      // File-backed diagrams: `.dshmap.json` files open in DSH's own document
      // preview tabs through this extension viewer. Files remain the source of
      // truth and DSH reloads their content when they change.
      if (previews && typeof previews.register === 'function') {
        const FileMapViewSlot = (slotProps) => h(FileMapView, { ...slotProps, _right: right })
        ctx.effect(() => previews.register({
          id: MAP_FILE_ID, extensions: ['dshmap.json'], priority: 'extension',
          title: () => currentT()('file.viewerTitle'), loading: 'text-pages', wrap: false,
        }), 'code-map: diagram file viewer')
        ctx.effect(() => slots.inject('sidebar.right.tab.document', () => slots.register({
          name: 'sidebar.right.tab.document', key: MAP_FILE_ID,
        }, FileMapViewSlot)), 'code-map: diagram file body')
      }

      if (tabs && typeof tabs.register === 'function') {
        ctx.effect(() => {
          try {
            return tabs.register({
              id: MAP_ID, kind: MAP_KIND, multiple: false, keepMounted: true,
              title: () => currentT()('tab.title'),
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

      // always-mounted per-session watcher: polls state and auto-opens new diagrams; shows a chip when one exists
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
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs', 'documentPreviews'],
      apply,
      __cm: {
        makeT, basename, dirnameOf, formatTime, formatLines, typeOf, nodeShape, nodeSize, sequenceNodeSize,
        layoutFlow, layoutGraph, layoutSequence, layoutFor, fitZoomFor, roundedPath, tokenizeLine, codeWindow, codeSnippetWindow,
        searchNodes, edgeText, messageText, visibleMembers, edgeLineStyle, edgeMarkers,
        openMapTab, openCodeTab, openDiagramsFolder, openDiagramFileTab, openSourceInViewer,
        sessionFileAddress, absolutePathOf, diagramLocation,
        getState, refresh, selectNode, chooseNode, clearSelection, selectMap, setZoom, toggleHistory, moveNode, resetLayout,
        MAP_KIND, MAP_ID, FILE_KIND, FILE_ID, MAP_FILE_ID, FILES_KIND, DOCS_DIR, DIAGRAM_EXT, API_BASE, DIAGRAM_TYPES,
        components: { NodeCard, GraphCanvas, SequenceCanvas, Inspector, OverviewPanel, CodePeek, MapPanel, FileMapView, CodePanel, EmptyState, HistoryMenu, MapWatcher, HeaderButton },
      },
    }
    return exports
  },
})
