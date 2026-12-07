import test from 'node:test'
import assert from 'node:assert/strict'

import { RECURRING_TITLE, isDue, recurringPrompt, recurringRrule, summarizeMaintenance } from '../lib/maintenance.js'

test('isDue is true without a previous run or with a broken timestamp', () => {
  const now = new Date('2026-12-04T10:00:00Z')
  assert.equal(isDue(null, now), true)
  assert.equal(isDue('not-a-date', now), true)
})

test('isDue respects the interval', () => {
  const now = new Date('2026-12-04T10:00:00Z')
  assert.equal(isDue('2026-12-04T08:00:00Z', now), false)
  assert.equal(isDue('2026-12-02T08:00:00Z', now), true)
})

test('summarizeMaintenance fills missing fields', () => {
  const summary = summarizeMaintenance({ indexed: 3 })
  assert.equal(summary.indexed, 3)
  assert.equal(summary.removed, 0)
  assert.equal(summary.vectors.embedded, 0)
})

test('recurringPrompt asks for metrics, inbox and a decision question', () => {
  const prompt = recurringPrompt(3)
  assert.match(prompt, /selflearn_metrics с days=3/)
  assert.match(prompt, /пять чисел периода/)
  assert.match(prompt, /selflearn_inbox/)
  assert.match(prompt, /что применяем/)
  assert.match(prompt, /Ничего не применяй/)
})

test('recurringRrule builds every-three-days from the anchor day', () => {
  const rrule = recurringRrule({ intervalDays: 3, hour: 9, minute: 30, timeZone: 'Europe/Moscow' }, new Date('2026-12-10T00:00:00Z'))
  assert.match(rrule, /^DTSTART;TZID=Europe\/Moscow:20261210T093000/)
  assert.match(rrule, /RRULE:FREQ=DAILY;INTERVAL=3/)
})

test('RECURRING_TITLE is a stable human-readable name', () => {
  assert.equal(RECURRING_TITLE, 'Selflearn: обзор улучшений')
})
