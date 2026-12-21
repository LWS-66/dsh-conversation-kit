# 安全说明

## 信任边界

DSH 会话工具箱在 `/api/conversation-kit/*` 下注册了精确匹配的同源 **Host Fetch 路由**。DSH 的鉴权 Connection 只允许 Host **owner** principal（`Peer.principal.kind === 'owner'`）访问这些路由，并执行正常的浏览器来源检查，包括相同 authority、拒绝跨站请求和签名会话 Cookie。插件不会自行监听端口、发起网络请求，也不会把会话数据发送到其他地方。

插件特意**不提供 Agent 工具，也不开放 Remote-access 端点**。AI Agent 不能通过本插件移动会话到回收站、恢复会话或编辑历史。这些 API 仅供已登录的所有者通过 DSH UI 使用。

## 输入与路径检查

- 会话 ID 必须符合保守的不透明 ID 字符集；回收站条目 ID 只能是单个路径段。
- 会话文件位置取自 DSH 的 `sessionPersistence.stat()`，随后检查其真实路径是否位于 `$DSH_HOME/sessions` 内、直接父目录是否以会话 ID 命名、日志是否为普通 JSONL 文件，以及是否存在符号链接/junction 逃逸。
- 回收站清单在恢复或搬移前都会经过 JSON 校验，包括 schema、ID、相对目录段、大小边界和时间戳。
- 延迟删除记录（`trash/dsh-conversation-kit/pending.json`）会校验会话 ID、模式、标题和保存的 Workspace/状态快照；它们只从插件自己的回收站目录读取，并以原子方式和仅所有者权限写入。
- 只有完全由普通文件和目录组成的会话目录才会被搬移；发现链接或特殊文件时会拒绝操作。
- 投影缓存文件只使用经过校验的会话 ID，并限制在预期的缓存目录内。
- 请求正文必须是 JSON，大小限制为 512 KiB；Host 在使用所有输入前会重新校验。
- 回收站变更操作串行执行；编辑操作按 Agent 隔离，每个会话同时只能进行一个操作。

## 删除会移除什么，不会移除什么

**移到回收站**会把 DSH 会话目录移动到 `$DSH_HOME/trash/dsh-conversation-kit/sessions/<entry>/session/`，写入清单，解除 Workspace 成员关系，清除归档/置顶引用，删除投影缓存记录/文件，并要求客户端列表移除对应行。对于当前 Host 进程中打开过的会话，同一操作还会先通过 README 所列的 rc.4 接缝关闭并等待 persistence writer，再隔离内存中的 Agent 和 Session 注册，使旧 Agent 无法写入或重新打开已经搬移的日志。**永久删除**和**清空回收站**会删除回收站目录及清单。如果 writer 无法安全关闭，则不会搬移任何文件：会话保持归档，待处理记录会在下次 Host 启动时完成。

永久删除只是逻辑上移除 DSH 自己管理的数据，**不保证安全擦除**，也不会修改：

- 工作区文件、仓库、Git 历史或分支；
- `$DSH_HOME/attachments` 或其他位置的共享附件数据；
- 操作系统备份、快照、文件系统日志，以及此前由用户导出或复制的文件；
- 无关第三方插件或日志保存的数据。

## 会话编辑

编辑会保留 DSH 的 append-only 日志：原始消息和后续轮次仍留在原始审计记录中，surface replacement 则把它们从当前模型可见的 surface 中移除。这是有意设计，也是 DSH compaction 的工作方式。它**不是内容抹除工具**，不会擦除原始会话历史，也不会回滚文件、Git 状态、命令或附件。

## 安全问题反馈

请通过 GitHub 仓库的 Security Advisory 渠道私下报告安全问题，不要在公开 Issue 中披露。
