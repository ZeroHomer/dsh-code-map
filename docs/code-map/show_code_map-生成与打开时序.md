# show_code_map 生成与打开时序

> 模型、宿主与核心模型如何协作完成一次设计图的校验、落盘、写文档和异步打开。

- 图种：时序图（`sequence`）
- 元素 6 个 · 关系 11 条
- 生成时间：2026-12-29 01:04:51 UTC
- 来源：dsh-code-map `show_code_map`

## 图

```mermaid
sequenceDiagram
  participant P1 as 用户
  participant P2 as AI 助手
  participant P3 as 插件宿主
  participant P4 as 核心模型
  participant P5 as 会话存储
  participant P6 as 右侧面板
  P1->>P2: 1. 用自然语言提需求
  P2->>P2: 2. 读代码并选择图种
  alt 校验通过
  P2->>P3: 3. show_code_map(type, title, nodes, edges)
  P3->>P4: 4. buildMap(args, cwd, limits)
  P4-->>P3: 5. map + counts
  P3->>P5: 6. saveStore(session)
  P3->>P3: 7. renderDesignMarkdown(map)
  end
  opt 有新版本
  P3-)P6: 8. 状态更新(activeId)
  P6->>P6: 9. refresh + layoutFor
  end
  P3-->>P2: 10. mapId + 统计摘要
  P2-->>P1: 11. 一两句话说明怎么读
```

## 元素

### 1. 用户

- 类型：`actor` · «Developer» · 未关联源码

### 2. AI 助手

- 类型：`participant` · 未关联源码

### 3. 插件宿主

- 类型：`service` · 已关联源码
- 源码：`lib/index.js:370-670` · `apply`

### 4. 核心模型

- 类型：`service` · 已关联源码
- 源码：`lib/core.js:983-1084` · `buildMap`

### 5. 会话存储

- 类型：`store` · 已关联源码
- 源码：`lib/index.js:395-403` · `saveStore`

### 6. 右侧面板

- 类型：`participant` · 已关联源码
- 源码：`lib/client.js:1086-1140` · `refresh`

## 关系

1. **用户** → **AI 助手**：1. 用自然语言提需求（`sync`）
2. **AI 助手** → **AI 助手**：2. 读代码并选择图种（`sync`）
3. **AI 助手** → **插件宿主**：3. show_code_map(type, title, nodes, edges)（`sync`）
4. **插件宿主** → **核心模型**：4. buildMap(args, cwd, limits)（`sync`）
5. **核心模型** → **插件宿主**：5. map + counts（`reply`）
6. **插件宿主** → **会话存储**：6. saveStore(session)（`sync`）
7. **插件宿主** → **插件宿主**：7. renderDesignMarkdown(map)（`sync`）
8. **插件宿主** → **右侧面板**：8. 状态更新(activeId)（`async`）
9. **右侧面板** → **右侧面板**：9. refresh + layoutFor（`sync`）
10. **插件宿主** → **AI 助手**：10. mapId + 统计摘要（`reply`）
11. **AI 助手** → **用户**：11. 一两句话说明怎么读（`reply`）

## 时序控制片段

- **alt** 「校验通过」（消息 m3 → m7）
- **opt** 「有新版本」（消息 m8 → m9）

---

> 这张图由 `show_code_map` 生成：调整内容后重新生成会覆盖本文件；带源码位置的元素可直接在插件里点击跳转。
