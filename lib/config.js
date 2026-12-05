/**
 * Configuration defaults and validation.
 *
 * The plugin declares no Cordis `Config` export on purpose: the row config is
 * validated here so a bad value produces a warning and a safe default instead
 * of failing plugin activation.
 */

/** Default configuration. Every field is documented in README.md. */
export const DEFAULTS = {
  dataDir: 'selflearn',
  areas: {
    work: '~/Documents/Work',
    bpmn: '~/Documents/Projects/BPMN',
    products: '~/Documents/Projects/Products',
    personal: '~/Documents/Personal',
    harness: '~/.dsh',
  },
  review: {
    enabled: true,
    maxPerDay: 2,
    minTurns: 3,
    costCny: 0.05,
    maxEpisodeChars: 12000,
  },
  budget: {
    monthlyCny: 50,
    warnAt: 0.8,
  },
  search: {
    enabled: true,
    alpha: 0.7,
    model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  },
  journal: {
    acceptAfterDays: 7,
  },
  weekly: {
    enabled: true,
    weekday: 'MO',
    hour: 10,
    minute: 0,
    timeZone: 'Europe/Moscow',
  },
}

/**
 * Deep-merge plain objects, ignoring unknown keys at the top two levels.
 * @param {Record<string, unknown>} base - defaults.
 * @param {Record<string, unknown>} patch - user values.
 * @returns {Record<string, unknown>} merged values.
 */
function merge(base, patch) {
  const out = { ...base }
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (!(key in base)) continue
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof base[key] === 'object') {
      out[key] = merge(base[key], value)
    } else {
      out[key] = value
    }
  }
  return out
}

/**
 * Normalize the free-form areas map.
 * @param {unknown} raw - configured areas.
 * @param {string[]} warnings - warning sink.
 * @returns {Record<string, string>} area name to path.
 */
function normalizeAreas(raw, warnings) {
  if (raw === undefined) return {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push('areas must be an object of name to path; ignored')
    return {}
  }
  const areas = {}
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== 'string' || value.trim() === '') {
      warnings.push(`areas.${name} must be a non-empty path; ignored`)
      continue
    }
    areas[name] = value.trim()
  }
  return areas
}

/**
 * Validate and normalize the row config.
 * @param {unknown} raw - the patch row config.
 * @returns {typeof DEFAULTS} normalized configuration.
 */
export function loadConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const config = merge(DEFAULTS, source)
  const warnings = []

  config.areas = normalizeAreas(source.areas === undefined ? DEFAULTS.areas : source.areas, warnings)

  if (typeof config.dataDir !== 'string' || config.dataDir.trim() === '') {
    warnings.push('dataDir must be a non-empty string; using the default')
    config.dataDir = DEFAULTS.dataDir
  }
  config.dataDir = config.dataDir.trim()

  const review = config.review
  if (!Number.isInteger(review.maxPerDay) || review.maxPerDay < 0) {
    warnings.push('review.maxPerDay must be a non-negative integer; using 2')
    review.maxPerDay = DEFAULTS.review.maxPerDay
  }
  if (!Number.isInteger(review.minTurns) || review.minTurns < 1) {
    warnings.push('review.minTurns must be a positive integer; using 3')
    review.minTurns = DEFAULTS.review.minTurns
  }
  review.enabled = review.enabled !== false

  const budget = config.budget
  if (typeof budget.monthlyCny !== 'number' || !(budget.monthlyCny > 0)) {
    warnings.push('budget.monthlyCny must be a positive number; using 50')
    budget.monthlyCny = DEFAULTS.budget.monthlyCny
  }
  if (typeof budget.warnAt !== 'number' || budget.warnAt <= 0 || budget.warnAt >= 1) {
    warnings.push('budget.warnAt must be between 0 and 1; using 0.8')
    budget.warnAt = DEFAULTS.budget.warnAt
  }

  const search = config.search
  search.enabled = search.enabled !== false
  if (typeof search.alpha !== 'number' || search.alpha < 0 || search.alpha > 1) {
    warnings.push('search.alpha must be between 0 and 1; using 0.7')
    search.alpha = DEFAULTS.search.alpha
  }
  if (typeof search.model !== 'string' || search.model.trim() === '') {
    warnings.push('search.model must be a non-empty string; using the default')
    search.model = DEFAULTS.search.model
  }

  const weekly = config.weekly
  weekly.enabled = weekly.enabled !== false
  if (!/^[A-Z]{2}$/.test(String(weekly.weekday))) {
    warnings.push('weekly.weekday must be a two-letter day; using MO')
    weekly.weekday = DEFAULTS.weekly.weekday
  }
  if (!Number.isInteger(weekly.hour) || weekly.hour < 0 || weekly.hour > 23) {
    warnings.push('weekly.hour must be 0-23; using 10')
    weekly.hour = DEFAULTS.weekly.hour
  }
  if (!Number.isInteger(weekly.minute) || weekly.minute < 0 || weekly.minute > 59) {
    warnings.push('weekly.minute must be 0-59; using 0')
    weekly.minute = DEFAULTS.weekly.minute
  }
  if (typeof weekly.timeZone !== 'string' || weekly.timeZone === '') {
    warnings.push('weekly.timeZone must be a non-empty string; using the default')
    weekly.timeZone = DEFAULTS.weekly.timeZone
  }

  const journal = config.journal
  if (!Number.isInteger(journal.acceptAfterDays) || journal.acceptAfterDays < 1) {
    warnings.push('journal.acceptAfterDays must be a positive integer; using 7')
    journal.acceptAfterDays = DEFAULTS.journal.acceptAfterDays
  }

  Object.defineProperty(config, 'warnings', { value: warnings, enumerable: false })
  return config
}
