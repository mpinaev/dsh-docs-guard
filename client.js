// dsh-docs-guard client bundle (ModuleLoader format)
//
// Кнопка «Документация» в правой группе панели ввода и панель с находками.
// Проверки живут на хосте (./index.js, ./checks.js): браузер только просит
// отчёт и показывает его. Автопрогон после ответа агента: когда сессия
// перестаёт работать, спрашиваем хост — если в проекте были изменения, он
// пришлёт отчёт, а мы покажем плашку и значок. Нажатие «Отдать агенту»
// подставляет готовое задание в поле ввода и отправляет его.
//
// Никаких своих состояний в localStorage и никаких правок файлов: плагин
// только читает и передаёт текст в обычный композер.

window.__ModuleLoader__.load({
  id: '@mpinaev/dsh-docs-guard',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports

    var React = require('react')
    var h = React.createElement

    /* Портал нужен, чтобы панель не обрезалась композером. Если модуля нет,
       рисуем fixed-элемент в дереве: тоже работает, но чуть менее надёжно. */
    var ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch (error) {
      ReactDOM = null
    }

    var HEADER = 'x-dsh-docs-guard'
    var MAX_ERROR_ROWS = 4
    var PANEL_WIDTH = 500
    var PANEL_GAP = 8

    var C = {
      text: 'var(--dsw-alias-label-primary, #f9fafb)',
      text2: 'var(--dsw-alias-label-secondary, #cfd3d6)',
      text3: 'var(--dsw-alias-label-tertiary, #81858c)',
      bg: 'var(--dsw-alias-bg-layer-2, #232324)',
      bgBar: 'var(--dsw-alias-bg-layer-1, #1b1b1c)',
      border: 'var(--dsw-alias-border-l1, rgba(255,255,255,.12))',
      accent: 'var(--dsw-static-deepseek-500, #4176e6)',
      ok: 'var(--dsw-static-green-500, #3fb950)',
      warn: 'var(--dsw-static-amber-500, #d29922)',
      err: 'var(--dsw-static-red-500, #e5484d)',
      radius: 'var(--dsw-radius-md, 12px)',
    }

    var ICON = h('svg', {
      width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
    },
      h('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
      h('path', { d: 'M14 2v6h6' }),
      h('path', { d: 'm9 15 2 2 4-4' }),
    )

    var LANG_KEY = 'dsh-docs-guard.lang'
    var LANGS = ['en', 'zh', 'ru']
    var LANG_NAME = { en: 'English', zh: '中文', ru: 'Русский' }
    var LANG_CODE = { en: 'EN', zh: '中文', ru: 'RU' }
    var LOCALES = { en: 'en-US', zh: 'zh-CN', ru: 'ru-RU' }

    var MESSAGES = {
      en: {
        langTip: function (cur, next) { return 'Language: ' + cur + ' → ' + next },
        buttonTitle: function (count) { return count > 0 ? 'Documentation and architecture: ' + count + ' discrepancies — open the check' : 'Check documentation and architecture of the project' },
        buttonAria: 'Check documentation and architecture of the project',
        docsTitle: 'Documentation',
        close: 'Close',
        checking: 'Checking documentation…',
        statusOkHints: function (n) { return 'Documentation matches, there are hints (' + n + ')' },
        statusOk: 'Documentation and architecture match the code',
        statusFailed: function (errors, failed) { return errors + ' discrepancies in ' + failed + ' checks' },
        statusIdle: 'Report is not ready yet',
        verified: function (time) { return 'checked ' + time },
        noChecks: 'No checks.',
        checkAgain: 'Check again',
        audit: 'Audit',
        auditSent: 'Audit sent',
        auditTip: 'The agent compares the prose in the docs with the code',
        handoff: 'Hand off to agent',
        handoffSent: 'Sent',
        handoffTip: 'Send the agent the evidence bundle and rules',
        readOnly: 'Read-only — changes nothing',
        noReport: 'Click "Check" first',
        running: 'The agent is working — wait for the answer',
        checkingNow: 'A check is in progress',
        noWrite: 'Input is unavailable — cannot send the task',
        draft: 'There is your draft in the input — send or clear it',
        noFindings: 'No discrepancies — nothing to fix',
        footerAuditSent: 'Audit sent to the agent',
        footerFixSent: 'Task sent to the agent',
        more: function (n) { return '… ' + n + ' more' },
        hintPrefix: 'hint: ',
        sendError: function (msg) { return 'could not send the task: ' + msg },
        parseError: function (status) { return 'could not parse the server response (HTTP ' + status + ')' },
        checkTitles: {
          rules: 'Project rules', structure: 'Documentation structure', headers: 'Document header',
          architecture: 'Architecture match', map: 'Documentation map', changelog: 'Changelog',
          refs: 'Documentation links', history: 'History in documentation', env: 'Environment variables',
          addresses: 'Addresses in code', envreads: 'Variables without defaults', facts: 'Names and numbers',
          cards: 'Container cards', sources: 'Cards and sources', python: 'Python environment',
          freshness: 'Code and docs together', drift: 'Docs do not lag behind code',
        },
        task: {
          introFail: 'Bring the project documentation in order based on the check results.',
          introHints: 'Check and update the project documentation: the check returned hints about discrepancies.',
          found: 'What the check found:',
          rules: [
            'Rules for writing the documentation:',
            '1. A document describes the current state. An outdated paragraph is deleted, not rewritten as "it used to be like this".',
            '2. Change history lives only in CHANGELOG.md — as an entry for today.',
            '3. Dates and words like "used to", "moved", "removed", "outdated" must not appear in the documentation.',
            '4. At the very start of every document — three short human-language answers: "What this is:", "What it describes:", "Why it is needed:".',
            '5. Check service names, ports and variables against the code (docker-compose, .env.example, configs), not from memory.',
            '6. Keep docs/ in the allowed structure: sections modules, operations, reference, agents, plans, adr, handoff, incidents, ideas, mockups; only README.md and architecture.md in the root of docs/.',
            '7. Every document in a section has a type: header; module/operation/reference cards also have sources: (what the card describes); update sources if it is stale.',
            '8. docs/README.md is a map: a link to every document. Every top-level code directory is covered by at least one card or explicitly excluded in .docs-guard.json.',
            '9. Ideas, plans, decisions (adr), handoffs, postmortems and mockups are not a description of the current state. Their mismatch with the code is not an error: do not bend the code to them and do not rewrite them as "as it is now".',
            '10. After edits, run docs_guard_check on the project and make sure no discrepancies remain.',
            'At the end, briefly list which files you updated and what changed.',
          ],
        },
        auditTask: {
          intro: 'Audit the project documentation: compare what the docs say with what is in the code now.',
          separate: 'First separate the description of the current state (architecture.md, modules, operations, reference, agents) from ideas, plans, decisions, handoffs, postmortems and mockups: the latter do not have to match the code.',
          walk: 'Go through docs/ and the module and container cards. For each, check:',
          items: [
            '• the description of what the module or service does matches the code;',
            '• names, ports, variables, paths and steps are real, taken from the code, not from past versions;',
            '• there are no traces of history in the doc (dates, "used to", "moved", "removed");',
            '• the card has a type: header and sources: listing what it describes;',
            '• every top-level code directory from the architecture is covered by cards, and the docs/README.md map links to every document.',
          ],
          tail: 'Rewrite outdated text to match the current state, move the history to CHANGELOG.md as an entry for today. Do not rewrite the code.',
          project: 'Project: ',
          last: 'If the documentation is large, start with the module and container cards and with what changed most recently.',
        },
      },
      zh: {
        langTip: function (cur, next) { return '语言：' + cur + ' → ' + next },
        buttonTitle: function (count) { return count > 0 ? '文档与架构：发现 ' + count + ' 处不一致 — 打开检查' : '检查项目的文档与架构' },
        buttonAria: '检查项目的文档与架构',
        docsTitle: '文档',
        close: '关闭',
        checking: '正在检查文档…',
        statusOkHints: function (n) { return '文档一致，有 ' + n + ' 条提示' },
        statusOk: '文档与架构和代码一致',
        statusFailed: function (errors, failed) { return '在 ' + failed + ' 项检查中发现 ' + errors + ' 处不一致' },
        statusIdle: '报告尚未生成',
        verified: function (time) { return '已检查 ' + time },
        noChecks: '没有检查项。',
        checkAgain: '重新检查',
        audit: '审计',
        auditSent: '审计已发送',
        auditTip: '代理会把文档中的文字与代码对照',
        handoff: '交给代理',
        handoffSent: '已发送',
        handoffTip: '把证据包和规则发给代理',
        readOnly: '只读 — 不会修改任何内容',
        noReport: '先点击“检查”',
        running: '代理正在工作 — 请等待回答',
        checkingNow: '正在检查',
        noWrite: '输入框不可用 — 无法发送任务',
        draft: '输入框里有你的草稿 — 请发送或清空',
        noFindings: '没有不一致 — 无需修复',
        footerAuditSent: '审计已发给代理',
        footerFixSent: '任务已发给代理',
        more: function (n) { return '… 还有 ' + n + ' 项' },
        hintPrefix: '提示：',
        sendError: function (msg) { return '无法发送任务：' + msg },
        parseError: function (status) { return '无法解析服务器响应（HTTP ' + status + '）' },
        checkTitles: {
          rules: '项目规则', structure: '文档结构', headers: '文档标题头', architecture: '架构对应',
          map: '文档地图', changelog: '变更日志', refs: '文档链接', history: '文档中的历史',
          env: '环境变量', addresses: '代码中的地址', envreads: '无默认值的变量', facts: '名称与数字',
          cards: '容器卡片', sources: '卡片与来源', python: 'Python 环境',
          freshness: '代码与文档同步', drift: '文档不落后于代码',
        },
        task: {
          introFail: '根据检查结果整理项目文档。',
          introHints: '检查并更新项目文档：检查发现了不一致的提示。',
          found: '检查发现：',
          rules: [
            '编写文档的规则：',
            '1. 文档描述当前状态。过时的段落要删除，而不是改写成“以前是这样”。',
            '2. 变更历史只写在 CHANGELOG.md 中 — 记录今天的条目。',
            '3. 文档中不应出现日期，以及“以前”“已迁移”“已移除”“已过时”等词。',
            '4. 每个文档开头用通俗的话回答三个问题：“这是什么：”“描述什么：”“为什么需要：”。',
            '5. 服务名、端口和变量要对照代码（docker-compose、.env.example、配置）核对，不要凭记忆。',
            '6. docs/ 保持允许的结构：modules、operations、reference、agents、plans、adr、handoff、incidents、ideas、mockups 等部分；docs/ 根目录只允许 README.md 和 architecture.md。',
            '7. 每个文档都有 type: 标题头；modules/operations/reference 的卡片还要有 sources:（卡片描述的内容）；sources 过期时要更新。',
            '8. docs/README.md 是地图：链接到每个文档。每个顶层代码目录至少有一张卡片覆盖，或在 .docs-guard.json 中明确排除。',
            '9. 想法、计划、决策（adr）、交接、复盘和原型不是当前状态的描述。它们与代码不一致不是错误：不要把代码改成符合它们，也不要把它们改写成“现在是这样”。',
            '10. 修改后运行 docs_guard_check 检查项目，直到没有不一致。',
            '最后简短列出你更新了哪些文件以及改了什么。',
          ],
        },
        auditTask: {
          intro: '审计项目文档：对照文档中写的内容与当前代码。',
          separate: '先区分当前状态的描述（architecture.md、modules、operations、reference、agents）和想法、计划、决策、交接、复盘与原型：后者不必与代码一致。',
          walk: '逐个查看 docs/ 以及模块和容器卡片。每项检查：',
          items: [
            '• 模块或服务的职责描述与代码一致；',
            '• 名称、端口、变量、路径和步骤都来自代码，而不是旧版本；',
            '• 文档中没有历史痕迹（日期、“以前”“已迁移”“已移除”）；',
            '• 卡片有 type: 标题头和列出所描述内容的 sources:；',
            '• 架构中的每个代码目录都有卡片覆盖，docs/README.md 地图链接到每个文档。',
          ],
          tail: '把过时内容改写成当前状态，把历史记录以今天的条目移到 CHANGELOG.md。不要重写代码。',
          project: '项目：',
          last: '如果文档很多，从模块与容器卡片以及最近变化的内容开始。',
        },
      },
      ru: {
        langTip: function (cur, next) { return 'Язык: ' + cur + ' → ' + next },
        buttonTitle: function (count) { return count > 0 ? 'Документация и архитектура: ' + count + ' расхождений — открыть проверку' : 'Проверить документацию и архитектуру проекта' },
        buttonAria: 'Проверить документацию и архитектуру проекта',
        docsTitle: 'Документация',
        close: 'Закрыть',
        checking: 'Проверяю документацию…',
        statusOkHints: function (n) { return 'Документация сходится, есть подсказки (' + n + ')' },
        statusOk: 'Документация и архитектура сходятся с кодом',
        statusFailed: function (errors, failed) { return errors + ' расхождений в ' + failed + ' проверках' },
        statusIdle: 'Отчёт ещё не готов',
        verified: function (time) { return 'проверено ' + time },
        noChecks: 'Проверок нет.',
        checkAgain: 'Проверить снова',
        audit: 'Аудит',
        auditSent: 'Аудит отправлен',
        auditTip: 'Агент сверит прозу в доках с кодом',
        handoff: 'Отдать агенту',
        handoffSent: 'Отправлено',
        handoffTip: 'Отправить агенту пакет доказательств и правила',
        readOnly: 'Только чтение — ничего не меняет',
        noReport: 'Сначала нажмите «Проверить»',
        running: 'Агент сейчас работает — дождитесь ответа',
        checkingNow: 'Идёт проверка',
        noWrite: 'Поле ввода недоступно — задание отправить нельзя',
        draft: 'В поле ввода есть ваш черновик — отправьте или очистите его',
        noFindings: 'Расхождений нет — исправлять нечего',
        footerAuditSent: 'Аудит ушёл агенту',
        footerFixSent: 'Задание ушло агенту',
        more: function (n) { return '… ещё ' + n },
        hintPrefix: 'подсказка: ',
        sendError: function (msg) { return 'не удалось передать задание: ' + msg },
        parseError: function (status) { return 'ответ сервера не разобрать (HTTP ' + status + ')' },
        checkTitles: {
          rules: 'Правила проекта', structure: 'Структура документации', headers: 'Шапка документа',
          architecture: 'Соответствие архитектуры', map: 'Карта документации', changelog: 'Changelog',
          refs: 'Ссылки в документации', history: 'История в документации', env: 'Переменные окружения',
          addresses: 'Адреса в коде', envreads: 'Переменные без умолчаний', facts: 'Имена и цифры',
          cards: 'Карточки контейнеров', sources: 'Карточки и источники', python: 'Окружение питона',
          freshness: 'Код и доки вместе', drift: 'Доки не отстают от кода',
        },
        task: {
          introFail: 'Приведи документацию проекта в порядок по результатам проверки.',
          introHints: 'Проверь и обнови документацию проекта: проверка дала подсказки о расхождениях.',
          found: 'Что нашла проверка:',
          rules: [
            'Правила, по которым пишется документация:',
            '1. Документ описывает, как есть сейчас. Устаревший абзац удаляется, а не переписывается в «раньше было так».',
            '2. История изменений живёт только в CHANGELOG.md — записью за сегодня.',
            '3. Дат, слов «раньше», «переехало», «снято», «устарело» в документации быть не должно.',
            '4. В самом начале каждого документа — три кратких ответа человеческим языком: «Что это:», «Что описывает:», «Зачем нужно:».',
            '5. Имена служб, порты и переменные сверяй с кодом (docker-compose, .env.example, конфиги), а не по памяти.',
            '6. Держи docs/ в разрешённой структуре: разделы modules, operations, reference, agents, plans, adr, handoff, incidents, ideas, mockups; в корне docs/ только README.md и architecture.md.',
            '7. У каждого документа в разделе есть шапка type:, у карточек modules/operations/reference — ещё и sources: (что карточка описывает); обнови sources, если он устарел.',
            '8. docs/README.md — карта: ссылка на каждый документ. Каждый каталог кода описан хотя бы одной карточкой или явно исключён в .docs-guard.json.',
            '9. Идеи, планы, решения (adr), передачи, разборы и макеты — не описание текущего состояния. Их расхождение с кодом не ошибка: не подгоняй код под них и не переписывай их как «как есть сейчас».',
            '10. После правок прогони docs_guard_check по проекту и добейся, чтобы расхождений не осталось.',
            'В конце коротко перечисли, какие файлы обновил и что в них изменилось.',
          ],
        },
        auditTask: {
          intro: 'Проведи аудит документации проекта: сверь написанное в доках с тем, что сейчас в коде.',
          separate: 'Сначала отдели описание текущего состояния (architecture.md, modules, operations, reference, agents) от идей, планов, решений, передач, разборов и макетов: последние не обязаны совпадать с кодом.',
          walk: 'Пройди по docs/ и по карточкам модулей и контейнеров. Для каждой проверь:',
          items: [
            '• описание того, что делает модуль или служба, совпадает с кодом;',
            '• имена, порты, переменные, пути и шаги — настоящие, из кода, а не из прошлых версий;',
            '• в доке нет следов истории (дат, «раньше», «переехало», «снято»);',
            '• у карточки есть шапка type: и sources: со списком того, что она описывает;',
            '• все каталоги кода из архитектуры покрыты карточками, а карта docs/README.md ссылается на каждый документ.',
          ],
          tail: 'Устаревшее перепиши под текущее состояние, историю перенеси в CHANGELOG.md записью за сегодня. Код не переписывай.',
          project: 'Проект: ',
          last: 'Если документации много, начни с карточек модулей и контейнеров и с того, что менялось последним.',
        },
      },
    }

    var langListeners = []

    function readLang() {
      try {
        var saved = window.localStorage.getItem(LANG_KEY)
        if (LANGS.indexOf(saved) !== -1) return saved
      } catch (error) { /* localStorage недоступен — берём язык по умолчанию */ }
      return 'en'
    }

    var currentLang = readLang()

    function setLang(lang) {
      if (LANGS.indexOf(lang) === -1) return
      currentLang = lang
      try { window.localStorage.setItem(LANG_KEY, lang) } catch (error) { /* не критично */ }
      for (var i = 0; i < langListeners.length; i++) langListeners[i](lang)
    }

    function useLang() {
      var s = React.useState(currentLang)
      React.useEffect(function () {
        var fn = function (value) { s[1](value) }
        langListeners.push(fn)
        return function () {
          var index = langListeners.indexOf(fn)
          if (index !== -1) langListeners.splice(index, 1)
        }
      }, [])
      return s[0]
    }

    function nextLang() {
      return LANGS[(LANGS.indexOf(currentLang) + 1) % LANGS.length]
    }

    function text(value) {
      return value === undefined || value === null ? '' : String(value)
    }

    function timeOf(ms, lang) {
      try {
        return new Date(ms).toLocaleTimeString(LOCALES[lang] || 'en-US', { hour: '2-digit', minute: '2-digit' })
      } catch (error) {
        return ''
      }
    }

    function query(params) {
      var parts = []
      for (var key in params) {
        if (!Object.prototype.hasOwnProperty.call(params, key)) continue
        var value = params[key]
        if (value === undefined || value === null || value === '') continue
        parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
      }
      return parts.join('&')
    }

    /* Один запрос к хосту; отказ бросает ошибку с человеческим текстом. */
    function requestCheck(self, mode, M) {
      var messages = M || MESSAGES.en
      var qs = query({ sessionId: self.sessionId, mode: mode })
      return fetch('/docs-guard/api/check?' + qs, {
        headers: { accept: 'application/json', [HEADER]: '1' },
      }).then(function (response) {
        return response.json().catch(function () {
          return { ok: false, error: messages.parseError(response.status) }
        }).then(function (payload) {
          if (!response.ok || !payload || payload.ok === false) {
            throw new Error((payload && payload.error) || ('HTTP ' + response.status))
          }
          return payload
        })
      })
    }

    /* Пакет доказательств: агент получает не «поправь доки», а что именно
       отстало и от чего, поэтому не может отделаться перестановкой слов. */
    function checkTitle(check, M) {
      return (M.checkTitles && M.checkTitles[check.id]) || check.title
    }

    function evidenceLines(report, M) {
      var messages = M || MESSAGES.en
      var lines = []
      var errors = 0
      for (var i = 0; i < report.checks.length; i++) {
        var check = report.checks[i]
        if (check.status !== 'fail') continue
        for (var j = 0; j < check.errors.length && errors < 12; j++) {
          lines.push('• ' + checkTitle(check, messages) + ': ' + text(check.errors[j].file) + ' — ' + text(check.errors[j].message))
          errors++
        }
      }
      var hints = 0
      for (var k = 0; k < report.checks.length; k++) {
        var item = report.checks[k]
        for (var h = 0; h < (item.warnings || []).length && hints < 8; h++) {
          lines.push('· ' + messages.hintPrefix + text(checkTitle(item, messages)) + ': ' + text(item.warnings[h].file) + ' — ' + text(item.warnings[h].message))
          hints++
        }
      }
      return lines
    }

    function messagesFor(lang) {
      return MESSAGES[lang || currentLang] || MESSAGES.en
    }

    function buildTask(report, lang) {
      var M = messagesFor(lang)
      var failed = report && report.summary ? report.summary.failed : 0
      var lines = [failed > 0 ? M.task.introFail : M.task.introHints]
      lines.push('')
      lines.push(M.task.found)
      var evidence = evidenceLines(report, M)
      for (var i = 0; i < evidence.length; i++) lines.push(evidence[i])
      lines.push('')
      for (var r = 0; r < M.task.rules.length; r++) lines.push(M.task.rules[r])
      return lines.join('\n')
    }

    /* Аудит содержания: механических расхождений может не быть, но проза всё
       равно могла устареть — это ловит только агент, читая доки вместе с кодом. */
    function buildAuditTask(report, lang) {
      var M = messagesFor(lang)
      var T = M.auditTask
      var lines = [T.intro]
      lines.push('')
      lines.push(T.separate)
      lines.push('')
      lines.push(T.walk)
      for (var i = 0; i < T.items.length; i++) lines.push(T.items[i])
      lines.push('')
      lines.push(T.tail)
      if (report && report.project) lines.push(T.project + report.project + '.')
      lines.push(T.last)
      lines.push('')
      for (var r = 0; r < M.task.rules.length; r++) lines.push(M.task.rules[r])
      return lines.join('\n')
    }

    function styleButton() {
      return {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative', width: '28px', height: '28px', padding: 0,
        border: '1px solid transparent', borderRadius: '8px', background: 'transparent',
        color: C.text3, cursor: 'pointer', lineHeight: 0,
      }
    }

    function DocsGuard(props) {
      var p = props || {}
      var sessionId = p.sessionId
      var inputActions = p.inputActions
      var useSession = typeof p.useSession === 'function' ? p.useSession : function () { return undefined }
      var useInput = typeof p.useInput === 'function' ? p.useInput : function () { return undefined }
      var lang = useLang()
      var M = MESSAGES[lang]

      /* Состояние сессии: работа идёт → проверять ещё рано. */
      var running = !!useSession(function (snapshot) { return snapshot && snapshot.running })
      var draft = useInput(function (input) { return (input && input.draft) || '' })

      var stateReport = React.useState(null)
      var report = stateReport[0]
      var setReport = stateReport[1]

      var stateChecking = React.useState(false)
      var checking = stateChecking[0]
      var setChecking = stateChecking[1]

      var stateOpen = React.useState(false)
      var open = stateOpen[0]
      var setOpen = stateOpen[1]

      var stateError = React.useState('')
      var error = stateError[0]
      var setError = stateError[1]

      var stateAuto = React.useState(null)
      var auto = stateAuto[0]
      var setAuto = stateAuto[1]

      var stateSent = React.useState(false)
      var sent = stateSent[0]
      var setSent = stateSent[1]
      var sentMode = React.useRef('')
      /* Текст последнего задания, подставленного в композер: если он остался
         в поле, это наш же текст, а не черновик владельца. */
      var lastTask = React.useRef('')
      var pending = React.useRef(null)

      var statePos = React.useState(null)
      var position = statePos[0]
      var setPosition = statePos[1]

      var buttonRef = React.useRef(null)
      var panelRef = React.useRef(null)
      var wasRunning = React.useRef(false)
      var alive = React.useRef(true)
      var selfRef = React.useRef({})
      /* Рабочий каталог называет хост по sessionId: браузерные пути не нужны. */
      selfRef.current = { sessionId: sessionId }

      React.useEffect(function () {
        return function () { alive.current = false }
      }, [])

      var refresh = React.useCallback(function (mode) {
        setChecking(true)
        setError('')
        return requestCheck(selfRef.current, mode, M).then(function (payload) {
          if (!alive.current) return
          if (payload.skipped) {
            setAuto(null)
            return
          }
          var next = payload.report
          setReport(next)
          setSent(false)
          if (mode === 'auto') {
            setAuto(next.summary.failed > 0 ? { count: next.summary.failed } : null)
          } else {
            setAuto(null)
            setOpen(true)
          }
        }).catch(function (failure) {
          if (!alive.current) return
          if (mode === 'auto') return
          setError(text(failure && failure.message))
          setOpen(true)
        }).then(function () {
          if (alive.current) setChecking(false)
        })
      }, [M])

      /* Автопрогон: сессия закончила работать — спрашиваем хост. Хост сам
         решает, менялся ли проект, и на чистом проекте отвечает skipped. */
      React.useEffect(function () {
        if (wasRunning.current && !running && sessionId) refresh('auto')
        wasRunning.current = running
      }, [running, sessionId, refresh])

      var place = React.useCallback(function () {
        var node = buttonRef.current
        if (!node) return
        try {
          var rect = node.getBoundingClientRect()
          setPosition({
            right: Math.max(8, window.innerWidth - rect.right),
            bottom: Math.max(8, window.innerHeight - rect.top + PANEL_GAP),
            maxHeight: Math.max(220, Math.min(560, rect.top - 24)),
          })
        } catch (failure) {
          setPosition({ right: 24, bottom: 120, maxHeight: 420 })
        }
      }, [])

      React.useEffect(function () {
        if (!open) return undefined
        place()
        var onMove = function () { place() }
        window.addEventListener('resize', onMove)
        window.addEventListener('scroll', onMove, true)
        return function () {
          window.removeEventListener('resize', onMove)
          window.removeEventListener('scroll', onMove, true)
        }
      }, [open, place])

      /* Клик мимо панели закрывает её — но не сам клик по кнопке. */
      React.useEffect(function () {
        if (!open) return undefined
        var onDown = function (event) {
          var target = event.target
          if (panelRef.current && panelRef.current.contains(target)) return
          var node = buttonRef.current
          if (node && node.contains(target)) return
          setOpen(false)
        }
        document.addEventListener('mousedown', onDown)
        return function () { document.removeEventListener('mousedown', onDown) }
      }, [open])

      var canWrite = !!(inputActions
        && typeof inputActions.setDraft === 'function'
        && typeof inputActions.submit === 'function')
      var draftText = text(draft).trim()
      var draftIsOurs = draftText !== '' && draftText === lastTask.current.trim()
      var hasFindings = !!(report && report.summary && (report.summary.failed > 0 || report.summary.warnings > 0))
      var canHandoff = !!(hasFindings && canWrite && !running && !checking && !sent)
      var canAudit = !!(canWrite && !running && !checking && !sent)
      var blocked = (canHandoff || canAudit) && draftText !== '' && !draftIsOurs

      function onButtonClick() {
        if (open) {
          setOpen(false)
          return
        }
        setSent(false)
        refresh('full')
      }

      /* Отправка задания: ставим черновик и ждём, пока композер его увидит,
         затем submit(). Раньше submit() звался по таймеру вслепую — если
         композер не успевал, текст оставался в поле, и кнопки навсегда
         становились неактивными из-за «чужого» черновика. */
      function attemptSubmit() {
        var task = pending.current
        if (!task || !alive.current) return
        try {
          inputActions.submit()
        } catch (failure) {
          /* ниже попробуем ещё раз */
        }
        task.tries += 1
        if (task.tries < 4 && alive.current && pending.current === task) {
          task.timer = setTimeout(attemptSubmit, 300)
        }
      }

      /* Как только черновик стал нашим заданием — отправляем; как только
         очистился (значит, ушло) — снимаем ожидание и таймеры. */
      React.useEffect(function () {
        var task = pending.current
        if (!task) return
        if (draftText === '') {
          if (task.timer) clearTimeout(task.timer)
          pending.current = null
          return
        }
        if (draftText === task.text.trim() && !task.started) {
          task.started = true
          task.timer = setTimeout(attemptSubmit, 30)
        }
      }, [draftText])

      React.useEffect(function () {
        return function () {
          if (pending.current && pending.current.timer) clearTimeout(pending.current.timer)
        }
      }, [])

      function send(mode, textToSend) {
        try {
          lastTask.current = textToSend
          pending.current = { text: textToSend, started: false, tries: 0, timer: null }
          inputActions.setDraft(textToSend)
          sentMode.current = mode
          setSent(true)
          /* Страховка, если черновик почему-то не дошёл до композера. */
          setTimeout(function () {
            if (!alive.current || !pending.current) return
            attemptSubmit()
          }, 500)
          /* Панель закрывается сама: задание уже ушло, держать её незачем. */
          setTimeout(function () {
            if (!alive.current) return
            setOpen(false)
            setSent(false)
          }, 1600)
        } catch (failure) {
          pending.current = null
          setError(M.sendError(text(failure && failure.message)))
        }
      }

      function onHandoff() {
        if (!canHandoff || blocked || !report) return
        send('fix', buildTask(report, lang))
      }

      function onAudit() {
        if (!canAudit || blocked) return
        send('audit', buildAuditTask(report, lang))
      }

      var count = report && report.summary ? report.summary.failed : 0
      var hintCount = report && report.summary ? report.summary.warnings : 0
      var showBadge = count > 0
      var showHints = !showBadge && hintCount > 0
      var showOk = !!(report && report.summary && report.summary.ok && !checking && hintCount === 0)

      var button = h('button', {
        ref: buttonRef,
        type: 'button',
        onClick: onButtonClick,
        title: M.buttonTitle(count),
        'aria-label': M.buttonAria,
        style: Object.assign(styleButton(), open ? { background: 'var(--dsw-alias-bg-layer-3, #2c2c2e)', color: C.text } : null),
      },
        checking ? h('span', {
          style: {
            width: '13px', height: '13px', borderRadius: '50%',
            border: '2px solid currentColor', borderTopColor: 'transparent',
            display: 'inline-block', animation: 'dsh-docs-guard-spin .8s linear infinite',
          },
        }) : ICON,
        showBadge ? h('span', {
          style: {
            position: 'absolute', top: '-2px', right: '-2px', minWidth: '15px', height: '15px',
            padding: '0 4px', borderRadius: '8px', background: C.err, color: '#fff',
            fontSize: '9.5px', fontWeight: 700, lineHeight: '15px', textAlign: 'center',
            boxShadow: '0 0 0 2px var(--dsw-alias-bg-layer-2, #232324)',
          },
        }, String(count)) : (showHints ? h('span', {
          style: {
            position: 'absolute', top: '-2px', right: '-2px', minWidth: '15px', height: '15px',
            padding: '0 4px', borderRadius: '8px', background: C.warn, color: '#151517',
            fontSize: '9.5px', fontWeight: 700, lineHeight: '15px', textAlign: 'center',
            boxShadow: '0 0 0 2px var(--dsw-alias-bg-layer-2, #232324)',
          },
        }, String(hintCount)) : (showOk ? h('span', {
          style: {
            position: 'absolute', top: '-2px', right: '-2px', width: '13px', height: '13px',
            borderRadius: '50%', background: C.ok, color: '#0f1115', fontSize: '9px',
            lineHeight: '13px', textAlign: 'center', fontWeight: 700,
            boxShadow: '0 0 0 2px var(--dsw-alias-bg-layer-2, #232324)',
          },
        }, '✓') : null)),
      )

      if (!open) return button

      var summary = report && report.summary
      var statusLine
      if (checking) statusLine = M.checking
      else if (error) statusLine = error
      else if (summary && summary.ok && summary.warnings > 0) statusLine = M.statusOkHints(summary.warnings)
      else if (summary && summary.ok) statusLine = M.statusOk
      else if (summary) statusLine = M.statusFailed(summary.errors, summary.failed)
      else statusLine = M.statusIdle

      var rows = []
      if (report && report.checks) {
        for (var index = 0; index < report.checks.length; index++) {
          rows.push(renderCheck(report.checks[index], index, M))
        }
      }

      var handoffReason = ''
      if (!report) handoffReason = M.noReport
      else if (running) handoffReason = M.running
      else if (checking) handoffReason = M.checkingNow
      else if (!canWrite) handoffReason = M.noWrite
      else if (draftText !== '' && !draftIsOurs) handoffReason = M.draft
      else if (!hasFindings) handoffReason = M.noFindings
      var footerNote = sent
        ? (sentMode.current === 'audit' ? M.footerAuditSent : M.footerFixSent)
        : (handoffReason || M.readOnly)

      var panel = h('div', {
        ref: panelRef,
        role: 'dialog',
        'aria-label': M.buttonAria,
        style: {
          position: 'fixed',
          right: position ? position.right : 24,
          bottom: position ? position.bottom : 120,
          width: PANEL_WIDTH,
          maxWidth: 'calc(100vw - 24px)',
          maxHeight: position ? position.maxHeight : 460,
          display: 'flex', flexDirection: 'column',
          background: C.bg, color: C.text,
          border: '1px solid ' + C.border, borderRadius: '14px',
          boxShadow: '0 24px 64px rgba(0,0,0,.55)',
          zIndex: 60, overflow: 'hidden',
          fontSize: '12.5px', lineHeight: 1.45,
        },
      },
        h('div', {
          style: { display: 'flex', alignItems: 'center', gap: '9px', padding: '13px 15px 8px' },
        },
          h('span', { style: { color: C.text3, lineHeight: 0 } }, ICON),
          h('div', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
            h('span', { style: { fontWeight: 600, fontSize: '13.5px' } }, M.docsTitle),
            report ? h('span', {
              style: { color: C.text3, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, report.project + ' · ' + report.root) : null,
          ),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button',
            title: M.langTip(LANG_NAME[lang], LANG_NAME[nextLang()]),
            onClick: function () { setLang(nextLang()) },
            style: { background: 'transparent', border: 'none', color: C.text3, cursor: 'pointer', fontSize: '11px', lineHeight: 1, padding: '0 4px' },
          }, LANG_CODE[lang]),
          h('button', {
            type: 'button', onClick: function () { setOpen(false) }, title: M.close,
            style: { background: 'transparent', border: 'none', color: C.text3, cursor: 'pointer', fontSize: '17px', lineHeight: 1, padding: '0 2px' },
          }, '×'),
        ),
        h('div', {
          style: {
            padding: '0 15px 10px', color: error ? C.err : C.text3, fontSize: '11.5px',
          },
        }, statusLine + (report && !checking && !error ? ' · ' + M.verified(timeOf(report.checkedAt, lang)) : '')),
        h('div', {
          style: { borderTop: '1px solid ' + C.border, overflowY: 'auto', flex: '1 1 auto', minHeight: 0 },
        }, rows.length > 0 ? rows : h('div', { style: { padding: '14px 15px', color: C.text3 } }, M.noChecks)),
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: '8px',
            padding: '10px 13px', borderTop: '1px solid ' + C.border, background: C.bgBar,
          },
        },
          h('span', { style: { color: C.text3, fontSize: '11px', marginRight: 'auto' } }, footerNote),
          h('button', {
            type: 'button', onClick: function () { refresh('full') }, disabled: checking,
            style: buttonSecondary(checking),
          }, M.checkAgain),
          h('button', {
            type: 'button', onClick: onAudit,
            disabled: !canAudit || blocked || sent,
            title: handoffReason || M.auditTip,
            style: buttonSecondary(!canAudit || blocked || sent),
          }, sent && sentMode.current === 'audit' ? M.auditSent : M.audit),
          h('button', {
            type: 'button', onClick: onHandoff,
            disabled: !canHandoff || blocked || sent,
            title: handoffReason || M.handoffTip,
            style: buttonPrimary(!canHandoff || blocked || sent),
          }, sent && sentMode.current === 'fix' ? M.handoffSent : M.handoff),
        ),
      )

      var anchor = h('span', { style: { display: 'inline-flex' } }, button)
      if (ReactDOM && typeof ReactDOM.createPortal === 'function') {
        return h(React.Fragment, null, anchor, ReactDOM.createPortal(panel, document.body))
      }
      return h(React.Fragment, null, anchor, panel)
    }

    function buttonSecondary(disabled) {
      return {
        height: '29px', padding: '0 11px', borderRadius: '8px', fontSize: '12px',
        border: '1px solid ' + C.border, background: 'transparent',
        color: disabled ? C.text3 : C.text2, cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
      }
    }

    function buttonPrimary(disabled) {
      return {
        height: '29px', padding: '0 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 500,
        border: '1px solid ' + (disabled ? C.border : C.accent),
        background: disabled ? 'transparent' : C.accent,
        color: disabled ? C.text3 : '#fff',
        cursor: disabled ? 'default' : 'pointer',
      }
    }

    var CHECK_MARK = {
      ok: { glyph: '✓', color: C.ok },
      fail: { glyph: '✕', color: C.err },
      skip: { glyph: '–', color: C.text3 },
    }

    function renderCheck(check, index, M) {
      var messages = M || MESSAGES.en
      var mark = CHECK_MARK[check.status] || CHECK_MARK.skip
      var children = [
        h('span', { key: 'mark', style: { color: mark.color, width: '14px', textAlign: 'center', fontSize: '12px', lineHeight: '18px' } }, mark.glyph),
        h('div', { key: 'body', style: { minWidth: 0 } },
          h('div', {
            style: {
              color: check.status === 'fail' ? C.text : C.text2,
              fontSize: '12.5px', fontWeight: check.status === 'fail' ? 500 : 400,
            },
          }, checkTitle(check, messages)),
          check.note ? h('div', { style: { color: C.text3, fontSize: '11px', marginTop: '2px' } }, check.note) : null,
          check.errors && check.errors.length > 0
            ? h('div', { style: { marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' } },
                check.errors.slice(0, MAX_ERROR_ROWS).map(function (item, errorIndex) {
                  return h('div', {
                    key: 'error' + errorIndex,
                    style: { color: C.text3, fontSize: '11px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', overflowWrap: 'anywhere' },
                  }, text(item.file) + ': ' + text(item.message))
                }),
                check.errors.length > MAX_ERROR_ROWS
                  ? h('div', { style: { color: C.text3, fontSize: '11px' } }, messages.more(check.errors.length - MAX_ERROR_ROWS))
                  : null,
              )
            : null,
          check.warnings && check.warnings.length > 0
            ? h('div', { style: { marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' } },
                check.warnings.slice(0, MAX_ERROR_ROWS).map(function (item, warningIndex) {
                  return h('div', {
                    key: 'warning' + warningIndex,
                    style: { color: C.warn, fontSize: '11px', overflowWrap: 'anywhere' },
                  }, '· ' + text(item.file) + ': ' + text(item.message))
                }),
              )
            : null,
        ),
      ]
      return h('div', {
        key: 'check' + index,
        style: {
          display: 'grid', gridTemplateColumns: '16px 1fr', gap: '9px',
          padding: '9px 15px', borderBottom: '1px solid rgba(255,255,255,.06)',
        },
      }, children)
    }

    /* Вращение спиннера: одна <style> на страницу. */
    try {
      if (!document.getElementById('dsh-docs-guard-style')) {
        var style = document.createElement('style')
        style.id = 'dsh-docs-guard-style'
        style.textContent = '@keyframes dsh-docs-guard-spin{to{transform:rotate(360deg)}}'
        document.head.appendChild(style)
      }
    } catch (error) {
      /* без анимации кнопка всё равно работает */
    }

    var inject = ['slots']

    function apply(ctx) {
      ctx.slots.inject('conversation.input.right', function () {
        return ctx.slots.register(
          { name: 'conversation.input.right', id: 'docs-guard', order: 88 },
          DocsGuard,
        )
      })
    }

    exports.inject = inject
    exports.apply = apply
    return module.exports
  },
})
