/**
 * Decision records: the "why the system is the way it is" store.
 *
 * A decision is one Markdown file with frontmatter. Records are never deleted:
 * a newer decision points at the older one through `supersedes`, so a decision
 * chain stays readable in the inbox and in search results.
 */
import { createHash, randomBytes } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import path from 'node:path'

import { ensureDir, readDocument, serializeFrontmatter, writeFileAtomic } from './fsx.js'

/** File-name pattern of a decision record. */
const DECISION_FILE = /^dec-\d{8}-\d{6}-[0-9a-f]{4}\.md$/

/**
 * Hash the parts that make two decisions the same for deduplication.
 * @param {string} title - decision title.
 * @param {string} body - decision body.
 * @returns {string} hex digest.
 */
export function contentHash(title, body) {
  return createHash('sha256').update(`${title.trim()}\n${body.trim()}`).digest('hex')
}

/**
 * Build a sortable, collision-resistant decision id.
 * @param {Date} [now] - clock, injected for tests.
 * @returns {string} the id.
 */
export function makeId(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `dec-${stamp}-${randomBytes(2).toString('hex')}`
}

/**
 * List every decision record in a directory, oldest first.
 * @param {string} dir - decisions directory.
 * @returns {Promise<object[]>} records with their `path`.
 */
export async function listDecisions(dir) {
  let names
  try {
    names = await readdir(dir)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const records = []
  for (const name of names.filter((entry) => DECISION_FILE.test(entry)).sort()) {
    const file = path.join(dir, name)
    const { data, body } = await readDocument(file)
    records.push({ ...data, body, path: file })
  }
  return records
}

/**
 * Find a decision with the same content hash.
 * @param {string} dir - decisions directory.
 * @param {string} hash - content hash.
 * @returns {Promise<object|null>} the matching record or null.
 */
export async function findDuplicate(dir, hash) {
  const records = await listDecisions(dir)
  return records.find((record) => record.hash === hash) ?? null
}

/**
 * Write a decision record, refusing duplicates.
 * @param {string} dir - decisions directory.
 * @param {{title: string, body: string, area?: string, evidence?: string[], supersedes?: string,
 *   provenance?: 'human'|'agent', strength?: 'decision'|'constraint'}} input - decision contents.
 * @param {Date} [now] - clock, injected for tests.
 * @returns {Promise<object>} the stored record with its `path`.
 */
export async function writeDecision(dir, input, now = new Date()) {
  const title = String(input.title ?? '').trim()
  const body = String(input.body ?? '').trim()
  if (title === '') throw new Error('title is required')
  if (body === '') throw new Error('body is required')

  const hash = contentHash(title, body)
  const duplicate = await findDuplicate(dir, hash)
  if (duplicate !== null) {
    const error = new Error(`duplicate of ${duplicate.id}`)
    error.code = 'DUPLICATE_DECISION'
    error.existingId = duplicate.id
    throw error
  }

  const record = {
    id: makeId(now),
    kind: 'decision',
    title,
    area: String(input.area ?? 'core'),
    status: 'active',
    provenance: input.provenance === 'agent' ? 'agent' : 'human',
    strength: input.strength === 'constraint' ? 'constraint' : 'decision',
    evidence: Array.isArray(input.evidence) ? input.evidence.map(String) : [],
    created: now.toISOString(),
    hash,
    ...(input.supersedes ? { supersedes: String(input.supersedes) } : {}),
  }

  await ensureDir(dir)
  const file = path.join(dir, `${record.id}.md`)
  await writeFileAtomic(file, serializeFrontmatter(record, body))
  return { ...record, path: file }
}
