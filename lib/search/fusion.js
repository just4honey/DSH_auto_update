/**
 * Fusion of the keyword and vector streams.
 *
 * Plain reciprocal-rank fusion discards how confident a stream is, which is why
 * it loses to a single strong stream on a large share of queries. The loop uses
 * a weighted interpolation of min-max normalized scores instead, and flips the
 * weights for identifier-like queries where exact words must win.
 */

/**
 * Normalize hit scores into `[0, 1]`.
 *
 * Keyword scores are unbounded, so they are rescaled by the observed range.
 * Cosine similarity already lives on a comparable scale, so it is only clamped:
 * rescaling it would turn a weak best hit into a confident 1.0.
 * @param {{id: string, score: number}[]} hits - stream hits.
 * @param {'minmax'|'clamp'} [mode] - normalization mode.
 * @returns {Map<string, number>} normalized score by id.
 */
export function normalizeScores(hits, mode = 'minmax') {
  if (mode === 'clamp') {
    const clamped = new Map()
    for (const hit of hits ?? []) {
      if (typeof hit.score !== 'number' || !Number.isFinite(hit.score)) continue
      clamped.set(hit.id, Math.min(1, Math.max(0, hit.score)))
    }
    return clamped
  }
  const scores = new Map()
  if (!Array.isArray(hits) || hits.length === 0) return scores
  let min = Infinity
  let max = -Infinity
  for (const hit of hits) {
    if (typeof hit.score !== 'number' || !Number.isFinite(hit.score)) continue
    if (hit.score < min) min = hit.score
    if (hit.score > max) max = hit.score
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return scores
  const span = max - min
  for (const hit of hits) {
    if (typeof hit.score !== 'number' || !Number.isFinite(hit.score)) continue
    scores.set(hit.id, span === 0 ? 1 : (hit.score - min) / span)
  }
  return scores
}

/**
 * Fuse two ranked streams.
 * @param {object} input - fusion input.
 * @param {{id: string, kind?: string, area?: string, title?: string, score: number}[]} input.keyword - keyword hits.
 * @param {{id: string, kind?: string, area?: string, title?: string, score: number}[]} input.vector - vector hits.
 * @param {number} [input.alpha] - weight of the vector stream; defaults to 0.7.
 * @param {number} [input.limit] - result limit; defaults to 8.
 * @param {boolean} [input.identifier] - identifier-like query, keyword must lead.
 * @returns {object[]} fused hits with per-stream scores.
 */
export function fuse({ keyword = [], vector = [], alpha = 0.7, limit = 8, identifier = false }) {
  const weight = identifier ? 0.3 : alpha
  const keywordScores = normalizeScores(keyword, 'minmax')
  const vectorScores = normalizeScores(vector, 'clamp')

  const merged = new Map()
  for (const hit of keyword) {
    merged.set(hit.id, {
      id: hit.id,
      kind: hit.kind,
      area: hit.area,
      title: hit.title,
      streams: { bm25: hit.score },
      score: 0,
    })
  }
  for (const hit of vector) {
    const existing = merged.get(hit.id)
    if (existing === undefined) {
      merged.set(hit.id, {
        id: hit.id,
        kind: hit.kind,
        area: hit.area,
        title: hit.title,
        streams: { vec: hit.score },
        score: 0,
      })
    } else {
      existing.streams.vec = hit.score
    }
  }

  const results = [...merged.values()].map((hit) => ({
    ...hit,
    score: weight * (vectorScores.get(hit.id) ?? 0) + (1 - weight) * (keywordScores.get(hit.id) ?? 0),
  }))
  results.sort((left, right) => right.score - left.score)
  return results.slice(0, Math.max(1, limit))
}
