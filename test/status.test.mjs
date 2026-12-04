import test from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../lib/config.js'
import { resolvePaths } from '../lib/paths.js'
import { buildStatus } from '../lib/status.js'

const config = loadConfig({})
const paths = resolvePaths(config, { DSH_HOME: '/tmp/does-not-exist-home' })

test('buildStatus reports version, paths and presence flags', () => {
  const status = buildStatus({ version: '1.2.3', config, paths })
  assert.equal(status.version, '1.2.3')
  assert.equal(status.dataDir, 'selflearn')
  assert.equal(status.budgetCny, 50)
  assert.deepEqual(Object.keys(status.paths), Object.keys(paths))
  assert.equal(Object.keys(status.present).length, Object.keys(paths).length)
  assert.equal(status.present.root, false)
  assert.deepEqual(status.warnings, [])
})

test('buildStatus does not create anything', () => {
  const status = buildStatus({ version: '0.0.1', config, paths })
  assert.equal(status.present.root, false)
  assert.equal(status.present.decisions, false)
})
