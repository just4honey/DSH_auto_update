import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/**
 * The plugin entry imports `@deepseek-ai/dsh-tools`, which resolves only after
 * the package dependencies are installed. The test skips in a bare checkout.
 */
async function loadPlugin(t) {
  try {
    return await import('../index.js')
  } catch (error) {
    t.skip(`@deepseek-ai/dsh-tools is not resolvable here: ${error.code ?? error.message}`)
    return null
  }
}

test('plugin entry registers its tools and disposes them', async (t) => {
  const mod = await loadPlugin(t)
  if (mod === null) return

  assert.equal(mod.name, 'selflearn')
  assert.deepEqual(mod.inject, ['tools', 'subagents', 'systemPrompt'])

  const registered = []
  const disposed = []
  let effectDisposer = null
  const ctx = {
    tools: {
      register: (definition) => {
        registered.push(definition)
        return () => disposed.push(definition.name)
      },
    },
    effect: (fn) => {
      effectDisposer = fn()
    },
    on: () => {},
  }

  mod.apply(ctx, {})
  assert.deepEqual(
    registered.map((definition) => definition.name),
    [
      'selflearn_status',
      'selflearn_remember',
      'selflearn_metrics',
      'selflearn_search',
      'selflearn_reindex',
      'selflearn_apply',
      'selflearn_review',
      'selflearn_inbox',
      'selflearn_context',
    ],
  )
  assert.equal(typeof effectDisposer, 'function')
  effectDisposer()
  assert.deepEqual(disposed, [
    'selflearn_status',
    'selflearn_remember',
    'selflearn_metrics',
    'selflearn_search',
    'selflearn_reindex',
    'selflearn_apply',
    'selflearn_review',
    'selflearn_inbox',
    'selflearn_context',
  ])
})

test('selflearn_remember writes a decision and refuses a duplicate', async (t) => {
  const mod = await loadPlugin(t)
  if (mod === null) return

  const home = await mkdtemp(path.join(os.tmpdir(), 'selflearn-home-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const registered = []
    const ctx = {
      tools: { register: (definition) => { registered.push(definition); return () => {} } },
      effect: (fn) => { fn() },
      on: () => {},
    }
    mod.apply(ctx, {})
    const remember = registered.find((definition) => definition.name === 'selflearn_remember')
    assert.ok(remember, 'selflearn_remember must be registered')

    const first = JSON.parse(await remember.execute({ title: 'Pick SQLite', body: 'One file, FTS5 built in' }))
    assert.equal(first.ok, true)
    assert.match(first.id, /^dec-\d{8}-\d{6}-[0-9a-f]{4}$/)

    const files = await readdir(path.join(home, 'selflearn', 'decisions'))
    assert.deepEqual(files, [`${first.id}.md`])

    const second = JSON.parse(await remember.execute({ title: 'Pick SQLite', body: 'One file, FTS5 built in' }))
    assert.equal(second.ok, false)
    assert.equal(second.error, 'DUPLICATE_DECISION')
    assert.equal(second.existingId, first.id)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('a live agent gets the scoped decision block as a prompt section', async (t) => {
  const mod = await loadPlugin(t)
  if (mod === null) return

  const home = await mkdtemp(path.join(os.tmpdir(), 'selflearn-agent-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { writeDecision } = await import('../lib/decisions.js')
    await writeDecision(
      path.join(home, 'selflearn', 'decisions'),
      { title: 'Use pnpm here', body: 'failed installs', area: 'bpmn' },
      new Date('2026-12-04T10:00:00Z'),
    )

    const handlers = {}
    const sections = []
    const ctx = {
      tools: { register: () => () => {} },
      effect: (fn) => { fn() },
      on: (name, fn) => { handlers[name] = fn },
    }
    mod.apply(ctx, {})
    assert.equal(typeof handlers['agent/created'], 'function')

    const agent = {
      id: 'agent-1',
      session: { id: 's1', header: { origin: 'user', cwd: '/tmp/bpmn-area' }, meta: { cwd: '/tmp/bpmn-area' } },
      ctx: { systemPrompt: { section: (definition) => { sections.push(definition); return () => {} } } },
    }
    await handlers['agent/created']({ agent })

    assert.equal(sections.length, 1)
    assert.equal(sections[0].name, 'selflearn-context')
    assert.match(sections[0].text, /Use pnpm here/)
    assert.match(sections[0].text, /Новые данные важнее старых записей/)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('subagents do not receive the block', async (t) => {
  const mod = await loadPlugin(t)
  if (mod === null) return
  const handlers = {}
  const sections = []
  const ctx = {
    tools: { register: () => () => {} },
    effect: (fn) => { fn() },
    on: (name, fn) => { handlers[name] = fn },
  }
  mod.apply(ctx, {})
  const agent = {
    id: 'agent-2',
    session: { id: 's2', header: { origin: 'subagent' }, meta: { cwd: '/tmp/w' } },
    ctx: { systemPrompt: { section: (definition) => { sections.push(definition); return () => {} } } },
  }
  await handlers['agent/created']({ agent })
  assert.equal(sections.length, 0)
})

test('the weekly session is not duplicated when the schedule list reports items', async (t) => {
  const mod = await loadPlugin(t)
  if (mod === null) return
  const created = []
  const ctx = {
    tools: { register: () => () => {} },
    effect: (fn) => { fn() },
    on: () => {},
    get: (name) =>
      name === 'schedule'
        ? {
            list: async () => ({ items: [{ title: 'Selflearn: недельный обзор улучшений' }], total: 1 }),
            create: async (task) => {
              created.push(task)
              return task
            },
          }
        : undefined,
  }
  mod.apply(ctx, {})
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(created, [])
})

test('the weekly session is created once when the schedule list is empty', async (t) => {
  const mod = await loadPlugin(t)
  if (mod === null) return
  const created = []
  const ctx = {
    tools: { register: () => () => {} },
    effect: (fn) => { fn() },
    on: () => {},
    get: (name) =>
      name === 'schedule'
        ? {
            list: async () => ({ items: [], total: 0 }),
            create: async (task) => {
              created.push(task)
              return task
            },
          }
        : undefined,
  }
  mod.apply(ctx, {})
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(created.length, 1)
  assert.match(created[0].prompt, /selflearn_metrics/)
})
