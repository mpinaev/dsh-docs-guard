/**
 * dsh-docs-guard — самопроверка без запуска DSH.
 *
 * Строит временные проекты: согласованный, с расхождениями, с историей в доках,
 * с карточкой, отставшей от источника, и проверяет, что плагин видит именно это.
 * Отдельно проверяет настройку `.docs-guard.json`, host-маршрут и регистрацию
 * инструмента агента `docs_guard_check`.
 *
 * Запуск: node smoke.mjs   (из каталога плагина)
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { runChecks, treeFingerprint } from './checks.js'
import { apply } from './index.js'

let failures = 0

function check(name, condition, detail) {
  if (condition) {
    console.log('  ок  ' + name)
    return
  }
  failures++
  console.log('  НЕТ ' + name + (detail ? ' — ' + detail : ''))
}

function writeProject(root, files) {
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
}

function today() {
  return new Date().toLocaleDateString('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
  })
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + (result.stderr || '').trim())
  return (result.stdout || '').trim()
}

function byId(report, id) {
  return report.checks.find((item) => item.id === id)
}

const good = {
  'AGENTS.md': [
    '# Правила проекта',
    '',
    '## Адреса — только из окружения',
    '',
    'Адрес сервиса берётся из переменной `SERVICE_URL`.',
    '',
    '## Контур',
    '',
    'Контур: `test`',
    '',
  ].join('\n'),
  '.env.example': 'SERVICE_URL=http://10.0.0.5:8080\n',
  'CHANGELOG.md': '## ' + today() + '\n\n- проект заведён\n',
  'docs/README.md': [
    '**Что это:** карта документации проекта.',
    '**Что описывает:** разделы и документы в каталоге docs/.',
    '**Зачем нужно:** быстро найти нужный документ и проверить полноту карты.',
    '',
    '# Карта документации',
    '',
    '- [Архитектура](architecture.md)',
    '- [Руководство](operations/guide.md)',
    '- [Карточка контейнера](modules/containers/one.md)',
    '- [Разбор](incidents/2026-11-14-calibrator.md)',
    '',
  ].join('\n'),
  'docs/architecture.md': [
    '**Что это:** обзор архитектуры проекта.',
    '**Что описывает:** основные части системы и их связи.',
    '**Зачем нужно:** дать вход в устройство проекта до чтения карточек.',
    '',
    '# Архитектура',
    '',
    'Сервис `collector` собирает котировки.',
    '',
  ].join('\n'),
  'docs/operations/guide.md': [
    '---', 'type: operation', 'sources:', '  - scripts/', '---', '',
    '**Что это:** руководство по эксплуатации.',
    '**Что описывает:** как запускать проект.',
    '**Зачем нужно:** чтобы запуск и восстановление не угадывать.',
    '',
    'Смотри [карточку](../modules/containers/one.md).',
    '',
  ].join('\n'),
  'docs/incidents/2026-11-14-calibrator.md': [
    '---', 'type: incident', '---', '',
    '**Что это:** разбор случая с калибратором.',
    '**Что описывает:** что произошло и почему.',
    '**Зачем нужно:** чтобы не повторить ошибку.',
    '',
    'Раньше калибратор считал иначе, потом переехал в отдельный модуль.',
    '',
    'Проверено 14.11.2026.',
    '',
  ].join('\n'),
  'docs/modules/containers/one.md': [
    '---', 'type: module', 'sources:', '  - scripts/', '---', '',
    '**Что это:** карточка контейнера one.',
    '**Что описывает:** что делает контейнер one.',
    '**Зачем нужно:** понять его место в системе и что менять.',
    '',
    'Карточка контейнера.',
    '',
  ].join('\n'),
  'docker-compose.yaml': [
    'services:',
    '  collector:',
    '    image: collector:latest',
    '    ports:',
    '      - "8080:8080"',
    '',
  ].join('\n'),
  'scripts/run.py': 'import os\n\nurl = os.environ["SERVICE_URL"]\nprint(url)\n',
}

const bad = {
  ...good,
  'CHANGELOG.md': '## 01.01.2020\n\n- старая запись\n',
  'docs/broken.md': 'Ссылка [в пустоту](nowhere.md).\n',
  'docs/history.md': 'Раньше сервис назывался иначе, потом переехало в другой каталог.\n',
  'docs/ports.md': 'Сервис слушает порт :9999 и отдаёт метрики.\n',
  'docs/reference/ports.md': [
    '---', 'type: reference', 'sources:', '  - docker-compose.yaml', '---', '',
    '**Что это:** справка по портам.',
    '**Что описывает:** порт :9999.',
    '**Зачем нужно:** чтобы знать, куда подключаться.',
    '',
    'Сервис слушает порт :9999 и отдаёт метрики.',
    '',
  ].join('\n'),
  'docs/ideas/abandoned.md': [
    '---', 'type: idea', '---', '',
    '**Что это:** отброшенная идея.',
    '**Что описывает:** порт :7777 и службу ghost.',
    '**Зачем нужно:** сохранить историю размышлений.',
    '',
    'Идея не реализована: раньше хотели слушать :7777.',
    '',
  ].join('\n'),
  'newmodule/main.py': 'print("отдельный модуль")\n',
}

const root = mkdtempSync(join(tmpdir(), 'docs-guard-'))
try {
  /* --- согласованный проект --- */
  const goodRoot = join(root, 'good')
  writeProject(goodRoot, good)
  const goodReport = runChecks(goodRoot, { maxErrors: 10 })
  check('согласованный проект проходит', goodReport.summary.ok, goodReport.checks
    .filter((item) => item.status === 'fail')
    .map((item) => item.title).join(', '))
  check('кириллица и .env.example сверены', byId(goodReport, 'env').status === 'ok')
  check('карточки контейнеров найдены', byId(goodReport, 'cards').status === 'ok')
  check('службы и порты из compose сверены', byId(goodReport, 'facts').status === 'ok')
  check('структура docs/ соблюдена', byId(goodReport, 'structure').status === 'ok',
    JSON.stringify(byId(goodReport, 'structure')))
  check('шапка есть у каждого документа', byId(goodReport, 'headers').status === 'ok',
    JSON.stringify(byId(goodReport, 'headers')))
  check('архитектура покрыта карточками', byId(goodReport, 'architecture').status === 'ok',
    JSON.stringify(byId(goodReport, 'architecture')))
  check('карта docs/ полна', byId(goodReport, 'map').status === 'ok',
    JSON.stringify(byId(goodReport, 'map')))
  check('истории в доках нет', byId(goodReport, 'history').status === 'ok' &&
    byId(goodReport, 'history').warnings.length === 0, JSON.stringify(byId(goodReport, 'history')))
  check('датированный артефакт не считается историей',
    !JSON.stringify(byId(goodReport, 'history')).includes('incidents/2026-11-14'))

  /* --- проект с расхождениями --- */
  const badRoot = join(root, 'bad')
  writeProject(badRoot, bad)
  const badReport = runChecks(badRoot, { maxErrors: 10 })
  check('битый проект не проходит', !badReport.summary.ok)
  check('файлы вне разделов — ошибка структуры', byId(badReport, 'structure').status === 'fail')
  check('документ без шапки найден', byId(badReport, 'headers').status === 'fail' &&
    byId(badReport, 'headers').errors.some((item) => item.file === 'docs/broken.md'))
  check('непокрытый каталог кода — ошибка архитектуры',
    byId(badReport, 'architecture').errors.some((item) => item.file === 'newmodule/'))
  check('документ вне карты найден', byId(badReport, 'map').errors
    .some((item) => item.message.includes('docs/broken.md')))
  check('нет записи changelog за сегодня', byId(badReport, 'changelog').status === 'fail')
  check('ссылка в пустоту найдена', byId(badReport, 'refs').status === 'fail')
  check('история в доках — ошибка', byId(badReport, 'history').status === 'fail')
  check('порт вне кода — подсказка', byId(badReport, 'facts').warnings
    .some((item) => item.message.includes('9999')))
  check('идея не считается расхождением с кодом',
    byId(badReport, 'facts').warnings.every((item) => !item.message.includes('7777')) &&
    byId(badReport, 'history').errors.every((item) => !item.file.includes('docs/ideas/')))
  check('даты в доках — подсказка, а не ошибка',
    byId(badReport, 'history').errors.every((item) => !item.message.includes('дат в доке')))

  writeProject(badRoot, { '.docs-guard.json': JSON.stringify({ ignore: ['docs/broken.md', 'docs/history.md'] }) })
  const ignoredReport = runChecks(badRoot, { maxErrors: 10 })
  check('ignore прячет указанные файлы', byId(ignoredReport, 'refs').status === 'ok' && byId(ignoredReport, 'history').status === 'ok')

  /* --- проект с git: карточка отстала от источника --- */
  const gitRoot = join(root, 'git')
  writeProject(gitRoot, {
    ...good,
    'docs/modules/containers/one.md': [
      '---', 'type: module', 'sources:', '  - scripts/', '---', '',
      '**Что это:** карточка контейнера one.',
      '**Что описывает:** что делает контейнер one.',
      '**Зачем нужно:** понять его место в системе и что менять.',
      '',
      'Карточка контейнера.',
      '',
    ].join('\n'),
  })
  git(gitRoot, ['init', '-q'])
  git(gitRoot, ['config', 'user.email', 'smoke@example.test'])
  git(gitRoot, ['config', 'user.name', 'smoke'])
  git(gitRoot, ['add', '-A'])
  git(gitRoot, ['commit', '-q', '-m', 'карточка и код'])
  writeFileSync(join(gitRoot, 'scripts/run.py'), 'import os\n\nurl = os.environ["SERVICE_URL"]\nprint(url)\nprint("ещё строка")\n')
  git(gitRoot, ['add', '-A'])
  git(gitRoot, ['commit', '-q', '-m', 'правка кода без карточки'])
  const gitReport = runChecks(gitRoot, { maxErrors: 10 })
  check('карточка отстала от источника — ошибка', byId(gitReport, 'sources').status === 'fail',
    JSON.stringify(byId(gitReport, 'sources').errors))
  check('в находке есть дата и коммит',
    byId(gitReport, 'sources').errors.some((item) => /источник scripts\/ менялся после карточки/.test(item.message) && /правка кода/.test(item.message)))

  /* --- host-маршрут --- */
  let handler = null
  let registeredTool = null
  const sessionCwd = goodRoot
  const routes = new Set()
  const fakeCtx = {
    get: (name) => (name === 'sessions' ? { get: (id) => (id === 'S1' ? { header: { cwd: sessionCwd } } : undefined) } : undefined),
    webServer: {
      register: (row) => {
        const key = row.kind + ' ' + row.path
        if (routes.has(key)) throw new Error('webserver: duplicate ' + row.kind + ' route "' + row.path + '"')
        routes.add(key)
        handler = row.handler
      },
    },
    tools: { register: (tool) => { registeredTool = tool } },
  }
  apply(fakeCtx, { maxErrors: 10 })
  check('маршрут зарегистрирован', typeof handler === 'function')
  /* Повторная активация (переключение в «Плагинах») не должна падать. */
  let secondActivationFailed = false
  try {
    apply(fakeCtx, { maxErrors: 10 })
  } catch (error) {
    secondActivationFailed = true
  }
  check('повторная активация не валит плагин', !secondActivationFailed)

  function call(url, headers) {
    return new Promise((resolve) => {
      const res = {
        statusCode: 0,
        setHeader() {},
        end(body) { resolve({ status: this.statusCode, body: JSON.parse(body) }) },
      }
      handler({ method: 'GET', url, headers: headers || {} }, res)
    })
  }

  const guard = { 'x-dsh-docs-guard': '1', host: '127.0.0.1:3080' }
  const full = await call('/docs-guard/api/check?sessionId=S1&mode=full', guard)
  check('полная проверка через маршрут', full.status === 200 && full.body.report && full.body.report.summary.ok)
  const fullAgain = await call('/docs-guard/api/check?sessionId=S1&mode=full', guard)
  check('повторный прогон берётся из кэша', fullAgain.status === 200 && fullAgain.body.cached === true)
  const beforeEdit = treeFingerprint(goodRoot)
  writeFileSync(join(goodRoot, 'docs/operations/guide.md'),
    [
      '---', 'type: operation', 'sources:', '  - scripts/', '---', '',
      '**Что это:** руководство по эксплуатации.',
      '**Что описывает:** как запускать проект.',
      '**Зачем нужно:** чтобы запуск и восстановление не угадывать.',
      '',
      'Смотри [карточку](../modules/containers/one.md).',
      '',
      'Новая строка.',
      '',
    ].join('\n'))
  check('правка дока меняет отпечаток', treeFingerprint(goodRoot) !== beforeEdit)
  const afterEdit = await call('/docs-guard/api/check?sessionId=S1&mode=full', guard)
  check('после правки кэш не отдаётся', afterEdit.status === 200 && afterEdit.body.cached === false)
  const auto = await call('/docs-guard/api/check?sessionId=S1&mode=auto', guard)
  check('auto отвечает отчётом', auto.status === 200 && auto.body.report !== undefined)
  check('без служебного заголовка — отказ',
    (await call('/docs-guard/api/check?sessionId=S1', {})).status === 403)
  check('чужой origin — отказ',
    (await call('/docs-guard/api/check?sessionId=S1', { ...guard, origin: 'http://evil.example' })).status === 403)
  check('неизвестная сессия — понятная ошибка',
    (await call('/docs-guard/api/check?sessionId=nope', guard)).status === 400)

  /* Инструмент регистрируется асинхронно: даём загрузиться модулям dsh. */
  await new Promise((resolve) => setTimeout(resolve, 1500))
  check('инструмент агента зарегистрирован', !!registeredTool, 'нет ctx.tools.register')
  if (registeredTool && typeof registeredTool.execute === 'function') {
    const result = await registeredTool.execute({ cwd: goodRoot })
    check('инструмент отвечает отчётом', result && result.ok === true && result.project === 'good')
    check('инструмент отдаёт проверки', Array.isArray(result.checks) && result.checks.length > 5)
    /* Каталог берётся из сессии: поля exec.cwd в DSH нет, а process.cwd() —
       каталог сервера, и проверка по нему уходила в обход всего дома. */
    const fromSession = await registeredTool.execute({}, { agent: { session: { header: { cwd: goodRoot } } } })
    check('инструмент берёт каталог из сессии', fromSession && fromSession.ok === true && fromSession.project === 'good')
    const refused = await registeredTool.execute({}, {}).then(
      () => null,
      (error) => String(error && error.message ? error.message : error),
    )
    check('без каталога инструмент отказывает', typeof refused === 'string' && refused.includes('cwd'))
    /* Рендер — часть output-контракта: без него инструмент падает на вызове. */
    check('у инструмента есть output.render', !!(registeredTool.output && typeof registeredTool.output.render === 'function'))
    if (registeredTool.output && typeof registeredTool.output.render === 'function') {
      const blocks = registeredTool.output.render({ cwd: goodRoot }, result)
      check('render отдаёт текст', Array.isArray(blocks) && blocks.length > 0 && blocks[0].type === 'text' && blocks[0].text.includes('сходится'))
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}

if (failures > 0) {
  console.log('\nпровалено проверок: ' + failures)
  process.exit(1)
}
console.log('\nвсё сходится')
