const main = document.querySelector('main'),
  by = (id) => document.getElementById(id)
const request = (name, data) => orca.plugin.request(name, data)
let groups = [],
  expanded = null,
  selected = ''
function el(parent, tag, text = '', cls = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  parent.append(e)
  return e
}
function branch(parent, label, count, key, cls, initial) {
  const d = el(parent, 'details'),
    s = el(d, 'summary', '', cls)
  el(s, 'span', label)
  el(s, 'small', String(count))
  s.title = label
  d.open =
    !!by('filter').value || (expanded === null ? initial : expanded.has(key))
  d.dataset.key = key
  if (count > 0) {
    const toggle = el(s, 'button', '', 'subtree')
    toggle.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      const open = !fullyOpen(d)
      d.open = open
      d.querySelectorAll('details').forEach((child) => (child.open = open))
      remember()
    }
  }
  s.onclick = () => setTimeout(remember, 0)
  return el(d, 'div')
}
function fullyOpen(d) {
  return (d === main || d.open) && !d.querySelector('details:not([open])')
}
function updateButtons() {
  for (const button of [by('toggle'), ...main.querySelectorAll('.subtree')]) {
    const branch = button.closest('details') || main
    const collapse = fullyOpen(branch)
    button.classList.toggle('collapse', collapse)
    const action = collapse ? 'Свернуть' : 'Развернуть'
    button.title = action + (branch === main ? ' все' : ' ветку')
    button.setAttribute(
      'aria-label',
      button.title +
        (branch === main ? '' : ' · ' + branch.firstElementChild.title),
    )
    if (branch === main) button.textContent = button.title
  }
}
function remember() {
  updateButtons()
  if (by('filter').value) return
  expanded = new Set(
    [...main.querySelectorAll('details[open]')].map((e) => e.dataset.key),
  )
  request('tree', { keys: [...expanded] }).catch(fail)
}
function tree(parent, files, prefix, key) {
  const dirs = new Map(),
    leaves = []
  for (const f of files) {
    const name = f.path.slice(prefix.length),
      slash = name.indexOf('/')
    if (slash < 0) {
      leaves.push(f)
      continue
    }
    const dir = name.slice(0, slash)
    if (!dirs.has(dir)) dirs.set(dir, [])
    dirs.get(dir).push(f)
  }
  for (const [dir, rows] of dirs) {
    const path = prefix + dir + '/'
    const sub = branch(
      parent,
      '📁 ' + dir,
      rows.length,
      key + path,
      'folder',
      rows.length < 50,
    )
    tree(sub, rows, path, key)
  }
  for (const f of leaves) {
    const host = el(parent, 'div', '', 'fileRow'),
      b = el(host, 'button', '', 'file'),
      id = JSON.stringify([f.repo, f.staged, f.path])
    badge(
      host,
      id,
      notes.filter((n) => n.id === id),
    )
    b.title = f.repo + '/' + f.path
    if (id === selected) b.classList.add('active')
    el(b, 'span', f.path.slice(prefix.length))
    el(b, 'b', f.status).dataset.s = f.status
    b.onclick = async () => {
      by('msg').textContent = ''
      try {
        await request('open', {
          ...f,
          keys:
            expanded === null
              ? [...main.querySelectorAll('details[open]')].map(
                  (e) => e.dataset.key,
                )
              : [...expanded],
        })
        selected = id
        main.querySelector('.active')?.classList.remove('active')
        b.classList.add('active')
      } catch (e) {
        fail(e)
      }
    }
  }
}
let notes = [],
  opened = ''
function badge(host, key, items) {
  if (!items.length) return
  const btn = el(host, 'button', '', 'badge')
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  icon.setAttribute('viewBox', '0 0 20 20')
  const shape = document.createElementNS(icon.namespaceURI, 'path')
  shape.setAttribute('d', 'M3 3h14v10H9l-5 4v-4H3Z')
  icon.append(shape)
  btn.append(icon, String(items.length))
  btn.title = 'Заметки · ' + items.length
  btn.setAttribute('aria-label', btn.title)
  btn.setAttribute('aria-expanded', String(opened === key))
  btn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    opened = opened === key ? '' : key
    showList()
  }
  btn.dataset.scope = key
}
by('notes').oncancel = (e) => {
  e.preventDefault()
  opened = ''
  showList()
}
by('notes').onclick = (e) => {
  if (e.target !== by('notes')) return
  const b = e.target.getBoundingClientRect()
  if (
    e.clientX < b.left ||
    e.clientX > b.right ||
    e.clientY < b.top ||
    e.clientY > b.bottom
  ) {
    opened = ''
    showList()
  }
}
function showList() {
  const box = by('notes')
  box.replaceChildren()
  const rows = notes.filter(
    (n) => n.id === opened || JSON.parse(n.id)[0] === opened,
  )
  if (!rows.length && box.open) box.close()
  for (const btn of main.querySelectorAll('.badge'))
    btn.setAttribute('aria-expanded', String(btn.dataset.scope === opened))
  if (!rows.length) return
  const close = el(box, 'button', '×', 'close')
  close.title = 'Закрыть'
  close.onclick = () => {
    opened = ''
    showList()
  }
  el(box, 'strong', 'Заметки · ' + rows.length)
  if (!box.open) box.showModal()
  for (const n of rows) {
    const [repo, staged, path] = JSON.parse(n.id)
    const item = el(box, 'button', '', 'entry')
    el(
      item,
      'small',
      repo +
        '/' +
        path +
        ':' +
        n.line +
        ' · ' +
        (staged ? 'Staged' : 'Changes') +
        ' · ' +
        (n.side === 'old' ? 'Было' : 'Стало'),
    )
    el(item, 'code', n.code.slice(0, 200))
    el(item, 'p', n.text)
    item.onclick = async () => {
      try {
        await request('open', {
          repo,
          staged,
          path,
          keys: expanded ? [...expanded] : null,
          focus: n.key,
        })
        selected = n.id
        opened = ''
        draw()
      } catch (e) {
        el(box, 'p', String(e))
      }
    }
  }
}
async function refreshNotes() {
  notes = await request('notes', {})
  draw()
}
orca.plugin.on('notesChanged', () => refreshNotes().catch(fail))

function draw() {
  main.replaceChildren()
  const q = by('filter').value.toLowerCase()
  for (const g of groups) {
    const files = g.files.filter((f) =>
      (f.repo + '/' + f.path).toLowerCase().includes(q),
    )
    if (q && !files.length) continue
    const p = branch(
      main,
      g.repo,
      g.error ? 'ошибка' : new Set(files.map((f) => f.path)).size,
      g.repo,
      'repo',
      files.length > 0,
    )
    badge(
      p.parentElement.firstElementChild,
      g.repo,
      notes.filter((n) => JSON.parse(n.id)[0] === g.repo),
    )
    for (const staged of [false, true]) {
      const rows = files.filter((f) => f.staged === staged)
      if (!rows.length) continue
      const key = g.repo + '/' + staged + '/'
      tree(
        branch(
          p,
          staged ? 'Staged' : 'Changes',
          rows.length,
          key,
          'group',
          true,
        ),
        rows,
        '',
        key,
      )
    }
  }
  updateButtons()
  showList()
}
function fail(e) {
  by('msg').textContent = String(e)
}
async function scan() {
  by('msg').textContent = ''
  const data = await request('scan', {})
  notes = await request('notes', {})
  groups = data.groups
  selected = data.selected
  expanded = data.expanded === null ? null : new Set(data.expanded)
  draw()
}
by('refresh').onclick = () => scan().catch(fail)
by('filter').oninput = draw
by('toggle').onclick = () => {
  const open = !fullyOpen(main)
  main.querySelectorAll('details').forEach((d) => (d.open = open))
  remember()
}
scan().catch(fail)

orca.plugin.on('workspaceChanged', () => location.reload())
