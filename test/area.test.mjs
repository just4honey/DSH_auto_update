import test from 'node:test'
import assert from 'node:assert/strict'

import { areaOf, expandHome } from '../lib/area.js'

test('expandHome replaces a leading tilde', () => {
  assert.ok(expandHome('~/work').endsWith('/work'))
  assert.equal(expandHome('/absolute/path'), '/absolute/path')
})

test('areaOf matches the exact root and its children', () => {
  const areas = { work: '/Users/p/Documents/Work' }
  assert.equal(areaOf('/Users/p/Documents/Work', areas), 'work')
  assert.equal(areaOf('/Users/p/Documents/Work/project', areas), 'work')
})

test('areaOf does not match a sibling with the same prefix text', () => {
  const areas = { work: '/Users/p/Documents/Work' }
  assert.equal(areaOf('/Users/p/Documents/Workshop', areas), 'unknown')
})

test('areaOf prefers the longest matching prefix', () => {
  const areas = { core: '/Users/p/Documents', work: '/Users/p/Documents/Work' }
  assert.equal(areaOf('/Users/p/Documents/Work/x', areas), 'work')
  assert.equal(areaOf('/Users/p/Documents/Other', areas), 'core')
})

test('areaOf returns unknown without a cwd or areas', () => {
  assert.equal(areaOf(undefined, {}), 'unknown')
  assert.equal(areaOf('/somewhere', {}), 'unknown')
})
