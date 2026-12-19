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
  return (n.side === 'old' ? tr('Before') : tr('After')) + ' · ' + n.line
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
function edit(n) {
  const r = rows.get(pos(n))
  if (!r || n.id !== current) return
  const existing = r.cell.querySelector('aside')
  if (existing) {
    existing.querySelector('textarea').focus()
    return
  }
  const form = el(r.cell, 'aside', '')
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
      form.remove()
      if (now) await send([saved.key])
      else await sync()
    } finally {
      delete form.dataset.saving
    }
  }
  action(form, tr('Send'), () => submit(true), 'primary')
  action(form, tr('Save note'), () => submit(false))
  action(form, tr('Cancel'), () => form.remove())
  input.onkeydown = (e) => {
    if (e.key === 'Escape') form.remove()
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
    const r = rows.get(pos(n))
    if (n.id === current && r && r.code === n.code) {
      r.cell.firstChild.classList.add('marked')
      card(r.cell, n, false)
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
let seq = 0
async function render() {
  const revision = ++seq
  const { id, patch, focus, workspaceId } = await orca.plugin.request(
    'preview',
    {},
  )
  if (revision !== seq) return
  reviewWorkspace = workspaceId
  const head = document.querySelector('header'),
    main = document.querySelector('main')
  main.replaceChildren()
  rows.clear()
  current = id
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
  el(labels, 'b', staged ? tr('Before · HEAD') : tr('Before · index'))
  el(labels, 'b', staged ? tr('After · index') : tr('After · working tree'))
  let left = [],
    right = [],
    a = 0,
    b = 0,
    start = false
  function row(l, r, changed) {
    const line = el(main, 'div', '', 'row')
    for (const [cell, css] of [
      [l, 'red'],
      [r, 'green'],
    ]) {
      const span = el(line, 'span', '', !cell ? 'empty' : changed ? css : '')
      if (cell) {
        const n = {
          id,
          line: cell[0],
          code: cell[1],
          side: css === 'red' ? 'old' : 'new',
        }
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
  if (!start) main.textContent = tr('No text changes to display')
  await sync()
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
