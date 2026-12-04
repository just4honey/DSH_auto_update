import test from 'node:test'
import assert from 'node:assert/strict'

import { fuse, normalizeScores } from '../lib/search/fusion.js'

test('normalizeScores maps the best hit to 1 and the worst to 0', () => {
  const scores = normalizeScores([
    { id: 'a', score: 10 },
    { id: 'b', score: 5 },
    { id: 'c', score: 0 },
  ])
  assert.equal(scores.get('a'), 1)
  assert.equal(scores.get('b'), 0.5)
  assert.equal(scores.get('c'), 0)
})

test('normalizeScores returns ones when every score is equal', () => {
  const scores = normalizeScores([{ id: 'a', score: 3 }, { id: 'b', score: 3 }])
  assert.equal(scores.get('a'), 1)
  assert.equal(scores.get('b'), 1)
})

test('normalizeScores tolerates an empty stream', () => {
  assert.equal(normalizeScores([]).size, 0)
})

test('normalizeScores clamps cosine scores instead of rescaling them', () => {
  const scores = normalizeScores([{ id: 'a', score: 0.25 }, { id: 'b', score: 0.1 }], 'clamp')
  assert.equal(scores.get('a'), 0.25)
  assert.equal(scores.get('b'), 0.1)
})

test('fuse prefers the dense stream for prose', () => {
  const hits = fuse({
    keyword: [{ id: 'k', title: 'keyword', score: 1 }],
    vector: [{ id: 'v', title: 'vector', score: 0.9 }],
    alpha: 0.7,
  })
  assert.equal(hits[0].id, 'v')
  assert.ok(hits[0].score < 0.9, 'a fused score must not exceed the strongest stream')
})

test('fuse prefers the keyword stream for identifier queries', () => {
  const hits = fuse({
    keyword: [{ id: 'k', title: 'keyword', score: 1 }],
    vector: [{ id: 'v', title: 'vector', score: 0.9 }],
    alpha: 0.7,
    identifier: true,
  })
  assert.equal(hits[0].id, 'k')
})

test('fuse merges streams and keeps per-stream scores', () => {
  const hits = fuse({
    keyword: [{ id: 'both', title: 'both', score: 2 }],
    vector: [
      { id: 'both', title: 'both', score: 0.8 },
      { id: 'v', title: 'vector only', score: 0.5 },
    ],
  })
  const both = hits.find((hit) => hit.id === 'both')
  assert.equal(both.streams.bm25, 2)
  assert.equal(both.streams.vec, 0.8)
  assert.ok(hits.some((hit) => hit.id === 'v' && hit.streams.vec === 0.5))
})

test('fuse respects the limit and an empty input', () => {
  const hits = fuse({ keyword: Array.from({ length: 20 }, (_, index) => ({ id: `d${index}`, score: index })), limit: 3 })
  assert.equal(hits.length, 3)
  assert.deepEqual(fuse({}), [])
})
