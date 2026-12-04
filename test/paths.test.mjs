import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { dshHome, resolvePaths } from '../lib/paths.js'

test('dshHome prefers DSH_HOME when it is set', () => {
  assert.equal(dshHome({ DSH_HOME: '/tmp/custom-home' }), '/tmp/custom-home')
})

test('dshHome falls back to the home directory', () => {
  assert.equal(dshHome({}), path.join(os.homedir(), '.dsh'))
})

test('dshHome ignores a blank DSH_HOME', () => {
  assert.equal(dshHome({ DSH_HOME: '   ' }), path.join(os.homedir(), '.dsh'))
})

test('resolvePaths keeps every artefact under one root', () => {
  const paths = resolvePaths({ dataDir: 'selflearn' }, { DSH_HOME: '/tmp/home' })
  assert.equal(paths.root, path.join('/tmp/home', 'selflearn'))
  for (const key of ['decisions', 'inbox', 'journal', 'models', 'staging']) {
    assert.ok(paths[key].startsWith(paths.root), `${key} must live under root`)
  }
  assert.equal(paths.tasks, path.join(paths.journal, 'tasks.jsonl'))
  assert.equal(paths.usage, path.join(paths.journal, 'usage.jsonl'))
  assert.equal(paths.index, path.join(paths.root, 'index.db'))
})

test('resolvePaths follows a custom dataDir', () => {
  const paths = resolvePaths({ dataDir: 'loop' }, { DSH_HOME: '/tmp/home' })
  assert.equal(paths.root, path.join('/tmp/home', 'loop'))
})
