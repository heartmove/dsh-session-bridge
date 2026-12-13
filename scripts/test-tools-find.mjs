#!/usr/bin/env node
/**
 * `session_bridge_find` 的 origin 透传回归。
 *
 * dsh 0.2.3-alpha.4 把宿主的 `SessionOrigin` 从 `'subagent'` 扩成
 * `'subagent' | 'side'`（实验特性“侧边会话”），并说明后续还会加来源。桥对 origin
 * 只做透传（live 路径与持久化路径各一处），所以上游新增来源时必须原样出现，
 * 不能被类型收窄或字段过滤悄悄丢掉。
 *
 * 钉住的契约：
 *  1. live 会话的 `header.origin`（含 'side'、'subagent'）原样进结果；
 *  2. 持久化（离线）会话的 origin 同样原样进结果，未知的未来值也不丢；
 *  3. 没有 origin 的会话不凭空造字段（结果保持无损 JSON）。
 *
 * 走真实注册的 handler（Node type stripping）：`npm test`。
 */
import assert from 'node:assert/strict'
import { registerBridgeTools } from '../src/tools.ts'

let passed = 0
let failed = 0

async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log('PASS ' + name)
  } catch (error) {
    failed += 1
    console.error('FAIL ' + name)
    console.error('     ' + (error instanceof Error ? error.message : String(error)))
  }
}

const WS = { id: 'ws-1', path: 'D:/ws-one', sessionIds: ['top', 'side-1', 'sub-1'] }

function liveAgent(id, header) {
  return { id, status: 'idle', session: { header: { id, cwd: 'D:/ws-one', ...header }, snapshotEvents: () => [] } }
}

function harness(offline = []) {
  const registered = new Map()
  const live = [
    liveAgent('top', { createdAt: 10 }),
    liveAgent('side-1', { createdAt: 11, origin: 'side', parentSession: 'top' }),
    liveAgent('sub-1', { createdAt: 12, origin: 'subagent', parentSession: 'top', delegationDepth: 1 }),
  ]
  const ctx = {
    tools: { register: (tool) => { registered.set(tool.name, tool) } },
    agents: { get: (id) => live.find((agent) => agent.id === id), list: () => live },
    workspaceRegistry: { list: () => [WS] },
    sessionPersistence: { list: async () => offline.map((header) => ({ header })) },
  }
  const registry = { record() {}, touch() {}, all: async () => [], load: async () => {}, persist: async () => {} }
  const monitor = { dispose() {}, start() {}, stop: () => false, list: () => [] }
  registerBridgeTools({ ctx, registry, monitor });
  const tool = registered.get('session_bridge_find')
  return {
    async run(args) {
      return tool.execute(args, { signal: new AbortController().signal })
    },
  }
}

const byId = (items) => new Map(items.map((item) => [item.sessionId, item]))

await test('live sessions keep every origin value, including 0.2.3-alpha.4 side chats', async () => {
  const h = harness()
  const result = await h.run({ limit: 50 })
  const items = byId(result.items)
  assert.equal(items.get('side-1').origin, 'side')
  assert.equal(items.get('side-1').parentSession, 'top')
  assert.equal(items.get('sub-1').origin, 'subagent')
  assert.equal(Object.hasOwn(items.get('top'), 'origin'), false, 'a main session has no origin key at all (lossless JSON)')
})

await test('offline sessions keep origin too, and unknown future origins pass through', async () => {
  const h = harness([
    { id: 'off-top', cwd: 'D:/ws-one', createdAt: 5 },
    { id: 'off-side', cwd: 'D:/ws-one', createdAt: 6, origin: 'side', parentSession: 'off-top' },
    { id: 'off-future', cwd: 'D:/ws-one', createdAt: 7, origin: 'some-future-origin' },
  ])
  const result = await h.run({ limit: 50 })
  const items = byId(result.items)
  assert.equal(items.get('off-side').origin, 'side')
  assert.equal(items.get('off-future').origin, 'some-future-origin')
  assert.equal(Object.hasOwn(items.get('off-top'), 'origin'), false)
  assert.deepEqual(JSON.parse(JSON.stringify(result.items)), result.items, 'find output must stay lossless JSON')
})

await test('liveOnly drops the persisted half without touching origins', async () => {
  const h = harness([{ id: 'off-side', cwd: 'D:/ws-one', createdAt: 6, origin: 'side' }])
  const result = await h.run({ liveOnly: true, limit: 50 })
  assert.deepEqual(result.items.map((item) => item.sessionId).sort(), ['side-1', 'sub-1', 'top'])
  assert.equal(byId(result.items).get('side-1').origin, 'side')
})

console.log('')
console.log(String(passed) + ' passed, ' + String(failed) + ' failed')
if (failed > 0) process.exit(1)