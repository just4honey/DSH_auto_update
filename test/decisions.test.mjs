import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { contentHash, findDuplicate, listDecisions, makeId, writeDecision } from '../lib/decisions.js'

const FIXED = new Date('2026-12-04T10:11:12.000Z')

async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), 'selflearn-decisions-'))
}

test('makeId is sortable and matches the file pattern', () => {
  const id = makeId(FIXED)
  assert.match(id, /^dec-\d{8}-\d{6}-[0-9a-f]{4}$/)
})

test('writeDecision stores a record that can be listed back', async () => {
  const dir = await tempDir()
  const record = await writeDecision(
    dir,
    { title: 'Hybrid search', body: 'Weighted interpolation, not RRF.', area: 'harness', evidence: ['session:abc'] },
    FIXED,
  )
  assert.equal(record.kind, 'decision')
  assert.equal(record.area, 'harness')
  assert.deepEqual(record.evidence, ['session:abc'])
  assert.equal(record.provenance, 'human')

  const [stored] = await listDecisions(dir)
  assert.equal(stored.id, record.id)
  assert.equal(stored.title, 'Hybrid search')
  assert.equal(stored.body.trim(), 'Weighted interpolation, not RRF.')
})

test('writeDecision refuses a duplicate and names the existing record', async () => {
  const dir = await tempDir()
  const first = await writeDecision(dir, { title: 'Same', body: 'Same body' }, FIXED)
  await assert.rejects(
    () => writeDecision(dir, { title: 'Same', body: 'Same body' }, FIXED),
    (error) => error.code === 'DUPLICATE_DECISION' && error.existingId === first.id,
  )
})

test('writeDecision keeps supersede links', async () => {
  const dir = await tempDir()
  const first = await writeDecision(dir, { title: 'Old', body: 'old body' }, FIXED)
  const second = await writeDecision(
    dir,
    { title: 'New', body: 'new body', supersedes: first.id },
    new Date('2026-12-05T10:00:00.000Z'),
  )
  assert.equal(second.supersedes, first.id)
})

test('writeDecision validates required fields', async () => {
  const dir = await tempDir()
  await assert.rejects(() => writeDecision(dir, { title: '  ', body: 'x' }), /title is required/)
  await assert.rejects(() => writeDecision(dir, { title: 'x', body: '  ' }), /body is required/)
})

test('listDecisions on a missing directory returns an empty list', async () => {
  const dir = await tempDir()
  assert.deepEqual(await listDecisions(path.join(dir, 'missing')), [])
})

test('findDuplicate compares the content hash, not the file name', async () => {
  const dir = await tempDir()
  await writeDecision(dir, { title: 'A', body: 'B' }, FIXED)
  const found = await findDuplicate(dir, contentHash('A', 'B'))
  assert.ok(found)
  assert.equal(await findDuplicate(dir, contentHash('A', 'C')), null)
})

test('writeDecision records constraint strength and defaults to decision', async () => {
  const dir = await tempDir()
  const plain = await writeDecision(dir, { title: 'Plain', body: 'plain body' }, FIXED)
  assert.equal(plain.strength, 'decision')
  const constraint = await writeDecision(
    dir,
    { title: 'No rights changes', body: 'requires approval', strength: 'constraint' },
    new Date('2026-12-05T10:00:00.000Z'),
  )
  assert.equal(constraint.strength, 'constraint')
  const [first, second] = await listDecisions(dir)
  assert.equal(first.strength, 'decision')
  assert.equal(second.strength, 'constraint')
})
