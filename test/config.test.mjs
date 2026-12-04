import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULTS, loadConfig } from '../lib/config.js'

test('loadConfig returns documented defaults', () => {
  const config = loadConfig(undefined)
  assert.equal(config.dataDir, 'selflearn')
  assert.equal(config.review.enabled, true)
  assert.equal(config.review.maxPerDay, 2)
  assert.equal(config.review.minTurns, 3)
  assert.equal(config.budget.monthlyCny, 50)
  assert.equal(config.budget.warnAt, 0.8)
  assert.equal(config.search.alpha, 0.7)
  assert.equal(config.journal.acceptAfterDays, 7)
  assert.deepEqual(config.warnings, [])
})

test('loadConfig merges nested values and keeps sibling defaults', () => {
  const config = loadConfig({ review: { maxPerDay: 5 } })
  assert.equal(config.review.maxPerDay, 5)
  assert.equal(config.review.minTurns, DEFAULTS.review.minTurns)
  assert.equal(config.budget.monthlyCny, DEFAULTS.budget.monthlyCny)
})

test('loadConfig ignores unknown keys', () => {
  const config = loadConfig({ nope: 1, review: { other: 2 } })
  assert.equal('nope' in config, false)
  assert.equal('other' in config.review, false)
})

test('loadConfig replaces invalid values and records a warning', () => {
  const config = loadConfig({
    dataDir: '   ',
    review: { maxPerDay: -1, minTurns: 0 },
    budget: { monthlyCny: 0, warnAt: 2 },
    search: { alpha: 3, model: '' },
    journal: { acceptAfterDays: 0 },
  })
  assert.equal(config.dataDir, 'selflearn')
  assert.equal(config.review.maxPerDay, 2)
  assert.equal(config.review.minTurns, 3)
  assert.equal(config.budget.monthlyCny, 50)
  assert.equal(config.budget.warnAt, 0.8)
  assert.equal(config.search.alpha, 0.7)
  assert.equal(config.search.model, DEFAULTS.search.model)
  assert.equal(config.journal.acceptAfterDays, 7)
  assert.equal(config.warnings.length, 8)
})

test('loadConfig treats explicit false as disabled', () => {
  const config = loadConfig({ review: { enabled: false }, search: { enabled: false } })
  assert.equal(config.review.enabled, false)
  assert.equal(config.search.enabled, false)
})
