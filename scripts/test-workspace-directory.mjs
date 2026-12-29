#!/usr/bin/env node
/**
 * Regression for DSH 0.4 removing Workspace.path: the bridge must read a
 * workspace directory from the legacy field on old hosts and from the default
 * environment on 0.4 hosts.
 */
import assert from 'node:assert/strict'
import { resolveTargetCwd, workspaceByPath, workspaceDirectory } from '../src/core.ts'

const legacy = { id: 'legacy-ws', path: '/legacy/repo', sessionIds: [] }
const legacyCtx = {
  workspaceRegistry: {
    get: (id) => (id === 'legacy-ws' ? legacy : undefined),
    list: () => [legacy],
  },
}

assert.equal(workspaceDirectory(legacyCtx, legacy), '/legacy/repo')
assert.equal(await resolveTargetCwd(legacyCtx, '/caller', { workspaceId: 'legacy-ws' }), '/legacy/repo')
assert.equal(workspaceByPath(legacyCtx, '/legacy/repo'), 'legacy-ws')

const modern = { id: 'modern-ws', defaultEnvironmentId: 'env-1', sessionIds: [] }
const modernCtx = {
  workspaceRegistry: {
    get: (id) => (id === 'modern-ws' ? modern : undefined),
    list: () => [modern],
    environments: {
      mainDirectory: (id) => {
        assert.equal(id, 'env-1')
        return '/modern/repo'
      },
    },
  },
}

assert.equal('path' in modern, false, 'the 0.4 Workspace snapshot has no path field')
assert.equal(workspaceDirectory(modernCtx, modern), '/modern/repo')
assert.equal(await resolveTargetCwd(modernCtx, '/caller', { workspaceId: 'modern-ws' }), '/modern/repo')
assert.equal(workspaceByPath(modernCtx, '/modern/repo'), 'modern-ws')
assert.equal(workspaceByPath(modernCtx, '/other/repo'), undefined)

const missingEnv = { id: 'broken-ws', defaultEnvironmentId: 'env-missing', sessionIds: [] }
const missingCtx = {
  workspaceRegistry: {
    get: () => missingEnv,
    list: () => [missingEnv],
    environments: { mainDirectory: () => { throw new Error('unknown environment') } },
  },
}
assert.equal(workspaceDirectory(missingCtx, missingEnv), undefined)
await assert.rejects(() => resolveTargetCwd(missingCtx, undefined, { workspaceId: 'broken-ws' }), /workspace has no directory/)

console.log('PASS workspace directory resolves from legacy path and 0.4 default environment')
