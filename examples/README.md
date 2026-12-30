# 样例设计图

`designs/` 里有九种图种各一个可直接提交给 `show_code_map` 的参数 JSON。它们的 `source` 指向本仓库的真实文件与符号，所以在仓库根目录（或任何包含 `lib/` 的工作区）使用时会显示「已关联源码」。

这些文件是「工具入参样例」，不是保存后的图文件。插件保存的图是一图一文件的 `docs/code-map/<slug>.dshmap.json`（另附同名 `.md`）；保存后可以直接在 DSH 的 Files 里打开，或从对话生成时自动打开。

| 文件 | 图种 | 适合看什么 |
|---|---|---|
| `01-flow.json` | 流程图 | 一次工具调用的顺序、分支与异常 |
| `02-class.json` | 类图 | 核心对象、成员、组合/聚合/实现/依赖 |
| `03-sequence.json` | 时序图 | 调用往返、自调用、异步、控制片段 |
| `04-state.json` | 状态图 | 生命周期、事件 [条件] / 动作 |
| `05-er.json` | ER 图 | 实体、列、PK/FK、基数 |
| `06-component.json` | 组件/架构图 | 模块依赖、分层边界、数据落点 |
| `07-deployment.json` | 部署图 | 环境、进程、制品、网络与磁盘 |
| `08-usecase.json` | 用例图 | 角色、系统边界、include/extend |
| `09-dataflow.json` | 数据流图 | 数据从哪来、经过什么、存到哪 |

重新生成这些文件：

```powershell
node scripts/export-examples.mjs
```

在对话里可以直接说：

- 「按 `examples/designs/03-sequence.json` 画一张时序图」
- 「用这个样例的结构，结合当前项目重新画一张组件图」

样例默认都使用相对仓库根目录的路径；如果会话工作目录不是仓库根目录，模型应把 `source.path` 改写成相对于当前工作目录的路径。
