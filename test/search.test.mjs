import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { countDocs, looksLikeIdentifier, openIndex, searchKeyword, toMatchQuery, upsertDoc } from '../lib/search/db.js'
import { reindex, syncIndex } from '../lib/search/indexer.js'
import { writeDecision } from '../lib/decisions.js'
import { appendTask, makeTaskRecord } from '../lib/journal.js'

async function tempDb() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'selflearn-search-'))
  return { db: openIndex(path.join(dir, 'index.db')), dir }
}

test('toMatchQuery quotes tokens and rejects an empty query', () => {
  assert.equal(toMatchQuery('  '), '')
  assert.equal(toMatchQuery('hybrid search'), '"hybrid" "search"')
  assert.equal(toMatchQuery('say "hi"'), '"say" "hi"')
})

test('looksLikeIdentifier recognizes exact-shaped queries', () => {
  assert.equal(looksLikeIdentifier('TS-999'), true)
  assert.equal(looksLikeIdentifier('error 404'), true)
  assert.equal(looksLikeIdentifier('src/lib/search/db.js'), true)
  assert.equal(looksLikeIdentifier('"exact phrase"'), true)
  assert.equal(looksLikeIdentifier('как мы выбирали память'), false)
})

test('upsertDoc indexes a document and search finds it', async () => {
  const { db } = await tempDb()
  assert.equal(upsertDoc(db, { doc_id: 'd1', kind: 'decision', area: 'harness', title: 'Hybrid search', body: 'Weighted interpolation beats RRF' }), true)
  const hits = searchKeyword(db, 'interpolation')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].id, 'd1')
  assert.ok(hits[0].streams.bm25 > 0)
  db.close()
})

test('upsertDoc skips an unchanged document', async () => {
  const { db } = await tempDb()
  const doc = { doc_id: 'd1', kind: 'decision', title: 'T', body: 'B' }
  assert.equal(upsertDoc(db, doc), true)
  assert.equal(upsertDoc(db, doc), false)
  db.close()
})

test('searchKeyword filters by area and respects the limit', async () => {
  const { db } = await tempDb()
  upsertDoc(db, { doc_id: 'a', kind: 'decision', area: 'work', title: 'Alpha', body: 'needle' })
  upsertDoc(db, { doc_id: 'b', kind: 'decision', area: 'bpmn', title: 'Beta', body: 'needle' })
  const all = searchKeyword(db, 'needle')
  assert.equal(all.length, 2)
  const filtered = searchKeyword(db, 'needle', { area: 'bpmn' })
  assert.deepEqual(filtered.map((hit) => hit.id), ['b'])
  assert.equal(searchKeyword(db, 'needle', { limit: 1 }).length, 1)
  db.close()
})

test('reindex rebuilds from decisions and journal', async () => {
  const { db } = await tempDb()
  const home = await mkdtemp(path.join(os.tmpdir(), 'selflearn-home-'))
  const paths = {
    decisions: path.join(home, 'decisions'),
    tasks: path.join(home, 'journal', 'tasks.jsonl'),
  }
  await writeDecision(paths.decisions, { title: 'Pick SQLite', body: 'One file, FTS5 built in', area: 'harness' })
  await appendTask(paths.tasks, makeTaskRecord({ sessionId: 's1', start: '2026-12-04T10:00:00.000Z', end: '2026-12-04T10:05:00.000Z', area: 'harness', counters: { toolCalls: 3 } }))

  const first = await reindex(db, { paths })
  assert.equal(first.indexed, 2)
  assert.equal(countDocs(db), 2)

  const second = await syncIndex(db, { paths })
  assert.equal(second.indexed, 0)
  assert.equal(second.removed, 0)

  await writeDecision(paths.decisions, { title: 'Second', body: 'another', area: 'work' })
  const third = await syncIndex(db, { paths })
  assert.equal(third.indexed, 1)
  assert.equal(countDocs(db), 3)
  db.close()
})

test('searchKeyword on an empty index returns no hits', async () => {
  const { db } = await tempDb()
  assert.deepEqual(searchKeyword(db, 'anything'), [])
  db.close()
})
