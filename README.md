# dsh-code-map（代码地图）

> 在对话里问「XXX 功能是怎么实现的」，AI 把流程画成右侧**可点击的图**；每个节点都核对过真实源码位置，点节点直接打开对应文件并定位高亮到行；源码后来改动时会提示地图过期。

一个 DeepSeek Harness（DSH）插件。它不修改代码、不写文件，只负责「让你看懂一段实现、并且随时能钻到源码里」。

## 特性

- **对话驱动**：模型调用 `show_code_map` 提交图数据；右侧自动打开「代码地图」页签，聊天里只留一句回执。
- **事前设计（设计图）**：`show_code_map` 支持 `mode:"design"`——还没写代码也能画：节点可省略 `source`（显示为「待实现」而不是琥珀色「推断」），还可写清落地细节：`symbol`（计划函数/类名，显示在卡片上）、`file`（计划文件路径，显示在卡片底部）、`signature`（函数签名/接口）、`spec`（实现要点，最多 6 条），后两者显示在说明面板和设计文档里；已有代码可复用照常挂 `source`。设计图会额外写进工作目录 `docs/code-map/<标题>.md`（Mermaid 流程图 + 步骤清单，含函数名/文件/签名/要点）和同名 `.json`，随 Git 提交；实现后补上 `source` 再提交一次即可更新同一份设计文档，带源码的节点直接可点。
- **对回真实源码**：宿主严格校验每个节点的 `path`、`symbol` 或 `startLine/endLine`——越界路径、不存在的文件、越界行号、找不到的符号都会被拒绝并返回逐条问题让模型修正；没有源码依据的步骤必须显式标 `inferred:true`（图上显示为琥珀虚线框，不可跳转）。带 `symbol` 的节点会在卡片上直接显示方法名/类名。
- **点击即达**：点节点 → 说明面板（做什么、源码位置、验证状态、上游/下游）→「查看源码」→ 只读代码页，行号 + 轻量语法着色，目标行高亮并自动滚动居中，页头「返回地图」。
- **防过期**：生成时记录每个文件的 SHA-1；之后每次打开/轮询都会比对，变了就提示「N 个节点的位置可能已过期」，节点标「已变动」。
- **可拖动、可聚焦**：节点可直接拖动重新摆放，连线实时重排；拖空白处平移画布；有手动位置时工具条出现「整理布局」清除并恢复自动分层。悬停或选中节点时只高亮与它相连的连线和标签，其余淡出；新地图默认选中入口节点。连线为圆角流线：对齐时走柔和 S 曲线，跨层/回边从两侧通道绕行，不穿过节点卡片。
- **连线密度受控**：提示词要求模型画成一条自上而下的主链、只让判断节点分叉、不画多个入口汇向同一节点的扇入图（5–10 个节点为宜，边 label 只给判断分支）；宿主还会兜底校验——总连线 ≤ 节点数 + 2、每个节点入边 ≤ 2、出边 ≤ 2，超了直接拒绝并提示怎么合并。
- **历史版本**：每个会话保留最近 10 张（可配）；右上角历史菜单可回看旧图。
- **主题自适应**：全部样式只用 DSH 主题 token（`--dsw-alias-*`），明暗主题都清晰；布局在窄侧栏自动改为底部抽屉式说明面板。
- **自带入口**：右侧栏代码地图页、会话标题栏「代码地图」按钮、输入框上方的小徽标（有地图时显示标题，变动时带提示）、Guide 页卡片。

## 安装

让 DSH 通过插件管理器安装本地目录（推荐，自动完成依赖链接与补丁行）：

```
plugin_manager action=install_bundle target=<本目录绝对路径>
```

或手动：在 profile 的 `package.json` 里把 `dsh-code-map` 链接到本目录并在 `cordis.patch.yml` 加上：

```yaml
- insert:
    - id: code-map
      name: dsh-code-map
```

安装后无需重启即可重载（客户端通过 HMR 到达已打开页面）；若宿主端页面还没出现，刷新页面或在插件列表里关/开一次 `code-map` 行。

## 使用

在对话里直接问，例如：

- 「订单超时取消是怎么实现的？」
- 「上传重试的调用链是什么？」
- 「画个流程图：登录后 token 怎么刷新」

AI 读代码后调用 `show_code_map` → 右侧自动打开地图。点节点看说明、点「查看源码」跳到对应行。详见 [docs/DETAIL.md](docs/DETAIL.md)。

## 结构

```
lib/core.js     纯逻辑：参数校验、路径越界检查、符号→行号解析、哈希、过期检测、公开视图
lib/index.js    宿主：注册 show_code_map 工具与校验/持久化、系统提示词段落、回环 REST 路由
lib/client.js   浏览器端：地图页签、源码页签、布局与 SVG 连线、说明面板、标题栏按钮与徽标
test/           node:test 单测（core / client / host）
locale/         zh.json / en.json（插件管理器展示的标题与描述）
docs/DETAIL.md  插件详情页文档
icon.svg        插件图标
```

### 工具：`show_code_map`

参数：`title`、`summary`、`nodes[]`（`id`、`label`、`detail?`、`kind?`、`source?`、`inferred?`、`symbol?`、`file?`、`signature?`、`spec?`）、`edges[]`（`from`、`to`、`label?`、`kind?`）、`mode?`（`code` 默认=读现有代码；`design`=事前设计：节点可无 `source`，自动写入 `docs/code-map/<标题>.{md,json}`）。

`source`：`{ path, symbol?, startLine?, endLine? }`，`path` 是相对当前会话工作目录的路径。`symbol`（函数/类/方法名）会直接显示在节点卡片上，只给 `symbol` 时宿主会在文件里定位它。没写 `source` 的节点必须设 `inferred: true`。

版面约束：节点 5–10 个为宜（上限 `maxNodes`）；`edges` 总数 ≤ 节点数 + 2；每个节点入边 ≤ 2、出边 ≤ 2（超出会被拒绝）；边 `label` 只用于判断分支（建议全图 ≤ 4 条带 label）。

校验不通过时工具抛错并列出每个问题（文件不存在 / 行号越界 / 找不到符号 / 路径越出工作目录 / 缺少 source 也没标 inferred…），模型修正后再调用；校验通过才保存并使该地图成为当前版本。

### REST（loopback-only）

- `GET /api/dsh-code-map/state?sessionId=<id>[&mapId=<id>]` → `{ ok, sessionId, activeId, activeMap, history, serverTime }`
- `GET /api/dsh-code-map/file?sessionId=<id>&mapId=<id>&path=<rel>` → `{ ok, path, text, lineCount, stale, language }`（只允许打开地图里引用到的文件）

### 数据

`DSH_HOME/code-map/sessions/<sessionId>.json`：`{ version, sessionId, activeMapId, maps: [...] }`，每个会话保留最近 `maxHistory` 张。

`mode:"design"` 的设计图另外写到工作目录的 `docs/code-map/<标题>.md`（Mermaid + 步骤说明）和 `docs/code-map/<标题>.json`（完整地图数据）；同名设计再次提交会覆盖这两个文件。

## 配置

在 profile 的 `cordis.patch.yml` 里该插件行的 `config` 中设置：

| 键 | 默认 | 说明 |
|---|---|---|
| `maxNodes` | 18 | 单张地图最多节点数（1–30） |
| `maxHistory` | 10 | 每个会话保留的历史地图数（1–50） |

## 开发与测试

```
node --check lib/core.js; node --check lib/index.js; node --check lib/client.js
node --test test/*.test.mjs
```

`lib/core.js` 不依赖 DSH；客户端纯函数（`layoutFlow`、`tokenizeLine`、`codeWindow` 等）通过 `lib/client.js` 导出的 `__cm` 暴露给测试。

## 与 dsh-typing-coding 的关系

完全独立的两个插件，可同时启用。`dsh-code-map` 侧重「读代码前的全局理解」：流程图 + 点击跳源码，**不改文件、不拦截工具调用**；`dsh-typing-coding` 侧重「改代码时的审阅」。两者不共享状态。

## 兼容性

- 在 DSH `0.4.0-rc.1`（Desktop/Web）上验证；`engines.dsh` 声明 `>=0.3.0-alpha.1 <0.4.0 || >=0.4.0-alpha.1 <0.5.0`。
- 只使用 DSH 公开的宿主/客户端扩展点（`tools.register`、`systemPrompt.section`、`webServer.register`、`sidebarRightTabs.register`、`sidebar.right.pane.tab(.title)`、`conversation.session.header.utilities`、`conversation.composer.dock`）；侧栏 API 缺失时按打字编程同样的方式降级（不注册页签、不崩溃）。

## 已知限制

见 [docs/DETAIL.md](docs/DETAIL.md) 的「限制」一节：目前只有流程图、只读源码页、不支持编辑、不解析 AST、整文件哈希级过期检测。

## 许可

Apache-2.0
