/**
 * Metrics over the task journal.
 *
 * The numbers answer one question: is the agent getting better at this person's
 * work? Acceptance is reported as two separate counts — explicit (the human
 * said so or a check passed) and default (no correction within the window) —
 * so a rising total never hides a falling explicit rate.
 */

/**
 * Wilson score interval for a binomial proportion.
 * @param {number} successes - positive outcomes.
 * @param {number} total - sample size.
 * @param {number} [z] - normal quantile, 1.96 for 95%.
 * @returns {{low: number, high: number}|null} interval, or null for an empty sample.
 */
export function wilson(successes, total, z = 1.96) {
  if (total <= 0) return null
  const p = successes / total
  const denominator = 1 + (z * z) / total
  const center = p + (z * z) / (2 * total)
  const margin = z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))
  return {
    low: Math.max(0, (center - margin) / denominator),
    high: Math.min(1, (center + margin) / denominator),
  }
}

/**
 * Average a numeric field, ignoring nulls.
 * @param {object[]} records - journal records.
 * @param {string} field - field name.
 * @returns {number|null} average, or null when no record carries the field.
 */
function average(records, field) {
  const values = records.map((record) => record[field]).filter((value) => typeof value === 'number')
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/**
 * Summarize journal records.
 * @param {object[]} records - journal records.
 * @returns {object} the summary.
 */
export function summarize(records) {
  const tasks = records.length
  const explicit = records.filter((record) => record.accepted === 'explicit').length
  const reworked = records.filter((record) => record.accepted === 'reworked').length
  const accepted = tasks - reworked

  return {
    tasks,
    accepted,
    acceptedExplicit: explicit,
    acceptedDefault: tasks - explicit - reworked,
    reworked,
    reworkRate: tasks === 0 ? null : reworked / tasks,
    acceptanceInterval: wilson(accepted, tasks),
    avgToolCalls: average(records, 'tool_calls'),
    avgRetries: average(records, 'retries'),
    avgQuestions: average(records, 'questions'),
    totalCostCny: records
      .map((record) => record.cost_cny)
      .filter((value) => typeof value === 'number')
      .reduce((sum, value) => sum + value, 0),
  }
}
