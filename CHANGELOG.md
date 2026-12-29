# 0.9.2

- **适配 DSH `0.4.0-rc.1`（构建基线抬到 `0.4.0-rc.1`，运行时下限仍是 `>=0.1.7-0`）。**
  这一版有两处变更会让插件**在旧宿主上照常工作、在新宿主上静默失效**，两处都用特性探测修掉，
  **不抬下限**（`0.1.7-0` 起的 harness 仍可安装）。

- **`timer` 服务改名成 `std:timer` → 插件整块不激活（最隐蔽的一处）。** `cordis-plugin-timer@1.4.0`
  （随 `0.4.0-rc.1` 发布）把服务 id 从 `timer` 改成 `std:timer`，而 cordis 的 `inject` 按服务 id
  **精确匹配**。本插件 `inject` 里写着 `'timer'`，于是 fiber 永远停在 `pending`：profile 里 bundle 是
  `enabled` + `installed`（`plugin_manager` 也报 `enabled: true`），但 `fiberPhase: "pending"` ——
  16 个 `session_bridge_*` 工具、HTTP 路由、设置页、★ 收藏**全部不存在，而启动日志不报任何错**。
  （实测证据：同一 profile 其余 282 行插件都是 `active`；最小复现里 `inject: ['timer']` 在
  `std:timer` 注册前后都不触发 `apply`，换成 `inject: ['std:timer']` 立即触发。）
  修复：**不再注入 timer 服务**，改由新增的 `src/scheduler.ts` 的 `timerOf(ctx)` 按能力取用 —— 上下文里
  有 cordis 混入的 `ctx.setInterval` 等 helper（其存在与否与服务 id 无关，且随 fiber 释放）就用它，
  缺失时回退全局定时器；插件本来就在 `ctx.effect` 里 dispose，两条路径都不泄漏。老宿主不受影响
  （插件从未真正调用过 `ctx.timer`，只用过混入的 helper）。

- **`Workspace.path` 移除 → 按 workspaceId / cwd 建会话拿不到目录。** `0.4.0-rc.1` 的 `Workspace`
  不再带 `path`：记录本身不命名目录，目录改由 `defaultEnvironmentId` 指向的 environment 表达
  （`workspaceRegistry.environments.mainDirectory(id)`）。原实现两处直接读 `ws.path`，在新宿主上
  `resolveTargetCwd` 会返回 `undefined`（`session_bridge_create` / `send` 的 `workspaceId` 路径），
  `workspaceByPath` 则永远匹配不到（新建会话落到“未分组”，结果里的 `workspaceId` 字段始终缺失）。
  修复：新增 `workspaceDirectory(ctx, workspace)` —— **先读旧的 `path`、再读新的
  `environments.mainDirectory(defaultEnvironmentId)`**，都拿不到返回 `undefined`（`mainDirectory` 对
  未知 environment 会抛错，已就地 catch，不让异常冒泡进工具调用）；两处调用改用它。

- **构建基线与运行中的 harness 对齐。** devDependency 的 14 个 `@deepseek-ai/dsh*` 抬到
  `>=0.4.0-rc.1`，`cordis` → `@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/schemastery` → `3.21.0`
  （`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 同步补 `schemastery@3.21.0`）。peer 声明不变：
  8 个 DSH peer 与 `engines.dsh` 仍是 `>=0.1.7-0`，`cordis: ^4.0.0-rc.7` / `schemastery: ^3.18.4`
  均被新版本满足。`pnpm check:compat` 现在报 “type-checks against installed dsh 0.4.0-rc.1” 且产物
  内联版本一致。

- **回归守卫**：新增 `scripts/test-compat-shims.mjs`（已接入 `pnpm test`），钉住三件事 —— 定时器 helper
  优先 / 全局兜底、workspace 目录的新旧两条来源（含 `mainDirectory` 抛错与空串），以及
  **`src/index.ts` 的 `inject` 数组不得再出现 `'timer'`**（避免下次有人“顺手补回去”）。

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