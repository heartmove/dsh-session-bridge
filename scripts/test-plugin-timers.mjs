#!/usr/bin/env node
/**
 * Regression for the DSH 0.4 mount failure: the plugin statically injected the
 * old `timer` service key (0.4 renamed it to `std:timer`), so it stayed pending
 * forever and registered zero tools. Timers are now process-local, so the
 * plugin must declare no timer service at all and its system scheduler must
 * hand back clearable handles that do not pin the test process open.
 */
import assert from 'node:assert/strict'
import * as plugin from '../src/index.ts'
import { systemTimers } from '../src/timers.ts'

assert.ok(Array.isArray(plugin.inject), 'inject must stay a plain service-name array')
assert.ok(!plugin.inject.includes('timer'), 'must not require the pre-0.4 timer service key')
assert.ok(!plugin.inject.includes('std:timer'), 'must not require the 0.4 timer service key either')
for (const service of ['sessions', 'agents', 'sessionPersistence', 'workspaceRegistry', 'agentPresets', 'tools']) {
  assert.ok(plugin.inject.includes(service), 'still requires ' + service)
}

const handle = systemTimers.setInterval(() => {}, 60_000)
assert.notEqual(handle, undefined)
assert.equal(typeof handle.unref, 'function', 'interval handle must be a Node timer')
assert.equal(handle.hasRef(), false, 'plugin timers must not keep the process alive on their own')
systemTimers.clearInterval(handle)

const timeoutHandle = systemTimers.setTimeout(() => {}, 60_000)
assert.equal(timeoutHandle.hasRef(), false, 'plugin timeouts must not keep the process alive on their own')
systemTimers.clearTimeout(timeoutHandle)
console.log('PASS plugin declares no timer service and schedules clearable process-local timers')
