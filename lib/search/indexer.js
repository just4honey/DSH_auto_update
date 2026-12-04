/**
 * Turns the Markdown stores into search documents.
 *
 * Collecting is cheap and idempotent: reindexing after a crash, a model change
 * or a corrupted database gives the same result.
 */
import { listDecisions } from '../decisions.js'
import { readTasks } from '../journal.js'
import { clearIndex, countDocs, deleteDoc, upsertDoc } from './db.js'

/**
 * Collect every searchable document from the plugin's stores.
 * @param {{paths: Record<string, string>}} deps - resolved paths.
 * @returns {Promise<object[]>} documents.
 */
export async function collectDocuments({ paths }) {
  const docs = []

  for (const decision of await listDecisions(paths.decisions)) {
    docs.push({
      doc_id: `decision:${decision.id}`,
      kind: 'decision',
      area: decision.area ?? 'core',
      title: decision.title ?? '',
      body: decision.body ?? '',
    })
  }

  for (const task of await readTasks(paths.tasks)) {
    const title = `Задача ${task.area ?? 'unknown'} ${String(task.end ?? '').slice(0, 10)}`
    docs.push({
      doc_id: `task:${task.task_id ?? task.session_id}`,
      kind: 'episode',
      area: task.area ?? 'unknown',
      title,
      body: `tool_calls ${task.tool_calls ?? 0}; retries ${task.retries ?? 0}; questions ${task.questions ?? 0}; accepted ${task.accepted ?? 'default'}`,
    })
  }

  return docs
}

/**
 * Rebuild the index from scratch.
 * @param {import('node:sqlite').DatabaseSync} db - open index.
 * @param {{paths: Record<string, string>}} deps - resolved paths.
 * @returns {Promise<{indexed: number, total: number}>} counts.
 */
export async function reindex(db, deps) {
  clearIndex(db)
  const docs = await collectDocuments(deps)
  for (const doc of docs) upsertDoc(db, doc)
  return { indexed: docs.length, total: countDocs(db) }
}

/**
 * Bring the index in line with the stores without dropping it.
 * @param {import('node:sqlite').DatabaseSync} db - open index.
 * @param {{paths: Record<string, string>}} deps - resolved paths.
 * @returns {Promise<{indexed: number, removed: number, total: number}>} counts.
 */
export async function syncIndex(db, deps) {
  const docs = await collectDocuments(deps)
  const keep = new Set(docs.map((doc) => doc.doc_id))
  let indexed = 0
  for (const doc of docs) {
    if (upsertDoc(db, doc)) indexed += 1
  }
  const known = db.prepare('SELECT doc_id FROM docs').all().map((row) => row.doc_id)
  let removed = 0
  for (const id of known) {
    if (!keep.has(id)) {
      deleteDoc(db, id)
      removed += 1
    }
  }
  return { indexed, removed, total: countDocs(db) }
}
