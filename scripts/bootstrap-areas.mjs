#!/usr/bin/env node
/**
 * Create the five working spaces.
 *
 * Each area is a directory with its own `AGENTS.local.md` and a git repository,
 * so the Harness resolves it as a project root and picks the area rules up when
 * a session starts there. The script never overwrites an existing rules file.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = os.homedir()

/** The five areas and the rule file each starts with. */
const AREAS = [
  {
    name: 'work',
    dir: path.join(home, 'Documents', 'Work'),
    rules: `# Область: работа

Документы, презентации, таблицы, автоматизация рабочих процессов.
Готово = файл пересчитан или отрендерен, а не «сохранён».
`,
  },
  {
    name: 'bpmn',
    dir: path.join(home, 'Documents', 'Projects', 'BPMN'),
    rules: `# Область: BPMN

Основной продукт. Своя доктрина: TDD, CI, worktrees, FR-документы.
Готово = pass-строка непропущенного теста, а не exit code.
`,
  },
  {
    name: 'products',
    dir: path.join(home, 'Documents', 'Projects', 'Products'),
    rules: `# Область: продукты

Детективная игра и боты (финансы, нутрициолог). Код живёт на отдельном сервере,
поэтому деплой и доступы подтверждаются отдельно от правок.
`,
  },
  {
    name: 'personal',
    dir: path.join(home, 'Documents', 'Personal'),
    rules: `# Область: личное

Дом, личные проекты, поисковые задачи. Без рабочих ритуалов.
Эта область исключена из фонового разбора.
`,
  },
  {
    name: 'harness',
    dir: path.join(home, '.dsh'),
    rules: `# Область: харнесс

Сам агент: правила, скиллы, плагин selflearn. Изменения правил и скиллов идут
только через дифф и коммит.
`,
  },
]

function ensureRepo(dir) {
  if (existsSync(path.join(dir, '.git'))) return false
  execFileSync('git', ['-C', dir, 'init'], { stdio: 'pipe' })
  return true
}

for (const area of AREAS) {
  mkdirSync(area.dir, { recursive: true })
  const rulesFile = path.join(area.dir, 'AGENTS.local.md')
  if (!existsSync(rulesFile)) writeFileSync(rulesFile, area.rules, 'utf8')
  const initialised = ensureRepo(area.dir)
  console.log(`${area.name}: ${area.dir}${initialised ? ' (git init)' : ''}`)
}
