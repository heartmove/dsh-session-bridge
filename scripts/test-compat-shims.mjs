#!/usr/bin/env node
/**
 * 回归守卫：宿主能力探测（DSH 0.4.0-rc.1 兼容面）。
 *
 * 两处改动都是"宿主的形状变了，但旧宿主仍要能跑"，所以必须有机器守住：
 *
 *  1. 定时器不再注入 `timer` 服务 —— cordis-plugin-timer 1.4（dsh 0.4.0-rc.1）把
 *     服务 id 从 `timer` 改成 `std:timer`，而 cordis 的 inject 按 id 精确匹配。
 *     旧写法让 fiber 永远 pending：bundle enabled、插件却整块不激活，且启动日志
 *     不报错。整块消失比抛错更隐蔽，所以 inject 数组本身也要钉住。
 *  2. `Workspace` 在 0.4.0-rc.1 不再带 `path`，目录改由 `defaultEnvironmentId`
 *     指向的 environment 表达（`workspaceRegistry.environments.mainDirectory`）。
 *     两条来源都要能读，且任何一条缺失都不能把异常冒泡到工具调用。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { timerOf } from '../src/scheduler.ts'
import { workspaceDirectory } from '../src/core.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// ---------------------------------------------------------------------------
// 1. timerOf：宿主混入的 helper 优先，缺失时回退全局定时器
// ---------------------------------------------------------------------------
// 混入的 helper 依赖 this，所以必须绑定回原宿主再调用。
{
  const host = {
    seq: 0,
    cleared: undefined,
    setInterval(callback, ms) {
      this.seq += 1
      return { kind: 'host', callback, ms }
    },
    clearInterval(handle) { this.cleared = handle.kind },
  }
  const timer = timerOf(host)
  const handle = timer.setInterval(() => {}, 10)
  assert.equal(handle.kind, 'host', 'host setInterval must be preferred')
  assert.equal(host.seq, 1, 'host method must run with the host as this')
  timer.clearInterval(handle)
  assert.equal(host.cleared, 'host', 'host clearInterval must be preferred')
}

// 只混入 setInterval/clearInterval 的宿主（真实 ctx 在 0.4.0-rc.1 的形状）：
// 剩下的方法由全局定时器补齐，不抛错。
{
  const timer = timerOf({ setInterval: () => 'host-handle', clearInterval: () => {} })
  assert.equal(timer.setInterval(() => {}, 1), 'host-handle')
  assert.equal(typeof timer.setTimeout, 'function')
  assert.equal(typeof timer.clearTimeout, 'function')
}

// 空壳宿主（测试桩 / 未来某版又改了 id）：全部回退全局定时器，仍可安全清理。
{
  const timer = timerOf(undefined)
  let ticks = 0
  const interval = timer.setInterval(() => { ticks += 1 }, 5)
  const timeout = timer.setTimeout(() => { ticks += 1 }, 5)
  timer.clearInterval(interval)
  timer.clearTimeout(timeout)
  await new Promise((done) => setTimeout(done, 20))
  assert.equal(ticks, 0, 'cleared global timers must not fire')
}
console.log('ok timerOf: host mixins win, global fallback covers the rest')

// ---------------------------------------------------------------------------
// 2. workspaceDirectory：0.3.x 的 path 与 0.4.x 的 environments 都要能读
// ---------------------------------------------------------------------------
// 旧宿主：Workspace 带 path。
assert.equal(
  workspaceDirectory({ workspaceRegistry: {} }, { id: 'ws-1', path: '/legacy/dir' }),
  '/legacy/dir',
  'legacy Workspace.path must be used when present',
)

// 新宿主：Workspace 只有 defaultEnvironmentId，目录来自 environments.mainDirectory。
{
  let seen
  const ctx = {
    workspaceRegistry: {
      environments: {
        mainDirectory(id) { seen = id; return '/new/dir' },
      },
    },
  }
  assert.equal(
    workspaceDirectory(ctx, { id: 'ws-2', defaultEnvironmentId: 'env-1' }),
    '/new/dir',
    'modern Workspace must resolve through environments.mainDirectory',
  )
  assert.equal(seen, 'env-1', 'the environment id must be the workspace default')
}

// 现代 Workspace + 老宿主（没有 environments 服务）→ undefined，不抛错。
assert.equal(
  workspaceDirectory({ workspaceRegistry: {} }, { id: 'ws-3', defaultEnvironmentId: 'env-1' }),
  undefined,
)

// mainDirectory 抛错（未知 environment）→ undefined，异常不能冒泡到工具调用。
assert.equal(
  workspaceDirectory(
    { workspaceRegistry: { environments: { mainDirectory() { throw new Error('ENVIRONMENT_UNKNOWN') } } } },
    { id: 'ws-4', defaultEnvironmentId: 'env-missing' },
  ),
  undefined,
)

// 空串等于没有目录。
assert.equal(
  workspaceDirectory({ workspaceRegistry: { environments: { mainDirectory: () => '' } } }, { id: 'ws-5', defaultEnvironmentId: 'env-1' }),
  undefined,
)
console.log('ok workspaceDirectory: legacy path and modern environments both resolve')

// ---------------------------------------------------------------------------
// 3. inject 守卫：绝不能再把 timer 服务 id 写回注入列表
// ---------------------------------------------------------------------------
{
  const source = readFileSync(join(ROOT, 'src', 'index.ts'), 'utf8')
  const match = source.match(/export const inject = \[([^\]]*)\]/s)
  assert.ok(match, 'src/index.ts must declare an inject array')
  const names = [...match[1].matchAll(/'([^']+)'/g)].map((hit) => hit[1])
  assert.ok(
    !names.includes('timer'),
    "inject must not name 'timer': cordis-plugin-timer 1.4 (dsh 0.4.0-rc.1) registers it as 'std:timer', "
    + 'so the old id leaves the fiber pending forever and the whole plugin silently never activates',
  )
  assert.deepEqual(names, ['sessions', 'agents', 'sessionPersistence', 'workspaceRegistry', 'agentPresets', 'tools'])
}
console.log('ok inject: timer service id is not required any more')
