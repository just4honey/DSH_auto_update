import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { budgetState, monthKey, readUsage, recordUsage, spentThisMonth } from '../lib/budget.js'

const config = { budget: { monthlyCny: 50, warnAt: 0.8 } }

test('monthKey is a calendar month', () => {
  assert.equal(monthKey(new Date('2026-12-04T10:00:00Z')), '2026-12')
  assert.equal(monthKey(new Date('2027-01-01T00:00:00Z')), '2027-01')
})

test('spentThisMonth only counts the reference month', () => {
  const usage = [
    { ts: '2026-12-01T10:00:00.000Z', cost_cny: 1.5 },
    { ts: '2026-12-02T10:00:00.000Z', cost_cny: 2.5 },
    { ts: '2026-11-30T10:00:00.000Z', cost_cny: 100 },
    { ts: 'not-a-date', cost_cny: 5 },
  ]
  assert.equal(spentThisMonth(usage, new Date('2026-12-04T00:00:00Z')), 4)
})

test('budgetState reports ok, warn and stop', () => {
  const date = new Date('2026-12-04T00:00:00Z')
  assert.equal(budgetState({ config, usage: [], date }).state, 'ok')
  assert.equal(budgetState({ config, usage: [{ ts: '2026-12-01T00:00:00Z', cost_cny: 41 }], date }).state, 'warn')
  const stopped = budgetState({ config, usage: [{ ts: '2026-12-01T00:00:00Z', cost_cny: 50 }], date })
  assert.equal(stopped.state, 'stop')
  assert.equal(stopped.remainingCny, 0)
})

test('recordUsage appends and readUsage reads back', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'selflearn-budget-'))
  const file = path.join(dir, 'usage.jsonl')
  await recordUsage(file, { kind: 'review', costCny: 0.05, now: new Date('2026-12-04T10:00:00Z') })
  const records = await readUsage(file)
  assert.equal(records.length, 1)
  assert.equal(records[0].kind, 'review')
  assert.equal(records[0].cost_cny, 0.05)
})
