# DSH 会话工具箱（dsh-conversation-kit）

[![CI](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-conversation-kit.svg?color=cb3837)](https://www.npmjs.com/package/dsh-conversation-kit)

给 DeepSeek Harness 的会话加两件它原生没有的能力：**可恢复的会话回收站**，以及**在同一会话里编辑已发送的消息并重新生成**。

[English](README.md) · [更新日志](CHANGELOG.md) · [安全说明](SECURITY.md) · [第三方致谢](NOTICE.md)

> **状态：0.1.0 — 已公开发布。** 仅针对 DSH Desktop **0.3.0-rc.4** 做过实际验证。源码：[LWS-66/dsh-conversation-kit](https://github.com/LWS-66/dsh-conversation-kit) · npm：[`dsh-conversation-kit@0.1.0`](https://www.npmjs.com/package/dsh-conversation-kit)。问题反馈：[GitHub Issues](https://github.com/LWS-66/dsh-conversation-kit/issues)。

![功能示意图：会话移到可恢复的回收站，以及在原会话中编辑已发送的消息](docs/preview.zh.svg)

## 它做什么

| 能力 | 入口 | 结果 |
| --- | --- | --- |
| 移入回收站 | 侧边栏会话 `⋯` → **删除会话** → **移到回收站** | 会话从侧边栏、工作区引用和投影缓存中移除；原会话目录完整留在 `$DSH_HOME/trash/dsh-conversation-kit/sessions/`，可恢复。 |
| 永久删除 | **删除会话** → **永久删除…** → 再确认 **永久删除** | 直接删除日志、回收站条目、DSH 引用与投影缓存；不可撤销。 |
| 会话回收站 | 侧边栏底部 **回收站**（带数量） | 恢复、永久删除单条、清空回收站；损坏条目只能移除。 |
| 编辑并重新发送 | 用户消息下方的铅笔按钮 → 直接编辑预填文本 → **保存并重新发送**（或 `Enter`） | 旧消息及其后所有轮次从当前视图和模型上下文中隐藏；改后的文本作为新消息在原会话里重新生成。**会话 ID、标题、侧边栏位置不变，不是 fork。** |

另外，交接方案中的**官方实验包 sidechat** 已单独安装并启用（版本与 DSH 完全匹配的 `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4`）。它不属于本仓库代码，本插件没有重写它；安装后可用 `/side`、`Ctrl+Alt+S`、右栏「Side conversation」等官方入口。见[官方 sidechat](#官方-sidechat)。

## 实际运行截图（DSH Desktop）

以下截图由安装后的 0.1.0 最终版本在真实 DSH Desktop 0.3.0-rc.4 窗口中截取（2026-12-20，中文界面；仅使用临时演示会话，未包含个人对话；已裁切到插件界面）。`docs/preview*.svg` 仍是插件详情页使用的原创示意插画。

**编辑并重新发送 — 已聚焦的紧凑编辑器**

![编辑弹窗](docs/screenshots/edit-dialog.png)

**移到回收站 — 确认框**

![删除确认框](docs/screenshots/delete-confirm.png)

**会话回收站 — 恢复、永久删除、清空回收站**

![会话回收站](docs/screenshots/trash-panel.png)

## 兼容性（请先读）

| 项目 | 值 |
| --- | --- |
| 已实际验证的 DSH | Desktop **0.3.0-rc.4**（`engines.dsh`: `>=0.3.0-rc.4 <0.4.0-0`） |
| Node.js | `>=22.12.0`（测试使用了 Node 26；DSH Desktop 自带运行时） |
| 运行时依赖 | 无（Host 只用 Node 内置模块；Client 只通过 DSH 的浏览器模块表 `require('react')`） |
| 平台 | Windows 11（本机 DSH Desktop）；设计为路径安全而非仅 Windows，但 POSIX 未实机验证 |

**不要因为 `engines.dsh` 范围看起来覆盖 0.3.x 就认为其他版本也已验证。** 本插件用到 DSH rc.4 的几个内部/非长期稳定接缝：`agent/pre-step`、已标记 deprecated 的 `agent/request`、私有的 `uiConversation.views` Chat builder 包装、`sessionProjectionCache` 的内部 `table` 字段，以及删除已打开会话时关闭写入/移除内存注册所用的 `sessionPersistence.tracker`（`writers`/`openHandles`/`closeCompletion`）、`agents.store`/`detachEntered`、`sessions.store`/`entry.detach`。这些接缝都做了能力探测；writer 生命周期不可用时删除会降级为“归档 + 下次启动完成”，不会假装成功。DSH 更新后请先运行测试并用临时 profile 复验。

## 安装

源码与发布页：[github.com/LWS-66/dsh-conversation-kit](https://github.com/LWS-66/dsh-conversation-kit)。npm 包：[`dsh-conversation-kit@0.1.0`](https://www.npmjs.com/package/dsh-conversation-kit)。克隆后即可从本地目录安装：

```sh
git clone https://github.com/LWS-66/dsh-conversation-kit.git
```

1. 打开 DSH 的 **插件（Plugins）** 管理页，选择添加本地插件/目录，选中仓库根目录 `dsh-conversation-kit`。
   或通过 Plugin Manager 的 `install_bundle`，`target` 传该目录的绝对路径。
2. 安装完成后刷新页面。Host 与 Client 应分别出现在插件列表中。
3. 若同时需要官方 sidechat，请在 **插件** 中安装 `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4`（或按官方 README 的 `dsh plugin ... add` 方式），再刷新一次页面。Host 不会把新注册的 projection 推给已连接的旧页面。

卸载：在 **插件** 中移除 `dsh-conversation-kit`。卸载不会删除回收站里的会话文件；重新安装后仍可在回收站看到它们。若要放弃这些数据，请在卸载前清空回收站（或手动删除 `$DSH_HOME/trash/dsh-conversation-kit/`，风险自负）。

### 官方 sidechat

按交接方案，本机已经安装并启用官方实验包 `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4`（不是本仓库的依赖或产物）：

- `/side` 命令、`Ctrl+Alt+S`、消息选区「侧边对话」、右栏「Side conversation」标签和来源会话面板的「Side conversations」分区均来自该官方包。
- 该包会 fork 一条 `origin: 'side'` 的子会话，显示在右栏；这是官方设计，不是本插件的编辑方案。
- 本插件的编辑入口挂在通用用户消息动作槽与 Chat 可见性层上，理论上同样作用于 sidechat 的 Chat 视图；但**真实页面中的 sidechat 编辑流程未在本环境完成 UI 级验收**（见[验证情况](#验证情况)）。

## 使用

### 删除、回收站与永久删除

1. 在左侧会话行打开 `⋯` 菜单，点 **删除会话**。
2. 确认框会显示会话标题、所属项目、磁盘占用、状态与提示：
   - 主按钮 **移到回收站**：可恢复，推荐日常使用。
   - 次按钮 **永久删除…**：切到更强烈的第二次确认；再点 **永久删除** 才会直接永久删除。
3. 会话若**正在生成回复**或**有排队消息**，确认按钮会被禁用；请先停止生成或等待完成。**在本次 Host 启动后打开过的会话也可以直接删除**：DSH 0.3.0-rc.4 会在 Host 进程里保留已恢复的 Agent（释放客户端引用或归档并不会销毁它），所以删除流程不再等 Agent 消失。客户端先通过 DSH 官方 archive/navigation 路径关闭/归档当前视图（其他视图中的同一会话也会先归档）；Host 再确认空闲、执行 archive 门禁、flush 缓冲、关闭该会话的 persistence writer 并等待关闭，随后移除内存中的 Agent/Session 注册，最后才搬移或永久删除文件。列表行随后消失，无需重启 DSH。确认框不会再因为“内存里还有 Agent”而显示“在其他视图中打开”的提醒——那并不代表真的有另一个视图开着；空闲时直接确认删除即可，只有运行中/排队中才会禁用并提示。
4. 如果当前 DSH/后端拿不到可验证的 writer 关闭接缝（例如未来 rc 改动），Host 不会冒险搬移，也不会继续报“还在一个视图中打开”：会话保持归档门禁，删除被记为待处理（`pending.json`），在**下次启动 DSH** 时自动完成。回收站面板会明确列出这些待处理会话；Toast 也会说明是“已归档；下次启动完成删除”，不会谎称已进入回收站。
5. 侧边栏底部的 **回收站**（带数量）打开 **会话回收站**：
   - **恢复**：把原目录移回原位置，恢复原项目中的相对位置以及删除前的归档/置顶标记。
   - **永久删除**：二次确认后删除该回收站条目。
   - **清空回收站**：二次确认后清空全部条目。
   - 若回收站目录被外部破坏（清单缺失/无效），会显示为「损坏的回收站条目」，只能移除，不会使整个面板崩溃。
6. 正常的移到回收站、永久删除、清空回收站成功后不再弹 Toast；结果直接体现在侧边栏和回收站列表里。只有需要解释的异常状态（延迟到下次启动、投影缓存警告、部分失败）才显示警告提示，其中延迟删除的警告里仍有「查看回收站」入口。

**恢复时的位置规则**：原项目还在时，按删除那一刻记录的 `sessionIds` 快照找到目标位置之前最近的、仍存在的后继会话，插到它前面；若没有合适锚点则恢复到末尾/项目首位。置顶只恢复「已置顶」状态，若同时有其他置顶会话，置顶列表内部的先后顺序可能变成最近置顶优先（DSH 的公开 `pinSession` 只支持前插）。

### 编辑并重新发送

1. 把自己的鼠标移到一条**你发送的普通用户消息**上（或聚焦动作行），点击复制/分支按钮旁边的铅笔按钮 **编辑并重新发送**。
2. 点铅笔后直接进入聚焦好的紧凑编辑框，原文已预填、光标在末尾，可直接修改。按 `Enter`（或 `Ctrl/⌘+Enter`）保存并重发，`Shift+Enter` 换行，`Esc` 取消。不再显示成堆的说明框；只在编辑框下方保留一行简短范围提示：“仅修改对话；不回滚文件、命令、附件、Goal 或计划。”
3. 确认后：
   - 这条消息以及它之后的全部轮次从当前会话与模型上下文中隐藏（不是变暗、不是新会话）。
   - 修改后的文本作为新的用户消息进入**同一个会话**并重新生成。
   - 会话 ID、标题、侧边栏位置不变；原始日志仍保留旧记录供审计（append-only）。
   - 旧轮次的隐藏状态来自日志里的替换标记，刷新、重连和分页后仍保持隐藏；不会靠 localStorage。
4. 若新文本与原文相同，也允许提交——相当于一次「原地重试」。

#### 首版限制（会明确拒绝，不会偷偷降级）

- 只支持**纯文本**的普通用户消息；带图片、文件的消息不显示编辑按钮，Host 也会拒绝。
- 只支持**开启某个已完成轮次**的那条用户消息；运行中的轮次、排队消息、轮次中途的 steering 消息、Goal 轮等不支持。
- 会话必须**空闲**（`agent.status === 'idle'` 且 `nextTurn`/`nextStep` 队列为空）。
- 会话不能有 **active Goal**；请先暂停或清除 Goal。
- 一次只能有一个编辑操作；同一会话重复点击会被拒绝。
- **不会回滚文件、Git、终端命令、附件、Goal、计划、todo 或其他副作用。** 编辑框下方用一行简短提示明确写出（不再用多个提示框重复说明）。
- 如果替换标记已经写入，但模型请求在接纳新消息前失败，旧上下文仍会保持隐藏；插件会把新文本保留为一条用户消息，并在弹窗/错误提示中如实说明「已改写但未能发出」，不会假装什么都没发生。

## 配置

在 profile 的 `cordis.patch.yml` 里改 `conversation-kit` 条目（或通过插件配置页，如果当前 DSH 版本显示）：

```yaml
- id: conversation-kit
  name: 'dsh-conversation-kit'
  config:
    trashRetentionDays: 0   # 默认 0 = 关闭自动清理。>0 时：启动或打开回收站时删除超过 N 天的回收站条目（不可撤销）
```

- `trashRetentionDays`：整数 `0..3650`。`0` 关闭自动清理（默认，推荐先保持 0）。开启后，超过期限的回收站条目会在**下次 Host 启动**或**用户明确打开/重试会话回收站**时被永久删除，没有额外确认。后台数量刷新、重连和页面重载不会触发清理。
- 其余行为没有魔法开关；首版故意不提供自动删除已打开会话、自动还原文件等危险选项。

## 数据与安全

- **存储位置**：`$DSH_HOME/trash/dsh-conversation-kit/sessions/<时间戳>-<sessionId>-<随机后缀>/`
  - `manifest.json`：标题、删除时间、大小、原相对目录、原项目快照、归档/置顶状态等；
  - `session/`：原会话目录整体搬移（`session.v4.jsonl.zstd` / `session.v4.jsonl` 等）。
- **延迟删除记录**：`$DSH_HOME/trash/dsh-conversation-kit/pending.json`（仅在 writer 关闭接缝不可用或搬移中断时出现；包含会话 ID、标题、模式、原归档/置顶状态与原因）。Host 启动时会优先处理它；成功搬移后进入正常回收站，永久模式则直接删除。
- 移动使用同卷 `rename`；先在 `.staging-*` 目录写清单并搬入会话，再原子改名到最终条目目录。启动时会尽量恢复被崩溃打断的 staging 条目。
- **接口**：只注册 DSH 已鉴权的同源 `POST /api/conversation-kit/*` 路由；DSH 的 `connection.fetch` exact route 只允许 `owner` principal，并受 DSH 的 Origin/Host/同源检查保护。不监听新端口、不向外发网络请求。
- **没有 Agent 工具**：模型/子代理不能调用删除、恢复或编辑历史。只有登录桌面端的所有者通过 UI 才能触发。
- **路径防护**：校验会话 ID 字母表；从 `sessionPersistence.stat()` 拿位置并做真实路径 containment、目录名与 session id 对应、常规文件、拒绝符号链接/junction 逃逸；回收站清单严格校验；所有变更操作串行。
- **永久删除的范围**：删掉会话目录、回收站条目、DSH 工作区/归档/置顶引用、投影缓存及其文件，并通知列表移除。**不是磁盘取证级安全擦除**；不会动工作区文件、Git、共享附件、备份或其他插件的数据。
- 更完整的威胁边界与保留数据说明见 [SECURITY.md](SECURITY.md)。

## 实现概览

```text
index.js                      Host 入口：读取 Config，注册 7 条鉴权 Fetch 路由
src/host/edit.js              原位编辑状态机、真实循环钩子、surface 替换与失败恢复
src/host/trash.js             回收站搬移/列出/恢复/永久删除/清空/staging 恢复
src/host/session-fence.js     rc.4 writer 关闭/内存 Agent+Session 摘除；不可用时交由降级路径
src/host/paths.js             DSH_HOME 路径、ID/清单/相对路径校验
src/host/config.js            trashRetentionDays 的 standard-schema 校验
src/host/errors.js            稳定错误码与 HTTP 状态
client.js                     单个浏览器模块：原生日志可见性层、槽位组件与样式
locale/*.json                 插件管理器的中英元数据与详情页声明
docs/DETAIL*.md, preview*.svg 详情页单图；icon.svg 插件图标
test/                         真实 agent loop、JSONL 回收站、React DOM、可见性单元测试
```

### 原位编辑为什么不是 fork

DSH 的 `Session` 日志只追加。插件不会改日志文件，也不自己开 turn：

1. `message.edit` 先做零副作用的只读预检：live agent、idle、队列为空、无 active Goal、目标在当前 surface、是普通 `user/message`、纯文本、其 turn 已完成且是轮次的首个输入。
2. Host 调用 `agent.followup(newMessage)` 让 DSH loop 正常开下一个 turn/step；插件只登记一个会话级操作。
3. `agent/pre-step` 确认被 claim 的就是这次编辑消息，且没有别的消息混入。
4. `agent/request` 在 `step/start` 已打开、新用户消息尚未落盘时，追加一条空内容的 `system/message` replace，范围从目标消息到当时 surface 末尾，`sourceEventSeqs` 恰好覆盖被遮蔽的全部节点。随后正常返回；DSH 自带的 system prompt 重建逻辑会修补被替换掉的 system 节点，并因内容代次变化让 request header 以 `reason: 'series'` 开启新请求序列。
5. loop 随后把改后的 `user/message` 追加到同一日志，调用模型；会话 ID、标题、Workspace 位置与 turn 计数全部继续由 DSH 掌管。
6. 客户端侧：`uiConversation.events.register` 注册一个只匹配 `conversation-kit-edit:` 前缀替换事件的隐藏节点，带 `{target, marker}` 切点；对 `uiConversation.views` 的 Chat builder 做一个薄包装，把切点 `[target, marker]` 内的节点标成 `visibility: 'hidden'`（这是 DSH Chat builder 本身就支持的官方节点可见性语义），从而一起退出 Turn 导航、分组与时间线。被撤回的 `turn-process` 汇总节点也会整轮隐藏。

旧的原文依然在 append-only 原始日志里，只是不再属于当前 surface/模型上下文。因此「隐藏」不是删除；日志审计/导出仍能看到旧记录。

### 回收站为什么能恢复

- 移动前保存目标项目的 `sessionIds` 顺序快照、原归档/置顶状态、原会话相对目录。
- 移动后通过 `workspaceRegistry` 的公开方法（`Workspace.detachSession`、`unpinSession`、`unarchiveSession`）清理引用，从不手改 `workspace.json`。
- 清除 `sessionProjectionCache` 的内存表项与磁盘文件（并留足最长 ~600ms 的复删窗口，防止 `session/disposed` 的最终 checkpoint 在删除后又写回）。
- 恢复时检查目标 ID/目录不冲突，移回原位置，重新 `attachSession` + `insertSessionBefore`，再按原样恢复归档或置顶，尝试通知 `api-session/added`。客户端还会刷新会话列表。

### 打开过的会话为什么也能删

DSH 0.3.0-rc.4 的 `dsh-api-session-controller` 只取 `ctx.agents.resume(...).agent` 并丢弃 `AgentHandle`，所以 Client 关闭视图/归档不会销毁 Host Agent；它会留在当前 Host 进程直到重启。旧实现用 `sessions.get(id)` / `agents.get(id)` 等待 Agent 消失，导致凡是在本次 Host 里打开过的会话都会 5 秒超时。

现在的顺序是：

1. 准入仍要求 Agent `idle`、`nextTurn`/`nextStep` 队列为空；运行中/排队中返回 `SESSION_BUSY`，不动文件。
2. 在归档门禁生效后 flush 会话；记录原项目、归档、置顶状态。
3. 通过 `fenceLiveSession` 关闭该会话所有写句柄并等待 `close()`/`closeCompletion()`，确认 `writers`/`openHandles` 里不再有该会话的写句柄；随后从 Agent 注册表摘除该 Agent，并从 Session store 摘除 Session（会发出 `session/disposed` → `api-session/removed`，列表中不再出现，旧 Agent 也无法再向已分离的 Session append）。
4. 只有以上步骤全部成功才 `rename` 会话目录。旧 Agent 壳可能仍由 DSH loop 持有到 Host 退出，但已不能按 ID 解析、不能写入、也不能被恢复后的会话复用。
5. 若第 3 步任一接缝不可用/关闭失败，则回滚暂存并写入 `pending.json`；归档门禁保留，回收站面板显示待处理，下次启动时在没有旧 Agent 的新 Host 中完成删除。

## 验证情况

### 已在本机验证（DSH Desktop 0.3.0-rc.4，2026-12-20）

- **插件加载**：`dsh-conversation-kit` 的 Host fiber 为 `active`；官方 `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4` 已安装且 fiber `active`。Host/Client 槽位在运行中的 Client 注册表可见：`sidebar.workspaces.session.menu.item`、`conversation.chat.user-actions`、`sidebar.footer.action`、`shell.overlay` 均有本插件 occupant。
- **真实桌面窗口验收**：用户在运行中的 DSH Desktop 窗口实际使用了已安装插件。这次验收暴露了“已打开会话无法删除”的 bug，并促成“其他视图”误导提醒、编辑弹窗提示过多、编辑/删除成功 Toast 冗余等修复。
- **真实界面截图**：由安装后的最终版本在运行中的 DSH Desktop 窗口截取（`docs/screenshots/edit-dialog.png`、`delete-confirm.png`、`trash-panel.png`）。演示会话是临时创建的；截图过程中没有改动目标样本会话的数据。
- **真实 DSH AgentLoop（非 mock 接口的假 loop）**：`test/edit-real-loop.test.mjs`——真实 `SessionStore`、projection、system prompt、tools、AgentRegistry、AgentLoop、真实 `agent/pre-step`/`agent/request` 生命周期；仅替换模型流为脚本化 adapter。覆盖：
  - 编辑最后一条、首条、中间一条消息；
  - 新 turn 号 (`4`, `5`…)、同一会话 ID、原日志保留旧消息；
  - 当前 surface 仅保留改后的消息，模型请求里不再出现旧消息与其后所有轮次；
  - 连续第二次编辑且切点叠加；
  - 目标/图片/空文本/非法请求零事件拒绝；
  - 生成中拒绝编辑（`SESSION_BUSY`）、active Goal 拒绝；
  - `validateSessionLog` 校验通过、`request/header` 新 series、system prompt 被正确重建。
- **真实 JSONL 持久化 + 回收站（保留真实 Host Agent）**：`test/trash-integration.test.mjs` 用真实 `@deepseek-ai/dsh-session-persistence-jsonl`、真实 AgentLoop/AgentRegistry/SessionStore 和内存中的 Workspace 服务替身；测试会话通过真实 `ctx.agents.create` 打开并**不调用 `handle.dispose()`**，直接调用 `session.trash`，覆盖：本次 Host 打开过的会话直接删除（不进入 pending）、写句柄归零、Agent/Session 注册摘除、无幽灵会话、恢复后可用真实 `ctx.agents.resume` 重新打开并继续对话、立即永久删除、空会话、运行中拒绝；另覆盖到期保留清理、原项目顺序、归档与置顶状态、投影缓存清理、`api-session/removed`、恢复冲突、损坏条目、路径穿越拒绝。还有一条独立回归：隐藏 writer 接缝时返回 `pending:true`、保留文件与归档门禁，模拟下次 Host 启动后 `processPendingDeletions` 完成搬移并恢复。全部通过。
- **客户端逻辑**：`test/client-visibility.test.mjs` 验证切点隐藏、多切点、增量 marker、`turn-process` 整轮隐藏、仅匹配本插件 marker 节点、纯文本目标识别；`test/client-ui.test.mjs` 在 jsdom + React 19 下挂载真实组件并验证：删除确认/二次确认、运行中/排队禁用、错误本地化、编辑弹窗直入聚焦编辑器/仅一行范围提示/`Enter` 保存/`Shift+Enter` 换行/提交态/已提交失败提示、回收站列表/恢复/永久删除/清空/损坏条目/空态/加载态/重试、底部入口宽/窄布局、用户消息铅笔按钮的显示与禁用、菜单项和 Toast。
- **已发布版本**：GitHub [仓库](https://github.com/LWS-66/dsh-conversation-kit) 与 [v0.1.0 Release](https://github.com/LWS-66/dsh-conversation-kit/releases/tag/v0.1.0)；npm [`dsh-conversation-kit@0.1.0`](https://www.npmjs.com/package/dsh-conversation-kit)（`latest`）；GitHub Actions [CI](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml) 在 Windows 的 Node 22.x / 24.x 上通过。发布用的临时 npm token 已撤销。

### 尚未完成或未验证

- **正式像素验收**：已附真实运行截图，但浅/深主题对比度与窄侧栏几何尺寸没有做正式测量；截图仅展示中文界面与默认主题。`docs/preview*.svg` 仍是原创示意插画，**不是运行截图**。
- **官方 sidechat 页面内的编辑全流程**：sidechat 已安装并 active；本插件的共用槽位/Chat 包装逻辑预计兼容，但没有在真实 sidechat 标签里完成点击级端到端验收。
- **真实桌面 profile 上的跨重启恢复**：逻辑已在真实 JSONL 持久化 + 临时目录中验证；但在用户现有 desktop profile 里做重启后再恢复/编辑的整轮验收尚未做，避免触碰用户已有会话。这里的临时目录测试使用独立 `DSH_HOME`，不是 DSH 的 `desktop` profile。
- **点击删除已打开会话的自动化**：Host 侧“保留真实 Agent 后删除/恢复/重新打开”已由自动化覆盖，删除也在真实窗口验收中被实际使用；但 `uiWorkspace.archiveSession` → Host 这条链路没有自动化点击测试。若该组合在真实窗口出现异常，请把 DSH 日志与现象告诉维护者。
- **搜索索引与真实页面冷恢复**：投影缓存删除已在测试中验证；`session-query-sqlite` 搜索索引由 DSH 在下次查询时自动核对，未做真实搜索端到端验证。编辑切点在真实 loop 的日志/surface 层和 jsdom 组件测试中验证；真实浏览器中的刷新/重连/分页后隐藏表现随视觉验收一起待确认。
- **POSIX / macOS / 其他 DSH 版本**：未测试。

## 开发与测试

```sh
cd dsh-conversation-kit
npm ci
npm test
```

`npm test` 使用 Node 内置 `node:test`，不需要构建步骤：

- `test/edit-real-loop.test.mjs`：真实 DSH 0.3.0-rc.4 AgentLoop 下的编辑测试；
- `test/trash-integration.test.mjs`：真实 JSONL 持久化 + 回收站生命周期；
- 其中保留真实 Host Agent（不手动 dispose）验证已打开会话可删除；另覆盖 writer 接缝不可用时的 `pending` 降级与下次启动完成；
- `test/client-visibility.test.mjs`：编辑切点隐藏包装与 marker 节点；
- `test/client-ui.test.mjs`：jsdom + React 19 真实组件交互；
- `test/client-actions.test.mjs`：客户端 action 状态机与模拟同源 API（回收站警告/部分失败提示、归档释放与回滚）；
- 其余纯模块测试覆盖配置、路径/清单校验等。

`npm test` 会在系统临时目录建独立 `DSH_HOME`，不会读写你的真实会话或回收站。

## 已知限制（汇总）

- DSH 0.3.0-rc.4 专用；升级 DSH 可能破坏内部接缝。
- 编辑只针对纯文本、已完成轮次的首个普通用户消息；图片/附件/steering/运行中/Goal 活跃时拒绝。
- 编辑不回滚文件、Git、终端命令、附件、Goal、计划、todo 或其他副作用；不改标题/ID/位置，因此也不会"清理"旧标题。
- 原始日志仍在，编辑不是抹除历史；永久删除不是安全擦除。依赖原始日志全量折叠的全局用量/统计、导出与审计视图可能仍包含被隐藏轮次的数据；当前会话视图、Turn 导航和模型上下文不会包含它们。
- 置顶条目恢复时内部排序可能不保真（归档/置顶状态本身会恢复）。
- 自动清理默认关闭；开启后到期条目会无确认永久删除。
- 删除已打开会话依赖 rc.4 的 persistence/Agent/Session 内部接缝（已做能力探测）；接缝不可用时进入 `pending.json` 等待下次 Host 启动，不会立即删除。待处理条目当前没有单独的“取消待删除”按钮。
- 被删除会话的旧 Agent 壳可能仍由 DSH AgentLoop 持有到 Host 退出（没有公开的同步销毁入口）；它已从注册表与 Session store 摘除、写入句柄已关闭，不能继续写入或被重新打开。重启后彻底消失。
- 官方 sidechat 仍是实验性官方包；其本身的限制见其 npm README。

## 许可与致谢

原创实现，MIT 许可。第三方社区项目的设计启发与许可提示见 [NOTICE.md](NOTICE.md) 与 [LICENSE](LICENSE)。
