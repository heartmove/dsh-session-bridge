# Unreleased

- **修复 DSH `0.4.0-rc.1` 下插件停在 `pending (waiting for service: timer)`（Issue #9）。**
  `0.4.0-rc.1` 把 timer 服务键从 `timer` 改为 `std:timer`，且新 timer 的
  `interval` / `timeout` 返回 disposer，不再有 `clearInterval` / `clearTimeout`。直接把 `inject`
  换成 `std:timer` 会丢掉旧宿主，所以监控与自动归档改为使用进程内 Node 定时器（`src/timers.ts`
  的 `TimerScheduler` / `systemTimers`），并从 `inject` 中彻底移除 timer 服务依赖。
  `systemTimers` 对句柄调用 `unref()`，不会拖住测试进程；监控停止与插件卸载仍由既有 `ctx.effect`
  清理 interval 和延迟的首轮归档。**运行时下限仍是 `>=0.1.7-0`，不抬也不设上界。**

- **修复同一版本的第二个不兼容：`Workspace.path` 被移除。** `0.4.0-rc.1` 的 `Workspace` 只剩
  `defaultEnvironmentId`，目录要经 `workspaceRegistry.environments.mainDirectory(id)` 读取；
  `pnpm check:compat` 在 `src/core.ts` 的 `ws.path` 两处报 TS2339。新增 `workspaceDirectory()`
  双路径读取：旧宿主读 `workspace.path`，新宿主读默认 environment 的 mainDirectory；
  `resolveTargetCwd`（显式 `workspaceId`）与 `workspaceByPath`（按 cwd 反查）都改走它。
  无法解析目录时，`resolveTargetCwd` 报 `workspace has no directory: <id>`，不再返回 `undefined`。

- **回归与验证。** 新增 `scripts/test-plugin-timers.mjs`（`inject` 不含 `timer` / `std:timer`、
  全局定时器可清除且已 `unref`）与 `scripts/test-workspace-directory.mjs`（旧 `path`、0.4
  default environment、环境缺失三种路径）；`test-monitor-loop` 证明监控使用注入的 scheduler 而非
  `ctx.setInterval`；`smoke-bundle` 的 ctx 桩不再提供任何 timer 方法，并在两次 apply + 卸载后断言
  每小时 interval 与延迟首轮 timeout 均被清除。`pnpm typecheck` / `pnpm test` / `pnpm build` /
  `pnpm smoke` / `pnpm check:compat`（针对安装中的 DSH `0.4.0-rc.1`）全绿；在隔离 `DSH_HOME`
  安装本包 tgz 后用 DSH `0.4.0-rc.1` 启动 Web，日志不再出现 pending / did not activate，
  认证后 `GET /session-bridge/settings` 返回 200，smoke 确认产物注册 16 个工具。

# 0.9.1

- **适配 DSH `0.2.3-alpha.4`（构建基线抬到 `0.2.3-alpha.4`，运行时下限仍是 `>=0.1.7-0`）。**
  这一版日志里点名的四处破坏/变更都逐条核过，能在旧宿主上继续工作的就做特性探测或放宽类型，
  **不抬下限**（`0.1.7-0` 起的 harness 仍可安装）。

- **`dsh-session` 拆包 + `Session.create` 移除（测试侧修复）。** `0.2.3-alpha.4` 把 `dsh-session` 拆成
  库 + `@deepseek-ai/dsh-session-store`（提供 `ctx.sessions`）与 `@deepseek-ai/dsh-session-data`
  （数据层），并移除 `Session.create` / `SessionStore.create` / `SessionStore.fork`（改为
  `ctx.sessionData.create` → `Session.fromData`；见官方
  `docs/upgrade-guide/v0.2.3-alpha.3/session-construction-data`）。本插件 `src/` 只从 `dsh-session`
  取**类型**（`Session` / `SessionEvent` / `SessionId`），运行时走 `agents.create()` / `agent.followup()`，
  所以**源码不受影响**；唯一用到 `Session.create` 的是 V3→V4 迁移回归 `scripts/test-v4.mjs`，已改成新
  三层构造：`checkSessionLog`（校验并冻结日志）→ `ArraySessionData`（可写数据）→
  `Session.fromData(data, { mode: 'restore' })`（恢复语义，仍会补 `session/end-seed` 生命周期标记，
  断言逐条保持：`maxSeq` 6→7、`foldMessages` 末段 seq 5、`openTurn=false`）。为此新增两个**仅构建/测试用**
  的 devDependency：`@deepseek-ai/dsh-session-data`、`@deepseek-ai/dsh-session-store`（不进 peer，
  不改变运行时承诺；`@deepseek-ai/dsh-session` 仍是唯一相关的 peer）。

- **`SessionOrigin` 从 `'subagent'` 扩成 `'subagent' | 'side'`（侧边会话）。** `session_bridge_find`
  的结果类型 `BridgeFindItem.origin` 与交接清单 `BridgeDescendantInfo.origin` 原先钉死 `'subagent'`，
  新宿主上直接类型检查失败（实测 `pnpm typecheck` / `pnpm check:compat` 报 TS2345）。现改为
  `'subagent' | 'side' | (string & {})`：已知值仍有补全，上游再新增来源时也能原样透传（live 与持久化
  两条路径都覆盖）。同时**自动归档把 `'side'` 与 `'subagent'` 一并跳过**——侧边会话是从主会话派生的
  实验特性，不是主会话，自动归档不该替用户把它从会话面板里藏掉；报告新增 `skipped.side` 计数键。
  回归：新增 `scripts/test-tools-find.mjs`（3 例：live 路径保留 `'side'`/`'subagent'`、离线路径保留
  `'side'` 与未知未来来源、`liveOnly` 只裁持久化半）；`scripts/test-auto-archive.mjs` 增加 `'side'` 跳过断言。

- **Cordis `ctx.emit()` 改为“跑完全部监听器再抛 `AggregateError`”。** 宿主的 `session/created` /
  `session/disposed` 都经 emit 派发，于是 `agents.create()`、`workspaceRegistry.archiveSession()` 失败时
  抛出的可能是一个 message 只有 `one or more listeners of event "session/created" failed` 的聚合错误，
  真正原因藏在 `.errors` 里。新增 `src/errors.ts` 的 `describeError()`：递归展开 `AggregateError`、去重后
  用 `; ` 连接，空 `.errors` 退回自身 message；非聚合错误**文案完全不变**（旧宿主行为不变）。已接入
  create/resume/read/archive/unarchive、自动归档报告、监控循环转移、模型选择安装失败等用户可见路径。
  回归：`scripts/test-bridge-core.mjs` 增加嵌套聚合错误用例。

- **构建基线与运行中的 harness 对齐。** devDependency `cordis` → `@deepseek-ai/cordis@4.2.0-alpha.3`、
  `@deepseek-ai/schemastery` → `3.20.0-alpha.3`（原先 4.0.6-alpha.2 / 3.18.6-alpha.2 是上一版 harness 的
  组合）。`pnpm check:compat` 的 provenance 现在两条都「matches the installed harness」（cordis 不再报
  drift 提示）。peer 声明不变（`cordis: ^4.0.0-rc.x`、`schemastery: ^3.18.4`）。
  按 CI 的真实策略（`--frozen-lockfile --config.minimumReleaseAge=1440`）本地复现后，
  `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 补 8 项：cordis 线的
  `cordis-plugin-group/include/loader@1.2.0-alpha.3`、`cosmokit@1.10.0-alpha.3`（钉版本 + `||`），
  以及 DSH 的 `dsh-error`、`dsh-native-command`、`dsh-session-data`、`dsh-session-store`（只写包名）。

- **顺带核对但无需改动**：工具定义新增的可选 `environment` 声明（未使用，非破坏性）；客户端
  React 模块加载方式调整（本插件仍只 `require('react')`）；目录选择器/用户操作扩展槽（未使用）；
  四个客户端投放面 `ctx.contextMenus`、`contextMenu.icon`、`sidebar.session.row.trailing`、
  `settings.section(.icon)` 在 `0.2.3-alpha.4` 的 client bundle 里实测仍存在；
  `session/created` 公告完成前会话只读（桥只走 `agents.create()` / `agent.followup()`，不受影响）。

- **验证**：`pnpm typecheck` / `pnpm check:compat` / `pnpm test` / `pnpm build` / `pnpm smoke` 全绿；
  另在干净目录复现了 CI 的 `pnpm install --frozen-lockfile`（含 24h 供应链策略）+ `pnpm build` +
  `pnpm test`（`scripts/build.sh` 的 junction 会掩盖 TS2742，必须用干净安装验）；
  用运行中 harness 的 `evaluatePluginCompatibility` 求值本 manifest：`0.2.3-alpha.4` **ACCEPTED**；
  发布前复验时运行中的 harness 已升到 `0.3.0-rc.1`，同一 manifest 同样 **ACCEPTED**，且
  `pnpm check:compat` 对 `0.3.0-rc.1` 的类型检查也通过（内联版本仍为 0.2.3-alpha.4，属允许的 drift）。
# 0.9.0

- **修复 `session_bridge_segments` 的 `limit` 不生效（用户反馈）。** 处理函数算了 `limit` 却没有使用它：
  `segmentsSince()` 的结果整份返回，长会话（一百多段）一次调用把全部段落塞进上下文（可达几万 token）；
  且 `nextCursorSeq` 取的是全量最后一段，`sinceSeq` 分页实际上翻不动。现在按"游标向后翻页"的语义取
