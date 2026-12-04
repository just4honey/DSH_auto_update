import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { parseFrontmatter, readDocument, serializeFrontmatter, writeFileAtomic, appendJsonl, readJsonl } from '../lib/fsx.js'

async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), 'selflearn-fsx-'))
}

test('serializeFrontmatter round-trips plain, array and quoted values', () => {
  const text = serializeFrontmatter(
    { id: 'dec-1', title: 'Use SQLite: because it fits', evidence: ['session:a', 'task:1'], created: '2026-12-04T10:00:00.000Z' },
    'Body line',
  )
  const { data, body } = parseFrontmatter(text)
  assert.equal(data.id, 'dec-1')
  assert.equal(data.title, 'Use SQLite: because it fits')
  assert.deepEqual(data.evidence, ['session:a', 'task:1'])
  assert.equal(body.trim(), 'Body line')
})

test('parseFrontmatter tolerates a document without a block', () => {
  const { data, body } = parseFrontmatter('just text')
  assert.deepEqual(data, {})
  assert.equal(body, 'just text')
})

test('writeFileAtomic creates the parent directory and leaves no temp file', async () => {
  const dir = await tempDir()
  const file = path.join(dir, 'nested', 'record.md')
  await writeFileAtomic(file, 'hello')
  assert.equal(await readFile(file, 'utf8'), 'hello')
  const { readdir } = await import('node:fs/promises')
  assert.deepEqual(await readdir(path.dirname(file)), ['record.md'])
})

test('readDocument returns frontmatter and body', async () => {
  const dir = await tempDir()
  const file = path.join(dir, 'record.md')
  await writeFileAtomic(file, serializeFrontmatter({ kind: 'decision' }, 'why'))
  const { data, body } = await readDocument(file)
  assert.equal(data.kind, 'decision')
  assert.equal(body.trim(), 'why')
})

test('appendJsonl and readJsonl skip a truncated tail', async () => {
  const dir = await tempDir()
  const file = path.join(dir, 'log.jsonl')
  await appendJsonl(file, { a: 1 })
  await appendJsonl(file, { a: 2 })
  const { appendFile } = await import('node:fs/promises')
  await appendFile(file, '{"a":', 'utf8')
  assert.deepEqual(await readJsonl(file), [{ a: 1 }, { a: 2 }])
})

test('readJsonl returns an empty list for a missing file', async () => {
  const dir = await tempDir()
  assert.deepEqual(await readJsonl(path.join(dir, 'missing.jsonl')), [])
})
