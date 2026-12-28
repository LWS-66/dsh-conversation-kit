# DSH 会话工具箱（dsh-conversation-kit）

[![CI](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-conversation-kit.svg?color=cb3837)](https://www.npmjs.com/package/dsh-conversation-kit)

给 DeepSeek Harness（DSH）补上 DeepSeek 网页版里很普通的两件事：**修改自己发过的消息**，以及**删除不要的对话**。

[English](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.2/README.en.md) · [更新日志](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.2/CHANGELOG.md) · [安全说明](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.2/SECURITY.md) · [第三方致谢](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.2/NOTICE.md)

> **状态：v0.2.2（2026-12-28）— 已在 GitHub 和 npm 发布。** · 已验证 DSH **0.4.0-rc.1**（Web，Windows 11）与 DSH Desktop **0.3.0-rc.4**。
> npm：[`dsh-conversation-kit@0.2.2`](https://www.npmjs.com/package/dsh-conversation-kit)。

## 项目亮点

- **不改 DSH 本体，纯插件接入真实 Agent 产品**：Host 鉴权同源路由 + Client 原生主题界面，同一个 npm 包交付，无运行时依赖。
- **在追加式日志上原位改写对话**：编辑后在同一会话重新生成，不 fork，会话 ID、标题和侧边栏位置不变；旧轮次通过 surface replace 从当前视图与模型上下文中隐藏。
- **安全删除已打开的会话**：先临时归档、刷盘，围栏持久化 writer 并摘除 Agent / Session 注册，再移除日志、工作区引用与投影缓存；底层接缝不可用时明确降级为下次启动完成。
- **真实环境验证**：39 项自动测试覆盖真实 AgentLoop、JSONL 持久化与 React DOM；在 DSH 0.4.0-rc.1 的真实 Web 窗口和 DSH Desktop 0.3.0-rc.4 窗口手工验证编辑重发和永久删除；CI 覆盖 Node 22 / 24。
- **完整交付**：从实现、测试、真实截图、双语文档到 GitHub Release 与 npm 发布，并完成了一次从可恢复回收站到极简永久删除界面的重构。

![界面示意：原消息位置变成普通输入框，以及一个极简的删除确认框](https://raw.githubusercontent.com/LWS-66/dsh-conversation-kit/v0.2.2/docs/preview.zh.svg)

## v0.2：去掉花哨界面，只留普通操作

| 操作 | 怎么做 | 发生什么 |
| --- | --- | --- |
| **修改对话** | 点自己消息下方的**铅笔** → 原消息的位置直接变成输入框 → 改完按 `Enter` 或点**发送** | 改后的文字在**同一对话**里作为用户消息重新发送；原消息及其后的旧轮次从当前视图和模型上下文中隐藏。对话 ID、标题、侧边栏位置都不变，**不是 fork**。 |
| **删除对话** | 侧边栏对话的 `⋯` → **删除对话** → 普通确认框「删除该对话？」→ **删除** | **直接永久删除**。对话日志、DSH 投影缓存和工作区引用都会被移除，**没有回收站，不能恢复**。 |

界面只有 DSH 原生的字体、颜色、文字、输入框和按钮：

- 编辑是**原位输入框**：自动聚焦，随文字增高；`Shift+Enter` 换行，`Esc` 取消。没有编辑弹窗、字数统计、快捷键提示、限制说明、背景模糊或动画。
- 删除只有一句话：**「删除该对话？」「删除后无法恢复。」「取消」「删除」**。没有会话信息卡、占用空间、项目名、警告图标、二次“永久删除”流程或成功提示。
- 侧边栏底部不再有回收站按钮；状态变化只在出错或删除被推迟时，用普通文字留在同一个框里说明。

### 修改对话的边界

- 只能修改**已经完成轮次里的纯文本用户消息**；包含图片或附件的消息不显示可用的编辑入口。
- 只在对话空闲且没有活跃 Goal 时可编辑；生成中或排队中的对话会说明原因，不会偷偷降级。
- **只改对话，不回滚任何东西**：文件、命令、Git 状态、附件、Goal 或计划保持不变。
- 编辑沿用 DSH 的追加式日志：旧内容仍留在原始日志的审计轨迹里，只是从当前可见对话和模型上下文中隐藏。它不是敏感信息擦除工具。

### 删除对话的边界

- 生成中、仍有排队消息，或存储位置无法通过安全校验时，确认框会显示「无法删除对话」和原因，不执行删除。
- 删除当前已打开的对话时，插件先临时归档、刷盘、关闭并等待持久化写入器，再把 Agent / Session 从内存注册表摘除，最后永久移除日志和引用。其他对话、工作区文件、Git 历史、附件、Goal 与计划不受影响。
- 如果当前 DSH 版本的写入器关闭接缝不可用，对话框会明确显示「已移出列表，并会在下次启动 DSH 时完成删除」，而不是假装已经删完。若投影缓存有残留，也会在同一对话框说明。
- 永久删除是 DSH 数据中的逻辑删除，**不是安全擦除**；OS 备份、快照、共享附件或导出副本不在处理范围内。

## 实际运行截图

以下为 v0.2.0 安装后在真实 DSH Desktop 0.3.0-rc.4 中验证时的截图（2026-12-21，中文、深色主题）；v0.2.1 只修文档与发布展示，v0.2.2 只做 DSH 0.4 兼容，界面不变。只使用临时演示对话并裁切到插件界面。

**原位编辑 — 原消息位置直接变成输入框**

![原位编辑输入框](https://raw.githubusercontent.com/LWS-66/dsh-conversation-kit/v0.2.2/docs/screenshots/inline-edit.png)

**直接永久删除 — 只有标题、一句说明和两个按钮**

![永久删除确认框](https://raw.githubusercontent.com/LWS-66/dsh-conversation-kit/v0.2.2/docs/screenshots/delete-confirm.png)

## 从 v0.1.0 升级：破坏性变化

v0.2 选择的是「像 DS 网页版一样直接删除」，所以 **v0.1 的回收站、恢复、清空和保留期限功能全部从界面和 Host API 中移除**。`session.trash`、`trash.list`、`trash.restore`、`trash.purge`、`trash.empty` 路由不再注册，也没有 `trashRetentionDays` 配置。

- 旧版曾移到 `$DSH_HOME/trash/dsh-conversation-kit/` 的对话，v0.2 **不会展示，也不会自动删除**。要找回，请重新安装 v0.1.0（npm `0.1.0` 或 Git 标签 `v0.1.0`）；确认不要了再自行处理该目录（风险自负）。
- 已存在于 v0.1 `pending.json` 中的延迟删除记录仍会在 Host 启动时继续完成；新版本只会排队**永久删除**。
- 从 v0.1 升级到 v0.2 时请先读完本节；如果你需要可恢复的删除，请留在 v0.1.0。

## 兼容性

| 项目 | 值 |
| --- | --- |
| 实际验证的 DSH | Desktop **0.3.0-rc.4**；**0.4.0-rc.1** Web（`engines.dsh`: `^0.3.0-rc.4` 或 `^0.4.0-rc.1`） |
| Node.js | `>=22.12.0`（本地用 Node 26 验证；CI 用 Node 22 / 24） |
| 平台 | Windows 11；路径检查是跨平台写法，但 POSIX / macOS 未实机验证 |
| 运行时依赖 | 无。Host 只用 Node 内置模块；Client 只从 DSH 浏览器模块表 `require('react')` |

**不要把 `engines.dsh` 当成其他版本的保证。** 插件依赖若干 DSH 0.3 / 0.4 的非长期稳定接缝：

- 编辑：`agent/pre-step`、已标记 deprecated 的 `agent/request`、`uiConversation.views` 的 Chat builder 包装，以及 `conversation.chat.node` 的 `user` 渲染入口包装（把官方组件在编辑期间换成原位输入框）。
- 删除：`sessionPersistence.tracker`（`writers` / `openHandles` / `closeCompletion`）、`agents.store` / `detachEntered`、`sessions.store` / `entry.detach`，以及投影缓存的内部表。
- 这些接缝都有能力探测或回退；升级 DSH 后请先跑测试，并用临时 profile 复验界面。

## 安装 / 更新

**推荐安装明确版本 `dsh-conversation-kit@0.2.2`**，不要只写包名：

- **图形界面**：DSH → **插件（Plugins）** → 添加插件 → 输入 `dsh-conversation-kit@0.2.2`。
- **命令行**：

```sh
dsh plugin --profile desktop add dsh-conversation-kit@0.2.2
```

> **为什么要带版本号？** pnpm 11 默认启用 `minimumReleaseAge: 1440`（24 小时冷静期）。刚发布不满 24 小时的版本不会被普通包名或版本范围解析选中，所以裸包名 `dsh-conversation-kit` 可能暂时装到旧版本（例如 `0.2.1`）。写精确版本号可以立即装到 `0.2.2`；大约 24 小时后，裸包名也会自然解析到新版。这是 pnpm 的发布年龄策略，不是 npm 的 `latest` 标签有误。

### 或者从本地源码安装

仓库与发布：[github.com/LWS-66/dsh-conversation-kit](https://github.com/LWS-66/dsh-conversation-kit)。

```sh
git clone https://github.com/LWS-66/dsh-conversation-kit.git
```

1. 打开 DSH 的 **插件（Plugins）** 页面，添加本地插件/目录，选择克隆下来的 `dsh-conversation-kit` 根目录。也可以用 Plugin Manager 的 `install_bundle`，`target` 传该目录的绝对路径。
2. 确认 Host 与 Client 都已加载。已安装旧版本的，更新源码后在插件管理里重新加载/重启 DSH，让 Host 路由与 Client 界面一起换新。
3. 卸载插件不会删除你自己的会话数据。v0.2 没有需要清理的回收站；v0.1 留下的旧回收站目录见上面的升级说明。

## 验证

v0.2.2 在 2026-12-28 完成：

- **39 项自动测试**（开发依赖：DSH 0.4.0-rc.1）：界面（jsdom + React DOM）、Client 状态机、真实 AgentLoop 的编辑/重发/拒绝路径、真实 JSONL 持久化的永久删除/回滚/延迟删除。`npm run check` 全绿。
- **DSH 0.4.0-rc.1 真实 Web 窗口手工验证**（`dsh web` 临时 profile + 本地假模型，Windows 11 / Edge）：新建临时对话 → 收到回复 → 点铅笔出现原位输入框 → 修改并发送 → 旧轮次隐藏、同一对话继续 → `⋯ → 删除对话` → 极简确认框 → 会话从侧边栏和存储中消失。
- **DSH Desktop 0.3.0-rc.4** 的上一次窗口验证仍然保留；v0.2.2 对旧版保留 `workspace.path` 读取路径并由自动化测试覆盖。
- 未验证：DSH Desktop 0.4.0-rc.1、POSIX/macOS、移动端、sidechat 点击级编辑、附件消息编辑。

## 开发与测试

```sh
npm ci
npm run check     # manifest 检查 + 全部测试
npm pack --dry-run --ignore-scripts
```

测试都在临时 `DSH_HOME` 中运行，不会碰真实对话。测试文件：`test/unit.test.mjs`、`test/client-visibility.test.mjs`、`test/client-ui.test.mjs`、`test/client-actions.test.mjs`、`test/edit-real-loop.test.mjs`、`test/delete-integration.test.mjs`。

主要文件：

- `client.js` — 原生风格界面、原位输入框、纯文字确认框、编辑可见性包装。
- `index.js` — 仅注册 `session.preview`、`session.delete`、`message.edit` 三条鉴权同源 Host 路由。
- `src/host/edit.js` — 追加式隐藏 + 同会话重发。
- `src/host/trash.js` — 永久删除的底层原子移动/写入器围栏/延迟完成实现（保留 v0.1 的内部函数，v0.2 Host 只调用永久路径）。
- `src/host/session-fence.js`、`paths.js`、`errors.js` — DSH 0.3 / 0.4 生命周期接缝、路径校验与错误。

## 许可与致谢

MIT。社区项目的参考与致谢见 [NOTICE.md](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.2/NOTICE.md)。本项目与 DeepSeek 官方没有关联；DeepSeek、DeepSeek Harness 是其各自权利人的名称。
