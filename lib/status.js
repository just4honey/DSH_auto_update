/**
 * Diagnostic snapshot of the plugin's own state.
 *
 * The status tool is the first thing to call when the loop appears idle: it
 * reports where the plugin looks for its data and which of those places exist
 * already, without creating anything.
 */
import { existsSync } from 'node:fs'

/**
 * Build the status object returned by `selflearn_status`.
 * @param {{version: string, config: object, paths: Record<string, string>}} input - plugin facts.
 * @returns {object} JSON-serializable status.
 */
export function buildStatus({ version, config, paths }) {
  const present = {}
  for (const [key, value] of Object.entries(paths)) {
    present[key] = existsSync(value)
  }
  return {
    version,
    dataDir: config.dataDir,
    milestone: 'M2',
    reviewEnabled: config.review.enabled,
    budgetCny: config.budget.monthlyCny,
    searchEnabled: config.search.enabled,
    paths,
    present,
    warnings: config.warnings ?? [],
  }
}
