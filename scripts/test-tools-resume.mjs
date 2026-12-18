#!/usr/bin/env node
/**
 * Regression tests for `session_bridge_resume` composition (src/tools.ts + src/session-create.ts).
 *
 * The resume path used to call agents.resume without a setup, so a resumed agent shipped
 * uncomposed: the preset world (tools, presets) was missing and only globally registered
 * plugins plus the cua-specific program environment survived (tools reduced to {cua}), and a
 * resumed session without an explicit model hard-failed at prompt assembly (issue #2).
 * Resume now mirrors createBridgeSession via the shared composeAgentSetup: mount the saved
 * preset, else compose from the caller, plus model inheritance. This pins that contract.
 *
 * Drives the real registered handler via Node type stripping: `npm test`.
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

function tolerantCtx() {
  const target = {}
  return new Proxy(target, {
    get: (obj, prop) => {
      if (prop === 'then') return undefined
      if (!(prop in obj)) obj[prop] = () => undefined
      return obj[prop]
    },
  })
}

const WS = { id: 'ws-1', path: 'D:/ws-one', sessionIds: [] }

function harness(options = {}) {
  const registered = new Map()
  const resumeCalls = []
  const records = []
  const touches = []
  const composed = []
  const mounted = []
  const attached = []
  const liveStub = options.live ? { id: options.live, status: 'running', options: {}, session: { header: { cwd: 'D:/ws-one' } } } : undefined
  const callerSession = {
    header: { cwd: 'D:/caller' },
    requestHeader: () => ({ config: { provider: 'caller-provider', model: 'caller-model', reasoningEffort: 'high' } }),
  }
  const ctx = {
    tools: { register: (tool) => { registered.set(tool.name, tool) } },
    agents: {
      get: () => liveStub,
      list: () => [],
      resume: async (resumeOptions) => {
        resumeCalls.push(resumeOptions)
        if (typeof resumeOptions.setup === 'function') await resumeOptions.setup(tolerantCtx())
        return { agent: { id: 'resumed-stub', status: 'running', options: {} } }
      },
    },
    workspaceRegistry: {
      get: (id) => (id === WS.id ? WS : undefined),
      list: () => [WS],
      resolveByPath: async (cwd) => (cwd === WS.path
        ? { id: WS.id, path: cwd, attachSession: async (sessionId) => { attached.push(sessionId) } }
        : undefined),
    },
    agentPresets: {
      composeFrom: (_agentCtx, parentCtx) => { composed.push(parentCtx); return 'composed' },
      mount: async (_agentCtx, id) => { mounted.push(id) },
    },
    sessionPersistence: {
      list: async () => options.headers ?? [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1 } }],
      open: async () => { throw new Error('not used') },
    },
    setInterval: () => 0,
    clearInterval: () => {},
    effect: () => {},
  }
  const registry = {
    record(entry) { records.push(entry) },
    touch(id) { touches.push(id) },
    all: async () => [],
    load: async () => {},
    persist: async () => {},
  }
  const monitor = { dispose() {}, start() {}, stop: () => false, list: () => [] }
  registerBridgeTools({ ctx, registry, monitor })
  return {
    tools: registered, resumeCalls, records, touches, composed, mounted, attached,
    async run(args, withCaller = false) {
      const exec = {
        ...(withCaller ? { agent: { ctx: tolerantCtx(), session: callerSession } } : {}),
        signal: new AbortController().signal,
      }
      return registered.get('session_bridge_resume').execute(args, exec)
    },
  }
}

await test('resume: passes setup and mounts the saved preset', async () => {
  const h = harness({ headers: [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1, agentPreset: 'ptc' } }] })
  const out = await h.run({ sessionId: 's-1' })
  assert.equal(out.sessionId, 's-1')
  assert.equal(h.resumeCalls.length, 1)
  assert.equal(typeof h.resumeCalls[0].setup, 'function')
  assert.deepEqual(h.mounted, ['ptc'], 'setup ran once inside agents.resume and mounted the saved preset')
  assert.equal(h.composed.length, 0, 'saved preset wins over caller composition')
  assert.equal(h.records[0].source, 'resume')
})

await test('resume: composes from the caller when no preset is saved', async () => {
  const h = harness({ headers: [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1 } }] })
  await h.run({ sessionId: 's-1' }, true)
  assert.equal(typeof h.resumeCalls[0].setup, 'function')
  assert.equal(h.composed.length, 1, 'caller context composed in')
  assert.deepEqual(h.mounted, [])
})

await test('resume: no preset and no caller still resumes without throwing', async () => {
  const h = harness({ headers: [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1 } }] })
  const out = await h.run({ sessionId: 's-1' })
  assert.equal(out.sessionId, 's-1')
  await h.resumeCalls[0].setup(tolerantCtx())
  assert.deepEqual(h.mounted, [])
  assert.equal(h.composed.length, 0)
})

await test('resume: inherits the caller model when args omit it; explicit args win', async () => {
  const h = harness({ headers: [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1 } }] })
  await h.run({ sessionId: 's-1' }, true)
  assert.equal(h.resumeCalls[0].agentOptions.model, 'caller-model')
  assert.equal(h.resumeCalls[0].agentOptions.provider, 'caller-provider')
  const h2 = harness({ headers: [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1 } }] })
  await h2.run({ sessionId: 's-1', model: 'explicit-model' }, true)
  assert.equal(h2.resumeCalls[0].agentOptions.model, 'explicit-model')
})

await test('resume: already-live session stays a no-op and never calls agents.resume', async () => {
  const h = harness({ live: 's-1', headers: [{ header: { id: 's-1', cwd: 'D:/ws-one', createdAt: 1, agentPreset: 'ptc' } }] })
  const out = await h.run({ sessionId: 's-1' })
  assert.equal(out.alreadyLive, true)
  assert.match(JSON.stringify(out), /alreadyLive/)
  assert.equal(out.running, true)
  assert.equal(h.resumeCalls.length, 0)
})

console.log(`resume regression: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)