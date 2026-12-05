import test from 'node:test'
import assert from 'node:assert/strict'

import { CONTEXT_RULE, buildContextText, scopeLabel, selectContext, shortDate } from '../lib/context.js'

const decisions = [
  { id: 'd1', title: 'Core decision', scope: 'core', status: 'active', strength: 'decision', created: '2026-12-01T10:00:00.000Z' },
  { id: 'd2', title: 'BPMN decision', scope: 'area:bpmn', status: 'active', strength: 'decision', created: '2026-12-03T10:00:00.000Z' },
  { id: 'd3', title: 'Work decision', scope: 'area:work', status: 'active', strength: 'decision', created: '2026-12-02T10:00:00.000Z' },
  { id: 'd4', title: 'No rights changes', scope: 'core', status: 'active', strength: 'constraint', created: '2026-11-01T10:00:00.000Z' },
  { id: 'd5', title: 'Old decision', scope: 'core', status: 'archived', strength: 'decision', created: '2026-11-01T10:00:00.000Z' },
  { id: 'd6', title: 'Replaced decision', scope: 'core', status: 'active', strength: 'decision', created: '2026-11-01T10:00:00.000Z' },
  { id: 'd7', title: 'Replacement', scope: 'core', status: 'active', strength: 'decision', created: '2026-12-04T10:00:00.000Z', supersedes: 'd6' },
]

test('scopeLabel and shortDate format record metadata', () => {
  assert.equal(scopeLabel('core'), 'общее')
  assert.equal(scopeLabel('area:bpmn'), 'bpmn')
  assert.equal(shortDate('2026-12-04T10:00:00.000Z'), '04.12')
  assert.equal(shortDate(undefined), '')
})

test('selectContext keeps only the area, hides archived and superseded', () => {
  const selection = selectContext(decisions, 'bpmn')
  const text = [...selection.constraints, ...selection.decisions].join('\n')
  assert.match(text, /BPMN decision/)
  assert.match(text, /Core decision/)
  assert.doesNotMatch(text, /Work decision/)
  assert.doesNotMatch(text, /Old decision/)
  assert.doesNotMatch(text, /Replaced decision/)
  assert.match(text, /Replacement/)
})

test('selectContext puts constraints first and labels them', () => {
  const selection = selectContext(decisions, 'bpmn')
  assert.equal(selection.constraints.length, 1)
  assert.match(selection.constraints[0], /No rights changes/)
  assert.ok(selection.decisions.every((line) => !line.includes('No rights changes')))
})

test('selectContext respects the limit and the character budget', () => {
  const few = selectContext(decisions, 'bpmn', { limit: 2 })
  assert.equal(few.constraints.length + few.decisions.length, 2)
  assert.equal(few.truncated, true)
  const tiny = selectContext(decisions, 'bpmn', { maxChars: 10 })
  assert.equal(tiny.constraints.length + tiny.decisions.length, 0)
  assert.equal(tiny.truncated, true)
})

test('selectContext on an empty store returns nothing', () => {
  const selection = selectContext([], 'bpmn')
  assert.deepEqual(selection.constraints, [])
  assert.deepEqual(selection.decisions, [])
  assert.equal(selection.truncated, false)
})

test('buildContextText contains the review rule and both sections', () => {
  const selection = selectContext(decisions, 'bpmn')
  const text = buildContextText(selection, 'bpmn')
  assert.ok(text.includes(CONTEXT_RULE))
  assert.match(text, /Ограничения — не менять без явного «да»/)
  assert.match(text, /Решения — можно пересматривать/)
  assert.match(text, /область: bpmn/)
})

test('buildContextText is empty when there is nothing to show', () => {
  assert.equal(buildContextText({ constraints: [], decisions: [] }, 'bpmn'), '')
})

test('buildContextText omits the constraints heading when there are none', () => {
  const text = buildContextText({ constraints: [], decisions: ['- A (core)'] }, 'core')
  assert.doesNotMatch(text, /Ограничения/)
  assert.match(text, /Решения/)
})
