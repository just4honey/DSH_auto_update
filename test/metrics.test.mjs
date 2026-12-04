import test from 'node:test'
import assert from 'node:assert/strict'

import { summarize, wilson } from '../lib/metrics.js'

test('wilson returns null for an empty sample', () => {
  assert.equal(wilson(0, 0), null)
})

test('wilson brackets the observed proportion', () => {
  const interval = wilson(8, 10)
  assert.ok(interval.low < 0.8 && interval.high > 0.8)
  assert.ok(interval.low >= 0 && interval.high <= 1)
})

test('wilson stays inside [0, 1] at the extremes', () => {
  const none = wilson(0, 5)
  assert.equal(none.low, 0)
  assert.ok(none.high > 0)
  const all = wilson(5, 5)
  assert.equal(all.high, 1)
  assert.ok(all.low < 1)
})

test('summarize separates explicit from default acceptance', () => {
  const records = [
    { accepted: 'explicit', tool_calls: 4, retries: 0, questions: 1, cost_cny: 0.5 },
    { accepted: 'default', tool_calls: 6, retries: 1, questions: 0, cost_cny: 0.25 },
    { accepted: 'reworked', tool_calls: 10, retries: 2, questions: 3, cost_cny: 0.75 },
  ]
  const summary = summarize(records)
  assert.equal(summary.tasks, 3)
  assert.equal(summary.acceptedExplicit, 1)
  assert.equal(summary.acceptedDefault, 1)
  assert.equal(summary.reworked, 1)
  assert.equal(summary.accepted, 2)
  assert.ok(Math.abs(summary.reworkRate - 1 / 3) < 1e-9)
  assert.equal(summary.avgToolCalls, (4 + 6 + 10) / 3)
  assert.equal(summary.avgQuestions, (1 + 0 + 3) / 3)
  assert.equal(summary.totalCostCny, 1.5)
  assert.ok(summary.acceptanceInterval.low <= 2 / 3)
})

test('summarize handles an empty journal without dividing by zero', () => {
  const summary = summarize([])
  assert.equal(summary.tasks, 0)
  assert.equal(summary.reworkRate, null)
  assert.equal(summary.avgToolCalls, null)
  assert.equal(summary.acceptanceInterval, null)
  assert.equal(summary.totalCostCny, 0)
})
