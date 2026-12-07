/**
 * Nightly maintenance and the weekly improvement session.
 *
 * Maintenance is deterministic: rebuild the derived index, embed what is new,
 * and remember when it last ran. It never edits rules and never calls a model,
 * so it is safe to run unattended.
 */

/**
 * Whether maintenance is due.
 * @param {string|null|undefined} lastRun - ISO timestamp of the previous run.
 * @param {Date} now - current time.
 * @param {number} [intervalHours] - minimum gap in hours.
 * @returns {boolean} true when the run should happen.
 */
export function isDue(lastRun, now, intervalHours = 24) {
  const parsed = Date.parse(lastRun ?? '')
  if (!Number.isFinite(parsed)) return true
  return now.getTime() - parsed >= intervalHours * 60 * 60 * 1000
}

/**
 * Describe the maintenance outcome for logs and the status tool.
 * @param {{indexed?: number, removed?: number, vectors?: object, budget?: object}} result - run facts.
 * @returns {object} summary.
 */
export function summarizeMaintenance(result) {
  return {
    indexed: result.indexed ?? 0,
    removed: result.removed ?? 0,
    vectors: result.vectors ?? { embedded: 0, failed: false },
    budget: result.budget ?? null,
  }
}

/** Title used to keep exactly one recurring improvement session scheduled. */
export const RECURRING_TITLE = 'Selflearn: обзор улучшений'

/**
 * Build the prompt for the recurring session.
 * @returns {string} the instruction delivered to the new session.
 */
export function recurringPrompt(intervalDays = 3) {
  return [
    'Это обзор самосовершенствования за прошедший период. Сделай ровно это и ничего больше:',
    `1. Вызови selflearn_metrics с days=${intervalDays} и покажи пять чисел периода.`,
    '2. Вызови selflearn_inbox action=list и покажи кандидатов: id, вид, заголовок, одна строка причины.',
    '3. Покажи противоречия и расход бюджета, если они есть.',
    '4. Закончи вопросом: что применяем, что отклоняем, что отложить.',
    'Ничего не применяй без явного ответа человека. Если кандидатов нет, скажи это одной строкой.',
  ].join('\n')
}

/**
 * Build the RRULE for the recurring session.
 * @param {{intervalDays?: number, hour?: number, minute?: number, timeZone?: string}} [options] - schedule options.
 * @param {Date} [startDate] - anchor date; its calendar day becomes the first occurrence.
 * @returns {string} the RRULE document.
 */
export function recurringRrule(options = {}, startDate = new Date()) {
  const intervalDays = options.intervalDays ?? 3
  const hour = String(options.hour ?? 10).padStart(2, '0')
  const minute = String(options.minute ?? 0).padStart(2, '0')
  const zone = options.timeZone ?? 'Europe/Moscow'
  const pad = (value) => String(value).padStart(2, '0')
  const day = `${startDate.getFullYear()}${pad(startDate.getMonth() + 1)}${pad(startDate.getDate())}`
  return [
    `DTSTART;TZID=${zone}:${day}T${hour}${minute}00`,
    `RRULE:FREQ=DAILY;INTERVAL=${intervalDays}`,
  ].join('\n')
}
