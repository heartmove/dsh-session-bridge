# 0.9.2

- **fix(resume)：被 resume 的会话与 create 同组合——抽共享 `composeAgentSetup`（修 resume 后工具集减配与 `{{model}}` 硬失败，见 issue #2）。**
  此前 `session_bridge_resume` 裸调 `agents.resume` 不传 `setup`，而宿主侧 create/resume 都只执行调用方给定的组合
  （dsh-agent-loop 零内置组合），被唤回的 Agent 因此「裸奔」：预设世界（tools、presets）整体缺失，只剩全局注册插件工具
  与 dsh-cua 专属的 `cua_run_code` 环境（实测 `tools` 仅剩 `cua`）；同时 resume 不继承调用方模型配置，未显式传 model 的
  被唤回会话在提示装配阶段硬失败（`{{model}} has no value`，issue #2 主症状；工具集减配由 ZEBRALD 在 issue #2 评论补充）。
  现把 create 的组合逻辑抽为共享 `composeAgentSetup`（mount 保存/显式预设 → 否则 composeFrom 调用方 →
  installModelSelectionCompat 兼容分流 → `agent/request` 兜底钩子），create 与 resume 共用；resume 另从持久化 header
  读 `agentPreset` 传入 mount，并按 create 语义继承 provider/model/reasoningEffort（显式 args 优先）。
  非破坏性：peer 与 `engines.dsh` 下限不变（`>=0.1.7-0`）、锁文件不变。回归：新增
  `scripts/test-tools-resume.mjs`（5 例：保存预设 mount 优先 / 无预设时 caller 组合 / 双无时不组合且不抛 /
  模型继承与显式优先 / already-live no-op），接入 `pnpm test`。
# 0.9.1

- **适配 DSH `0.2.3-alpha.4`（构建基线抬到 `0.2.3-alpha.4`，运行时下限仍是 `>=0.1.7-0`）。**