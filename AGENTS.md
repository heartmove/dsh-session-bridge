# AGENTS.md — dsh-session-bridge 开发约束

面向在此仓库工作的 agent（和未来的自己）。**第一条是硬性规则，改动前必读。**

---

## 1. 硬性规则：DSH 依赖只允许声明「下限」，必须向后兼容

本插件必须能装在 **`0.1.7-0` 及之后的任意 DSH 上**（含 `0.2.0-rc.1`、`0.2.0-rc.2`、`0.2.1-rc.1`
以及未来的 `0.3.x` / `1.x`）。为此：

> **所有 `@deepseek-ai/dsh*` 的 `peerDependencies` 只能是 `>=x.y.z` / `>=x.y.z-pre` 形式的下限范围；
> 同时 `package.json` 的 `engines.dsh` 必须声明同一条下限（它在 `0.2.1-rc.1` 起单独裁决）。**

- ✅ `">=0.1.7-0"`、`">=0.2.0-rc.1"`
- ❌ `"^0.1.7-0"`（= `>=0.1.7-0 <0.2.0`，**会锁死 minor**）、`"~0.1.7-0"`、`"0.1.7-0"`（精确）、
  `">=0.1.7-0 <0.3.0"`、`"0.1.7-0 || 0.2.0-rc.2"`、`"workspace:*"`

`cordis` 是独立发版，不参与该闸门，保持 `"^4.0.0-rc.x"` 即可（它不是 `@deepseek-ai/dsh*`）。

### 为什么（不要重犯 0.4.0 的错）

harness 在安装与启动时都会跑闸门
`evaluatePluginCompatibility(manifest, exemptions, runtimeVersion)`
（`@deepseek-ai/dsh-app-boot`，即 `lib/types/plugin-compatibility.js`）。**它读的是插件自己的
`package.json`**（`dsh.plugin.json` 在整个 0.2.x 里没有任何读取方，见下方「配套要求」）。

闸门的判据在 `0.2.1-rc.1` 变了（官方发布说明「其他变更」原文：*第三方插件的版本兼容性优先按
`engines.dsh` 判断；未声明时沿用原有规则。插件作者需检查声明是否覆盖支持的 DSH 版本*）：

```js
// ① 声明了 engines.dsh 就只由它裁决，peerDependencies 全部忽略
if (Object.hasOwn(engines, 'dsh')) return satisfies(runtime, engines.dsh) ? {} : { 'engines.dsh': engines.dsh }
// ② 没有 engines.dsh 才逐个比对 @deepseek-ai/dsh 与 @deepseek-ai/dsh-* 前缀的 peer
for (const [name, range] of Object.entries(peerDependencies)) {
  if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue
  if (!satisfies(runtime, workspacePeer ? runtime : range)) unmet[name] = range
}
// satisfies = semver.satisfies(runtime, range, { includePrerelease: true })；空范围/非法范围一律不满足
```

三条要点：

1. **`engines.dsh` 一旦存在就是唯一判据**——peer 写得多正确都不参与。所以它必须存在、是纯下限、
   且与 peer 下限逐字一致；写窄了会在 peer 本来能放行的 harness 上被拒，写宽了等于偷偷放宽承诺。
2. **`engines.dsh` 缺失时回落 peer**（旧行为）——这是 `0.1.7-0 … 0.2.0-rc.2` 上唯一生效的路径，
   所以 peer 下限仍然要正确，不能因为"现在由 engines 裁决"就放任 peer 漂移。
3. **`workspace:^` / `workspace:~` / `workspace:*` 只在 peer 里指"当前运行时"**（视为满足）；
   写进 `engines.dsh` 是无效范围 → 直接判不兼容。

后果（实测日志，桌面版 harness `0.2.0-rc.2`）：

```
dsh: installation rejected: Plugin dsh-session-bridge@0.4.0 is incompatible with dsh 0.2.0-rc.2:
peerDependencies {"@deepseek-ai/dsh-session":"^0.1.7-0", ...}.
```

`^0.1.7-0` 的上界是 `0.2.0`，所以 DSH 一升到 `0.2.0-rc.x` 就被判 `incompatible-version`：安装被
**回滚**（`package.json` / `pnpm-lock.yaml` / `node_modules` 全部还原），已装好的 bundle 在启动时被
**静默跳过**，`session_bridge_*` 全部消失。**0.5.0 起已改为下限，别再改回去。**

实测矩阵（本仓库 0.8.0 的 manifest，用两版 harness 各自的 `evaluatePluginCompatibility` 求值）：

| manifest 形态 | `0.2.0-rc.2`（旧闸门） | `0.2.1-rc.1`（新闸门） |
|---|---|---|
| 现状：peer 全下限 + `engines.dsh` 下限 | ✅ | ✅ |
| 删掉 `engines.dsh`（回落 peer） | ✅ | ✅ |
| peer 全下限 + `engines.dsh: "^0.1.7-0"` | ✅（`engines` 被忽略） | ❌ `{"engines.dsh":"^0.1.7-0"}` |
| peer 带上界 + `engines.dsh` 下限 | ✅ | ✅（**peer 被忽略**） |
| peer 里出现空范围 `""` | ❌ | ✅（**peer 被忽略**） |
| peer 全写 `workspace:*` | ✅ | ✅ |

注意第 4、5 行：新闸门下 `engines.dsh` 一旦存在，**peer 的错误完全不参与判定**——peer 漂移在
`0.2.1-rc.1` 上"看不见"，却会在 `0.2.0-rc.2` 这类旧 harness 上直接拒装。这正是守卫仍然强制校验
peer 的原因。

`0.1.7-0` ✅ `0.2.0-rc.1` ✅ `0.2.0-rc.2` ✅ `0.2.1-rc.1` ✅ `0.2.0` ✅ `0.3.0-rc.1` ✅ `1.0.0` ✅——
下限不设上界，后续版本默认兼容；同一 manifest 换成 `^0.1.7-0` → `0.2.0-rc.2` ❌。

### 破坏性变更时：改代码就必须同步抬高下限

下限**不是永恒的 `0.1.7-0`**。上游一旦做了破坏性变更（删/改 API、改协议或事件形状、
改类型签名），导致旧 harness 上跑不了、必须改代码才能重新发布，那么：

> **抬下限和改代码、发版是同一个动作的一部分，不能只改代码不动下限。**

理由：不抬下限的后果比抬了下限更糟。旧下限会让兼容性闸门**放行**这个已经按新 API 写的版本，
用户把它装到旧 harness 上，闸门不拦，然后在运行期炸掉（崩溃、数据丢失），而不是在安装时被干净地拒绝。
抬下限等于把"这版起必须 ≥X"这个事实交给闸门去执行。

**判定新下限 = 最早一个能跑通新版代码的 DSH 版本**（通常就是破坏发生的那个版本，例如破坏发生在
`0.3.0-rc.1`，下限就是 `>=0.3.0-rc.1`）。

一次抬下限要**同时**改完这些（缺一处就会留下"声明与行为不一致"）：

1. `package.json` 里 **8 个** `@deepseek-ai/dsh*` peer 全部改成同一条新下限范围
   （守卫会校验"所有 peer 用同一个下限"）；
2. `package.json` 的 `engines.dsh` 改成**同一条**范围（**权威声明**：`0.2.1-rc.1` 起它单独裁决，
   守卫会校验它与 peer 下限逐字一致）；`dsh.plugin.json` 的 `engines.dsh` 同步改成同一条
   （0.1.x 的遗留元数据，守卫也校验，别让它漂移）；
3. `devDependencies` 里 14 个 DSH 包的范围改成 `>=新下限`，然后 `pnpm install` 让锁文件解析到下限之后
   （其中 `dsh-session-data` / `dsh-session-store` 只被测试用，但仍在同一个字段里，必须同步抬）；
4. 走完整验证：`pnpm typecheck` / `pnpm check:compat` / `pnpm test` / `pnpm build` / `pnpm smoke`；
5. 桌面版 harness 单独验闸门（见 §2 末），确认新下限**不高于**运行版本；
6. `README.md` / `README.zh.md` 的「适配 DSH x 及之后 / verified against」与 `CHANGELOG.md`
   同步——CHANGELOG 必须写明：破坏点是什么、为什么必须在 X 起、**放弃哪些旧版本**
   （旧 harness 从此会收到 `incompatible-version` 拒绝，这是预期行为，不是 bug）。

两条边界，别弄反：

- **只是上游发了新版、或只是新增 API** → 不改下限、不加分支，只按 §2 重建并验证。
  下限只由"我们跑不了更老的版本"决定，不由"上游有更新版本"决定。
- **能兼容就不要抬** → 如果加一个运行时特性检测/双路径分支就能在旧版本上继续工作，
  优先保持不抬（下限覆盖越宽越好）。只有真的无法在旧版本上工作时才抬，
  并在 CHANGELOG 里记下这个取舍。
- **无论抬到哪，上界永远禁止**：`>=0.3.0-rc.1` ✅，`^0.3.0-rc.1` / `>=0.3.0-rc.1 <0.4.0` ❌。
  抬下限解决"旧版本跑不了"，加上界会重新制造"新版本装不上"。

### 配套要求

- **权威声明是 `package.json` 的 `engines.dsh`**：`0.2.1-rc.1` 起闸门先看它，存在就**单独裁决**，
  所以它必须存在、是纯下限、且与 peer 下限**逐字一致**（当前都是 `>=0.1.7-0`）。
- **`dsh.plugin.json` 是 0.1.x 的遗留元数据**：0.2.x 全系（实测两个安装树：CLI `0.2.1-rc.1` 与桌面版
  `0.2.0-rc.2`）**没有任何读取方**——grep 文件名零命中；真正把插件挂上的是 `package.json` 的
  `dsh.bundle.patch`。它仍随包发布给旧 harness，所以里面的 `engines.dsh` 也要与下限一致（守卫校验），
  但别以为改它就能影响闸门。（上游 `dsh-package-manifest` README 里"`engines.dsh` 不被强制校验"
  那句已经过时，它描述的是加入本判据之前的版本。）
- **`scripts/test-peer-floor.mjs` 强制这些规则**，已接入 `pnpm test`；CI 与发布工作流都会跑
  `pnpm test`。六类回归都实测会让它红掉：peer 带上界、`engines.dsh` 缺失、`engines.dsh` 写窄、
  `dsh.plugin.json` 漂移、dev 范围钉死、dev 范围低于下限。
- 真的绕不开时，用户侧只能逐版本豁免（不推荐、不写进插件）：
  `dsh plugin allow-version <包@版本> --dsh-version <runtime> --accept-risk`。
  豁免存在 profile 自己的 `compatibility.json` 里，键是**精确** `包名@版本` → 精确运行时版本列表，
  插件升级和 DSH 升级都**不继承**授权。

---

## 2. DSH 每次发新版后要做的事

上游发版节奏很快（`0.2.0-rc.1` → `0.2.0-rc.2` → `0.2.1-rc.1` 这类 rc 也常带真改动），
**升级-验证-重建**是固定动作：

```bash
# 1. 拉最新 DSH 发布包。devDependencies 写的是 >= 下限，但注意下面两个坑。
pnpm update '@deepseek-ai/dsh-agent' '@deepseek-ai/dsh-agent-preset-registry' \
  '@deepseek-ai/dsh-brand' '@deepseek-ai/dsh-home-paths' '@deepseek-ai/dsh-llm' \
  '@deepseek-ai/dsh-scope' '@deepseek-ai/dsh-session' '@deepseek-ai/dsh-session-data' \
  '@deepseek-ai/dsh-session-store' '@deepseek-ai/dsh-session-persistence' \
  '@deepseek-ai/dsh-tools' '@deepseek-ai/dsh-util-values' '@deepseek-ai/dsh-workspace' \
  '@deepseek-ai/dsh-session-format-catalog'

# 2. 按新 API 面验证（缺一不可）
pnpm typecheck      # src/ 对锁文件里的新 DSH 类型
pnpm check:compat   # 已安装 harness 的 .d.ts + 产物内联版本来源校验
pnpm test           # wait/卡住、archived handler、V3→V4 迁移、peer 下限守卫
pnpm build          # 产物 lib/index.js 内联新 DSH（发版前另用干净目录复现一次，见坑 3）
pnpm smoke          # 产物真的能挂载并注册 16 个工具
```

**坑 1：新 tuple 的 rc 不会被 `>=` 下限解析到。** semver 规定预发布版本只在「comparator 的
`major.minor.patch` 完全相同」时参与匹配，所以 `>=0.2.0-rc.1` 能拿到 `0.2.0-rc.2`，却**拿不到**
`0.2.1-rc.1`（实测 `pnpm update` 报 `Already up to date`，`pnpm list` 仍是 `0.2.0-rc.2`）。
每遇到一个新 tuple，就要把那 14 个 dev 范围抬到 `>=<新 tuple>-rc.x` 再 `pnpm install`——
**这只动 devDependencies（构建目标），不动 peer / `engines.dsh`（运行时承诺）**，两者本来就允许不同
（守卫只要求 dev ≥ peer 下限）。

**坑 2：`pnpm update` 会把 dev 的 `>=` 下限改写成精确钉版。** 实测它把 14 个
`">=0.2.0-rc.1"` 直接写成 `"0.2.0-rc.2"`，`pnpm test` 的守卫随即报
`must be a floor-only range`。所以每次 `pnpm update` 之后**必须 `git diff package.json` 复核**，
把 dev 范围改回 `>=` 形式（本仓库 0.7.0 已踩过一次）。

**坑 3：本机 `pnpm build` 通过 ≠ CI 通过（`build.sh` 的 junction 会掩盖 TS2742）。**
`build.sh` 会在 `node_modules/` 里建 junction 指向本地 dsh checkout（例如
`node_modules/schemastery` → `D:\code\deepseek-harness\vendor\schemastery`），类型解析因此落到
**稳定路径**；而 CI 是**干净安装**，同一份代码会解析到 pnpm 虚拟 store 的深路径。0.7.0 就栽在这里：
`src/config.ts` 导出的 `Config` 类型是推导出来的，干净安装下 `tsc --emitDeclarationOnly` 直接报

```
src/config.ts(34,14): error TS2742: The inferred type of 'Config' cannot be named without a
reference to '.pnpm/@deepseek-ai+schemastery@3.18.5/node_modules/@deepseek-ai/schemastery'.
This is likely not portable. A type annotation is necessary.
```

本机 `pnpm build` 全绿，tag 推上去之后 CI 的 Build 步骤才红、`Publish to npm` 被跳过——**版本号已经
被 tag 占掉，但 npm 上什么都没有**。两条规则：

- **导出的 schema 必须显式命名类型**：`export const Config: z<PluginConfig> = z.object({ ... })`
  （官方插件的 `.d.ts` 就是 `export declare const Config: Schema<X>`）。这样产物 `.d.ts` 里只剩
  包名 `@deepseek-ai/schemastery`，不含任何 `.pnpm/...` 深路径。
- **发版前用干净目录复现一次 CI 的 build**（本机 junction 是唯一的差异来源）：

```powershell
git archive -o "$env:TEMP\head.zip" HEAD
Expand-Archive "$env:TEMP\head.zip" "$env:TEMP\ci-check" -Force
cd "$env:TEMP\ci-check"; pnpm install --frozen-lockfile; pnpm build
```

然后更新 `README.zh.md` / `README.md` 的「实测于 x.y.z」与 `CHANGELOG.md`，必要时发新版本。

**坑 4：CI 的 `pnpm install --frozen-lockfile` 会被 24h 供应链策略拒，而本机永远看不见。**
本机 `pnpm config get minimumReleaseAge` 是 `0`（关掉了），CI 是 pnpm 11 默认的 `1440`，于是
`--frozen-lockfile` 会逐个校验锁文件里包的**发布时间**，把 24h 内发布的条目判违规：

```
[ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION] 6 lockfile entries failed verification:
  @deepseek-ai/cordis-plugin-group@1.0.6-alpha.2 was published at ..., within the minimumReleaseAge cutoff
  @deepseek-ai/dsh-official-bundles@0.2.2-alpha.3 was published at ...
  ...
```

v0.8.0 第一次推 tag 就栽在这里：CI 与 Publish 两个 workflow 的 "Install dependencies" 同时红掉（版本号已被 tag
占掉，npm 上什么都没有）。**根因不止"dev 范围抬到新 tuple"**——上游一次发版会顺带把**新的传递依赖名**带进锁文件
（本次是 `dsh-official-bundles`、`dsh-util-time`），以及 cordis 那一线的新 alpha 版本
（`cordis-plugin-group@1.0.6-alpha.2`、`cordis-plugin-include@1.0.11-alpha.2`、`cordis-plugin-loader@1.0.7-alpha.2`、
`cosmokit@1.8.7-alpha.2`），它们都不在 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 里。

三条规则：

- **每次抬 dev tuple / 换 harness 后，按 CI 的真实策略本地复现一次安装**（这是唯一能提前发现它的方式）：
  `pnpm install --frozen-lockfile --config.minimumReleaseAge=1440 --registry=https://registry.npmjs.org`，
  报出的每条 `@scope/name@version` 都补进 `minimumReleaseAgeExclude`。
- **DSH 包只写包名（不带版本）**，cordis / schemastery / cosmokit 那条线沿用「钉版本 + `||`」的写法
  （它们与 DSH 不同步发版，写包名会把整条线永久放行）。
- 发布 workflow 用的是 npmjs + `--provenance`，与本地 registry 无关；上面的复现命令必须显式带
  `--registry=https://registry.npmjs.org` 才等价。

### 上游破坏了函数签名时：先特性检测，再考虑抬下限（0.2.2-alpha.3 实例）

`0.2.2-alpha.3` 把 `@deepseek-ai/dsh-agent` 的 `installModelSelection(agentCtx, selection)` 改成
`installModelSelection(agentCtx)`（选择权迁到 `AgentModel` + 持久化的 `modelSelection` 投影，函数只剩
"装模型切换提示监听"）。这类**只改形参**的破坏最危险：多传的那个实参会被 JS 静默忽略，旧代码照常不报错，
只是语义悄悄消失。处理顺序固定为：

1. **先做运行时特性探测**（本例按形参个数：`install.length >= 2` 走老签名，否则走新签名；安装器缺失或抛错
   就退回落 `agent/request` 兜底钩子）。能同时支持新旧宿主，就**不抬下限**——下限覆盖越宽越好。
2. 探测做不到（老 API 不可调用、协议/事件形状变了）才抬下限，并按 §1「破坏性变更时」把 8 个 peer、
   `engines.dsh`（两份 manifest）、14 个 dev 范围一起抬，同时在 CHANGELOG 写明放弃哪些旧版本。
3. **无论哪种，都要给探测本身补回归**（`scripts/test-tools-create.mjs` 的 5 例）：两种 arity 各测一次、
   安装器抛错/缺失的回落路径各测一次，再加一条"已安装包的 arity 必须是 1 或 2"——上游再改签名时这条先红。

顺带记住这一版的两处**无关但容易误判**的改动：`SessionStore` 的会话在 `session/created` 公告完成前**只读**
（桥只走 `agents.create()` / `agent.followup()`，从不直接 `session.append`，所以不受影响）；新 cordis 的配置
校验改走 standard-schema（`runtime.Config["~standard"].validate`），本插件的 `Config` 带 `~standard`，校验后
volatile 字段仍是稳定引用——换 cordis/schemastery 版本后，`pnpm smoke` 与这段探测就是用来证明这点的。

### 0.2.3-alpha.4：`dsh-session` 拆包、`origin` 扩成 `'side'`、`ctx.emit` 聚合错误（实例）

这一版日志点名的改动里，有三处直接落到本插件上；处理原则仍是「能兼容就不抬下限」（本次**没有抬**）：

1. **`dsh-session` 拆成库 + `dsh-session-store`（提供 `ctx.sessions`）/ `dsh-session-data`（数据层），
   并移除 `Session.create` / `SessionStore.create` / `SessionStore.fork`。** 本插件 `src/` 只从
   `dsh-session` 取**类型**，运行时走 `agents.create()` / `agent.followup()`，所以源码零改动；唯一踩到的
   是 `scripts/test-v4.mjs`。新写法：`checkSessionLog(id, header, events, 0, 'detached')` →
   `new ArraySessionData(log)` → `Session.fromData(data, { mode: 'restore' })`；恢复语义仍补
   `session/end-seed` 标记，所以 `maxSeq` 6→7 的断言不变。`dsh-session-store` / `-data` 只进
   `devDependencies`（仅测试），**不要**加进 peer。
2. **`SessionOrigin` 从 `'subagent'` 扩成 `'subagent' | 'side'`。** 任何钉死 `'subagent'` 的字段都会在
   `pnpm typecheck` / `pnpm check:compat` 里直接 TS2345。本仓库的契约是
   `'subagent' | 'side' | (string & {})`（`BridgeSessionOrigin`，`src/core.ts`）：已知值有补全、未知的未来
   值原样透传（live + 持久化两条路径）。**自动归档把 `'side'` 与 `'subagent'` 一并跳过**——侧边会话不是
   主会话，不能替用户藏掉；跳过原因的键就是 origin 本身（`skipped.subagent` / `skipped.side`）。回归在
   `scripts/test-tools-find.mjs`、`scripts/test-auto-archive.mjs`。
3. **`ctx.emit()` 改为跑完全部监听器再抛 `AggregateError`。** 宿主的 `session/created` /
   `session/disposed` 都走 emit，所以 create/archive 失败可能只报
   `one or more listeners of event "..." failed`。用户可见文案统一走 `src/errors.ts` 的
   `describeError()`（展开 `.errors`、去重、`; ` 连接；非聚合错误文案不变）。**新增错误文案出口时不要再
  手写 `error instanceof Error ? error.message : String(error)`。** 回归在 `scripts/test-bridge-core.mjs`。

两件**无需改动但别误判**：工具定义新增的可选 `environment` 声明（非破坏性）；客户端 React 加载方式与
目录选择器 / 用户操作槽位调整（本插件只用 `require('react')` 与 `contextMenus` / `contextMenu.icon` /
`sidebar.session.row.trailing` / `settings.section(.icon)`，实测仍在）。构建基线同时对齐到运行中 harness 的
`@deepseek-ai/cordis@4.2.0-alpha.3` / `@deepseek-ai/schemastery@3.20.0-alpha.3`，`check:compat` 的
provenance 两条都 match（cordis 的 drift 提示消失）。

### 0.4.0-rc.1：`timer` 服务改名 `std:timer`、`Workspace.path` 移除（实例）

这两处都属于"旧宿主照常、新宿主静默失效"，所以**没有抬下限**，全部做特性探测：

1. **`cordis-plugin-timer@1.4.0` 把服务 id 从 `timer` 改成 `std:timer`。** cordis 的 `inject` 按 id
   **精确匹配**，所以 `inject: ['timer']` 会让 fiber 永远 `pending`：bundle `enabled` + `installed`、
   `plugin_manager` 也报 `enabled: true`，但 `fiberPhase: "pending"` —— 16 个 `session_bridge_*` 工具、
   HTTP 路由、设置页、★ 全部消失，**而启动日志不报任何错**。排查口径：`list_plugins` 里同一 profile
   其余行都 `active`、只有本行 `pending`；最小复现是拿宿主 cordis 起两个探针插件
   （`inject: ['timer']` 在 `std:timer` 注册前后都不触发 `apply`，`inject: ['std:timer']` 立即触发）。
   修复方式：**别注入它**，定时器走 `src/scheduler.ts` 的 `timerOf(ctx)`（优先用混入的 helper，缺失
   回退全局定时器；插件本来就在 `ctx.effect` 里 dispose，两条路径都不泄漏）。
   教训：**`inject` 里的名字是运行期契约，不是类型契约**——`.d.ts` 里两种 id 都能过编译，上游给服务
   改名时不会报错，只会让插件"安静地不存在"。

2. **`Workspace` 不再有 `path`。** 目录改由 `defaultEnvironmentId` → environment 表达，读法是
   `ctx.workspaceRegistry.environments.mainDirectory(id)`（`resolveByPath` 仍在，`attachSession` 语义
   不变）。`pnpm typecheck` / `check:compat` 会直接报 `TS2339: Property 'path' does not exist on type
   'Workspace'`；但 `as unknown as` 包住的调用不会报，所以**改完要再跑一次 `check:compat`**。读取统一
   走 `src/core.ts` 的 `workspaceDirectory()`（旧 `path` → 新 `mainDirectory`，都拿不到返回 `undefined`；
   `mainDirectory` 对未知 environment 抛错，已就地 catch，不让异常冒泡进工具调用）。

回归：`scripts/test-compat-shims.mjs`（已接入 `pnpm test`）钉住定时器两条路径、目录两条来源，以及
`inject` 数组**不得再出现 `'timer'`**。

### 验证运行中的 harness（两处安装，都要验）

**① 会话里正在跑的 harness**（全局 npm / scoop 安装，本例 `0.4.0-rc.1`）——`pnpm check:compat`
的目录锚点扫的就是它（`<dsh 安装目录>\node_modules\@deepseek-ai`），所以这一侧已被 `check:compat`
覆盖；要单独求值就直接 import 它的 `dsh-app-boot`：

```js
// node gate.mjs "<dsh 安装目录>\node_modules\@deepseek-ai\dsh-app-boot\lib\index.js"
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const boot = await import(pathToFileURL(process.argv[2]).href)
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
console.log(boot.getDshRuntimeVersion(), boot.evaluatePluginCompatibility(manifest) ?? 'ACCEPTED')
```

**② 桌面版（`E:\soft\DeepSeek Harness`）**——布局**随版本反复变，先看目录再决定怎么取**：
`0.2.0-rc.2` 曾把 `resources\app.asar` 展开成 `resources\app\`（那时闸门在
`<app>\resources\app\dsh\node_modules\@deepseek-ai\dsh-app-boot\lib\index.js`），
但 `0.4.0-rc.1` 时期实测**又回到单一 `resources\app.asar`**（约 235 MB，`resources\app\` 已不存在，
只剩 `app.asar.unpacked` / `runtime`）。这种布局下闸门没法直接 import——要么跳过桌面版、只验 scoop/CLI
那一套，要么先把 asar 解包再指。`resources\runtime\cli\bin\dsh.cmd` 那个包装脚本早已**失效**
（仍按 `app.asar` 拼路径，实测 `Cannot find module ...app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js`），
取版本别用它。

实测（0.9.2 的 manifest）：scoop `0.4.0-rc.1` ✅——`getDshRuntimeVersion()` 返回 `0.4.0-rc.1`，
`evaluatePluginCompatibility(manifest)` 返回 `undefined`（**0.4.0 起放行是 `undefined`，不再是 `{}`**；
不兼容时返回 `{ name, version, runtimeVersion, requirements, exempted }` 结构化对象，
并配套 `pluginCompatibilityWarning(issue)` 文案函数）。桌面版布局见上一条。

安装日志在 `<DSH_HOME>\profiles\<profile>\.plugin-manager\logs\operation-*\pnpm.log`，被拒时会写
`installation rejected: ... incompatible with dsh ...`——排查"装了但没生效"先看这里。

### 发布后 24 小时内 `@latest` 会静默回退到旧版本（pnpm 11 的 `minimumReleaseAge`）

**症状**：用户明明指定了 `@latest`，装到的却是**旧版本**（实测拿到 0.4.0），于是闸门按旧版本的
peer 报 `incompatible-version`——看起来像"peer 又写错了"，其实不是。

**原因**：pnpm 11 把供应链保护默认打开，[`minimumReleaseAge`](https://pnpm.io/zh/blog/releases/11.0)
默认为 `1440`（分钟，即 1 天），registry 上发布不满 24h 的版本**不参与解析**。关键坑点：
`minimumReleaseAgeStrict` 默认 `false`，所以既不报错也不提示，`@latest` 直接**静默回退**到最新一个
"够老"的版本。`pnpm view <pkg> dist-tags` 仍显示 `latest: 0.5.1`，`pnpm add <pkg>@latest` 却给出
`0.4.0`；两者不一致就是这个原因（不要怀疑 registry 或 dist-tag）。

实测证据（桌面版 profile，pnpm 11.7.0）：

```
dependencies:
+ dsh-session-bridge ^0.4.0            # 指定的是 @latest
# 换成精确版本则硬报：
[ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION] 1 lockfile entries failed verification:
  dsh-session-bridge@0.5.1 was published at 2026-09-28T22:08:01.057Z,
  within the minimumReleaseAge cutoff (2026-09-28T11:37:11.388Z)   # now - 1440min
```

**三条出路（均实测通过）**：

1. 在**使用方 profile** 的 `pnpm-workspace.yaml` 里排除本包 —— `@latest` 立刻解析到 0.5.1：
   ```yaml
   minimumReleaseAgeExclude:
     - dsh-session-bridge
   ```
2. 装本地 tgz（不经 registry 解析）：`dsh plugin add <路径>/dsh-session-bridge-x.y.z.tgz` → 实测装到 0.5.2；
3. 等满 24h（0.5.1 发布于 `2026-09-28T22:08:01Z`，即 **2026-09-30 06:08（Asia/Taipei）** 之后自动可解析）。

注意：`dsh plugin add <pkg>@<精确版本>` **不能**绕过该策略（实测直接 `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`）。

**对本仓库的含义**：

- 发版说明/回复用户时要写清"新版本发布后约 24h 才会被 `@latest` 解析到"，否则会被误判成插件的 bug。
- 作者自用 profile 建议把 `dsh-session-bridge` 加进 `minimumReleaseAgeExclude`
  （本仓库根 `pnpm-workspace.yaml` 对 `@deepseek-ai/dsh-*` 就是这么做的，理由同源）。
- 排查"装了但版本不对"：先看日志里**实际解析到的版本**（`+ dsh-session-bridge ^x.y.z`），
  再去看那个版本的 peer——本次真实解析到的是 0.4.0，不是 0.5.x。

---

## 3. 其它仓库约定

- **产物是自包含 bundle**：`lib/index.js` 通过 tsdown 内联所有非 `node:` 依赖（含 DSH 与 cordis），
  所以 harness 升级后**必须 `pnpm build` 重建**，否则跑的是旧内联代码。`lib/` 不入库（见 `.gitignore`）。
- **`lib/index.js` 是唯一生效的东西**：`src/` 测试证明不了产物是不是旧的，`pnpm smoke` 才证明产物
  可挂载——改动工具注册/渲染时，`src/` 与产物级断言都要覆盖。
- **锁文件 = 已验证版本**：CI / 发布都用 `pnpm install --frozen-lockfile`；`pnpm-workspace.yaml` 的
  `minimumReleaseAgeExclude` 只列包名**不列版本**（DSH 发布当天即可安装；cordis / schemastery 例外）。
- **运行时下限只由"我们跑不了更老的版本"决定**，当前是 `>=0.1.7-0`（peer 与 `package.json` 的
  `engines.dsh` 必须一致）。上游发新版不构成抬下限的理由；真的遇到破坏性变更、必须改代码才能发布时，
  按 §1「破坏性变更时」把下限一起抬上去。**devDependencies 是构建目标，不是运行时承诺**：它随
  运行中的 harness 走（可以是 `>=0.2.1-rc.1` 这种更新的 tuple），只要求不低于 peer 下限。
- 运行中的宿主会缓存已加载模块：改完渲染/工具后需**重启或热重载**才能在实机看到效果。
