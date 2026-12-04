import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  candidateHash,
  listCandidates,
  normalizeCandidate,
  readCandidate,
  rejectCandidate,
  writeCandidate,
} from '../lib/candidates.js'

async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), 'selflearn-inbox-'))
}

const FIXED = new Date('2026-12-04T10:00:00.000Z')

test('normalizeCandidate accepts a complete candidate', () => {
  const candidate = normalizeCandidate({
    kind: 'rule',
    scope: 'area:bpmn',
    title: 'Run pnpm, not npm',
    rationale: 'two failed installs',
    diff: '-npm install\n+pnpm install',
    confidence: 'high',
  })
  assert.equal(candidate.kind, 'rule')
  assert.equal(candidate.confidence, 'high')
})

test('normalizeCandidate rejects an unknown kind and an empty title', () => {
  assert.throws(() => normalizeCandidate({ kind: 'nonsense', title: 'x' }), /unknown candidate kind/)
  assert.throws(() => normalizeCandidate({ kind: 'rule', title: '   ' }), /title is required/)
})

test('normalizeCandidate defaults scope and confidence', () => {
  const candidate = normalizeCandidate({ kind: 'decision', title: 'Pick SQLite' })
  assert.equal(candidate.scope, 'core')
  assert.equal(candidate.confidence, 'low')
  assert.equal(candidate.diff, '')
})

test('writeCandidate stores a file that listCandidates returns', async () => {
  const dir = await tempDir()
  const { record, duplicateOf } = await writeCandidate(
    dir,
    { kind: 'rule', scope: 'core', title: 'Use pnpm', rationale: 'install failed', diff: '-npm\n+pnpm' },
    { evidence: ['session:s1'] },
    FIXED,
  )
  assert.equal(duplicateOf, null)
  assert.match(record.id, /^cand-\d{8}-\d{6}-[0-9a-f]{4}$/)

  const listed = await listCandidates(dir)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].status, 'pending')
  assert.equal(listed[0].evidence[0], 'session:s1')
  assert.match(listed[0].body, /\+pnpm/)
})

test('writeCandidate refuses the same proposal twice', async () => {
  const dir = await tempDir()
  const raw = { kind: 'rule', scope: 'core', title: 'Use pnpm', rationale: 'install failed' }
  const first = await writeCandidate(dir, raw, {}, FIXED)
  const second = await writeCandidate(dir, raw, {}, FIXED)
  assert.equal(second.record, null)
  assert.equal(second.duplicateOf, first.record.id)
})

test('candidateHash ignores confidence and rationale', () => {
  const base = { kind: 'rule', scope: 'core', title: 'T', diff: 'd' }
  assert.equal(candidateHash(base), candidateHash({ ...base, confidence: 'high', rationale: 'other' }))
  assert.notEqual(candidateHash(base), candidateHash({ ...base, diff: 'other' }))
})

test('rejectCandidate moves the file out of the inbox', async () => {
  const dir = await tempDir()
  const { record } = await writeCandidate(dir, { kind: 'rule', title: 'T' }, {}, FIXED)
  const archived = await rejectCandidate(dir, record.id)
  assert.ok(archived.endsWith(`${record.id}.md`))
  assert.equal(await readCandidate(dir, record.id), null)
  assert.deepEqual(await readdir(dir), ['archive'])
  assert.deepEqual(await listCandidates(dir), [])
})

test('rejectCandidate on an unknown id returns null', async () => {
  const dir = await tempDir()
  assert.equal(await rejectCandidate(dir, 'cand-19700101-000000-0000'), null)
})
