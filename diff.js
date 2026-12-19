orca.document.get().catch(() => {})
function el(root, tag, text = '', cls = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  root.append(e)
  return e
}
const $ = (id) => document.getElementById(id),
  ask = (event, data = {}) => orca.plugin.request(event, data)
let notes = [],
  current = '',
  rows = new Map(),
  busy = false
function msg(t) {
  $('status').textContent = t
}
function label(n) {
  return (
    (n.side === 'old' ? tr('Before') : tr('After')) +
    ' · ' +
    n.line +
    (n.endLine > n.line ? '–' + n.endLine : '')
  )
}
function pos(n) {
  return n.side + ':' + n.line
}
function action(root, text, fn, cls = '') {
  const b = el(root, 'button', text, cls)
  b.onclick = async () => {
    b.disabled = true
    try {
      await fn()
    } catch (e) {
      msg(String(e))
    } finally {
      b.disabled = false
    }
  }
  return b
}
async function targets() {
  const sel = $('chat'),
    before = sel.value,
    items = await ask('chats')
  sel.replaceChildren()
  if (items.length !== 1 || (before && !items.some((x) => x.id === before)))
    sel.add(new Option(tr('Choose a chat'), ''))
  for (const item of items)
    sel.add(new Option(item.title + ' · ' + item.id.slice(0, 6), item.id))
  if (items.some((x) => x.id === before)) sel.value = before
}
async function send(keys) {
  if (busy || !keys.length) return
  const chat = $('chat').value
  if (!chat) {
    msg(tr('Choose a chat above'))
    return
  }
  busy = true
  msg(tr('Sending…'))
  try {
    await ask('submitNotes', { chat, keys })
    msg(tr('Sent to ') + $('chat').selectedOptions[0].text)
    await sync()
  } catch {
    msg(tr('No confirmation. Check the chat before retrying.'))
  } finally {
    busy = false
  }
}
function rangeRows(n) {
  const part = []
  for (let i = n.line; i <= (n.endLine ?? n.line); i++) {
    const row = rows.get(n.side + ':' + i)
    if (!row) return []
    part.push(row)
  }
  return part
}
function rowAt(node) {
  const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node
  return element?.closest?.('main .row > span > code')?.parentElement
    ?.reviewLine
}
const mainPane = document.querySelector('main')
let selectionStart
mainPane.addEventListener('mousedown', (event) => {
  selectionStart = event.button === 0 ? rowAt(event.target) : null
  if (selectionStart) mainPane.dataset.selecting = selectionStart.side
})
function endSelection() {
  selectionStart = null
  delete mainPane.dataset.selecting
}
window.addEventListener('blur', endSelection)
window.addEventListener('mouseup', (event) => {
  const start = selectionStart
  const selection = window.getSelection()
  const finish = rowAt(selection?.focusNode) || rowAt(event.target)
  endSelection()
  if (
    !start ||
    !finish ||
    selection?.isCollapsed ||
    start.id !== current ||
    start.side !== finish.side ||
    start.line === finish.line
  )
    return
  const n = {
    id: current,
    since,
    side: start.side,
    line: Math.min(start.line, finish.line),
    endLine: Math.max(start.line, finish.line),
  }
  const part = rangeRows(n)
  if (!part.length || part.some((r) => r.cell.parentElement.hidden)) {
    msg(tr('Select consecutive lines in one column'))
    return
  }
  n.code = part.map((r) => r.code).join('\n')
  selection.removeAllRanges()
  edit(n)
})
function edit(n) {
  const part = rangeRows(n)
  const r = part.at(-1)
  if (!r || n.id !== current) return
  const existing = [...r.cell.querySelectorAll('aside')].find(
    (a) =>
      a.dataset.start === String(n.line) && a.dataset.key === (n.key || ''),
  )
  if (existing) {
    existing.querySelector('textarea').focus()
    return
  }
  const form = el(r.cell, 'aside', '')
  form.dataset.start = String(n.line)
  form.dataset.key = n.key || ''
  for (const row of part) row.cell.classList.add('selectedLines')
  function closeForm() {
    form.remove()
    for (const row of part) row.cell.classList.remove('selectedLines')
  }
  form.style.gridColumn = '1/-1'
  el(form, 'small', label(n))
  const input = el(form, 'textarea', n.text || '')
  input.rows = 3
  input.maxLength = 5000
  input.placeholder = tr('Leave a review note…')
  async function submit(now) {
    if (!input.value.trim()) {
      input.focus()
      return
    }
    if (now && !$('chat').value) {
      msg(tr('Choose a chat above'))
      return
    }
    if (form.dataset.saving) return
    form.dataset.saving = '1'
    try {
      const saved = await ask('annotate', { ...n, text: input.value })
      closeForm()
      if (now) await send([saved.key])
      else await sync()
    } finally {
      delete form.dataset.saving
    }
  }
  action(form, tr('Send'), () => submit(true), 'primary')
  action(form, tr('Save note'), () => submit(false))
  action(form, tr('Cancel'), closeForm)
  input.onkeydown = (e) => {
    if (e.key === 'Escape') closeForm()
    if (e.ctrlKey && e.key === 'Enter')
      submit(false).catch((e) => msg(String(e)))
  }
  input.focus()
  form.scrollIntoView({ block: 'nearest' })
}
function card(parent, n, summary) {
  const box = el(parent, 'article', '')
  box.style.gridColumn = '1/-1'
  const [repo, staged, path] = JSON.parse(n.id)
  el(
    box,
    'small',
    (summary
      ? repo + '/' + path + ' · ' + (staged ? 'Staged' : 'Changes') + ' · '
      : '') + label(n),
  )
  el(box, 'p', n.text)
  action(box, tr('Send'), () => send([n.key]), 'primary')
  if (n.id === current) action(box, tr('Edit'), () => edit(n))
  action(box, tr('Delete'), async () => {
    await ask('removeNote', { key: n.key })
    await sync()
  })
}
async function sync() {
  notes = await ask('notes')
  $('review').textContent = tr('Notes · ') + notes.length
  $('all').disabled = !notes.length
  $('queue').replaceChildren()
  document.querySelectorAll('main article').forEach((e) => e.remove())
  document
    .querySelectorAll('.marked')
    .forEach((e) => e.classList.remove('marked'))
  for (const n of notes) {
    card($('queue'), n, true)
    if (n.id !== current || (n.side === 'old' && !!n.since !== since)) continue
    const part = rangeRows(n)
    if (part.length && part.map((r) => r.code).join('\n') === n.code) {
      for (const row of part) row.cell.firstChild.classList.add('marked')
      card(part.at(-1).cell, n, false)
    }
  }
}
$('review').onclick = () => {
  $('queue').hidden = !$('queue').hidden
}
$('all').onclick = () => send(notes.map((n) => n.key))
$('chat').onfocus = () => targets().catch((e) => msg(String(e)))
orca.plugin.on('notesChanged', sync)
function paint(node, text) {
  const re =
    /(\/\/.*|\/\*.*|^\s*\*.*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\$\w+)|(\b(?:class|final|readonly|return|function|public|private|protected|namespace|use|if|else|throw|new|const|static|extends|try|catch|foreach|as|true|false|null|int|string|void|bool|array)\b)|(\b\w+(?=\())/g
  let end = 0
  for (const m of text.matchAll(re)) {
    node.append(text.slice(end, m.index))
    el(
      node,
      'em',
      m[0],
      m[1] ? 'comment' : m[2] ? 'str' : m[3] ? 'var' : m[4] ? 'kw' : 'fn',
    ).style.fontStyle = 'normal'
    end = m.index + m[0].length
  }
  node.append(text.slice(end))
}

let reviewWorkspace
let visible = true
const visibility = new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
})
visibility.observe(document.documentElement)
let since = false,
  compact = false,
  hunks = [],
  cursor = -1
function navigate(step) {
  if (!hunks.length) return
  hunks[cursor]?.classList.remove('jump')
  cursor =
    cursor < 0
      ? step > 0
        ? 0
        : hunks.length - 1
      : (cursor + step + hunks.length) % hunks.length
  const target = hunks[cursor]
  target.classList.add('jump')
  target.style.scrollMarginTop =
    document.querySelector('header').offsetHeight + 12 + 'px'
  target.scrollIntoView({ block: 'start' })
  $('counter').textContent = cursor + 1 + ' / ' + hunks.length
}
function foldRows() {
  const lines = [...mainPane.querySelectorAll('.row')]
  mainPane.querySelectorAll('.gap').forEach((e) => e.remove())
  lines.forEach((line) => (line.hidden = false))
  $('foldContext').textContent = tr(
    compact ? 'Show all lines' : 'Collapse unchanged',
  )
  if (!compact) return
  const keep = new Set()
  lines.forEach((line, i) => {
    if (
      line.dataset.change ||
      line.querySelector('.marked,aside,.selectedLines')
    ) {
      for (let j = i - 3; j <= i + 3; j++) keep.add(j)
    }
  })
  for (let i = 0; i < lines.length; ) {
    if (keep.has(i)) {
      i++
      continue
    }
    const start = i
    while (i < lines.length && !keep.has(i)) i++
    const hidden = lines.slice(start, i)
    if (hidden.length < 2) continue
    const gap = document.createElement('button')
    gap.className = 'gap'
    gap.textContent = '↕ ' + tr('Show unchanged lines') + ' · ' + hidden.length
    hidden[0].before(gap)
    hidden.forEach((line) => (line.hidden = true))
    gap.onclick = () => {
      hidden.forEach((line) => (line.hidden = false))
      gap.remove()
    }
  }
}
$('prev').onclick = () => navigate(-1)
$('next').onclick = () => navigate(1)
$('foldContext').onclick = () => {
  compact = !compact
  foldRows()
}
function switchMode(value) {
  if (mainPane.querySelector('aside')) {
    msg(tr('Save or cancel your note first'))
    return
  }
  render(value).catch((e) => msg(String(e)))
}
$('gitMode').onclick = () => switchMode(false)
$('since').onclick = () => switchMode(true)
let seq = 0
async function render(mode = since) {
  const revision = ++seq
  const { id, patch, focus, workspaceId, hash, review, available } =
    await orca.plugin.request('preview', { since: mode === true })
  if (revision !== seq) return
  since = mode === true && !!available
  if (since && id !== current) return render(false)
  $('tools').hidden = !id
  $('gitMode').setAttribute('aria-pressed', String(!since))
  $('since').setAttribute('aria-pressed', String(since))
  $('since').disabled = !available
  $('since').title = tr(
    available ? 'Since review' : 'Mark reviewed to enable comparison',
  )
  hunks = []
  cursor = -1
  reviewWorkspace = workspaceId
  const head = document.querySelector('header'),
    main = document.querySelector('main')
  main.replaceChildren()
  rows.clear()
  current = id
  const mark = $('mark')
  mark.hidden = !id || (!since && !/^@@ -/m.test(patch))
  function display(value) {
    mark.dataset.state = value || ''
    mark.textContent =
      value === 'reviewed'
        ? '✓ ' + tr('Reviewed')
        : value === 'changed'
          ? '↻ ' + tr('Changed since review')
          : tr('Mark reviewed')
    mark.title =
      value === 'reviewed' ? tr('Mark unreviewed') : tr('Mark reviewed')
    mark.setAttribute('aria-pressed', String(value === 'reviewed'))
  }
  display(review)
  mark.disabled = false
  mark.onclick = async () => {
    mark.disabled = true
    try {
      const value = await ask('markReviewed', {
        id,
        hash,
        mark: mark.dataset.state !== 'reviewed',
      })
      if (revision === seq) {
        display(value)
        $('since').disabled = !value
        $('since').title = tr(
          value ? 'Since review' : 'Mark reviewed to enable comparison',
        )
        if (since && !mainPane.querySelector('aside')) await render(false)
      }
    } catch (error) {
      msg(String(error))
    } finally {
      mark.disabled = false
    }
  }
  head.querySelector('section')?.remove()
  msg('')
  if (!id) {
    $('name').textContent = tr('Choose a file in Multi-Repo Git Review')
    return
  }
  const [repo, staged, path] = JSON.parse(id)
  $('name').textContent = repo + '/' + path
  $('name').title = repo + '/' + path
  const labels = el(head, 'section')
  el(
    labels,
    'b',
    since
      ? tr('Last review')
      : staged
        ? tr('Before · HEAD')
        : tr('Before · index'),
  )
  el(labels, 'b', staged ? tr('After · index') : tr('After · working tree'))
  let left = [],
    right = [],
    a = 0,
    b = 0,
    start = false
  function row(l, r, changed) {
    const line = el(main, 'div', '', 'row')
    if (changed) {
      if (!line.previousElementSibling?.dataset.change) hunks.push(line)
      line.dataset.change = '1'
    }
    for (const [cell, css] of [
      [l, 'red'],
      [r, 'green'],
    ]) {
      const span = el(line, 'span', '', !cell ? 'empty' : changed ? css : '')
      if (cell) {
        const n = {
          id,
          since,
          line: cell[0],
          code: cell[1],
          side: css === 'red' ? 'old' : 'new',
        }
        span.reviewLine = n
        const plus = el(span, 'i', cell[0])
        plus.title = tr('Add a note · ') + label(n)
        plus.tabIndex = 0
        plus.setAttribute('role', 'button')
        plus.onclick = () => edit(n)
        plus.onkeydown = (e) => {
          if (e.key === 'Enter') edit(n)
        }
        paint(el(span, 'code', ''), cell[1])
        rows.set(pos(n), { cell: span, code: cell[1] })
      }
    }
  }
  function flush() {
    for (let i = 0; i < Math.max(left.length, right.length); i++)
      row(left[i], right[i], true)
    left = []
    right = []
  }
  for (const line of patch.split('\n')) {
    const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (m) {
      flush()
      a = +m[1]
      b = +m[2]
      start = true
      continue
    }
    if (!start) continue
    if (line.startsWith('-')) left.push([a++, line.slice(1)])
    if (line.startsWith('+')) right.push([b++, line.slice(1)])
    if (line.startsWith(' ')) {
      flush()
      row([a++, line.slice(1)], [b++, line.slice(1)], false)
    }
  }
  flush()
  $('counter').textContent = '0 / ' + hunks.length
  $('prev').disabled = $('next').disabled = !hunks.length
  $('foldContext').disabled = !hunks.length
  if (!start)
    main.textContent = tr(
      since ? 'No changes since review' : 'No text changes to display',
    )
  await sync()
  if (revision !== seq) return
  foldRows()
  window.scrollTo(0, 0)
  const target = notes.find((n) => n.key === focus && n.id === id)
  if (target) rows.get(pos(target))?.cell.scrollIntoView({ block: 'center' })
}
orca.plugin.on('changed', async ({ token, workspaceId } = {}) => {
  if (reviewWorkspace && workspaceId && workspaceId !== reviewWorkspace) return
  if (token && visible && !document.hidden) {
    ask('reviewVisible', { token }).catch(() => {})
  }
  if (document.querySelector('main aside textarea')) {
    msg(tr('File changed. Copy your draft before refreshing.'))
    action($('status'), tr('Refresh diff'), render)
    return
  }
  const scroll = window.scrollY
  const previous = current
  await render()
  if (previous === current) window.scrollTo(0, scroll)
})
render()
  .then(targets)
  .catch((e) => msg(String(e)))

orca.plugin.on('workspaceChanged', () => location.reload())
