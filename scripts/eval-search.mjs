#!/usr/bin/env node
/**
 * Compare the three retrieval streams on real notes.
 *
 * Usage:
 *   node scripts/eval-search.mjs [queries.json]
 *
 * The file is a JSON array of `{ "query": string, "expected": doc_id }`.
 * Without a file the script samples decision titles as queries and expects each
 * one to find its own document — a weak but honest self-retrieval check.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { listDecisions } from '../lib/decisions.js'
import { openIndex, searchKeyword, searchVectors, countVectors } from '../lib/search/db.js'
import { fuse } from '../lib/search/fusion.js'
import { createEmbedder, defaultCacheDir } from '../lib/search/embed.js'
import { loadConfig } from '../lib/config.js'
import { resolvePaths } from '../lib/paths.js'

const config = loadConfig({})
const paths = resolvePaths(config)
const limit = 8

/** Rank of the expected document in a hit list, or Infinity. */
function rankOf(hits, expected) {
  const index = hits.findIndex((hit) => hit.id === expected)
  return index < 0 ? Infinity : index + 1
}

/** Mean reciprocal rank. */
function mrr(ranks) {
  if (ranks.length === 0) return 0
  return ranks.reduce((sum, rank) => sum + (rank === Infinity ? 0 : 1 / rank), 0) / ranks.length
}

async function main() {
  const file = process.argv[2]
  const db = openIndex(paths.index)
  const embedder = createEmbedder({ model: config.search.model, cacheDir: defaultCacheDir(paths.models) })

  let cases
  if (file !== undefined) {
    cases = JSON.parse(readFileSync(path.resolve(file), 'utf8'))
  } else {
    const decisions = await listDecisions(paths.decisions)
    cases = decisions.map((decision) => ({ query: decision.title, expected: `decision:${decision.id}` }))
    console.log(`no query file given: sampling ${cases.length} decision titles`)
  }

  const keywordRanks = []
  const vectorRanks = []
  const hybridRanks = []
  for (const item of cases) {
    const keyword = searchKeyword(db, item.query, { limit })
    keywordRanks.push(rankOf(keyword, item.expected))
    let vector = []
    if (countVectors(db) > 0) {
      const vectors = await embedder.embed([item.query])
      if (vectors !== null && vectors[0] !== undefined) {
        vector = searchVectors(db, vectors[0], { limit, model: embedder.model })
      }
    }
    vectorRanks.push(rankOf(vector, item.expected))
    const hybrid = fuse({ keyword, vector, alpha: config.search.alpha, limit })
    hybridRanks.push(rankOf(hybrid, item.expected))
  }

  console.log(JSON.stringify({
    queries: cases.length,
    keyword: { mrr: mrr(keywordRanks), misses: keywordRanks.filter((rank) => rank === Infinity).length },
    vector: { mrr: mrr(vectorRanks), misses: vectorRanks.filter((rank) => rank === Infinity).length },
    hybrid: { mrr: mrr(hybridRanks), misses: hybridRanks.filter((rank) => rank === Infinity).length },
  }, null, 2))
  db.close()
}

main().catch((error) => {
  console.error(String(error?.message ?? error))
  process.exit(1)
})
