/**
 * Candidates: reviewable proposals waiting for a decision.
 *
 * One candidate is one Markdown file in the inbox. Files are immutable once
 * written: a rejection moves the file to `archive/`, so the inbox always shows
 * only what still needs attention and history is never rewritten.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, rename } from 'node:fs/promises'
import path from 'node:path'

import { ensureDir, parseFrontmatter, readDocument, serializeFrontmatter, writeFileAtomic } from './fsx.js'

/** Candidate kinds the reviewer may propose. */
export const CANDIDATE_KINDS = new Set(['rule', 'procedure', 'decision', 'simplification'])

/** File-name pattern of a candidate. */
const CANDIDATE_FILE = /^cand-\d{8}-\d{6}-[0-9a-f]{4}\.md$/

/**
 * Build a candidate id.
 * @param {Date} [now] - clock, injected for tests.
 * @returns {string} the id.
 */
export function makeCandidateId(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `cand-${stamp}-${randomBytes(2).toString('hex')}`
}

/**
 * Normalize and validate a raw candidate from the reviewer.
 * @param {unknown} raw - parsed reviewer output.
 * @returns {{kind: string, scope: string, title: string, rationale: string, diff: string,
 *   confidence: string}} a complete candidate.
 */
export function normalizeCandidate(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('candidate must be an object')
  const kind = String(raw.kind ?? '').trim()
  if (!CANDIDATE_KINDS.has(kind)) throw new Error(`unknown candidate kind: ${kind}`)
  const title = String(raw.title ?? '').trim()
  if (title === '') throw new Error('candidate title is required')
  const rationale = String(raw.rationale ?? '').trim()
  const scope = String(raw.scope ?? 'core').trim() || 'core'
  const confidence = ['low', 'medium', 'high'].includes(raw.confidence) ? raw.confidence : 'low'
  const diff = typeof raw.diff === 'string' ? raw.diff : ''
  return { kind, scope, title, rationale, diff, confidence }
}

/**
 * Hash the parts that make two candidates the same proposal.
 * @param {{kind: string, scope: string, title: string, diff: string}} candidate - candidate.
 * @returns {string} hex digest.
 */
export function candidateHash(candidate) {
  return createHash('sha256')
    .update(`${candidate.kind}|${candidate.scope}|${candidate.title}|${candidate.diff ?? ''}`)
    .digest('hex')
}

/**
 * List candidates that still need a decision.
 * @param {string} dir - inbox directory.
 * @returns {Promise<object[]>} candidates, oldest first.
 */
export async function listCandidates(dir) {
  let names
  try {
    names = await readdir(dir)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const records = []
  for (const name of names.filter((entry) => CANDIDATE_FILE.test(entry)).sort()) {
    const file = path.join(dir, name)
    const { data, body } = await readDocument(file)
    records.push({ ...data, body, path: file })
  }
  return records
}

/**
 * Read one candidate by id.
 * @param {string} dir - inbox directory.
 * @param {string} id - candidate id.
 * @returns {Promise<object|null>} the candidate or null.
 */
export async function readCandidate(dir, id) {
  const file = path.join(dir, `${String(id).replace(/[^a-z0-9-]/gi, '')}.md`)
  try {
    const { data, body } = await readDocument(file)
    return { ...data, body, path: file }
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/**
 * Write a candidate unless the same proposal is already pending.
 * @param {string} dir - inbox directory.
 * @param {object} raw - reviewer output.
 * @param {{evidence?: string[]}} [meta] - extra provenance.
 * @param {Date} [now] - clock, injected for tests.
 * @returns {Promise<{record: object|null, duplicateOf: string|null}>} write outcome.
 */
export async function writeCandidate(dir, raw, meta = {}, now = new Date()) {
  const candidate = normalizeCandidate(raw)
  const hash = candidateHash(candidate)

  const existing = (await listCandidates(dir)).find((record) => record.hash === hash)
  if (existing !== undefined) return { record: null, duplicateOf: existing.id }

  const record = {
    id: makeCandidateId(now),
    kind: candidate.kind,
    scope: candidate.scope,
    status: 'pending',
    confidence: candidate.confidence,
    created: now.toISOString(),
    hash,
    evidence: Array.isArray(meta.evidence) ? meta.evidence.map(String) : [],
  }
  const body = [
    candidate.rationale || '_причина не указана_',
    '',
    '```diff',
    candidate.diff || '',
    '```',
  ].join('\n')

  await ensureDir(dir)
  const file = path.join(dir, `${record.id}.md`)
  await writeFileAtomic(file, serializeFrontmatter({ ...record, title: candidate.title }, body))
  return { record: { ...record, title: candidate.title, path: file }, duplicateOf: null }
}

/**
 * Move a candidate out of the inbox into a named bucket.
 * @param {string} dir - inbox directory.
 * @param {string} id - candidate id.
 * @param {string} [bucket] - `archive` (rejected) or `applied`.
 * @returns {Promise<string|null>} the new path, or null when missing.
 */
export async function archiveCandidate(dir, id, bucket = 'archive') {
  const candidate = await readCandidate(dir, id)
  if (candidate === null) return null
  const target = path.join(dir, bucket)
  await mkdir(target, { recursive: true })
  const destination = path.join(target, path.basename(candidate.path))
  await rename(candidate.path, destination)
  return destination
}

/**
 * Reject a candidate by moving it to `archive/`.
 * @param {string} dir - inbox directory.
 * @param {string} id - candidate id.
 * @returns {Promise<string|null>} the archived path, or null when missing.
 */
export async function rejectCandidate(dir, id) {
  return archiveCandidate(dir, id, 'archive')
}

export { parseFrontmatter }
