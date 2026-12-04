/**
 * The background budget.
 *
 * Background work is capped per calendar month. The plugin records one usage
 * line per run; when the cap is reached the loop stops spending and keeps only
 * recording, so an unattended night cannot drain the account.
 */
import { appendJsonl, readJsonl } from './fsx.js'

/**
 * Calendar-month key for a date.
 * @param {Date} date - date.
 * @returns {string} `YYYY-MM`.
 */
export function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Sum the recorded spend for the month of `date`.
 * @param {object[]} usage - usage records with `ts` and `cost_cny`.
 * @param {Date} date - reference date.
 * @returns {number} spent CNY.
 */
export function spentThisMonth(usage, date) {
  const key = monthKey(date)
  return usage
    .filter((record) => {
      const parsed = Date.parse(record?.ts ?? '')
      return Number.isFinite(parsed) && monthKey(new Date(parsed)) === key
    })
    .map((record) => record.cost_cny)
    .filter((value) => typeof value === 'number' && Number.isFinite(value))
    .reduce((sum, value) => sum + value, 0)
}

/**
 * Decide whether background work may run.
 * @param {{config: {budget: {monthlyCny: number, warnAt: number}}, usage: object[], date?: Date}} input - state.
 * @returns {{capCny: number, spentCny: number, remainingCny: number, ratio: number,
 *   state: 'ok'|'warn'|'stop'}} the budget state.
 */
export function budgetState({ config, usage, date = new Date() }) {
  const capCny = config.budget.monthlyCny
  const spentCny = spentThisMonth(usage, date)
  const ratio = capCny <= 0 ? 1 : spentCny / capCny
  const state = ratio >= 1 ? 'stop' : ratio >= config.budget.warnAt ? 'warn' : 'ok'
  return { capCny, spentCny, remainingCny: Math.max(0, capCny - spentCny), ratio, state }
}

/**
 * Append one usage record.
 * @param {string} file - usage journal path.
 * @param {{kind: string, costCny: number, tokens?: number|null, now?: Date}} input - usage facts.
 * @returns {Promise<object>} the written record.
 */
export async function recordUsage(file, input) {
  const record = {
    ts: (input.now ?? new Date()).toISOString(),
    kind: input.kind,
    cost_cny: input.costCny,
    tokens: input.tokens ?? null,
  }
  await appendJsonl(file, record)
  return record
}

/**
 * Read every usage record.
 * @param {string} file - usage journal path.
 * @returns {Promise<object[]>} records.
 */
export async function readUsage(file) {
  return readJsonl(file)
}
