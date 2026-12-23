/** Exercise the registered resume tool, including the host’s pre-publication setup. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerBridgeTools } from '../src/tools.ts'

const sessionId = 'offline'

function harness({ initial = 'standard', selected = [], legacy = false, live = false, failMount = false } = {}) {
  const calls = []
  const tools = new Map()
  const agentCtx = {}
  const header = { id: sessionId, createdAt: 1, agentPreset: initial }
  const session = {
    header,
    snapshotEvents: () => selected.map(agentPreset => ({ type: 'agent-preset/selected', data: { agentPreset } })),
  }
  const agent = { ctx: agentCtx, session, status: 'idle' }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    agents: {
      get: () => live ? agent : undefined,
      async resume(options) {
        assert.equal(options.resumeSessionId, sessionId)
        calls.push(options.agentOptions)
        await options.setup?.(agentCtx, agent)
        calls.push('published')
        return { agent }
      },
    },
    sessionPersistence: { list: async () => [{ header }] },
    agentPresets: {
      async mount(target, id) {
        assert.equal(target, agentCtx)
        await new Promise(resolve => setImmediate(resolve))
        if (failMount) throw new Error('preset unavailable')
        calls.push(['mount', id])
      },
    },
  }
  if (!legacy) {
    ctx.agentPresets.presetForSession = target => {
      assert.equal(target, session)
      calls.push('projection')
      return selected.at(-1) ?? initial
    }
    session.snapshotEvents = () => assert.fail('must not scan the log when the projection is available')
  }
  const registry = { record: () => calls.push('record'), touch: () => calls.push('touch') }
  registerBridgeTools({ ctx, registry })
  const resume = args => tools.get('session_bridge_resume').execute({ sessionId, ...args }, {})
  return { calls, resume, session }
}

test('resume mounts the projected preset before publication, preserving explicit model options', async () => {
  const { calls, resume } = harness({ selected: ['ptc'] })
  const options = { provider: 'p', model: 'm', reasoningEffort: 'high' }
  assert.equal((await resume(options)).resumed, true)
  assert.deepEqual(calls, [options, 'projection', ['mount', 'ptc'], 'published', 'record'])
})

test('resume uses the host default for a session without a recorded preset', async () => {
  const { calls, resume } = harness({ initial: null })
  await resume()
  assert.deepEqual(calls, [undefined, 'projection', ['mount', undefined], 'published', 'record'])
})

test('legacy registry: last selection wins, otherwise use the creation header', async () => {
  for (const [selected, expected] of [[['minimal', 'ptc'], 'ptc'], [[], 'standard']]) {
    const { calls, resume } = harness({ legacy: true, selected })
    await resume()
    assert.deepEqual(calls, [undefined, ['mount', expected], 'published', 'record'])
  }
})

test('legacy registry: failing to read selections must not silently restore a stale header', async () => {
  const { calls, resume, session } = harness({ legacy: true })
  session.snapshotEvents = () => { throw new Error('session unreadable') }
  await assert.rejects(resume(), /session unreadable/)
  assert.deepEqual(calls, [undefined])
})

test('a failed mount aborts resume without recording a successful activation', async () => {
  const { calls, resume } = harness({ failMount: true })
  await assert.rejects(resume(), /preset unavailable/)
  assert.deepEqual(calls, [undefined, 'projection'])
})

test('an already-live session is not recomposed', async () => {
  const { calls, resume } = harness({ live: true })
  assert.equal((await resume()).alreadyLive, true)
  assert.deepEqual(calls, ['touch'])
})
