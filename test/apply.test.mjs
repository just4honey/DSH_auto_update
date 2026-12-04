import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  BLOCK_END,
  BLOCK_START,
  applyCandidate,
  buildSkillDocument,
  ruleFileFor,
  slugify,
  upsertRuleBlock,
} from '../lib/apply.js'

async function tempRoot() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'selflearn-apply-'))
  return { dir, paths: { root: path.join(dir, 'selflearn'), staging: path.join(dir, 'selflearn', 'staging') } }
}

test('upsertRuleBlock creates the marked block in an empty file', () => {
  const { text } = upsertRuleBlock('', 'Run pnpm')
  assert.match(text, new RegExp(BLOCK_START))
  assert.match(text, /- Run pnpm/)
  assert.match(text, new RegExp(BLOCK_END))
})

test('upsertRuleBlock keeps surrounding text and appends once', () => {
  const initial = 'Заголовок\n\n'
  const first = upsertRuleBlock(initial, 'Run pnpm')
  assert.match(first.text, /^Заголовок/)
  const second = upsertRuleBlock(first.text, 'Run pnpm')
  assert.equal(second.changed, false)
  const third = upsertRuleBlock(first.text, 'Run tests first')
  assert.equal(third.changed, true)
  assert.match(third.text, /- Run pnpm[\s\S]*- Run tests first/)
})

test('slugify transliterates Cyrillic and strips punctuation', () => {
  assert.equal(slugify('Правило: pnpm вместо npm'), 'pravilo-pnpm-vmesto-npm')
  assert.equal(slugify('!!!'), 'selflearn-procedure')
  assert.ok(slugify('x'.repeat(100)).length <= 48)
})

test('buildSkillDocument carries name, description and provenance', () => {
  const document = buildSkillDocument({ id: 'cand-1', title: 'Run pnpm', body: 'Why: installs failed' })
  assert.match(document, /^---\nname: run-pnpm/)
  assert.match(document, /description: Run pnpm/)
  assert.match(document, /Источник: cand-1/)
})

test('ruleFileFor maps core and area scopes', async () => {
  const { dir, paths } = await tempRoot()
  assert.equal(ruleFileFor('core', { paths }), path.join(dir, 'AGENTS.md'))
  const areaFile = ruleFileFor('area:work', { paths, areas: { work: '/tmp/work-area' } })
  assert.equal(areaFile, '/tmp/work-area/AGENTS.local.md')
  assert.throws(() => ruleFileFor('area:nope', { paths, areas: {} }), /unknown area/)
})

test('applyCandidate dry run returns a preview and writes nothing', async () => {
  const { paths } = await tempRoot()
  const outcome = await applyCandidate({
    candidate: { id: 'cand-1', kind: 'rule', scope: 'core', title: 'Run pnpm', body: 'why' },
    deps: { paths, areas: {} },
    dryRun: true,
  })
  assert.equal(outcome.ok, true)
  assert.match(outcome.preview, /- Run pnpm/)
  await assert.rejects(() => readFile(outcome.file, 'utf8'), /ENOENT/)
})

test('applyCandidate writes a rule and reports the missing git repository', async () => {
  const { paths } = await tempRoot()
  const outcome = await applyCandidate({
    candidate: { id: 'cand-1', kind: 'rule', scope: 'core', title: 'Run pnpm', body: 'why' },
    deps: { paths, areas: {} },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.changed, true)
  assert.equal(outcome.committed, false)
  assert.match(outcome.reason, /not-a-git-repository/)
  const text = await readFile(outcome.file, 'utf8')
  assert.match(text, /- Run pnpm/)
})

test('applyCandidate stages a procedure instead of publishing it', async () => {
  const { paths } = await tempRoot()
  const outcome = await applyCandidate({
    candidate: { id: 'cand-2', kind: 'procedure', title: 'Check the deploy', body: 'steps' },
    deps: { paths, areas: {} },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.reason, 'staged-only')
  const staged = await readdir(path.join(paths.staging, 'cand-2'))
  assert.deepEqual(staged, ['SKILL.md'])
})

test('applyCandidate rejects an unknown kind', async () => {
  const { paths } = await tempRoot()
  await assert.rejects(
    () => applyCandidate({ candidate: { id: 'x', kind: 'decision', title: 't' }, deps: { paths, areas: {} } }),
    /cannot apply candidate kind/,
  )
})
