import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildEpisode,
  buildReviewPrompt,
  contentText,
  looksLikeCorrection,
  parseReviewOutput,
  runReview,
  textOfResult,
} from '../lib/review.js'

const config = { review: { maxEpisodeChars: 4000 } }

test('looksLikeCorrection matches correction phrases only', () => {
  assert.equal(looksLikeCorrection('не так, переделай'), true)
  assert.equal(looksLikeCorrection('я не понял'), true)
  assert.equal(looksLikeCorrection('сделай отчёт за ноябрь'), false)
})

test('contentText joins text blocks', () => {
  assert.equal(contentText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }), 'a\nb')
  assert.equal(contentText({ content: 'plain' }), 'plain')
  assert.equal(contentText({}), '')
})

test('buildEpisode keeps the tail and clips long messages', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'первое' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(5000) }] },
    { role: 'user', content: [{ type: 'text', text: 'последнее' }] },
  ]
  const episode = buildEpisode(messages, { maxChars: 4000, perMessageChars: 100 })
  assert.match(episode, /человек: первое/)
  assert.match(episode, /последнее/)
  assert.ok(episode.length <= 4200)
})

test('buildReviewPrompt embeds the episode and the known decisions', () => {
  const prompt = buildReviewPrompt('человек: привет', { decisions: ['Pick SQLite'], area: 'harness' })
  assert.match(prompt, /Pick SQLite/)
  assert.match(prompt, /harness/)
  assert.match(prompt, /"nothing"/)
})

test('parseReviewOutput accepts JSON wrapped in prose', () => {
  const parsed = parseReviewOutput('Вот результат: {"nothing": false, "candidates":[{"kind":"rule","title":"T"}]} конец')
  assert.equal(parsed.nothing, false)
  assert.equal(parsed.candidates.length, 1)
})

test('parseReviewOutput treats nothing, garbage and empty output as nothing', () => {
  assert.equal(parseReviewOutput('{"nothing": true}').nothing, true)
  assert.equal(parseReviewOutput('no json here').nothing, true)
  assert.equal(parseReviewOutput('').nothing, true)
  assert.equal(parseReviewOutput('{"candidates":[]}').nothing, true)
})

test('textOfResult reads the shapes a subagent result may use', () => {
  assert.equal(textOfResult('plain'), 'plain')
  assert.equal(textOfResult({ output: 'out' }), 'out')
  assert.equal(textOfResult({ text: 'txt' }), 'txt')
  assert.equal(textOfResult({ message: { content: [{ type: 'text', text: 'msg' }] } }), 'msg')
  assert.equal(textOfResult(null), '')
})

test('runReview writes parsed candidates through the injected writer', async () => {
  const written = []
  const outcome = await runReview({
    agent: { session: { deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'не так' }] }] } },
    config,
    area: 'harness',
    startActivation: async () => ({
      result: Promise.resolve({ output: '{"nothing": false, "candidates":[{"kind":"rule","title":"T","rationale":"R"}]}' }),
      dispose: async () => {},
    }),
    writeCandidate: async (raw) => {
      written.push(raw)
      return { record: { id: 'cand-1' }, duplicateOf: null }
    },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.written.length, 1)
  assert.equal(written[0].title, 'T')
})

test('runReview reports an unavailable subagent instead of throwing', async () => {
  const outcome = await runReview({
    agent: { session: { deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] } },
    config,
    startActivation: async () => {
      throw new Error('no service')
    },
    writeCandidate: async () => ({ record: null, duplicateOf: null }),
  })
  assert.equal(outcome.ok, false)
  assert.match(outcome.reason, /subagent-unavailable/)
})

test('runReview reports an empty episode', async () => {
  const outcome = await runReview({
    agent: { session: { deriveMessages: () => [] } },
    config,
    startActivation: async () => {
      throw new Error('must not be called')
    },
    writeCandidate: async () => ({ record: null, duplicateOf: null }),
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.reason, 'empty-episode')
})
