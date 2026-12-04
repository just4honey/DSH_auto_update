/**
 * The task journal: one JSON line per finished turn that did real work.
 *
 * The journal is the only place metrics come from. It is append-only and safe
 * to truncate: every reader tolerates missing or malformed lines.
 */
import { appendJsonl, readJsonl } from './fsx.js'

/**
 * Build one journal record.
 * @param {object} input - record fields.
 * @param {string} input.sessionId - session identity.
 * @param {number} input.turn - session turn number when known.
 * @param {string} input.area - resolved area name.
 * @param {string} [input.cwd] - session working directory.
 * @param {string} input.start - ISO timestamp of the first counted action.
 * @param {string} input.end - ISO timestamp when the turn stopped.
 * @param {{toolCalls: number, retries: number, questions: number}} input.counters - turn counters.
 * @param {'explicit'|'default'|'reworked'} [input.accepted] - acceptance state.
 * @returns {object} the record.
 */
export function makeTaskRecord(input) {
  const counters = input.counters ?? {}
  return {
    task_id: `${input.sessionId}:${input.turn ?? input.start}`,
    session_id: input.sessionId,
    turn: input.turn ?? null,
    area: input.area ?? 'unknown',
    cwd: input.cwd ?? null,
    start: input.start,
    end: input.end,
    tool_calls: counters.toolCalls ?? 0,
    retries: counters.retries ?? 0,
    questions: counters.questions ?? 0,
    tokens: null,
    cost_cny: null,
    diff_lines: null,
    accepted: input.accepted ?? 'default',
  }
}

/**
 * Append a record to the journal.
 * @param {string} file - absolute journal path.
 * @param {object} record - journal record.
 */
export async function appendTask(file, record) {
  await appendJsonl(file, record)
}

/**
 * Read every journal record.
 * @param {string} file - absolute journal path.
 * @returns {Promise<object[]>} records.
 */
export async function readTasks(file) {
  const records = await readJsonl(file)
  return records.filter((record) => record && typeof record === 'object')
}

/**
 * Keep records whose `end` timestamp is within the last `days` days.
 * @param {object[]} records - journal records.
 * @param {number} days - window size.
 * @param {Date} [now] - clock, injected for tests.
 * @returns {object[]} records inside the window.
 */
export function withinDays(records, days, now = new Date()) {
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000
  return records.filter((record) => {
    const time = Date.parse(record.end ?? '')
    return Number.isFinite(time) && time >= cutoff
  })
}
