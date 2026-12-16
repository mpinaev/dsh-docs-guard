/**
 * dsh-docs-guard — host half.
 *
 * Отдаёт браузеру отчёт проверок документации по маршруту
 * `/docs-guard/api/check`. Сам ничего не правит: только читает проект и
 * возвращает находки. Кнопка и панель живут в ./client.js.
 *
 * Каталог берётся не из браузера, а из сессии: `sessions.get(id).header.cwd`.
 * Браузерный `cwd` — запасной путь для случаев, когда сессия уже выгружена из
 * памяти (перезагруженная страница); он принимается, только если это
 * существующий абсолютный каталог.
 */

import { existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

import { CHECK_IDS, projectChanged, projectRoot, runChecks, treeFingerprint } from './checks.js'

/**
 * Отчёты по проектам. Ключ — проект, набор проверок и лимит находок; внутри
 * отпечаток состояния дерева. Пока дерево не менялось, повторный прогон —
 * это чтение готового отчёта, а не обход проекта.
 */
const reports = new Map()

/**
 * Проверка проекта в отдельном потоке. Воркер не трогает цикл событий хоста,
 * поэтому браузер продолжает работать, пока идёт обход большого проекта.
 */
function checksInWorker(root, options) {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (callback) => (value) => {
      if (settled) return
      settled = true
      callback(value)
    }
    const worker = new Worker(new URL('./checks-worker.mjs', import.meta.url), { workerData: { root, options } })
    worker.once('message', (message) => {
      worker.terminate()
      if (message && message.ok) finish(resolve)(message.report)
      else finish(reject)(new Error(String((message && message.error) || 'checks worker failed')))
    })
    worker.once('error', finish(reject))
    worker.once('exit', (code) => {
      if (code !== 0) finish(reject)(new Error('checks worker exited with code ' + code))
    })
  })
}

/**
 * Отчёт по проекту: из кэша, пока отпечаток дерева совпадает, иначе свежий
 * прогон в воркере. Синхронный прогон остаётся запасным путём, если поток
 * не поднялся.
 * @param {string} root корень проекта
 * @param {{maxErrors?: number, only?: string[]|null}} options настройки прогона
 * @returns {Promise<{report: object, cached: boolean, cachedAt: number}>} отчёт и признак кэша
 */
async function checkProject(root, options) {
  const key = root + '|' + (options.only ? options.only.join(',') : 'all') + '|' + options.maxErrors
  const fingerprint = treeFingerprint(root)
  const hit = reports.get(key)
  if (hit !== undefined && hit.fingerprint === fingerprint) {
    return { report: hit.report, cached: true, cachedAt: hit.at }
  }
  let report
  try {
    report = await checksInWorker(root, options)
  } catch {
    report = runChecks(root, options)
  }
  reports.set(key, { fingerprint, report, at: Date.now() })
  return { report, cached: false, cachedAt: Date.now() }
}

export const name = 'docs-guard'

/** Без сервера и хранилища сессий маршрут не к чему прицепить. */
export const inject = ['webServer', 'sessions', 'tools']

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))

/** Служебный заголовок: его ставит только наш client.js. */
const GUARD_HEADER = 'x-dsh-docs-guard'

/** Префикс маршрутов плагина. */
const PREFIX = '/docs-guard'

function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Установка DSH, из которой берутся модули инструмента. Плагин лежит вне
 * установки, поэтому резолвер ищется от пакета dsh, а не от этого файла.
 */
function findInstallAnchor() {
  for (const entry of (process.env.NODE_PATH || '').split(':').filter(Boolean)) {
    if (/@deepseek-ai[\\/]dsh[\\/]node_modules$/.test(entry)) {
      return join(entry, '@deepseek-ai', 'dsh', 'package.json')
    }
  }
  const from = (start) => {
    let current = start
    while (true) {
      const candidate = join(current, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
      if (existsSync(candidate)) return candidate
      const parent = dirname(current)
      if (parent === current) return null
      current = parent
    }
  }
  return from(PLUGIN_DIR) ||
    (existsSync(join(process.env.HOME || '', '.local', 'share', 'dsh-core', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
      ? join(process.env.HOME || '', '.local', 'share', 'dsh-core', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
      : null)
}

export function apply(ctx, config) {
  const maxErrors = Number.isInteger(config && config.maxErrors) && config.maxErrors > 0
    ? config.maxErrors
    : 40

  /**
   * Рабочий каталог проверки. Сначала спрашиваем сессию: браузерный путь —
   * чужие слова, а cwd сессии — то, где агент действительно работал.
   */
  function resolveCwd(sessionId, queryCwd) {
    try {
      const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
      if (sessions && sessionId && typeof sessions.get === 'function') {
        const session = sessions.get(sessionId)
        const cwd = session && session.header ? session.header.cwd : undefined
        if (typeof cwd === 'string' && cwd && isDirectory(cwd)) return cwd
      }
    } catch {
      /* сессии может не быть в памяти — идём запасным путём */
    }
    if (typeof queryCwd === 'string' && queryCwd && isAbsolute(queryCwd) && isDirectory(queryCwd)) {
      return queryCwd
    }
    return null
  }

  /**
   * Рабочий каталог для вызова из агента. Явный `cwd` из аргументов, иначе
   * каталог сессии: поля `exec.cwd` в DSH нет, а `process.cwd()` — каталог
   * сервера (обычно домашний). Проверка по нему уходила в обход всего дома и
   * вешала процесс на сетевых дисках, поэтому запасного пути нет.
   */
  function toolCwd(args, exec) {
    const explicit = args && typeof args.cwd === 'string' ? args.cwd : ''
    if (explicit) {
      if (!isDirectory(explicit)) throw new Error('нет такого каталога: ' + explicit)
      return explicit
    }
    try {
      const session = exec && exec.agent ? exec.agent.session : undefined
      const cwd = session && session.header ? session.header.cwd : undefined
      if (typeof cwd === 'string' && cwd && isDirectory(cwd)) return cwd
    } catch {
      /* нет живой сессии — ниже откажем внятно */
    }
    throw new Error('docs_guard_check: не знаю каталог проекта — передайте cwd явно')
  }

  function handler(req, res) {
    const send = (payload, status) => {
      res.statusCode = status || 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify(payload))
    }

    if (req.method !== 'GET') return send({ ok: false, error: 'method not allowed' }, 405)
    if (String(req.headers[GUARD_HEADER] || '') !== '1') {
      return send({ ok: false, error: 'missing plugin header' }, 403)
    }
    if (!sameOrigin(req)) return send({ ok: false, error: 'cross-origin request rejected' }, 403)

    let url
    try {
      url = new URL(String(req.url || ''), 'http://localhost')
    } catch {
      return send({ ok: false, error: 'bad request' }, 400)
    }
    if (url.pathname !== PREFIX + '/api/check') {
      return send({ ok: false, error: 'unknown endpoint' }, 404)
    }

    const sessionId = url.searchParams.get('sessionId') || ''
    const mode = url.searchParams.get('mode') === 'auto' ? 'auto' : 'full'
    const onlyParam = url.searchParams.get('only')
    const only = onlyParam ? onlyParam.split(',').filter((id) => CHECK_IDS.includes(id)) : null
    const cwd = resolveCwd(sessionId, url.searchParams.get('cwd'))
    if (!cwd) {
      return send({ ok: false, error: 'рабочий каталог сессии неизвестен' }, 400)
    }

    const root = projectRoot(cwd)
    /* Автопрогон после ответа агента: если в проекте ничего не менялось,
       проверять нечего и незачем. Ручной клик проверяет всегда. */
    if (mode === 'auto' && !projectChanged(root)) {
      return send({ ok: true, skipped: 'no-changes', root, project: root.split('/').pop() })
    }

    checkProject(root, { maxErrors, only }).then((result) => {
      send({ ok: true, mode, report: result.report, cached: result.cached, cachedAt: result.cachedAt })
    }).catch((error) => {
      send({ ok: false, error: String((error && error.message) || error) }, 500)
    })
  }

  /* Повторная активация того же плагина (переключение в «Плагинах», повторный
     patch-apply) не должна валить вход: маршрут уже занят нашей же прошлой
     активацией, и она продолжает отвечать. Иначе плагин «не активируется» из-за
     собственного маршрута, хотя всё работает. */
  try {
    /* effect снимает маршрут при выгрузке плагина: после перезагрузки хост
       регистрирует новый обработчик, а не держит замыкание старого. */
    const registerRoute = () => ctx.webServer.register({ kind: 'prefix', path: PREFIX, handler })
    if (typeof ctx.effect === 'function') ctx.effect(registerRoute, 'docs-guard: ' + PREFIX)
    else registerRoute()
  } catch (error) {
    if (!/duplicate/i.test(String((error && error.message) || error))) throw error
    try {
      console.warn('[docs-guard] маршрут ' + PREFIX + ' уже зарегистрирован — старый обработчик живёт до перезапуска хоста')
    } catch {
      /* лога может не быть */
    }
  }

  /* Инструмент для агента: в задании из панели написано «после правок прогони
     docs_guard_check». Регистрация не должна ронять плагин: если разметка
     инструментов в этой сборке другая, кнопка всё равно обязана работать. */
  async function registerTool() {
    const anchor = findInstallAnchor()
    if (!anchor) throw new Error('не нашёл установку dsh для инструмента')
    const requireFromDsh = createRequire(anchor)
    const { defineTool } = await import(requireFromDsh.resolve('@deepseek-ai/dsh-tools'))
    ctx.tools.register(defineTool({
      name: 'docs_guard_check',
      description: 'Проверить, сходится ли документация проекта с кодом, перед тем как считать правку законченной. ' +
        'Смотрит: структуру docs/ (разделы, type, sources), шапку каждого документа (что это / что описывает / зачем нужно), ' +
        'карту документации, покрытие архитектуры карточками, карточки против их источников, историю в доках, ' +
        'имена служб и порты, переменные .env и их умолчания, ссылки, ' +
        'changelog за сегодня. Только читает. Use after editing documentation or code that documentation describes.',
      parameters: {
        cwd: {
          type: 'string',
          description: 'Необязательно: каталог проекта, по умолчанию рабочий каталог сессии.',
        },
        only: {
          type: 'array',
          description: 'Необязательно: какие проверки запустить; по умолчанию все.',
          items: { type: 'string', enum: CHECK_IDS },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            project: { type: 'string', required: true },
            summary: {
              type: 'object',
              required: true,
              additionalProperties: false,
              properties: {
                failed: { type: 'number', required: true },
                passed: { type: 'number', required: true },
                skipped: { type: 'number', required: true },
                errors: { type: 'number', required: true },
                warnings: { type: 'number', required: true },
              },
            },
            checks: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  id: { type: 'string', required: true },
                  title: { type: 'string', required: true },
                  status: { type: 'string', required: true },
                  note: { type: 'string', required: true },
                  errors: {
                    type: 'array',
                    required: true,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      properties: {
                        file: { type: 'string', required: true },
                        message: { type: 'string', required: true },
                      },
                    },
                  },
                  warnings: {
                    type: 'array',
                    required: true,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      properties: {
                        file: { type: 'string', required: true },
                        message: { type: 'string', required: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        render: (_args, value) => {
          const lines = [value.ok ? 'Документация сходится с кодом.' : 'Документация расходится с кодом.']
          for (const check of value.checks) {
            if (check.status === 'skip') continue
            lines.push((check.status === 'ok' ? '  ок  ' : '  НЕТ ') + check.title)
            for (const error of check.errors.slice(0, 12)) lines.push('        ' + error.file + ': ' + error.message)
            for (const warning of check.warnings.slice(0, 8)) lines.push('  ·   ' + warning.file + ': ' + warning.message)
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute(args, exec) {
        const start = toolCwd(args, exec)
        const { report } = await checkProject(projectRoot(start), { maxErrors, only: args && args.only })
        return {
          ok: report.summary.ok,
          project: report.project,
          summary: {
            failed: report.summary.failed,
            passed: report.summary.passed,
            skipped: report.summary.skipped,
            errors: report.summary.errors,
            warnings: report.summary.warnings,
          },
          checks: report.checks.map((check) => ({
            id: check.id,
            title: check.title,
            status: check.status,
            note: check.note || '',
            errors: check.errors,
            warnings: check.warnings,
          })),
        }
      },
    }))
  }

  registerTool().catch(() => {
    /* нет инструмента — остаются кнопка, панель и автопроверка */
  })
}
