/**
 * The short context block: what is already decided, scoped to the area.
 *
 * The block is a list of pointers, not a rule book. It distinguishes
 * constraints — which need an explicit approval to change — from decisions,
 * which are meant to be re-opened by new evidence. Most of the wording exists
 * to stop the agent from defending an old choice instead of testing it.
 */

/** Shown above the list so an old decision never reads as a prohibition. */
export const CONTEXT_RULE = [
  'Это записанные решения, а не запреты. Новые данные важнее старых записей.',
  'Если задача — исследование или поиск лучшего варианта, начинай с проверки этих решений,',
  'а не с их защиты. Расхождение оформляй новым решением со ссылкой на предыдущее.',
].join(' ')

/**
 * Human-readable label of a scope.
 * @param {string} scope - `core` or `area:<name>`.
 * @returns {string} the label.
 */
export function scopeLabel(scope) {
  const value = String(scope ?? 'core')
  return value === 'core' ? 'общее' : value.replace(/^area:/, '')
}

/**
 * Short date for one record.
 * @param {unknown} created - ISO timestamp.
 * @returns {string} `dd.mm` or an empty string.
 */
export function shortDate(created) {
  const text = String(created ?? '')
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  return match === null ? '' : `${match[3]}.${match[2]}`
}

/**
 * Select the records worth showing in one area.
 * @param {object[]} decisions - every decision record.
 * @param {string} area - resolved area name.
 * @param {{limit?: number, maxChars?: number}} [options] - caps.
 * @returns {{constraints: string[], decisions: string[], truncated: boolean}} lines for the block.
 */
export function selectContext(decisions, area, options = {}) {
  const limit = options.limit ?? 10
  const maxChars = options.maxChars ?? 2000

  const active = (Array.isArray(decisions) ? decisions : []).filter(
    (record) => (record?.status ?? 'active') === 'active',
  )
  const superseded = new Set(active.map((record) => record.supersedes).filter(Boolean))
  const live = active.filter((record) => !superseded.has(record.id))

  const inScope = live.filter((record) => {
    const scope = String(record.scope ?? 'core')
    return scope === 'core' || scope === area || scope === `area:${area}`
  })

  const constraints = inScope.filter((record) => record.strength === 'constraint')
  const rules = inScope
    .filter((record) => record.strength !== 'constraint')
    .sort((left, right) => String(right.created ?? '').localeCompare(String(left.created ?? '')))

  const ordered = [...constraints, ...rules]
  const picked = []
  let used = 0
  for (const record of ordered) {
    if (picked.length >= limit) break
    const date = shortDate(record.created)
    const line = `- ${record.title} (${scopeLabel(record.scope)}${date === '' ? '' : `, ${date}`})`
    if (used + line.length > maxChars) break
    picked.push({ line, constraint: record.strength === 'constraint' })
    used += line.length
  }

  return {
    constraints: picked.filter((item) => item.constraint).map((item) => item.line),
    decisions: picked.filter((item) => !item.constraint).map((item) => item.line),
    truncated: picked.length < ordered.length,
  }
}

/**
 * Render the prompt block.
 * @param {{constraints: string[], decisions: string[], truncated?: boolean}} selection - selected lines.
 * @param {string} [area] - area name for the heading.
 * @returns {string} the block, or an empty string when there is nothing to show.
 */
export function buildContextText(selection, area) {
  const constraints = selection?.constraints ?? []
  const decisions = selection?.decisions ?? []
  if (constraints.length === 0 && decisions.length === 0) return ''

  const parts = [`## Записанные решения (selflearn${area ? `, область: ${area}` : ''})`, '', CONTEXT_RULE]
  if (constraints.length > 0) {
    parts.push('', 'Ограничения — не менять без явного «да»:', ...constraints)
  }
  if (decisions.length > 0) {
    parts.push('', 'Решения — можно пересматривать:', ...decisions)
  }
  return parts.join('\n')
}
