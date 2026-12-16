/**
 * dsh-docs-guard — проверки документации проекта.
 *
 * Общие для любого проекта владельца: плагин ничего не знает про tinvest-hunter
 * заранее, а смотрит, что в проекте действительно есть. Проверка, которой не к
 * чему прицепиться (нет .env.example, нет docs/, нет питона), честно говорит
 * «неприменимо», а не выдумывает расхождение.
 *
 * Всё здесь только читает. Ни одна проверка не пишет файлы и не зовёт git
 * с изменяющими командами.
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const SKIP_DIRS = new Set([
  '.git', 'node_modules', '.venv', 'venv', '__pycache__', '.mypy_cache',
  'dist', 'build', 'tmp', '.next', '.cache', 'coverage', '.tox',
  // Чужой код, принесённый в проект целиком: его доки и адреса — не наши.
  'subprojects', 'vendor', 'third_party', 'third-party', 'external', 'deps',
])

const MAX_FILES = 200000

/* Канон хранения документации. Разделы верхнего уровня фиксированы, тип
   документа внутри раздела — один и тот же; новые каталоги не появляются. */
const DOCS_SECTIONS = {
  modules: 'module',
  operations: 'operation',
  reference: 'reference',
  agents: 'agent',
  plans: 'plan',
  adr: 'adr',
  handoff: 'handoff',
  incidents: 'incident',
  ideas: 'idea',
  mockups: 'mockup',
}
const DOCS_ROOT_FILES = new Set(['README.md', 'architecture.md'])
const DOCS_SOURCE_SECTIONS = new Set(['modules', 'operations', 'reference'])
const CURRENT_STATE_SECTIONS = new Set(['modules', 'operations', 'reference', 'agents'])
const ARTIFACT_SECTIONS = new Set(['plans', 'ideas', 'adr', 'handoff', 'incidents', 'mockups'])
const CODE_EXTENSIONS = [
  '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.go', '.java', '.kt',
  '.rs', '.rb', '.php', '.cs', '.c', '.cpp', '.h', '.hpp', '.sh', '.ps1',
  '.sql', '.html', '.css', '.vue', '.svelte', '.swift',
]

/* Вопросы, на которые обязан ответить верх любого документа. Человеческая
   шапка нужна, чтобы по первым строкам было понятно, тот ли это файл. */
const HEADER_QUESTIONS = [
  { label: 'Что это', pattern: /^Что это(?:\s+за\s+файл)?\s*:\s*(.*)$/i },
  { label: 'Что описывает', pattern: /^Что описывает\s*:\s*(.*)$/i },
  { label: 'Зачем нужно', pattern: /^Зачем\s+(?:это\s+)?нужно\s*:\s*(.*)$/i },
]

function run(file, args, cwd) {
  const result = spawnSync(file, args, { cwd, encoding: 'utf8', timeout: 30000 })
  return { ok: result.status === 0, out: (result.stdout || '').trim(), err: (result.stderr || '').trim() }
}

function gitRoot(start) {
  const found = run('git', ['rev-parse', '--show-toplevel'], start)
  return found.ok ? found.out : null
}

function isGitRepo(root) {
  return run('git', ['rev-parse', '--git-dir'], root).ok
}

/** Краткий список изменённых путей из `git status --porcelain`. */
function gitChanged(root) {
  const status = run('git', ['status', '--porcelain'], root)
  if (!status.ok) return []
  const paths = []
  for (const line of status.out.split('\n')) {
    if (!line.trim()) continue
    // XY<пробел>путь; переименование: "R  старый -> новый".
    const path = line.slice(3).trim()
    const arrow = path.indexOf(' -> ')
    paths.push(arrow === -1 ? path : path.slice(arrow + 4))
  }
  return paths
}

/** Все файлы проекта по расширениям; глубина ограничена, каталоги сборки пропущены. */
function walkFiles(root, extensions) {
  const found = []
  const stack = ['']
  let visited = 0
  while (stack.length > 0 && visited < MAX_FILES) {
    const prefix = stack.pop()
    let entries
    try {
      entries = readdirSync(join(root, prefix), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const rel = prefix ? prefix + '/' + entry.name : entry.name
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
        stack.push(rel)
        continue
      }
      if (!entry.isFile()) continue
      visited++
      if (extensions.some((ext) => entry.name.endsWith(ext))) found.push(rel)
    }
  }
  return found
}

/**
 * Кэш одного прогона: обход дерева и чтение файлов общие для всех проверок.
 * Проверок семнадцать, и каждая раньше обходила проект и читала доки заново.
 */
let runMemo = null

function readText(root, path) {
  if (runMemo !== null && runMemo.reads.has(path)) return runMemo.reads.get(path)
  let text = ''
  try {
    text = readFileSync(join(root, path), 'utf8')
  } catch {
    text = ''
  }
  if (runMemo !== null) runMemo.reads.set(path, text)
  return text
}

/** Текст файла в том виде, в каком он попадёт в коммит: из индекса, иначе с диска. */
function committedText(root, path) {
  const staged = run('git', ['show', ':' + path], root)
  return staged.ok ? staged.out : readText(root, path)
}

function sectionOf(agents, title) {
  const head = '## ' + title
  const start = agents.indexOf(head)
  if (start === -1) return null
  const after = agents.indexOf('\n## ', start + head.length)
  return agents.slice(start, after === -1 ? undefined : after)
}

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/

/** Тестовый или документационный файл: адреса в нём — не рабочая настройка. */
function isNotWorkingCode(path) {
  const segments = path.split('/')
  if (segments.some((part) => part === 'tests' || part === 'test' || part === '__tests__' || part === 'docs' || part === 'tmp')) return true
  const name = segments[segments.length - 1]
  return /^(test_|smoke[._-]|conftest\.py$)/.test(name) || /\.(test|spec)\.[a-z]+$/.test(name)
}

/* ------------------------------------------------------------------ */
/* Настройки проекта: .docs-guard.json                                 */
/* ------------------------------------------------------------------ */

/**
 * Необязательный файл настроек в корне проекта:
 *   { "ignore": ["docs/tinvest_api/", "gnome-connections-46.0/"], "disable": ["cards"] }
 * `ignore` — префиксы путей, которые плагин не смотрит (чужой код, выгрузки API);
 * `disable` — идентификаторы проверок, которые в проекте не нужны.
 */
function loadConfig(root) {
  const path = join(root, '.docs-guard.json')
  if (!existsSync(path)) return { ignore: [], disable: [] }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [])
    return { ignore: list(parsed.ignore), disable: list(parsed.disable) }
  } catch {
    return { ignore: [], disable: [] }
  }
}

function isIgnored(path, ignore) {
  if (!ignore || ignore.length === 0) return false
  return ignore.some((prefix) => {
    const clean = String(prefix).replace(/\/+$/, '')
    return path === clean || path.startsWith(clean + '/')
  })
}

/** Файлы проекта по расширениям с учётом игнорируемых префиксов. */
function filesOf(root, extensions, ignore) {
  const key = extensions.join(',') + '|' + (ignore || []).join(',')
  if (runMemo !== null && runMemo.walks.has(key)) return runMemo.walks.get(key)
  const found = walkFiles(root, extensions).filter((path) => !isIgnored(path, ignore))
  if (runMemo !== null) runMemo.walks.set(key, found)
  return found
}

/* ------------------------------------------------------------------ */
/* Проверки                                                            */
/* ------------------------------------------------------------------ */

function checkRules(root) {
  const title = 'Правила проекта'
  if (!existsSync(join(root, 'AGENTS.md'))) {
    return {
      id: 'rules', title, status: 'skip',
      note: 'нет AGENTS.md — правилам проекта неоткуда взяться',
      errors: [], warnings: [],
    }
  }
  return { id: 'rules', title, status: 'ok', errors: [], warnings: [] }
}

function checkEnv(root, ctx) {
  const title = 'Переменные окружения'
  const empty = { id: 'env', title, errors: [], warnings: [] }
  const agentsPath = join(root, 'AGENTS.md')
  if (!existsSync(join(root, '.env.example'))) {
    return { ...empty, status: 'skip', note: 'нет .env.example — сравнивать нечего' }
  }
  if (!existsSync(agentsPath)) {
    return { ...empty, status: 'skip', note: 'нет AGENTS.md — не с чем сверять переменные' }
  }
  const agents = readFileSync(agentsPath, 'utf8')
  const policy = sectionOf(agents, 'Адреса — только из окружения') || sectionOf(agents, 'Инструкции агента')
  const contract = sectionOf(agents, 'Контур')
  const errors = []
  const warnings = []

  const declared = new Map()
  for (const line of readText(root, '.env.example').split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim())
    if (match && !match[1].endsWith('_FILE')) declared.set(match[1], match[2])
  }
  if (declared.size === 0) {
    return { ...empty, status: 'skip', note: '.env.example пуст — объявленных переменных нет' }
  }

  const described = new Set()
  for (const section of [policy, contract]) {
    for (const hit of section ? section.match(/`[A-Z][A-Z0-9_]*`/g) || [] : []) described.add(hit.slice(1, -1))
  }

  for (const envName of described) {
    if (!declared.has(envName)) {
      errors.push({ file: '.env.example', message: 'переменная ' + envName + ' описана в AGENTS.md, но не объявлена в .env.example' })
    }
  }

  /* Само объявление в .env.example читателем не считается: иначе любая
     переменная «находится» в собственном файле и мусор не виден. */
  const sourceFiles = filesOf(root, ['.md', '.py', '.mjs', '.js', '.ts', '.yaml', '.yml', '.toml', '.json'], ctx.ignore)
  const source = sourceFiles.map((path) => readText(root, path)).join('\n')
  for (const envName of declared.keys()) {
    if (new RegExp('\\b' + envName + '\\b').test(source)) continue
    errors.push({ file: '.env.example', message: 'переменная ' + envName + ' объявлена и никем не читается — мусор' })
  }

  for (const [envName, value] of declared) {
    if (!/_(URL|DSN)$/.test(envName)) continue
    const looksLikeAddress = /^[a-z][a-z0-9+.-]*:\/\//.test(value) || /^[A-Za-z0-9._-]+:[0-9]{2,5}$/.test(value)
    if (!looksLikeAddress) {
      errors.push({ file: '.env.example', message: 'у адресной переменной ' + envName + ' значение не похоже на адрес: ' + JSON.stringify(value) })
    }
  }

  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors, warnings }
}

function checkAddresses(root, ctx) {
  const title = 'Адреса в коде'
  const empty = { id: 'addresses', title, errors: [], warnings: [] }
  if (!existsSync(join(root, 'AGENTS.md'))) {
    return { ...empty, status: 'skip', note: 'нет AGENTS.md — правило адресов не записано' }
  }
  const files = filesOf(root, ['.py', '.mjs'], ctx.ignore).filter((path) => !isNotWorkingCode(path))
  if (files.length === 0) {
    return { ...empty, status: 'skip', note: 'нет python/node-файлов — проверять нечего' }
  }
  const address = /[0-9]{1,3}(\.[0-9]{1,3}){3}|localhost|:[0-9]{4,5}\//
  const errors = []
  for (const path of files) {
    committedText(root, path).split('\n').forEach((line, index) => {
      if (!address.test(line)) return
      errors.push({ file: path, message: path.split('/').pop() + ':' + (index + 1) + ': ' + line.trim().slice(0, 200) })
    })
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

/**
 * Правило владельца запрещает подставлять адрес или имя службы по умолчанию:
 * незаданная переменная должна ронять запуск сразу, а умолчание тихо прячет
 * недонастроенный контур. Пустая заглушка (`os.environ.get(name, "")`) — не
 * умолчание: код сам проверяет её и падает. Строки читаем из файлов, а не через
 * `git grep`: двоеточие в тексте строки ломает разбор вывода.
 */
function checkEnvReads(root, ctx) {
  const title = 'Переменные без умолчаний'
  const empty = { id: 'envreads', title, errors: [], warnings: [] }
  const files = filesOf(root, ['.py'], ctx.ignore).filter((path) => !isNotWorkingCode(path))
  if (files.length === 0) {
    return { ...empty, status: 'skip', note: 'нет python-файлов — проверять нечего' }
  }
  const errors = []
  const warnings = []
  for (const path of files) {
    committedText(root, path).split('\n').forEach((line, index) => {
      if (!line.includes('os.environ.get(')) return
      // Умолчание — первый строковый литерал после имени переменной.
      const found = /os\.environ\.get\([^,)]*,\s*(["'])([^"']*)\1/.exec(line)
      if (!found) return
      const value = found[2].trim()
      if (value === '') return
      const entry = {
        file: path,
        message: path.split('/').pop() + ':' + (index + 1) + ': умолчание для переменной: ' + line.trim().slice(0, 200),
      }
      // Адрес или порт в умолчании — ошибка; прочее значение — подсказка.
      if (/^(https?:|\/)/.test(value) || /:[0-9]{2,5}$/.test(value)) errors.push(entry)
      else warnings.push(entry)
    })
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors, warnings: warnings.slice(0, 20) }
}

function checkChangelog(root, today, ctx) {
  const title = 'Changelog'
  const empty = { id: 'changelog', title, errors: [], warnings: [] }
  const path = join(root, 'CHANGELOG.md')
  if (!existsSync(path)) {
    if (existsSync(join(root, 'AGENTS.md'))) {
      return {
        ...empty, status: 'fail',
        errors: [{ file: 'CHANGELOG.md', message: 'нет файла — по правилам владельца проект без changelog заводит CHANGELOG.md' }],
      }
    }
    return { ...empty, status: 'skip', note: 'нет CHANGELOG.md' }
  }
  const text = readFileSync(path, 'utf8')
  const heading = '## ' + today
  const errors = []
  if (!text.includes(heading)) {
    errors.push({ file: 'CHANGELOG.md', message: 'нет записи за сегодня (' + today + ' МСК)' })
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

/** CHANGELOG.md в любой папке — история, а не описание текущего состояния. */
function isChangelog(path) {
  return /(^|\/)CHANGELOG\.md$/.test(path)
}

function docsSection(path) {
  if (!path.startsWith('docs/')) return null
  const parts = path.split('/')
  return parts.length >= 3 ? parts[1] : null
}

/** Документы, которые отвечают за текущее состояние системы. */
function isCurrentStateDoc(path) {
  if (path === 'docs/architecture.md') return true
  const section = docsSection(path)
  return section !== null && CURRENT_STATE_SECTIONS.has(section)
}

/** Идеи, планы, решения, передачи, разборы и макеты — артефакты, не текущее состояние. */
function isArtifactDoc(path) {
  const section = docsSection(path)
  return section !== null && ARTIFACT_SECTIONS.has(section)
}

function stripFrontMatter(text) {
  if (!text.startsWith('---\n')) return text
  const end = text.indexOf('\n---', 4)
  if (end === -1) return text
  const after = text.indexOf('\n', end + 4)
  return after === -1 ? '' : text.slice(after + 1)
}

function headerLine(line) {
  return line.replace(/^\s*>\s?/, '').replace(/^\s*[-*]\s+/, '').replace(/\*\*/g, '').trim()
}

function checkRefs(root, ctx) {
  const title = 'Ссылки в документации'
  const empty = { id: 'refs', title, errors: [], warnings: [] }
  const files = filesOf(root, ['.md'], ctx.ignore).filter((path) => !path.startsWith('.agents/') && !isChangelog(path))
  if (files.length === 0) {
    return { ...empty, status: 'skip', note: 'нет markdown-файлов' }
  }
  const errors = []
  const seen = new Set()
  const linkPattern = /\]\(([^)\s]+)\)/g
  const plainPattern = /(?:^|[\s(])((?:docs|skills|tools|src)\/[A-Za-z0-9_.\/-]+\.(?:md|py|mjs|ts|json|ya?ml))/g
  for (const file of files) {
    const text = readText(root, file)
    if (!text) continue
    const targets = []
    for (const match of text.matchAll(linkPattern)) targets.push(match[1])
    for (const match of text.matchAll(plainPattern)) targets.push(match[1])
    for (const raw of targets) {
      const key = file + '>' + raw
      if (seen.has(key)) continue
      seen.add(key)
      const clean = raw.split('#')[0]
      /* Абсолютные адреса, якоря и пути от корня файловой системы — не наши. */
      if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('/')) continue
      const candidates = [
        join(root, clean.replace(/^\.\.\//, '')),
        join(dirname(join(root, file)), clean),
      ]
      if (candidates.some((candidate) => existsSync(candidate))) continue
      errors.push({ file, message: 'ссылка ведёт в пустоту: ' + raw })
    }
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

/** Структура docs/: разрешённые разделы, имена файлов и обязательные шапки. */
function checkStructure(root, ctx) {
  const title = 'Структура документации'
  const empty = { id: 'structure', title, errors: [], warnings: [] }
  const docsPath = join(root, 'docs')
  if (!existsSync(docsPath)) {
    return { ...empty, status: 'skip', note: 'нет каталога docs/ — структуру проверять не по чему' }
  }
  const errors = []
  let entries = []
  try {
    entries = readdirSync(docsPath, { withFileTypes: true })
  } catch {
    entries = []
  }
  const sections = Object.keys(DOCS_SECTIONS).join(', ')
  for (const entry of entries) {
    const path = 'docs/' + entry.name
    if (isIgnored(path, ctx.ignore)) continue
    if (entry.isDirectory()) {
      if (!DOCS_SECTIONS[entry.name]) {
        errors.push({ file: path, message: 'неразрешённый раздел; допустимы: ' + sections })
      }
    } else if (entry.isFile() && !DOCS_ROOT_FILES.has(entry.name)) {
      errors.push({ file: path, message: 'файл в корне docs/; разрешены только README.md и architecture.md' })
    }
  }
  if (!existsSync(join(docsPath, 'README.md'))) {
    errors.push({ file: 'docs/README.md', message: 'нет карты документации — создай README.md со ссылками на все документы' })
  }
  const files = filesOf(root, [''], ctx.ignore).filter((path) => path.startsWith('docs/'))
  for (const path of files) {
    const parts = path.split('/')
    if (parts.length === 2) continue
    const section = parts[1]
    if (!DOCS_SECTIONS[section]) continue
    const name = parts[parts.length - 1]
    if (name !== 'README.md' && !/^[a-z0-9][a-z0-9.-]*$/.test(name)) {
      errors.push({ file: path, message: 'имя файла: строчная латиница, цифры, дефис и точка' })
    }
    if (!name.endsWith('.md')) {
      if (section !== 'mockups') {
        errors.push({ file: path, message: 'в docs/' + section + '/ допустимы только .md; картинки и макеты — в docs/mockups/' })
      }
      continue
    }
    const data = parseFrontMatter(readText(root, path))
    const expected = DOCS_SECTIONS[section]
    if (!data) {
      errors.push({
        file: path,
        message: 'нет YAML-шапки; нужны type: ' + expected +
          (DOCS_SOURCE_SECTIONS.has(section) ? ' и sources:' : ''),
      })
      continue
    }
    if (data.type !== expected) {
      errors.push({
        file: path,
        message: (data.type ? 'type: ' + data.type : 'нет type') + '; для docs/' + section + '/ нужен type: ' + expected,
      })
    }
    if (DOCS_SOURCE_SECTIONS.has(section) && (!Array.isArray(data.sources) || data.sources.length === 0)) {
      errors.push({ file: path, message: 'нет sources: — карточка должна объявлять, какие файлы и каталоги она описывает' })
    }
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

/** Обязательная человеческая шапка в начале каждого документа под docs/. */
function checkHeaders(root, ctx) {
  const title = 'Шапка документа'
  const empty = { id: 'headers', title, errors: [], warnings: [] }
  const files = filesOf(root, ['.md'], ctx.ignore).filter((path) => path.startsWith('docs/'))
  if (files.length === 0) {
    return { ...empty, status: 'skip', note: 'нет markdown-документов в docs/' }
  }
  const errors = []
  const warnings = []
  for (const path of files) {
    const text = readText(root, path)
    if (!text.trim()) {
      errors.push({ file: path, message: 'файл пустой' })
      continue
    }
    const lines = stripFrontMatter(text).split('\n').slice(0, 20).map(headerLine)
    const found = []
    for (const question of HEADER_QUESTIONS) {
      const index = lines.findIndex((line) => question.pattern.test(line))
      if (index === -1) {
        errors.push({ file: path, message: 'в начале файла нет ответа «' + question.label + ':»' })
        continue
      }
      const match = question.pattern.exec(lines[index])
      const answer = String((match && match[1]) || '').trim()
      if (!answer) {
        errors.push({ file: path, message: 'пустой ответ на «' + question.label + ':»' })
      } else if (answer.length > 300) {
        warnings.push({
          file: path,
          message: 'ответ «' + question.label + ':» длинный (' + answer.length + ' символов) — сократи до одной строки',
        })
      }
      found.push({ index, label: question.label })
    }
    for (let i = 1; i < found.length; i++) {
      if (found[i].index > found[i - 1].index) continue
      errors.push({
        file: path,
        message: 'ответы должны идти в порядке: Что это, Что описывает, Зачем нужно',
      })
      break
    }
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors, warnings }
}

/**
 * Архитектура и доки: каждый верхнеуровневый каталог кода должен быть описан
 * карточкой (через её sources) или явно исключён в .docs-guard.json.
 */
function checkArchitecture(root, ctx) {
  const title = 'Соответствие архитектуры'
  const empty = { id: 'architecture', title, errors: [], warnings: [] }
  if (!existsSync(join(root, 'docs'))) {
    return { ...empty, status: 'skip', note: 'нет каталога docs/ — архитектуру не с чем сверять' }
  }
  const cards = cardsWithSources(root, ctx).filter((card) => isCurrentStateDoc(card.path))
  const codeFiles = filesOf(root, CODE_EXTENSIONS, ctx.ignore)
  const topDirs = new Set()
  for (const path of codeFiles) {
    if (path.startsWith('docs/')) continue
    const first = path.split('/')[0]
    if (path.includes('/') && first && !SKIP_DIRS.has(first) && !first.startsWith('.')) topDirs.add(first)
  }
  const errors = []
  for (const dir of [...topDirs].sort()) {
    const covered = cards.some((card) => card.sources.some((source) => {
      const clean = String(source).replace(/^\.\//, '').replace(/\/+$/, '')
      return clean === dir || clean.startsWith(dir + '/') || dir.startsWith(clean + '/')
    }))
    if (!covered) {
      errors.push({
        file: dir + '/',
        message: 'каталог кода не описан ни одной карточкой с sources: и не исключён в .docs-guard.json',
      })
    }
  }
  const note = topDirs.size === 0 ? 'каталогов кода нет' : ''
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', note, errors }
}

/** Карта docs/README.md: ссылка на каждый документ .md, кроме самой карты. */
function checkMap(root, ctx) {
  const title = 'Карта документации'
  const empty = { id: 'map', title, errors: [], warnings: [] }
  const indexPath = 'docs/README.md'
  if (!existsSync(join(root, indexPath))) {
    return { ...empty, status: 'skip', note: 'нет docs/README.md — карты нет' }
  }
  const docs = filesOf(root, ['.md'], ctx.ignore).filter((path) => path.startsWith('docs/') && path !== indexPath)
  if (docs.length === 0) return { ...empty, status: 'ok', note: 'документов нет' }
  const text = readText(root, indexPath)
  const linked = new Set()
  for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = match[1].split('#')[0]
    if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('/')) continue
    linked.add(resolve(join(root, 'docs'), raw))
  }
  const errors = []
  for (const doc of docs) {
    if (linked.has(resolve(join(root, doc)))) continue
    errors.push({ file: indexPath, message: 'в карте нет ссылки на ' + doc })
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

function checkCards(root, ctx) {
  const title = 'Карточки контейнеров'
  const empty = { id: 'cards', title, errors: [], warnings: [] }
  const base = join(root, 'docs/modules/containers')
  if (!existsSync(base)) {
    return { ...empty, status: 'skip', note: 'нет docs/modules/containers — карточек контейнеров нет' }
  }
  const cards = filesOf(root, ['.md'], ctx.ignore).filter((path) => path.startsWith('docs/modules/containers/'))
  if (cards.length === 0) {
    return { ...empty, status: 'fail', errors: [{ file: 'docs/modules/containers', message: 'каталог есть, карточек в нём нет' }] }
  }
  const errors = []
  for (const card of cards) {
    const text = readText(root, card)
    if (!text.trim()) {
      errors.push({ file: card, message: 'карточка пустая' })
      continue
    }
    const anchors = text.match(/\]\(((?:\.{1,2}\/)?[^)\s#]+(?:#[^)\s]+)?)\)/g) || []
    for (const anchor of anchors) {
      const target = anchor.slice(2, -1).split('#')[0]
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue
      const candidates = [
        join(root, target.replace(/^(\.\.\/)+/, '')),
        join(dirname(join(root, card)), target),
      ]
      if (candidates.some((candidate) => existsSync(candidate))) continue
      errors.push({ file: card, message: 'ссылка ведёт в пустоту: ' + target })
    }
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

function checkPython(root, ctx) {
  const title = 'Окружение питона'
  const empty = { id: 'python', title, errors: [], warnings: [] }
  const py = filesOf(root, ['.py'], ctx.ignore)
  if (py.length === 0) {
    return { ...empty, status: 'skip', note: 'нет python-файлов' }
  }
  const script = [
    'import sys',
    'from importlib import util',
    'mods = {n: util.find_spec(n) is not None for n in ("tomllib", "yaml")}',
    'print(repr(mods))',
    'print(sys.version.split()[0])',
  ].join('\n')
  const probe = run('python3', ['-c', script], root)
  if (!probe.ok) {
    return { ...empty, status: 'fail', errors: [{ file: '.', message: 'python3 не запустился: ' + probe.err.slice(0, 200) }] }
  }
  const [modules, version] = probe.out.split('\n')
  const errors = []
  if (/^3\.(?:[0-9]|1[01])\b/.test(version)) {
    errors.push({ file: '.', message: 'системный питон старый: ' + version + ', рабочий — 3.12+' })
  }
  if (/(['"])yaml['"]: False/.test(modules)) {
    return {
      ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors,
      warnings: [{ file: '.', message: 'нет pyyaml — YAML-проверки писать на tomllib/venv, не на системе' }],
    }
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors }
}

function checkFreshness(root) {
  const title = 'Код и доки вместе'
  const empty = { id: 'freshness', title, errors: [], warnings: [] }
  if (!isGitRepo(root)) {
    return { ...empty, status: 'skip', note: 'не git-репозиторий — изменения не отследить' }
  }
  const changed = gitChanged(root)
  if (changed.length === 0) {
    return { ...empty, status: 'ok', note: 'незакоммиченных изменений нет' }
  }
  /* Описание текущего состояния, а не идея, план или отчёт: правка одного
     только артефакта не оправдывает изменённый код. */
  const isDoc = (path) =>
    isCurrentStateDoc(path) || path === 'AGENTS.md' || isChangelog(path) ||
    (path.endsWith('.md') && !path.startsWith('docs/'))
  const docs = changed.filter(isDoc)
  const code = changed.filter((path) => !isDoc(path))
  if (code.length > 0 && docs.length === 0) {
    /* Правило владельца: правка кода и правка доков — в одном коммите. Молча
       пропустить нельзя, иначе устаревание доков копится и его никто не видит. */
    return {
      ...empty, status: 'fail',
      errors: [{
        file: 'проект',
        message: 'код правился (' + code.length + ' файл(ов): ' + code.slice(0, 6).join(', ') +
          (code.length > 6 ? '…' : '') + '), доки и CHANGELOG не тронуты',
      }],
    }
  }
  return { ...empty, status: 'ok', note: 'доки и код менялись вместе' }
}

/* ------------------------------------------------------------------ */
/* Карточки, история и факты                                           */
/* ------------------------------------------------------------------ */

/** YAML-шапка карточки: только простые key: value и списки, без внешних зависимостей. */
function parseFrontMatter(text) {
  if (!text.startsWith('---\n')) return null
  const end = text.indexOf('\n---', 4)
  if (end === -1) return null
  const body = text.slice(4, end)
  const data = {}
  let current = null
  for (const line of body.split('\n')) {
    const item = /^\s*-\s+(.+)$/.exec(line)
    if (item && current) {
      data[current].push(item[1].trim().replace(/^["']|["']$/g, ''))
      continue
    }
    const pair = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (!pair) continue
    const key = pair[1]
    const value = pair[2].trim()
    if (value === '') {
      data[key] = []
      current = key
      continue
    }
    current = null
    if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value.slice(1, -1).split(',').map((part) => part.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
    } else {
      data[key] = value.replace(/^["']|["']$/g, '')
    }
  }
  return data
}

function moscowDay(ts) {
  try {
    return new Date(ts * 1000).toLocaleDateString('ru-RU', {
      timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit',
    })
  } catch {
    return String(ts)
  }
}

function moscowDate(ts) {
  try {
    return new Date(ts * 1000).toLocaleDateString('ru-RU', {
      timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
    })
  } catch {
    return String(ts)
  }
}

/** Последний коммит, трогавший указанные пути: { ts, hash, subject } или null. */
function lastCommit(root, paths) {
  const result = run('git', ['log', '-1', '--format=%ct%x09%h%x09%s', '--', ...paths], root)
  if (!result.ok || !result.out) return null
  const parts = result.out.split('\t')
  const ts = Number(parts[0])
  if (!Number.isFinite(ts) || ts <= 0) return null
  return { ts, hash: parts[1] || '', subject: parts[2] || '' }
}

/**
 * История последних коммитов с затронутыми путями за один вызов git:
 * путь → коммиты от новых к старым, у каждого порядковый номер. Заменяет
 * отдельный `git log` на каждую карточку и на каждый источник.
 */
function historyIndex(root, limit = 1500) {
  const result = run('git', ['log', '--format=%x01%ct%x09%h%x09%s', '--name-only', '-n', String(limit), '--', '.'], root)
  if (!result.ok || !result.out) return new Map()
  const index = new Map()
  let current = null
  let seq = 0
  for (const line of result.out.split('\n')) {
    if (line.startsWith('\u0001')) {
      const parts = line.slice(1).split('\t')
      current = { ts: Number(parts[0]), hash: parts[1] || '', subject: parts[2] || '', seq: seq++ }
      continue
    }
    const path = line.trim()
    if (!path || current === null) continue
    const list = index.get(path)
    if (list === undefined) index.set(path, [current])
    else if (list[list.length - 1].seq !== current.seq) list.push(current)
  }
  return index
}

/**
 * Коммиты, трогавшие путь: точный файл или каталог (git pathspec считает
 * каталог префиксом). Новейшие первыми, без повторов.
 */
function commitsForPath(history, path) {
  const exact = history.get(path)
  if (exact !== undefined) return exact
  const prefix = path.replace(/\/+$/, '') + '/'
  const seen = new Set()
  const found = []
  for (const [candidate, commits] of history) {
    if (!candidate.startsWith(prefix)) continue
    for (const commit of commits) {
      if (seen.has(commit.seq)) continue
      seen.add(commit.seq)
      found.push(commit)
    }
  }
  found.sort((left, right) => left.seq - right.seq)
  return found
}

/** Коммиты после указанной ревизии, трогавшие пути: новее — значит после. */
function commitsAfter(root, revision, paths, limit) {
  const result = run('git', ['log', '--format=%h%x09%ad%x09%s', '--date=format:%d.%m', revision + '..HEAD', '--', ...paths], root)
  if (!result.ok || !result.out) return []
  return result.out.split('\n').filter(Boolean).slice(0, limit).map((line) => {
    const parts = line.split('\t')
    return { hash: parts[0] || '', date: parts[1] || '', subject: parts[2] || '' }
  })
}

/** Коммиты, трогавшие пути после момента ts (не включая сам коммит ts). */
function commitsSince(root, ts, paths, limit) {
  const result = run('git', ['log', '--since=@' + (Math.floor(ts) + 1), '--format=%h%x09%ad%x09%s', '--date=format:%d.%m', '--', ...paths], root)
  if (!result.ok || !result.out) return []
  return result.out.split('\n').filter(Boolean).slice(0, limit).map((line) => {
    const parts = line.split('\t')
    return { hash: parts[0] || '', date: parts[1] || '', subject: parts[2] || '' }
  })
}

/** Карточки: markdown-файлы с шапкой `sources:` — что эта карточка описывает. */
function cardsWithSources(root, ctx) {
  const found = []
  for (const path of filesOf(root, ['.md'], ctx.ignore)) {
    const data = parseFrontMatter(readText(root, path))
    if (!data || !Array.isArray(data.sources) || data.sources.length === 0) continue
    found.push({ path, sources: data.sources })
  }
  return found
}

/**
 * Карточка против своих источников: если код-источник менялся позже карточки,
 * карточка почти наверняка описывает прошлое состояние. Это факт из git, а не
 * догадка, поэтому в находке есть даты и коммит.
 */
function checkSources(root, ctx) {
  const title = 'Карточки и источники'
  const empty = { id: 'sources', title, errors: [], warnings: [] }
  if (!isGitRepo(root)) return { ...empty, status: 'skip', note: 'не git-репозиторий — даты правок не с чем сравнить' }
  const cards = cardsWithSources(root, ctx).filter((card) => isCurrentStateDoc(card.path))
  const history = historyIndex(root)
  const errors = []
  const warnings = []
  for (const card of cards) {
    const cardHistory = history.get(card.path)
    const cardCommit = cardHistory === undefined ? lastCommit(root, [card.path]) : cardHistory[0]
    for (const source of card.sources) {
      const clean = String(source).replace(/^[\.\/]+/, '')
      if (!clean) continue
      if (!existsSync(join(root, clean))) {
        errors.push({ file: card.path, message: 'источник не найден: ' + clean })
        continue
      }
      /* Сравниваем не секунды, а место в истории: коммиты с источником новее
         последнего коммита карточки. Иначе две правки в одну секунду не отличить. */
      if (!cardCommit) continue
      const touched = cardHistory === undefined
        ? commitsAfter(root, cardCommit.hash, [clean], 3)
        : commitsForPath(history, clean)
          .filter((item) => item.seq < cardHistory[0].seq)
          .slice(0, 3)
          .map((item) => ({ date: moscowDay(item.ts), subject: item.subject }))
      if (touched.length === 0) continue
      errors.push({
        file: card.path,
        message: 'источник ' + clean + ' менялся после карточки (' + moscowDate(cardCommit.ts) +
          ' «' + cardCommit.subject + '»): ' + touched.map((item) => item.date + ' «' + item.subject + '»').join(', '),
      })
    }
  }
  /* Карточки контейнеров без шапки sources: отставание такого дока не отследить. */
  const containerBase = join(root, 'docs/modules/containers')
  if (existsSync(containerBase)) {
    const withSources = new Set(cards.map((card) => card.path))
    for (const path of filesOf(root, ['.md'], ctx.ignore)) {
      if (!path.startsWith('docs/modules/containers/')) continue
      if (!path.endsWith('/README.md')) continue
      if (withSources.has(path)) continue
      warnings.push({ file: path, message: 'карточка не объявляет источники — добавь шапку sources:, иначе отставание не видно' })
    }
  }
  if (cards.length === 0 && existsSync(join(root, 'docs/modules'))) {
    warnings.push({ file: 'docs/modules', message: 'ни одна карточка не объявляет шапку sources: — связь доков с кодом не проверить' })
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors, warnings }
}

/* Только обороты, которые говорят именно об истории документа, а не о деле:
   «раньше выхода», «снять настройки», «устарели данные» — обычная рабочая речь,
   и валить за них нельзя, иначе проверка станет ложной и её перестанут читать. */
const HISTORY_MARKERS = [
  { label: 'было так', pattern: /(^|[^а-яёa-z])(было так|стало так)([^а-яёa-z]|$)/i },
  { label: 'раньше назывался', pattern: /(^|[^а-яёa-z])раньше (был|была|было|были|называл|называлась|называлось|находил|находилась|лежал|жил)([^а-яёa-z]|$)/i },
  { label: 'переехало', pattern: /(^|[^а-яёa-z])(переехал|переехало|переехали|перенесён|перенесено|перенесли)([^а-яёa-z]|$)/i },
  { label: 'больше не используется', pattern: /(^|[^а-яёa-z])больше не (используется|используются|работает|работают|поддерживается|поддерживаются)([^а-яёa-z]|$)/i },
  { label: 'снято с', pattern: /(^|[^а-яёa-z])(был снят|была снята|были сняты|снят с|снято с)([^а-яёa-z]|$)/i },
  { label: 'в старой версии', pattern: /(^|[^а-яёa-z])в (старой|прежней|прошлой) версии([^а-яёa-z]|$)/i },
  { label: 'документ устарел', pattern: /(^|[^а-яёa-z])(документ устарел|описание устарело|инструкция устарела|раздел устарел)([^а-яёa-z]|$)/i },
]

const DATE_MARKERS = [/\b\d{2}\.\d{2}\.\d{4}\b/g, /\b\d{4}-\d{2}-\d{2}\b/g]

/**
 * Датированный файл — сам артефакт: отчёт ревью, передача между сессиями,
 * протокол. Дата в имени и тексте — часть его содержания, а не след истории
 * описания, поэтому проверка истории такие файлы не трогает.
 */
function isDatedArtifact(path) {
  return /(^|[^0-9])(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})([^0-9]|$)/.test(basename(path))
}

/**
 * История в документации: дока описывает, как есть сейчас, а прошлое живёт в
 * CHANGELOG. Слова-маркеры («раньше», «переехало», «снято») — расхождение;
 * голые даты — подсказка: бывают сроки и даты правил, а не только история.
 * Датированные артефакты (отчёты ревью, передачи) пропускаются целиком.
 */
function checkHistory(root, ctx) {
  const title = 'История в документации'
  const empty = { id: 'history', title, errors: [], warnings: [] }
  const files = filesOf(root, ['.md'], ctx.ignore).filter((path) =>
    !isChangelog(path) && path !== 'AGENTS.md' && !path.startsWith('.agents/') &&
    !/(^|\/)done\.md$/.test(path) && !isDatedArtifact(path) && !isArtifactDoc(path))
  if (files.length === 0) return { ...empty, status: 'skip', note: 'нет markdown-файлов документации' }
  const errors = []
  const warnings = []
  for (const path of files) {
    const text = readText(root, path)
    if (!text) continue
    for (const marker of HISTORY_MARKERS) {
      const match = marker.pattern.exec(text)
      if (!match) continue
      const index = match.index
      const snippet = text.slice(Math.max(0, index - 40), index + 120).replace(/\s+/g, ' ').trim()
      errors.push({ file: path, message: 'история в доке (' + marker.label + '): «' + snippet + '»' })
    }
    /* Имена файлов и примеры кода с датой — не история: вырезаем их перед
       подсчётом, иначе индексы и команды дают ложные подсказки. */
    const datesText = text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/^\s*\|.*$/gm, ' ')
    let dates = 0
    for (const pattern of DATE_MARKERS) {
      const found = datesText.match(pattern)
      if (found) dates += found.length
    }
    if (dates > 0) {
      warnings.push({ file: path, message: 'дат в доке: ' + dates + ' — если это история, место ей в CHANGELOG' })
    }
  }
  return { ...empty, status: errors.length === 0 ? 'ok' : 'fail', errors, warnings }
}

/** Службы и порты из docker-compose: что доки обязаны описывать. */
function parseCompose(root) {
  for (const name of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) {
    const path = join(root, name)
    if (!existsSync(path)) continue
    const text = readText(root, name)
    const services = []
    let inServices = false
    let current = null
    for (const line of text.split('\n')) {
      if (/^services:\s*$/.test(line)) {
        inServices = true
        continue
      }
      if (/^[A-Za-z]/.test(line) && !/^\s/.test(line)) {
        inServices = false
        current = null
        continue
      }
      if (!inServices) continue
      const service = /^  ([a-z0-9_-]+):\s*$/.exec(line)
      if (service) {
        current = { name: service[1], ports: [] }
        services.push(current)
        continue
      }
      if (!current) continue
      const port = /["']?([0-9]{2,5}):([0-9]{2,5})["']?/.exec(line)
      if (port && /^\s{4,6}-/.test(line)) {
        const host = Number(port[1])
        if (!current.ports.includes(host)) current.ports.push(host)
      }
    }
    return { path: name, services }
  }
  return null
}

/**
 * Факты: имена служб, порты и переменные из кода против того, что написано в
 * доках. Только подсказки: доки могут упоминать внешние адреса, и валить за это
 * нельзя, но «порт 8611, которого нет ни в одном файле» — повод поправить док.
 */
function checkFacts(root, ctx) {
  const title = 'Имена и цифры'
  const empty = { id: 'facts', title, errors: [], warnings: [] }
  const compose = parseCompose(root)
  /* CHANGELOG — история, а не описание текущего состояния: переменная, убранная
     из .env, упоминается там законно и не должна считаться расхождением. */
  const files = filesOf(root, ['.md'], ctx.ignore).filter((path) => isCurrentStateDoc(path))
  if (files.length === 0) return { ...empty, status: 'skip', note: 'нет markdown-файлов документации' }
  const docsText = files.map((path) => readText(root, path)).join('\n')
  if (!compose) return { ...empty, status: 'skip', note: 'нет docker-compose — службы и порты сверять не с чем' }

  const warnings = []
  const codeFiles = filesOf(root, ['.py', '.mjs', '.js', '.ts', '.yaml', '.yml', '.toml', '.json', '.env.example'], ctx.ignore)
  const envExample = readText(root, '.env.example')
  const codeText = [envExample, readText(root, compose.path), ...codeFiles.map((path) => readText(root, path))].join('\n')

  for (const service of compose.services) {
    if (new RegExp('(^|[^a-z0-9_-])' + service.name + '([^a-z0-9_-]|$)', 'i').test(docsText)) continue
    warnings.push({ file: compose.path, message: 'служба ' + service.name + ' не упомянута ни в одном доке' })
  }

  const documentedPorts = new Set()
  for (const match of docsText.matchAll(/:([0-9]{4,5})\b/g)) documentedPorts.add(Number(match[1]))
  const composePorts = new Set()
  for (const service of compose.services) for (const port of service.ports) composePorts.add(port)
  for (const port of documentedPorts) {
    if (composePorts.has(port)) continue
    if (new RegExp('(^|[^0-9])' + port + '([^0-9]|$)').test(codeText)) continue
    warnings.push({ file: 'документация', message: 'порт ' + port + ' упоминается в доках, но не найден ни в compose, ни в коде' })
  }

  const envNames = new Set()
  for (const match of envExample.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)) envNames.add(match[1])
  for (const match of docsText.matchAll(/`([A-Z][A-Z0-9_]{2,})`/g)) {
    const name = match[1]
    if (!/_(URL|HOST|PORT|TOKEN|PASSWORD|PASS|DB|DSN|PATH|DIR|KEY|SECRET|USER|NAME|API)$/.test(name)) continue
    if (envNames.has(name)) continue
    if (new RegExp('\\b' + name + '\\b').test(codeText)) continue
    warnings.push({ file: 'документация', message: 'переменная ' + name + ' упоминается в доках, но не объявлена и не читается в коде' })
  }

  return { ...empty, status: 'ok', warnings: warnings.slice(0, 20) }
}

/** Дрейф: сколько коммитов кода прошло после последней правки доков. */
function checkDrift(root, ctx) {
  const title = 'Доки не отстают от кода'
  const empty = { id: 'drift', title, errors: [], warnings: [] }
  if (!isGitRepo(root)) return { ...empty, status: 'skip', note: 'не git-репозиторий — историю не посмотреть' }
  const docsCommit = lastCommit(root, [
    'docs/architecture.md', 'docs/modules', 'docs/operations', 'docs/reference',
    'docs/agents', 'AGENTS.md',
  ])
  if (!docsCommit) return { ...empty, status: 'skip', note: 'в истории нет коммитов с документацией' }
  const commits = commitsSince(root, docsCommit.ts, ['.'], 200)
  if (commits.length === 0) {
    return { ...empty, status: 'ok', note: 'после последней правки доков коммитов не было' }
  }
  /* Какие модули трогались — чтобы находка была про конкретику, а не «где-то код». */
  const touched = run('git', ['log', '--since=@' + (Math.floor(docsCommit.ts) + 1), '--name-only', '--format=', '--', '.'], root)
  const modules = new Set()
  if (touched.ok) {
    for (const path of touched.out.split('\n')) {
      const clean = path.trim()
      if (!clean || /\.(md|rst|txt)$/i.test(clean) || clean.startsWith('docs/')) continue
      const first = clean.split('/')
      const module = first.length > 1 ? first[0] + '/' : clean
      modules.add(module)
    }
  }
  return {
    ...empty, status: 'ok',
    warnings: [{
      file: 'проект',
      message: 'после правки доков (' + moscowDate(docsCommit.ts) + ', «' + docsCommit.subject + '») было ' +
        commits.length + ' коммитов: ' + [...modules].slice(0, 6).join(', ') + ([...modules].length > 6 ? '…' : ''),
    }],
  }
}

/* ------------------------------------------------------------------ */
/* Сборка отчёта                                                       */
/* ------------------------------------------------------------------ */

const CHECKS = [
  { id: 'rules', title: 'Правила проекта', run: (root) => checkRules(root) },
  { id: 'structure', title: 'Структура документации', run: (root, ctx) => checkStructure(root, ctx) },
  { id: 'headers', title: 'Шапка документа', run: (root, ctx) => checkHeaders(root, ctx) },
  { id: 'architecture', title: 'Соответствие архитектуры', run: (root, ctx) => checkArchitecture(root, ctx) },
  { id: 'map', title: 'Карта документации', run: (root, ctx) => checkMap(root, ctx) },
  { id: 'changelog', title: 'Changelog', run: (root, ctx) => checkChangelog(root, ctx.today) },
  { id: 'refs', title: 'Ссылки в документации', run: (root, ctx) => checkRefs(root, ctx) },
  { id: 'history', title: 'История в документации', run: (root, ctx) => checkHistory(root, ctx) },
  { id: 'env', title: 'Переменные окружения', run: (root, ctx) => checkEnv(root, ctx) },
  { id: 'addresses', title: 'Адреса в коде', run: (root, ctx) => checkAddresses(root, ctx) },
  { id: 'envreads', title: 'Переменные без умолчаний', run: (root, ctx) => checkEnvReads(root, ctx) },
  { id: 'facts', title: 'Имена и цифры', run: (root, ctx) => checkFacts(root, ctx) },
  { id: 'cards', title: 'Карточки контейнеров', run: (root, ctx) => checkCards(root, ctx) },
  { id: 'sources', title: 'Карточки и источники', run: (root, ctx) => checkSources(root, ctx) },
  { id: 'python', title: 'Окружение питона', run: (root, ctx) => checkPython(root, ctx) },
  { id: 'freshness', title: 'Код и доки вместе', run: (root) => checkFreshness(root) },
  { id: 'drift', title: 'Доки не отстают от кода', run: (root, ctx) => checkDrift(root, ctx) },
]

export const CHECK_IDS = CHECKS.map((check) => check.id)

/** Проверки для одного проекта. Возвращает готовый к отправке в браузер отчёт. */
export function runChecks(root, options = {}) {
  const maxErrors = Number.isInteger(options.maxErrors) && options.maxErrors > 0 ? options.maxErrors : 40
  const only = Array.isArray(options.only) && options.only.length > 0 ? options.only : null
  const today = options.today || new Date().toLocaleDateString('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
  })
  const config = loadConfig(root)
  const checks = []
  runMemo = { reads: new Map(), walks: new Map() }
  try {
    for (const check of CHECKS) {
      if (only && !only.includes(check.id)) continue
      if (!only && config.disable.includes(check.id)) continue
      let result
      try {
        result = check.run(root, { today, ignore: config.ignore })
      } catch (error) {
        result = {
          id: check.id, title: check.title, status: 'fail',
          errors: [{ file: '.', message: String((error && error.message) || error) }], warnings: [],
        }
      }
      checks.push({
        id: result.id,
        title: result.title,
        status: result.status,
        note: result.note || '',
        errors: (result.errors || []).slice(0, maxErrors),
        warnings: (result.warnings || []).slice(0, maxErrors),
      })
    }
  } finally {
    runMemo = null
  }
  const failed = checks.filter((check) => check.status === 'fail')
  const passed = checks.filter((check) => check.status === 'ok')
  const skipped = checks.filter((check) => check.status === 'skip')
  const warnings = checks.reduce((sum, check) => sum + check.warnings.length, 0)
  return {
    root,
    project: basename(root),
    checkedAt: Date.now(),
    ignore: config.ignore,
    disabled: config.disable,
    checks,
    summary: {
      failed: failed.length,
      passed: passed.length,
      skipped: skipped.length,
      errors: failed.reduce((sum, check) => sum + check.errors.length, 0),
      warnings,
      ok: failed.length === 0,
    },
  }
}

/**
 * Отпечаток состояния проекта: HEAD, незакоммиченные изменения и (вне git)
 * размеры и время правки файлов. По нему отчёт берётся из кэша, пока дерево
 * не поменялось.
 */
export function treeFingerprint(root) {
  const parts = []
  if (isGitRepo(root)) {
    parts.push(run('git', ['rev-parse', 'HEAD'], root).out)
    parts.push(run('git', ['status', '--porcelain'], root).out)
  } else {
    for (const path of walkFiles(root, ['.md', '.py', '.mjs', '.js', '.ts', '.yaml', '.yml', '.json', '.env.example'])) {
      try {
        const stat = statSync(join(root, path))
        parts.push(path + ':' + stat.size + ':' + stat.mtimeMs)
      } catch {
        /* файл исчез между обходом и stat — не повод падать */
      }
    }
  }
  return createHash('sha1').update(parts.join('\0')).digest('hex').slice(0, 16)
}

/** Изменения в проекте: нужен ли автопрогон после ответа агента. */
export function projectChanged(root) {
  if (isGitRepo(root)) return gitChanged(root).length > 0
  return true
}

/** Корень проекта: каталог git-репозитория или сам каталог. */
export function projectRoot(start) {
  const cwd = resolve(start)
  return gitRoot(cwd) || cwd
}
