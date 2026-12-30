# dsh-code-map（设计图）

> 对话生成 · 存成工作区文件 · 像文件一样打开 · 实时更新。
> 一张图一个文件：类图、时序图、状态图、ER 图、组件/架构图、部署图、用例图、数据流图、流程图。

一个 DeepSeek Harness（DSH）插件：AI 读代码或讨论方案后，把图写进当前工作区的 `docs/code-map/` 文件夹。它们是普通的 `.dshmap.json` 文件，在 DSH 的 Files 里点开就是可交互设计图；可以同时打开很多张。文件一变，已打开的图页自动刷新。

## 核心变化

- **图就是文件，没有“当前唯一地图”**：每张图独立保存为 `docs/code-map/<slug>.dshmap.json`，并附一份同名 `.md`（Mermaid + 说明，方便在外部查看和评审）。
- **像打开文件一样打开图**：插件把 `.dshmap.json` 注册为 DSH 文档预览格式。在 Files 文件树里点击它就打开可视化图页；多个图页可同时存在、各自独立缩放/选中/搜索。
- **实时更新**：文件被 AI 或手工修改后，已打开的图页自动刷新；源码发生变化时，已关联的元素会按符号重新定位行号并标记过期，详情栏与代码片段同步变化。
- **AI 重画**：每个图页有「AI 重画」按钮和「自动重画」开关。默认关闭（手动模式 A）；打开后，源码变化会自动排队一次 AI 重画（自动模式 B）。
- **失败保护**：重画只有在 `show_code_map` 全部校验通过后才原子替换图文件；AI 失败或超时不会破坏旧图。失败后不自动重试，自动开关自动关闭，按钮变成「重试」。

## 使用

1. 在对话里提问，例如「订单超时取消的调用链是怎样的？」「订单状态怎么流转？」「把会话存储拆成表结构怎么设计？」「先设计一下这套组件依赖」。
2. AI 读代码并调用 `show_code_map`，图文件写入 `docs/code-map/`，右侧自动打开对应的 `.dshmap.json` 文件页；聊天里只留一两句结论。
3. 同一张图被重新提交（或 AI 重画）时，更新的是同一个文件，已打开的页自动刷新。
4. 想看全部图：点会话标题栏「设计图」或输入框上方「设计图」小徽标，直接进入工作区的 `docs/code-map/` 文件夹；也可以在 Files 里浏览、一次打开多张。

## 图文件与目录

```
<工作区>/
  docs/code-map/
    <slug>.dshmap.json   # 图的源文件：节点、关系、分组、片段、源码位置、自动重画开关
    <slug>.md            # 可读导出：对应图种的 Mermaid + 元素/关系细节
```

- 新图不传 `slug` 时由标题生成文件名；重画/更新已有图时传同一个 `slug` 覆盖同一文件。
- `.dshmap.json` 是完整、自包含的图数据（含 `cwd`、节点 `members/spec`、源码引用等）。文件可复制、提交、评审、手工修改；损坏或写坏时图页保留上一版并提示「更新失败 / 重试」。
- 每个图的 `autoRedraw` 开关保存在它自己的文件里，重新打开仍然保留；再次由 `show_code_map` 写入时会保留这个开关。
- 旧版本留下的 `<slug>.json` 在下次保存同名图时会自动清理，避免同目录出现重复文件。

## 实时更新与 AI 重画

| 行为 | 说明 |
|---|---|
| 图文件变化 | DSH 文档预览自动重读文件；图页自身也会轮询刷新。布局、选中态、缩放按节点 id 保留。 |
| 纯改名 / 空白 / 注释变化 | 自动联动，不叫 AI：类名、方法名、属性名、函数名等标识符重命名会直接更新图里的标签、成员名、签名和 `source.symbol` 并写回图文件；只改注释或缩进也会自动同步哈希。 |
| 源码结构变化（手动模式，默认） | 元素标「已过期」，能按 `symbol` 找到的节点实时更新行号；打开源码与代码片段用最新行号。点「AI 重画」让 AI 重新读代码并更新图。 |
| 源码结构变化（自动模式） | 打开「自动重画」后，只有元素自己的代码真的增删改了（结构变化）才自动排队一次 AI 重画；文件别处改动、纯改名、注释/空白变化都不会触发。成功后图文件刷新，继续监听下一次结构变化。 |
| AI 重画中 | 按钮进入忙碌状态，不能重复触发；图仍显示上一版。 |
| AI 失败/超时 | 旧图与旧文件保留（只把 `autoRedraw` 关掉）；检测到 AI 结束但文件未更新（或迟迟未开始）后标为失败，按钮变成「重试」；不会自动重试，直到你手动重试或重新打开自动开关。 |
| 切换自动重画期间 | 文件只改了 `autoRedraw` 开关，不会被误判为 AI 已更新图。 |

重画请求会以一条用户消息进入当前会话，AI 收到「重新读源码并调用 `show_code_map`，保持标题与 slug」的指令；对话里能看到进度和模型侧的失败信息。

## 九种图种

| `type` | 名称 | 回答什么问题 | 主要表达 |
|---|---|---|---|
| `flow` | 流程图 | 执行顺序、分支、失败与异步 | 判断菱形、入口/结束、`error` / `async` 边 |
| `class` | 类图 | 核心对象、职责、字段方法、继承实现 | 类/接口/枚举卡片、字段与方法、UML 关系标记 |
| `sequence` | 时序图 | 谁先调用谁、请求/返回/异步/条件 | 生命线、按 `order` 排列的消息、激活条、alt/loop/opt/par 片段 |
| `state` | 状态图 | 生命周期、事件、守卫与迁移动作 | 初态/终态/状态/选择；`trigger [guard] / action`；entry/exit |
| `er` | ER 图 | 表/实体、列、主外键与基数 | 实体卡片、列类型、PK/FK、`1`/`0..*` 等基数 |
| `component` | 组件/架构图 | 模块、服务、分层边界、依赖方向 | 组件/模块/包/数据库/队列/外部系统；`groups` 边界与层 |
| `deployment` | 部署图 | 环境、机器、容器、制品与数据库 | 服务器/容器/制品/数据库；环境分组；通信/部署关系 |
| `usecase` | 用例图 | 角色、系统边界、include/extend | 小人角色、椭圆用例、系统边界、包含/扩展 |
| `dataflow` | 数据流图 | 数据从哪来、经过什么处理、落到哪里 | 外部实体、处理过程、数据存储、带数据名称的流 |

统一模型：没有 `code`/`design` 模式；节点有 `source` 就关联真实源码，没有就是「未关联源码」设计项。细节放在 `members`（类字段/方法、ER 列）、`spec`、`signature`、`entry/exit`、`technology`、`responsibility`、关系的 `detail/params/guard/action/order`、`fragments` 与 `groups` 中。完整字段说明见 [docs/DETAIL.md](docs/DETAIL.md)。

## 图页界面

- **图页就是文件页**：DSH 文件头显示路径与文件名，正文是设计图。
- **图头**：图种徽标、标题、一行摘要、元素/关系统计、过期状态；右侧是「AI 重画」和「自动重画」。
- **画布工具栏**：搜索、读图指南、缩小/百分比/放大、适应窗口（不低于 75% 以保证文字可读）、整理布局（清除手动拖动的位置）。
- **画布**：拖动节点调整位置；空白处拖动平移；`Ctrl/⌘ + 滚轮` 缩放并保持指针下的内容不动；选中元素高亮其关系并淡出其余；时序图只允许左右拖动参与者。
- **详情栏**：未选中时默认不占用空间；点元素或读图指南按钮时在右侧滑出（窄屏为底部抽屉）：职责、成员/列、签名、要点、源码位置、目标附近约 14 行的代码片段、上下游关系。点「查看完整源码」在 DSH 文件预览中打开真实源码页并定位到目标行。
- **搜索与键盘**：`/` 搜索；方向键按阅读顺序切换节点并移动焦点；带源码的元素在聚焦/选中后按 `Enter` 打开源码；`Esc` 关闭浮层或取消选中。
- **主题**：全部颜色来自 DSH 主题 token，明暗主题一致；窄侧栏自动切换抽屉布局。

## 工具：`show_code_map`

高层参数：

- `type`：九选一
- `title`、`summary`
- `slug?`：图文件名（不含 `.dshmap.json`）。重画/修改已有图时传它，覆盖同一文件
- `nodes[]`：`id`、`label`、`kind?`、`stereotype?`、`detail?`、`source?`、`inferred?`、`symbol?`、`file?`、`signature?`、`members[]?`、`spec[]?`、`entry?`、`exit?`、`technology?`、`responsibility?`、`group?`
- `edges[]`：`id?`、`from`、`to`、`label?`、`kind?`、`relation?`、`detail?`、`fromCardinality?`、`toCardinality?`、`order?`、`params?`、`condition?`、`guard?`、`action?`
- `groups[]?`、`fragments[]?`（仅时序图）

`source` 为 `{ path, symbol?, startLine?, endLine? }`，`path` 相对会话工作目录且不越界。宿主会核对文件、行号、符号、分组引用、时序片段与规模；失败返回逐条修正建议。成功后图文件以原子写入方式保存，返回 `{ ok, mapId, type, title, summary, nodes, verified, fileOnly, unlinked, inferred, edges, repoDoc, repoJson, repoWarning }`（`repoJson` 为 `.dshmap.json` 路径）。

### 宿主 REST（仅回环）

- `GET /api/dsh-code-map/latest?sessionId=` → 最近一张图的 `diagramFile`
- `GET /api/dsh-code-map/diagram?sessionId=&cwd=&file=` → `{ map, autoRedraw, redraw }`（含漂移与实时重新定位的源码行号）
- `GET /api/dsh-code-map/file?sessionId=&cwd=&file=&path=` → 图文件引用到的源码原文（兼容旧 `mapId` 方式）
- `POST /api/dsh-code-map/redraw?sessionId=&cwd=&file=` → 排队一次 AI 重画
- `POST /api/dsh-code-map/auto?sessionId=&cwd=&file=&enabled=1|0` → 切换自动重画并写回图文件
- `GET /api/dsh-code-map/state?sessionId=[&mapId=]` → 会话地图记录/历史（旧版页面兼容）

## 安装

让 DSH 通过插件管理器安装本地目录（推荐）：

```
plugin_manager action=install_bundle target=<本目录绝对路径>
```

或手动：在 profile 的 `package.json` 里把 `dsh-code-map` 链接到本目录，并在 `cordis.patch.yml` 加上：

```yaml
- insert:
    - id: code-map
      name: dsh-code-map
```

安装或修改文件后不需要重启：宿主插件行在 profile 重组时重载，客户端通过 HMR 到达已打开页面；若页面尚未更新，刷新页面或在插件列表里关/开一次 `code-map` 行。

## 开发与测试

```powershell
node --check lib/core.js; node --check lib/index.js; node --check lib/client.js
node --test test/*.test.mjs
node scripts/export-examples.mjs
```

测试覆盖：九类图校验与源码解析、旧数据迁移、每类图的 Markdown/Mermaid 导出、通用/分组/时序/自关联布局、组件渲染冒烟、代码片段窗口、搜索、UML 标记、文件端点与原子写入、自动重画与单次失败保护、地址/导航辅助、宿主工具/持久化/REST 路由。

`lib/core.js` 不依赖 DSH；客户端纯逻辑通过 `lib/client.js` 导出的 `__cm` 暴露给测试。

## 目录

```
lib/core.js              纯逻辑：九类图模型、校验、源码核对、公开视图、符号定位、Markdown 导出
lib/index.js             宿主：show_code_map、系统提示词、图文件仓库、实时重画监听、回环 REST
lib/client.js            浏览器端：.dshmap.json 文件预览注册、文件式图页、布局与九类图渲染、详情/搜索/导航、旧页兼容
test/                    node:test 单测（core / client / host）与九类图 fixtures
examples/designs/        九种图种的可提交样例参数 JSON
scripts/export-examples.mjs  从 fixtures 重新导出样例
locale/                  zh.json / en.json（插件管理器展示的标题与描述）
docs/DETAIL.md           插件详情页文档
docs/REDESIGN.md         上一轮统一模型改造方案
icon.svg                 插件图标
```

## 已知限制

- 自动重画只在当前 DSH 进程运行期间监听：打开着图文件的会话、刚通过 `show_code_map` 保存的图会进入监听；DSH 重启后，重新打开图页或再次保存该图即可恢复监听（打开时会按文件里记录的源码哈希判断是否需要补一次自动重画）。
- 自动重画依赖当前会话里有可用的 AI；没有活动会话或模型不可用时，按钮会直接显示「重试」。
- 不解析 AST：`source.symbol` 定位是文本匹配 + 括号/缩进范围估算，模型给出准确行号最可靠；符号删除或改名后只能标过期，不能自动重定位。
- Mermaid 导出是可读的近似映射；画布和 `.dshmap.json` 才是完整信息。
- 分组框是包围成员元素的边界盒；不同分组的成员在同一层穿插时边界盒可能重叠，生成时让同组元素尽量连续出现。
- 源码页超过 1.5 MB 不在图页内打开；超长文件在 DSH 自己的代码预览中展示。代码片段只显示目标附近约 14 行。
- 目录、源码等路径信息来自当前会话/工作区；跨工作区复制 `.dshmap.json` 后，源码引用需要按新工作区重新提交或调整。

## 许可

Apache-2.0
