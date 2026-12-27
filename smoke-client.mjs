/**
 * dsh-docs-guard — проверка клиентского бандла без браузера и без React.
 *
 * Подменяет window/document и модули, вызывает фабрику ModuleLoader, регистрирует
 * слот и рендерит компонент через заглушку React. Ловит ошибки загрузки,
 * регистрации и падения в первом рендере — то, что иначе видно только в
 * консоли запущенного DSH.
 *
 * Запуск: node smoke-client.mjs   (из каталога плагина)
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const code = readFileSync(join(HERE, 'client.js'), 'utf8')

let failures = 0
function check(name, condition, detail) {
  if (condition) {
    console.log('  ок  ' + name)
    return
  }
  failures++
  console.log('  НЕТ ' + name + (detail ? ' — ' + detail : ''))
}

let captured = null
global.window = {
  __ModuleLoader__: { load: (entry) => { captured = entry } },
  addEventListener() {},
  removeEventListener() {},
  innerWidth: 1400,
  innerHeight: 900,
}
global.document = {
  getElementById: () => null,
  createElement: () => ({ id: '', textContent: '', style: {} }),
  head: { appendChild() {} },
  addEventListener() {},
  removeEventListener() {},
  body: {},
}

function fakeCreateElement(type, props, ...children) {
  return { type, props: props || {}, children }
}

/* Заглушка React: хватит, чтобы модуль загрузился и компонент отрендерился. */
const fakeReact = {
  createElement: fakeCreateElement,
  Fragment: 'fragment',
  useState: (initial) => [initial, () => {}],
  useEffect: () => {},
  useRef: (initial) => ({ current: initial }),
  useCallback: (fn) => fn,
}

function fakeRequire(name) {
  if (name === 'react') return fakeReact
  if (name === 'react-dom') throw new Error('react-dom недоступен — проверим запасной путь без портала')
  throw new Error('неожиданный require: ' + name)
}

const build = new Function('window', 'document', 'require', 'fetch', code)
build(global.window, global.document, fakeRequire, () => Promise.reject(new Error('сеть в этой проверке не нужна')))

check('бандл зарегистрировался в ModuleLoader', !!captured)
if (!captured) process.exit(1)

const mod = captured.factory(fakeRequire)
check('экспортируются apply и inject', typeof mod.apply === 'function' && Array.isArray(mod.inject))

/* Сборка задания внутренняя; для проверки открываем её копией модуля, где
   перед экспортом добавлены те же функции. Код исполняется настоящий. */
const probeCode = code.replace('exports.inject = inject', 'exports.__buildTask = buildTask\nexports.inject = inject')
const probeBuild = new Function('window', 'document', 'require', 'fetch', probeCode)
probeBuild(global.window, global.document, fakeRequire, () => Promise.reject(new Error('сеть в этой проверке не нужна')))
const probe = captured.factory(fakeRequire)
const hintReport = {
  project: 'probe',
  summary: { failed: 0 },
  checks: [{
    id: 'history', title: 'История в документации', status: 'ok', errors: [],
    warnings: [{ file: 'docs/reviews/2026-11-14-calibrator.md', message: 'дат в доке: 2 — если это история, место ей в CHANGELOG' }],
  }],
}
const hintTask = typeof probe.__buildTask === 'function' ? probe.__buildTask(hintReport) : ''
check('подсказка в задании называет файл', hintTask.includes('docs/reviews/2026-11-14-calibrator.md'), hintTask)
const taskEn = typeof probe.__buildTask === 'function' ? probe.__buildTask(hintReport, 'en') : ''
const taskZh = typeof probe.__buildTask === 'function' ? probe.__buildTask(hintReport, 'zh') : ''
const taskRu = typeof probe.__buildTask === 'function' ? probe.__buildTask(hintReport, 'ru') : ''
check('задание на английском', taskEn.includes('Check and update the project documentation'), taskEn)
check('задание на китайском', taskZh.includes('检查并更新项目文档'), taskZh)
check('задание на русском', taskRu.includes('Проверь и обнови документацию проекта'), taskRu)
check('в бандле три языка интерфейса', code.includes("var LANG_KEY = 'dsh-docs-guard.lang'") && code.includes("var LANGS = ['en', 'zh', 'ru']"))

let registration = null
const ctx = {
  slots: {
    inject: (path, callback) => callback(),
    register: (options, component) => { registration = { options, component }; return () => {} },
  },
}
mod.apply(ctx)
check('слот conversation.input.right зарегистрирован',
  !!registration && registration.options.name === 'conversation.input.right' && registration.options.id === 'docs-guard')

/* Рендер без сессии: компонент обязан отдать кнопку, а не упасть. */
let rendered = null
let renderError = null
try {
  rendered = registration.component({ sessionId: 'S1', inputActions: undefined })
} catch (error) {
  renderError = error
}
check('первый рендер не падает', !renderError, renderError && renderError.message)
check('кнопка отрисована', !!rendered && rendered.type === 'button')

/* Рендер с данными: не должно быть обращений к отсутствующим хукам. */
renderError = null
try {
  registration.component({
    sessionId: 'S1',
    inputActions: { setDraft() {}, submit() {} },
    useSession: (selector) => selector({ running: false }),
    useInput: (selector) => selector({ draft: '' }),
  })
} catch (error) {
  renderError = error
}
check('рендер с сессией и действиями ввода не падает', !renderError, renderError && renderError.message)

if (failures > 0) {
  console.log('\nпровалено проверок: ' + failures)
  process.exit(1)
}
console.log('\nклиентский бандл в порядке')
