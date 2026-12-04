import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { appendTask, makeTaskRecord, readTasks, withinDays } from '../lib/journal.js'

async function tempFile() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'selflearn-journal-'))
  return path.join(dir, 'tasks.jsonl')
}

test('makeTaskRecord keeps the documented fields', () => {
  const record = makeTaskRecord({
    sessionId: 's1',
    start: '2026-12-04T10:00:00.000Z',
    end: '2026-12-04T10:05:00.000Z',
    area: 'bpmn',
    cwd: '/tmp/bpmn',
    counters: { toolCalls: 7, retries: 1, questions: 2 },
  })
  assert.equal(record.session_id, 's1')
  assert.equal(record.area, 'bpmn')
  assert.equal(record.tool_calls, 7)
  assert.equal(record.retries, 1)
  assert.equal(record.questions, 2)
  assert.equal(record.accepted, 'default')
  assert.equal(record.tokens, null)
})

test('appendTask and readTasks round-trip records', async () => {
  const file = await tempFile()
  const record = makeTaskRecord({
    sessionId: 's1',
    start: '2026-12-04T10:00:00.000Z',
    end: '2026-12-04T10:05:00.000Z',
  })
  await appendTask(file, record)
  const records = await readTasks(file)
  assert.equal(records.length, 1)
  assert.equal(records[0].session_id, 's1')
})

test('readTasks on a missing journal returns an empty list', async () => {
  assert.deepEqual(await readTasks('/tmp/definitely-missing/journal.jsonl'), [])
})

test('withinDays filters on the end timestamp', () => {
  const now = new Date('2026-12-04T12:00:00.000Z')
  const records = [
    { end: '2026-12-04T11:00:00.000Z' },
    { end: '2026-11-01T11:00:00.000Z' },
    { end: null },
  ]
  assert.deepEqual(withinDays(records, 7, now), [records[0]])
})
