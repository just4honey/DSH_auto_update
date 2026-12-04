/**
 * The derived search index.
 *
 * SQLite (via `node:sqlite`) holds a keyword corpus over decisions and
 * episodes. The index is a projection of the Markdown files, never the source
 * of truth: deleting the database and reindexing loses nothing. Vector columns
 * arrive in a later milestone behind the same `search` interface.
 */
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS docs (
  doc_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  area TEXT,
  title TEXT,
  body TEXT,
  hash TEXT NOT NULL,
  updated TEXT
);
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
  doc_id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61'
);
CREATE TABLE IF NOT EXISTS index_state (
  doc_id TEXT PRIMARY KEY,
  kind TEXT,
  model_id TEXT,
  dim INTEGER,
  hash TEXT,
  updated TEXT
);
`

/**
 * Open the index, creating the schema when needed.
 * @param {string} file - database path.
 * @returns {DatabaseSync} an open database handle.
 */
export function openIndex(file) {
  const db = new DatabaseSync(file)
  db.exec(SCHEMA)
  return db
}

/**
 * Hash the searchable text of a document.
 * @param {string} title - document title.
 * @param {string} body - document body.
 * @returns {string} hex digest.
 */
export function hashDoc(title, body) {
  return createHash('sha256').update(`${title ?? ''}\n${body ?? ''}`).digest('hex')
}

/**
 * Insert or update one document, skipping unchanged rows.
 * @param {DatabaseSync} db - open index.
 * @param {{doc_id: string, kind: string, area?: string, title?: string, body?: string}} doc - document.
 * @returns {boolean} true when the index changed.
 */
export function upsertDoc(db, doc) {
  const hash = hashDoc(doc.title, doc.body)
  const existing = db.prepare('SELECT hash FROM docs WHERE doc_id = ?').get(doc.doc_id)
  if (existing !== undefined && existing.hash === hash) return false

  db.prepare(
    `INSERT INTO docs (doc_id, kind, area, title, body, hash, updated)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(doc_id) DO UPDATE SET
       kind = excluded.kind, area = excluded.area, title = excluded.title,
       body = excluded.body, hash = excluded.hash, updated = excluded.updated`,
  ).run(
    doc.doc_id,
    doc.kind,
    doc.area ?? null,
    doc.title ?? '',
    doc.body ?? '',
    hash,
    new Date().toISOString(),
  )
  db.prepare('DELETE FROM docs_fts WHERE doc_id = ?').run(doc.doc_id)
  db.prepare('INSERT INTO docs_fts (doc_id, title, body) VALUES (?, ?, ?)').run(
    doc.doc_id,
    doc.title ?? '',
    doc.body ?? '',
  )
  return true
}

/**
 * Remove a document from both tables.
 * @param {DatabaseSync} db - open index.
 * @param {string} docId - document identity.
 */
export function deleteDoc(db, docId) {
  db.prepare('DELETE FROM docs_fts WHERE doc_id = ?').run(docId)
  db.prepare('DELETE FROM docs WHERE doc_id = ?').run(docId)
  db.prepare('DELETE FROM index_state WHERE doc_id = ?').run(docId)
}

/**
 * Remove every document.
 * @param {DatabaseSync} db - open index.
 */
export function clearIndex(db) {
  db.exec('DELETE FROM docs_fts; DELETE FROM docs; DELETE FROM index_state;')
}

/**
 * Count indexed documents.
 * @param {DatabaseSync} db - open index.
 * @returns {number} document count.
 */
export function countDocs(db) {
  return db.prepare('SELECT COUNT(*) AS n FROM docs').get().n
}

/**
 * Escape a query for FTS5: every token becomes a quoted phrase, joined by
 * implicit AND. Operators typed by a person cannot break the parser.
 * @param {string} query - raw query.
 * @returns {string} a MATCH expression, or an empty string.
 */
export function toMatchQuery(query) {
  const tokens = String(query ?? '')
    .split(/\s+/)
    .map((token) => token.replace(/["']/g, '').trim())
    .filter((token) => token !== '')
  if (tokens.length === 0) return ''
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(' ')
}

/**
 * Decide whether a query looks like an exact identifier rather than prose.
 * Such a query must be answered by the keyword stream first.
 * @param {string} query - raw query.
 * @returns {boolean} true for identifier-like queries.
 */
export function looksLikeIdentifier(query) {
  const text = String(query ?? '').trim()
  if (text === '') return false
  if (/["'`]/.test(text)) return true
  if (/[A-Za-z]{2,}[-_]\d+/.test(text)) return true
  if (/\b\d{3,}\b/.test(text)) return true
  if (/[\w.-]+\.(md|js|mjs|ts|tsx|json|ya?ml|py|sh|toml|db)\b/i.test(text)) return true
  return false
}

/**
 * Keyword search over the index.
 * @param {DatabaseSync} db - open index.
 * @param {string} query - raw query.
 * @param {{limit?: number, area?: string}} [options] - search options.
 * @returns {{id: string, kind: string, area: string|null, title: string, score: number,
 *   streams: {bm25: number}}[]} ranked hits.
 */
export function searchKeyword(db, query, options = {}) {
  const match = toMatchQuery(query)
  if (match === '') return []
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 8
  const area = typeof options.area === 'string' && options.area !== '' ? options.area : undefined

  const sql =
    `SELECT f.doc_id AS doc_id, d.kind AS kind, d.area AS area, d.title AS title, bm25(docs_fts) AS rank
     FROM docs_fts f JOIN docs d ON d.doc_id = f.doc_id
     WHERE docs_fts MATCH ?${area === undefined ? '' : ' AND d.area = ?'}
     ORDER BY rank LIMIT ?`
  const rows = area === undefined ? db.prepare(sql).all(match, limit) : db.prepare(sql).all(match, area, limit)

  return rows.map((row) => ({
    id: row.doc_id,
    kind: row.kind,
    area: row.area,
    title: row.title,
    score: -row.rank,
    streams: { bm25: -row.rank },
  }))
}
