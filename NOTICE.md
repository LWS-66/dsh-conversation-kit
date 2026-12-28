# 致谢与在先设计

DSH 会话工具箱为原创实现。本包没有内置、在运行时导入或复制其他插件的源码文件；除 DSH 自身和浏览器提供的 React 模块表外，没有运行时依赖。

在研究 DeepSeek Harness 0.3.0-rc.4 与 0.4.0-rc.1 扩展点的过程中，作者阅读了以下社区项目，以了解平台限制和设计经验。感谢这些项目的作者公开记录相关接缝：

- **SiriLee/dsh-rewind**（MIT，Copyright (c) 2026 SiriLee）——展示了 DSH 的 Chat view builder 会遵循单个节点的 `visibility: 'hidden'`，以及隐藏会话定义可以携带持久化切点坐标并交给轻量 Chat builder 包装处理。`client.js` 中的可见性包装沿用了这一思路，但处理的是本插件自己的 surface-replace 标记。
- **Imzl-zl/dsh-redo**（MIT，Copyright (c) 2026 Imzl-zl）——记录了通过 `agent/pre-step` + `agent/request` + append-only surface replacement 在原会话中替换模型上下文的模式，以及 `system/message` replacement 必须携带完整 `sourceEventSeqs`、且只能在已经开启的 loop step 中执行的要求。
- **Gorkaseto/dsh-delete-sessions**（Apache-2.0）——提供了用户希望保留的侧边栏 `⋯` 菜单入口形式，以及从 Workspace 注册表解除会话引用并通知客户端列表的实践经验。
- **hkkz9522/dsh-session-manager**（MIT）——删除预览和存活会话安全检查的在先设计参考。

本项目的具体设计和代码均针对 DSH 0.3.0-rc.4 与 0.4.0-rc.1 编写。如果未来的维护者决定从上述任一 MIT 项目中复制代码而不只是借鉴思路，请在相应贡献中保留其版权和许可声明。
