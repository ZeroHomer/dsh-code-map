# dsh-code-map 改造方案：从「代码地图」到「软件设计图」

> 目标：让插件能画软件工程设计中的常见图，用一种统一的数据模型同时表达“代码里已经存在的东西”和“准备设计的东西”，不做 code / design 模式切换；界面清晰、交互可靠，能让 vibe coding 的人顺着图读懂代码与设计。

> 注：第 1–7 节记录的是从旧版「代码地图」升级到九类图的历史方案；当前的文件式图页、多页签与 AI 重画以第 8 节为准。

## 1. 现状与问题

当前插件虽然已经能画可点击的流程图，并把节点对回源码，但天花板很明显：

1. **模型只有流程图**：`nodes + edges`，节点尺寸和关系语义固定；无法表达类的字段/方法、时序图的消息顺序、状态机的 trigger/guard/action、ER 的列与主外键、部署单元、用例边界等。
2. **模式分叉**：`mode:"code"` 与 `mode:"design"` 让同一件事走两套规则、两种状态（待实现 / 推断 / 已核验），提示词、校验、界面和导出都要分别处理，用户也要理解“现在是在哪个模式”。
3. **流程图约束过严且无法泛化**：`入度 ≤ 2、出度 ≤ 2、边数 ≤ 节点数 + 2` 对流程图合理，但会让类图、状态图、时序图几乎不可表达。
4. **信息密度不足**：节点只有标题、一句 detail、一个符号和最多 6 条 spec；看不到成员、签名、协议、数据字段、消息条件，也不方便直接读代码片段。
5. **界面缺少“文档感”**：标题、元数据、画布、说明面板挤在一起；无选中状态时右侧空洞；没有搜索定位、图例或结构化读图指引。

## 2. 改造原则

- **只有一种设计图文档**：没有 `mode`；图种由 `type` 表达，是否关联源码由每个元素自己的 `source` 表达。
- **图必须可读，而不是可画就行**：每种图使用符合工程直觉的布局和符号；关系有语义，节点有细节，但规模有上限、有版面质量约束。
- **图的终点的代码，不是另一张图**：每个能对回源码的元素都可以一键跳到真实文件与行号；选中元素时在详情栏直接看一段带高亮的代码片段。
- **面向 vibe coding**：图要回答“这是什么、谁调用谁、数据长什么样、改哪里、边界条件是什么”，而不是只给一个抽象流程。
- **不增加构建链**：沿用单文件浏览器模块 + 纯函数宿主核心，测试使用 `node:test`，不引入 UI 框架、CDN、打包步骤或第三方依赖。

## 3. 统一数据模型

```jsonc
{
  "type": "flow | class | sequence | state | er | component | deployment | usecase | dataflow",
  "title": "订单超时取消",
  "summary": "一句话说明这张图讲什么",
  "nodes": [{
    "id": "orderService",
    "label": "OrderService",
    "kind": "class",                 // 图种允许的语义类型，省略时取该图种默认值
    "stereotype": "service",          // 可选：<<interface>>、Aggregate Root、HTTP API…
    "detail": "一句话职责/行为",
    "source": { "path": "src/order/order.service.ts", "symbol": "OrderService", "startLine": 12, "endLine": 88 },
    "inferred": false,                // 无源码时可选标记“推断”
    "symbol": "OrderService",         // 计划符号或补充符号
    "file": "src/order/order.service.ts",
    "signature": "cancel(id): Promise<Order>",
    "members": [                      // 类：字段/方法；ER：列
      { "kind": "field", "name": "repo", "type": "OrderRepository", "visibility": "-" },
      { "kind": "method", "name": "cancel", "signature": "cancel(id: string): Promise<Order>" },
      { "kind": "column", "name": "id", "type": "bigint", "pk": true }
    ],
    "entry": "进入时记录 audit",       // 状态图
    "exit": "离开时释放锁",
    "technology": "Node.js 20 / Fastify", // 组件、部署、数据流
    "responsibility": "订单生命周期与状态迁移",
    "spec": ["必须幂等", "超时判定以 expiresAt 为准"]
  }],
  "edges": [{
    "id": "m1",                       // 时序图消息 id；其他图可省略
    "from": "orderService",
    "to": "orderRepository",
    "label": "保存取消结果",
    "kind": "normal | error | async | sync | reply",
    "relation": "association | inheritance | implementation | composition | aggregation | dependency | include | extend | generalization | data | deploy",
    "fromCardinality": "1",           // ER/类图：源端基数
    "toCardinality": "0..*",          // ER/类图：目标端基数
    "order": 3,                       // 时序图：消息顺序（缺省按数组顺序）
    "params": "id, reason",           // 时序图：消息参数
    "condition": "if (order.expired)", // 时序图/流程图：条件
    "guard": "stock > 0",             // 状态图：守卫
    "action": "reserveStock()",       // 状态图：迁移动作
    "detail": "补充说明"
  }],
  "groups": [{ "id": "domain", "label": "订单域", "kind": "layer", "parent": null }],
  "fragments": [{ "kind": "alt", "label": "库存充足？", "fromMessage": "m3", "toMessage": "m6" }]
}
```

### 3.1 状态与“模式”的取消

- 去掉 `mode`；不再有 `design` 专用规则、状态、徽标或导出分支。
- 节点有 `source` 且能定位行 → `verified`；只有文件 → `file`；没有 `source` → `unlinked`。`inferred: true` 只作为 `unlinked` 上的诚实标记保留，表示这是推断而不是明确设计/事实。
- 旧数据自动迁移：旧的 `kind:"flow"` 作为 `type`；旧的 `status:"design"` 作为 `unlinked`；忽略旧 `mode`。
- 从旧版本工具调用里带来的 `mode` 参数直接忽略，不报错，避免已安装环境里的旧提示词造成失败。

### 3.2 九种图种

| `type` | 适合回答的问题 | 专用表达 |
|---|---|---|
| `flow` | 执行顺序、分支、异常处理 | `decision` 菱形；`error` / `async` 边；入口/结束 |
| `class` | 核心对象、职责、接口、字段方法 | `class/interface/enum/abstract/service`；`members`；继承/实现/组合/聚合/依赖 |
| `sequence` | 谁先调用谁、请求与响应、异步/条件 | 参与者生命线、按 `order` 排列的消息、`reply` 虚线、`fragments`（alt/loop/opt/par/break） |
| `state` | 对象生命周期、迁移条件 | `initial/final/choice/state`；`guard/action`；进入/退出动作 |
| `er` | 表/实体、字段、主外键、关系基数 | `entity`；列为 `members[kind=column]`，支持 `pk/fk/nullable/unique`；`fromCardinality/toCardinality` |
| `component` | 模块/服务/分层、接口依赖、技术栈 | 组件/模块/包/服务/数据库/队列/接口/外部系统；`groups` 表达边界/层 |
| `deployment` | 机器、环境、部署单元、数据库 | 节点/服务器/容器/制品/数据库/外部系统；环境用 `groups` |
| `usecase` | 角色、功能边界、包含/扩展 | 角色、用例、系统边界（`groups`）；`include/extend` 虚线 |
| `dataflow` | 数据从哪来到哪去、经过什么处理 | 外部实体、处理过程、数据存储、带数据名称的流 |

图种由模型根据问题选择；用户不需要指定，也不需要理解“模式”。

### 3.3 细节字段

- 节点：`label`、`stereotype`、`detail`、`symbol`、`file`、`signature`、`members`、`entry/exit`、`technology`、`responsibility`、`spec`。
- 关系：`label`、`kind`、`relation`、基数、时序消息的 `order/params/condition`、状态迁移的 `guard/action`、`detail`。
- 图级：`groups` 用于边界/层/环境，`fragments` 用于时序图控制块。

## 4. 校验与导出

- 保留源码核对：相对路径、路径不能越出工作目录、文件必须存在、行号不能越界、只给 `symbol` 时能定位、`inferred` 与 `source` 互斥。
- 按图种调整规模守卫：
  - `flow` 维持低干扰：总边数 ≤ 节点数 + 2，出入度 ≤ 2；
  - 一般结构图：总边数 ≤ 节点数 × 2 + 2，单点出入度 ≤ 6；
  - `sequence`：不做出入度限制，按消息条数控制（建议 ≤ 12，硬上限 40）。
- 所有图都写出 `docs/code-map/<slug>.md` 与 `.dshmap.json`（当时方案写作 `.json`，后来改为 `.dshmap.json` 以注册为原生文档预览）。Markdown 用对应图种的 Mermaid 语法表达结构，并在后面附上每个元素的源码位置、成员/签名/规则、每段关系的说明，便于提交、评审和 AI 后续读取。
- 旧会话文件读取时迁移到新结构；新文件仍存于 `DSH_HOME/code-map/sessions/<sessionId>.json`。
- 接口仍是 `show_code_map`，返回未关联节点数、已关联数、图种、文档路径等摘要。

## 5. 界面与交互

### 5.1 信息架构

- **顶栏**：品牌图标 +「设计图 · 标题」+ 搜索、缩放、适应窗口、整理布局、历史。
- **文档头**：图种徽标 + 标题 + 摘要 + 关键统计 + 状态图例（已关联/未关联/推断/已变动）。
- **画布**：按图种绘制；空白处平移，拖动节点重排，选中高亮关联关系，其余淡出。
- **右侧详情栏**（宽屏常驻，窄屏变底部抽屉）：
  - 未选中时显示「怎么读这张图」：图种说明、状态图例、该图种的关系/符号图例、操作提示；
  - 选中元素时显示：类型/职责、细节字段、成员表、源码位置、代码片段预览（选中即自动读取目标附近约 12 行，带行号和语法着色）、上游/下游列表；
  - 「查看完整源码」打开只读源码页并定位高亮。
- **搜索**：按钮/`/` 打开搜索框，按标题、符号、成员名、文件、说明匹配；点结果选中并滚动到节点。
- **键盘**：`Esc` 取消选中/关闭浮层；`/` 搜索；方向键在节点间移动选择；已验证元素上 `Enter` 打开源码。

### 5.2 图种渲染

- 流程图：菱形判断、圆角步骤、专用入口/结束；错误/异步边。
- 类图 / ER：类/实体卡片内显示 stereotype、字段/方法/列、可见性、主外键；类图边使用 UML 标记（空心三角、菱形、虚线箭头）；ER 在两端显示基数。
- 时序图：顶部参与者、虚线生命线、按顺序的箭头和消息标签（带参数、条件、编号）、回复消息虚线、自调用环、激活条、alt/loop/opt/par 片段框。
- 状态图：实心初态、终态双圈、圆角状态、choice 菱形；迁移标签合并 `trigger [guard] / action`；状态卡内显示 entry/exit。
- 组件/部署/用例/数据流：根据语义节点渲染图标/形状/颜色；`groups` 画成边界/层/环境背景；依赖/包含/扩展/部署/数据关系使用对应线型与标签。

### 5.3 布局

- 通用图布局改为“动态尺寸节点 + 分层 + 层内重心排序 + 自适应换行 + 左右通道回边/长边 + 圆角正交路径”；支持 `groups` 背景框和不同类型节点。
- 时序图使用独立布局：参与者横排、生命线、消息等距纵向排布、自调用额外占高、片段框包住消息区间。
- 手动拖动位置按图保存；时序图只允许横向拖动参与者，消息自动跟随。
- 适应窗口只按宽度缩放，保持文字可读；Ctrl/⌘ + 滚轮缩放，普通滚轮滚动。

### 5.4 视觉

- 只使用 DSH 主题 token（`--dsw-alias-*`）和 `color-mix`，明暗主题一致；节点/连线/状态色都来自 token。
- 统一圆角、细边框、克制的阴影；画布使用点阵背景；详情栏使用清晰的分区标题和等宽代码样式。
- 所有交互控件有 `aria-label`/`title`、键盘 focus-visible 样式；遵循 `prefers-reduced-motion`。

## 6. 实施顺序

1. **核心模型**（`lib/core.js`）：图种常量、校验、节点/边/组/片段规范化、源码解析、旧数据迁移、`publicMap`、按图种导出 Markdown、过期检测。
2. **宿主**（`lib/index.js`）：新工具 schema 与描述、系统提示词、所有图都落文档、会话加载迁移、摘要返回值。
3. **前端**（`lib/client.js`）：图种渲染、通用/时序布局、组、详情栏、代码片段、搜索与键盘、图例、响应式、样式。
4. **文档与元数据**：`README.md`、`docs/DETAIL.md`、locale、icon、package 描述与版本。
5. **测试与样例**：扩充 core/client/host 单测到九种图、布局、迁移、导出、交互纯函数；在 `examples/` 放入九类图的 JSON 以便人工验证。
6. **真机验证**：在当前 DSH profile 重载插件；注入样例图；在桌面端/浏览器检查明暗主题、宽窄宽度、搜索/拖动/缩放/选中/代码片段/源码页；请一个 UX 审查 subagent 按真实使用场景检查并修复发现的问题。

## 7. 验收标准

- 工具 schema 与界面中不存在 `mode`、代码模式/设计模式、待实现设计模式等概念。
- 九种 `type` 都能通过 `show_code_map` 校验、落盘、在右侧正确绘制，且至少各有一个自动化样例。
- 面向旧会话数据可直接打开；无源码节点不再报错；有源码节点仍严格核对并支持源码页定位。
- 宽屏有常驻详情/读图栏，窄屏不遮挡；代码片段在选中已验证节点后加载并高亮目标行。
- `node --test test/*.test.mjs` 全部通过；真实 DSH 页面无插槽崩溃、明暗主题可读、核心交互手动验证通过。

## 8. 后续改造：图文件、多页签与 AI 重画（已落地）

这一版把「右侧单个设计图面板」升级为「工作区里的图文件」：

- 每张图保存为 `docs/code-map/<slug>.dshmap.json`（另附同名 `.md`）；旧的单图会话页保留兼容，但新流程不再使用。
- 客户端通过 `documentPreviews` 把 `.dshmap.json` 注册为原生文件预览，Files 里点击即可打开；多个图文件是多个独立文档页签。
- 图页读取文件端点并每 1.5 秒刷新状态：图文件变化自动重画布；源码变化时按 `symbol` 重定位行号并标过期；代码片段与「查看完整源码」使用最新行号。
- 图页头部有「AI 重画」和「自动重画」开关（默认关闭）：手动重画一次触发一次；自动模式下源码签名变化触发一次；失败保留上一版、按钮变「重试」、不自动重试；切换开关造成的文件变化不会被误判为 AI 更新。
- 工具新增可选 `slug`，重画已有图时覆盖同一文件；`autoRedraw` 存在图文件内，工具重写时保留。
- 客户端把 `@deepseek-ai/dsh-client-ui-sidebar-documentpreview` 作为前置注入，并保留对旧「设计图 / 源码」页签类型的兼容注册。
