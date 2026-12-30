# dsh-code-map 组件与依赖

> 插件在 DSH 宿主和浏览器端之间的模块划分、依赖方向与数据落点。

- 图种：组件/架构图（`component`）
- 元素 8 个 · 关系 8 条
- 生成时间：2026-12-29 01:04:57 UTC
- 来源：dsh-code-map `show_code_map`

## 图

```mermaid
flowchart LR
  subgraph g_hostSide["Host 进程"]
    n2["插件宿主"]
    n3["核心模型"]
    n4[("会话存储")]
    n5[("设计文档")]
  end
  n1["«宿主平台» DSH Desktop"]
  n6["浏览器客户端"]
  n7["设计图画布"]
  n8["源码阅读页"]
  n1 -.->|加载 bundle «dependency»| n2
  n2 -.->|调用 «dependency»| n3
  n2 -->|读写会话 JSON| n4
  n2 -->|写入设计文档| n5
  n2 -.->|回环 REST «dependency»| n6
  n6 -.->|渲染与交互 «dependency»| n7
  n6 -.->|点源码跳转 «dependency»| n8
  n1 -->|注入插槽与主题| n6
```

## 元素

### 1. DSH Desktop

- 类型：`external` · «宿主平台» · 未关联源码
- 说明：提供插件生命周期、工具、系统提示词和右侧栏插槽。
- 技术：Electron

### 2. 插件宿主

- 类型：`service` · 已关联源码
- 说明：注册 show_code_map、系统提示词段落与回环 REST 路由。
- 源码：`lib/index.js:370-670` · `apply`
- 所属分组：Host 进程

### 3. 核心模型

- 类型：`module` · 已关联源码
- 说明：校验、源码核对、公开视图、过期检测与 Markdown 导出，不依赖 DSH。
- 源码：`lib/core.js:984-1085` · `buildMap`
- 所属分组：Host 进程

### 4. 会话存储

- 类型：`database` · 未关联源码
- 说明：DSH_HOME/code-map/sessions/<sessionId>.json
- 技术：JSON 文件
- 所属分组：Host 进程

### 5. 设计文档

- 类型：`database` · 未关联源码
- 说明：<cwd>/docs/code-map/<slug>.dshmap.json 与 .md，随代码提交。
- 技术：Markdown + JSON
- 所属分组：Host 进程

### 6. 浏览器客户端

- 类型：`module` · 已关联源码
- 说明：右侧设计图页、源码页、输入框徽标和标题栏入口。
- 源码：`lib/client.js:3608-3674` · `apply`

### 7. 设计图画布

- 类型：`component` · 已关联源码
- 说明：九种图的布局、绘制、拖拽、缩放与选中聚焦。
- 源码：`lib/client.js:2607-2907` · `MapPanel`

### 8. 源码阅读页

- 类型：`component` · 已关联源码
- 说明：只读代码、行号、语法着色、目标行高亮和返回按钮。
- 源码：`lib/client.js:2457-2549` · `CodePanel`

## 关系

1. **DSH Desktop** → **插件宿主**：加载 bundle（`dependency`；`normal`）
2. **插件宿主** → **核心模型**：调用（`dependency`；`normal`）
3. **插件宿主** → **会话存储**：读写会话 JSON（`normal`）
4. **插件宿主** → **设计文档**：写入设计文档（`normal`）
5. **插件宿主** → **浏览器客户端**：回环 REST（`dependency`；`normal`；GET /state 与 /file，仅监听 127.0.0.1。）
6. **浏览器客户端** → **设计图画布**：渲染与交互（`dependency`；`normal`）
7. **浏览器客户端** → **源码阅读页**：点源码跳转（`dependency`；`normal`）
8. **DSH Desktop** → **浏览器客户端**：注入插槽与主题（`normal`）

## 分组 / 边界

- **Host 进程**（`layer`）：Node 侧：工具、REST、文件系统。 · 包含：插件宿主、核心模型、会话存储、设计文档

---

> 这张图由 `show_code_map` 生成：调整内容后重新生成会覆盖本文件；带源码位置的元素可直接在插件里点击跳转。
