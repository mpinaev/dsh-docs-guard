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

    function text(value) {
      return value === undefined || value === null ? '' : String(value)
    }

    function timeOf(ms) {
      try {
        return new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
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
    function requestCheck(self, mode) {
      var qs = query({ sessionId: self.sessionId, mode: mode })
      return fetch('/docs-guard/api/check?' + qs, {
        headers: { accept: 'application/json', [HEADER]: '1' },
      }).then(function (response) {
        return response.json().catch(function () {
          return { ok: false, error: 'ответ сервера не разобрать (HTTP ' + response.status + ')' }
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
    function evidenceLines(report) {
      var lines = []
      var errors = 0
      for (var i = 0; i < report.checks.length; i++) {
        var check = report.checks[i]
        if (check.status !== 'fail') continue
        for (var j = 0; j < check.errors.length && errors < 12; j++) {
          lines.push('• ' + check.title + ': ' + text(check.errors[j].file) + ' — ' + text(check.errors[j].message))
          errors++
        }
      }
      var hints = 0
      for (var k = 0; k < report.checks.length; k++) {
        var item = report.checks[k]
        for (var h = 0; h < (item.warnings || []).length && hints < 8; h++) {
          lines.push('· подсказка: ' + text(item.title) + ': ' + text(item.warnings[h].file) + ' — ' + text(item.warnings[h].message))
          hints++
        }
      }
      return lines
    }

    var REWRITE_RULES = [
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
    ]

    function buildTask(report) {
      var failed = report && report.summary ? report.summary.failed : 0
      var lines = [failed > 0
        ? 'Приведи документацию проекта в порядок по результатам проверки.'
        : 'Проверь и обнови документацию проекта: проверка дала подсказки о расхождениях.']
      lines.push('')
      lines.push('Что нашла проверка:')
      var evidence = evidenceLines(report)
      for (var i = 0; i < evidence.length; i++) lines.push(evidence[i])
      lines.push('')
      for (var r = 0; r < REWRITE_RULES.length; r++) lines.push(REWRITE_RULES[r])
      return lines.join('\n')
    }

    /* Аудит содержания: механических расхождений может не быть, но проза всё
       равно могла устареть — это ловит только агент, читая доки вместе с кодом. */
    function buildAuditTask(report) {
      var lines = ['Проведи аудит документации проекта: сверь написанное в доках с тем, что сейчас в коде.']
      lines.push('')
      lines.push('Сначала отдели описание текущего состояния (architecture.md, modules, operations, reference, agents) от идей, планов, решений, передач, разборов и макетов: последние не обязаны совпадать с кодом.')
      lines.push('')
      lines.push('Пройди по docs/ и по карточкам модулей и контейнеров. Для каждой проверь:')
      lines.push('• описание того, что делает модуль или служба, совпадает с кодом;')
      lines.push('• имена, порты, переменные, пути и шаги — настоящие, из кода, а не из прошлых версий;')
      lines.push('• в доке нет следов истории (дат, «раньше», «переехало», «снято»);')
      lines.push('• у карточки есть шапка type: и sources: со списком того, что она описывает;')
      lines.push('• все каталоги кода из архитектуры покрыты карточками, а карта docs/README.md ссылается на каждый документ.')
      lines.push('')
      lines.push('Устаревшее перепиши под текущее состояние, историю перенеси в CHANGELOG.md записью за сегодня. Код не переписывай.')
      if (report && report.project) lines.push('Проект: ' + report.project + '.')
      lines.push('Если документации много, начни с карточек модулей и контейнеров и с того, что менялось последним.')
      lines.push('')
      for (var r = 0; r < REWRITE_RULES.length; r++) lines.push(REWRITE_RULES[r])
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
        return requestCheck(selfRef.current, mode).then(function (payload) {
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
      }, [])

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
          setError('не удалось передать задание: ' + text(failure && failure.message))
        }
      }

      function onHandoff() {
        if (!canHandoff || blocked || !report) return
        send('fix', buildTask(report))
      }

      function onAudit() {
        if (!canAudit || blocked) return
        send('audit', buildAuditTask(report))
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
        title: count > 0
          ? 'Документация и архитектура: ' + count + ' расхождений — открыть проверку'
          : 'Проверить документацию и архитектуру проекта',
        'aria-label': 'Проверить документацию и архитектуру проекта',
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
      if (checking) statusLine = 'Проверяю документацию…'
      else if (error) statusLine = error
      else if (summary && summary.ok && summary.warnings > 0) statusLine = 'Документация сходится, есть подсказки (' + summary.warnings + ')'
      else if (summary && summary.ok) statusLine = 'Документация и архитектура сходятся с кодом'
      else if (summary) statusLine = summary.errors + ' расхождений в ' + summary.failed + ' проверках'
      else statusLine = 'Отчёт ещё не готов'

      var rows = []
      if (report && report.checks) {
        for (var index = 0; index < report.checks.length; index++) {
          rows.push(renderCheck(report.checks[index], index))
        }
      }

      var handoffReason = ''
      if (!report) handoffReason = 'Сначала нажмите «Проверить»'
      else if (running) handoffReason = 'Агент сейчас работает — дождитесь ответа'
      else if (checking) handoffReason = 'Идёт проверка'
      else if (!canWrite) handoffReason = 'Поле ввода недоступно — задание отправить нельзя'
      else if (draftText !== '' && !draftIsOurs) handoffReason = 'В поле ввода есть ваш черновик — отправьте или очистите его'
      else if (!hasFindings) handoffReason = 'Расхождений нет — исправлять нечего'
      var footerNote = sent
        ? (sentMode.current === 'audit' ? 'Аудит ушёл агенту' : 'Задание ушло агенту')
        : (handoffReason || 'Только чтение — ничего не меняет')

      var panel = h('div', {
        ref: panelRef,
        role: 'dialog',
        'aria-label': 'Проверка документации',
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
            h('span', { style: { fontWeight: 600, fontSize: '13.5px' } }, 'Документация'),
            report ? h('span', {
              style: { color: C.text3, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, report.project + ' · ' + report.root) : null,
          ),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button', onClick: function () { setOpen(false) }, title: 'Закрыть',
            style: { background: 'transparent', border: 'none', color: C.text3, cursor: 'pointer', fontSize: '17px', lineHeight: 1, padding: '0 2px' },
          }, '×'),
        ),
        h('div', {
          style: {
            padding: '0 15px 10px', color: error ? C.err : C.text3, fontSize: '11.5px',
          },
        }, statusLine + (report && !checking && !error ? ' · проверено ' + timeOf(report.checkedAt) : '')),
        h('div', {
          style: { borderTop: '1px solid ' + C.border, overflowY: 'auto', flex: '1 1 auto', minHeight: 0 },
        }, rows.length > 0 ? rows : h('div', { style: { padding: '14px 15px', color: C.text3 } }, 'Проверок нет.')),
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
          }, 'Проверить снова'),
          h('button', {
            type: 'button', onClick: onAudit,
            disabled: !canAudit || blocked || sent,
            title: handoffReason || 'Агент сверит прозу в доках с кодом',
            style: buttonSecondary(!canAudit || blocked || sent),
          }, sent && sentMode.current === 'audit' ? 'Аудит отправлен' : 'Аудит'),
          h('button', {
            type: 'button', onClick: onHandoff,
            disabled: !canHandoff || blocked || sent,
            title: handoffReason || 'Отправить агенту пакет доказательств и правила',
            style: buttonPrimary(!canHandoff || blocked || sent),
          }, sent && sentMode.current === 'fix' ? 'Отправлено' : 'Отдать агенту'),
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

    function renderCheck(check, index) {
      var mark = CHECK_MARK[check.status] || CHECK_MARK.skip
      var children = [
        h('span', { key: 'mark', style: { color: mark.color, width: '14px', textAlign: 'center', fontSize: '12px', lineHeight: '18px' } }, mark.glyph),
        h('div', { key: 'body', style: { minWidth: 0 } },
          h('div', {
            style: {
              color: check.status === 'fail' ? C.text : C.text2,
              fontSize: '12.5px', fontWeight: check.status === 'fail' ? 500 : 400,
            },
          }, check.title),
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
                  ? h('div', { style: { color: C.text3, fontSize: '11px' } }, '… ещё ' + (check.errors.length - MAX_ERROR_ROWS))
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
