const main = document.querySelector('main'),
  by = (id) => document.getElementById(id)
const request = (name, data) => orca.plugin.request(name, data)
let flat = false,
  listExpanded = null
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
let rootPath = ''
function copyButton(host, repo, path = '') {
  const relative =
    [repo === '.' ? '' : repo, path].filter(Boolean).join('/') || '.'
  const sep = rootPath.startsWith('/') ? '/' : '\\'
  const full =
    relative === '.'
      ? rootPath
      : rootPath +
        (rootPath.endsWith(sep) ? '' : sep) +
        relative.replaceAll('/', sep)
  const btn = el(host, 'button', '', 'copyPath')
  btn.title = tr('Copy path (Shift: relative to workspace)') + ' · ' + full
  btn.setAttribute('aria-label', btn.title)
  btn.onclick = async (event) => {
    event.preventDefault()
    event.stopPropagation()
    const value = event.shiftKey ? relative : full
    const input = el(document.body, 'textarea', '', 'copyFallback')
    input.value = value
    input.select()
    try {
      if (!document.execCommand('copy'))
        await navigator.clipboard.writeText(value)
    } catch {
      input.className = ''
      input.setAttribute('aria-label', tr('Copy manually'))
      by('msg').replaceChildren(tr('Copy manually'), input)
      input.select()
      return
    } finally {
      if (input.parentNode === document.body) {
        input.remove()
        btn.focus({ preventScroll: true })
      }
    }
    btn.classList.add('copied')
    setTimeout(() => btn.classList.remove('copied'), 1200)
  }
}
let orders = new Map()
let dragging = null
let saving = false
function sorted(scope, items, name) {
  const ranks = new Map((orders.get(scope) || []).map((key, i) => [key, i]))
  return [...items].sort(
    (a, b) =>
      (ranks.get(name(a)) ?? Infinity) - (ranks.get(name(b)) ?? Infinity),
  )
}
function clearDrag() {
  dragging?.classList.remove('dragging')
  dragging = null
  main
    .querySelectorAll('.dropAbove,.dropBelow')
    .forEach((row) => row.classList.remove('dropAbove', 'dropBelow'))
}
async function moveRow(row, target, after) {
  clearDrag()
  if (
    saving ||
    !target ||
    row === target ||
    row.parentNode.parentNode !== target.parentNode.parentNode
  )
    return
  const scope = row.dataset.scope
  const siblings = [
    ...row.parentNode.parentNode.querySelectorAll(
      ':scope > details > summary[data-name]',
    ),
  ]
  const names = siblings.map((s) => s.dataset.name)
  const order = [...(orders.get(scope) || [])]
  const known = new Set(order)
  for (const name of names) if (!known.has(name)) order.push(name)
  const name = row.dataset.name
  order.splice(order.indexOf(name), 1)
  order.splice(order.indexOf(target.dataset.name) + Number(after), 0, name)
  const id = workspaceId
  saving = true
  try {
    await request('sortFolders', { workspaceId: id, scope, order })
    if (id !== workspaceId) return
    orders.set(scope, order)
    const key = row.parentNode.dataset.key
    draw()
    const next = [...main.querySelectorAll('summary[data-name]')].find(
      (s) => s.parentNode.dataset.key === key,
    )
    if (next) {
      next.focus({ preventScroll: true })
      next.scrollIntoView({ block: 'nearest' })
    }
  } catch (error) {
    fail(error)
  } finally {
    saving = false
  }
}
function sortable(row, scope, name) {
  row.dataset.scope = scope
  row.dataset.name = name
  row.draggable = true
  row.title += ' · ' + tr('Drag to reorder or use Alt + ↑/↓')
  row.onkeydown = (e) => {
    if (
      e.target !== row ||
      !e.altKey ||
      !['ArrowUp', 'ArrowDown'].includes(e.key)
    )
      return
    e.preventDefault()
    const down = e.key === 'ArrowDown'
    const target = down
      ? row.parentNode.nextElementSibling
      : row.parentNode.previousElementSibling
    moveRow(row, target?.querySelector(':scope > summary[data-name]'), down)
  }
  row.ondragstart = (e) => {
    if (saving || e.target.closest('button')) {
      e.preventDefault()
      return
    }
    dragging = row
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', name)
    row.classList.add('dragging')
  }
  row.ondragend = clearDrag
  const valid = () =>
    dragging &&
    dragging !== row &&
    dragging.parentNode.parentNode === row.parentNode.parentNode
  const below = (e) =>
    e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2
  row.ondragover = (e) => {
    if (!valid()) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const after = below(e)
    row.classList.toggle('dropAbove', !after)
    row.classList.toggle('dropBelow', after)
  }
  row.ondragleave = (e) => {
    if (!row.contains(e.relatedTarget))
      row.classList.remove('dropAbove', 'dropBelow')
  }
  row.ondrop = (e) => {
    if (!valid()) return
    e.preventDefault()
    moveRow(dragging, row, below(e))
  }
}

function branch(parent, label, count, key, cls, initial) {
  const d = el(parent, 'details'),
    s = el(d, 'summary', '', cls)
  el(s, 'span', label)
  el(s, 'small', String(count))
  s.title = label
  const state = flat ? listExpanded : expanded
  d.open = !!by('filter').value || (state === null ? initial : state.has(key))
  d.dataset.key = key
  if (count > 0) {
    const toggle = el(s, 'button', '', 'subtree')
    toggle.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      const open = !fullyOpen(d)
      const state = flat ? listExpanded : expanded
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
  for (const button of main.querySelectorAll('.subtree')) {
    const branch = button.closest('details')
    const collapse = fullyOpen(branch)
    button.classList.toggle('collapse', collapse)
    button.title = collapse ? tr('Collapse branch') : tr('Expand branch')
    button.setAttribute(
      'aria-label',
      button.title + ' · ' + branch.firstElementChild.title,
    )
  }
}
function remember() {
  updateButtons()
  if (by('filter').value) return
  const visible = new Set(
    [...main.querySelectorAll('details[open]')].map((e) => e.dataset.key),
  )
  if (flat) {
    listExpanded = visible
    return
  }
  expanded = visible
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
  const scope = JSON.stringify([files[0].repo, prefix])
  for (const [dir, rows] of sorted(scope, dirs, (entry) => entry[0])) {
    const path = prefix + dir + '/'
    const sub = branch(
      parent,
      '📁 ' + dir,
      rows.length,
      key + path,
      'folder',
      rows.length < 50,
    )
    sortable(sub.previousElementSibling, scope, dir)
    copyButton(sub.previousElementSibling, rows[0].repo, path.slice(0, -1))
    tree(sub, rows, path, key)
  }
  renderFiles(parent, leaves, prefix)
}
function renderFiles(parent, leaves, prefix) {
  for (const f of leaves) {
    const host = el(parent, 'div', '', 'fileRow'),
      b = el(host, 'button', '', 'file'),
      id = JSON.stringify([f.repo, f.path])
    if (f.review) {
      const done = f.review === 'reviewed'
      const indicator = el(
        host,
        'span',
        done ? '✓' : '↻',
        'reviewState ' + f.review,
      )
      indicator.title = done ? tr('Reviewed') : tr('Changed since review')
      indicator.setAttribute('aria-label', indicator.title)
    }
    badge(
      host,
      id,
      notes.filter((n) => n.id === id),
    )
    copyButton(host, f.repo, f.path)
    b.title = f.repo + '/' + f.path
    if (id === selected) b.classList.add('active')
    const split = flat ? f.path.lastIndexOf('/') + 1 : prefix.length
    const name = el(b, 'span', f.path.slice(split))
    if (flat && split) el(name, 'small', f.path.slice(0, split - 1), 'location')
    const status = el(host, 'b', f.status)
    host.dataset.status = f.status
    status.dataset.s = f.status
    status.onclick = () => b.click()
    b.setAttribute('aria-label', b.title + ' · ' + f.status)
    b.onclick = async () => {
      by('msg').textContent = ''
      try {
        await request('open', {
          ...f,
          keys: expanded ? [...expanded] : null,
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
  btn.title = tr('Notes · ') + items.length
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
  close.title = tr('Close')
  close.onclick = () => {
    opened = ''
    showList()
  }
  el(box, 'strong', tr('Notes · ') + rows.length)
  if (!box.open) box.showModal()
  for (const n of rows) {
    const [repo, path] = JSON.parse(n.id)
    const item = el(box, 'button', '', 'entry')
    el(
      item,
      'small',
      repo +
        '/' +
        path +
        ':' +
        n.line +
        (n.endLine > n.line ? '–' + n.endLine : '') +
        ' · ' +
        (n.base || tr('All Changes')) +
        ' · ' +
        (n.side === 'old' ? tr('Before') : tr('After')),
    )
    el(item, 'code', n.code.slice(0, 200))
    el(item, 'p', n.text)
    item.onclick = async () => {
      try {
        await request('open', {
          repo,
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
orca.plugin.on('reviewChanged', (event) => {
  if (event.workspaceId !== workspaceId) return
  const [repo, path] = JSON.parse(event.id)
  const file = groups
    .find((g) => g.repo === repo)
    ?.files.find((f) => f.path === path)
  if (file) {
    file.review = event.review
    draw()
  }
})
orca.plugin.on('notesChanged', () => refreshNotes().catch(fail))

let hiddenRepos = new Set()
let visibilityRevision = 0
async function setRepoHidden(repo, hidden) {
  if (saving) return
  const id = workspaceId
  saving = true
  try {
    const next = await request('setRepoHidden', {
      workspaceId: id,
      repo,
      hidden,
    })
    if (id !== workspaceId) return
    visibilityRevision++
    hiddenRepos = new Set(next)
    draw()
  } catch (error) {
    fail(error)
  } finally {
    saving = false
  }
}
function hideButton(summary, repo) {
  const button = el(summary, 'button', '', 'hideRepo')
  button.title =
    tr('Hide repository') + ' · ' + (repo === '.' ? rootName : repo)
  button.setAttribute('aria-label', button.title)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute(
    'd',
    'M3 3L21 21M9 5Q17 3 22 12Q21 14 19 16M5 7Q3 9 2 12Q7 21 16 18M10 10A3 3 0 0 0 14 14',
  )
  svg.append(path)
  button.append(svg)
  button.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setRepoHidden(repo, true)
  }
}
function drawHidden(repos) {
  const section = by('hiddenRepos')
  const wasOpen = section.firstElementChild?.open
  section.replaceChildren()
  if (!repos.length) return
  const details = el(section, 'details')
  details.open = !!wasOpen
  const summary = el(details, 'summary')
  el(summary, 'span', tr('Hidden repositories'))
  el(summary, 'small', String(repos.length))
  for (const { repo } of repos) {
    const row = el(details, 'div')
    const label = repo === '.' ? rootName : repo
    el(row, 'span', label).title = label
    const button = el(row, 'button', tr('Show'), 'restoreRepo')
    button.setAttribute('aria-label', tr('Show') + ' · ' + label)
    button.onclick = () => setRepoHidden(repo, false)
  }
}

function draw() {
  clearDrag()
  main.replaceChildren()
  const q = by('filter').value.toLowerCase()
  const ordered = sorted('repos', groups, (g) => g.repo)
  drawHidden(ordered.filter((g) => hiddenRepos.has(g.repo)))
  for (const g of ordered) {
    if (hiddenRepos.has(g.repo)) continue
    const files = g.files.filter((f) =>
      (f.repo + '/' + f.path).toLowerCase().includes(q),
    )
    if (q && !files.length) continue
    const p = branch(
      main,
      g.repo === '.' ? rootName : g.repo,
      g.error ? tr('error') : new Set(files.map((f) => f.path)).size,
      g.repo,
      'repo',
      files.length > 0,
    )
    if (comparison === 'master' && g.base && g.base !== 'master') {
      const label = p.previousElementSibling.querySelector('span')
      label.textContent += ' · ' + g.base
      label.title = tr('No local master') + ' · ' + g.base
    }
    sortable(p.previousElementSibling, 'repos', g.repo)
    hideButton(p.previousElementSibling, g.repo)
    copyButton(p.previousElementSibling, g.repo)
    badge(
      p.parentElement.firstElementChild,
      g.repo,
      notes.filter((n) => JSON.parse(n.id)[0] === g.repo),
    )
    if (!files.length) continue
    if (flat) renderFiles(p, files, '')
    // Keep the existing folder keys so expansion survives the layout change.
    else tree(p, files, '', g.repo + '/false/')
  }
  updateButtons()
  showList()
}
function fail(e) {
  by('msg').textContent = String(e)
}
let workspaceId = '',
  rootName = ''
let comparison = 'HEAD'
let pendingBase
function switchBase(base) {
  pendingBase = base
  scan().catch(fail)
}
by('headBase').onclick = () => switchBase('HEAD')
by('masterBase').onclick = () => switchBase('master')
let scanning = false
async function scan(background = false) {
  if (scanning || saving || dragging) return
  scanning = true
  try {
    const revision = visibilityRevision
    const requested = pendingBase
    pendingBase = undefined
    const input = { background }
    if (requested) input.comparison = requested
    const data = await request('scan', input)
    comparison = data.comparison || 'HEAD'
    by('headBase').setAttribute('aria-pressed', String(comparison === 'HEAD'))
    by('masterBase').setAttribute(
      'aria-pressed',
      String(comparison === 'master'),
    )
    if (revision !== visibilityRevision) return
    if (saving || dragging) return
    if (data.workspaceId !== workspaceId) {
      workspaceId = data.workspaceId
      rootName = data.rootName
      rootPath = data.rootPath
      by('filter').value = ''
      opened = ''
      notes = []
      groups = []
      selected = ''
      draw()
      background = false
    }
    if (
      background &&
      JSON.stringify(data.hiddenRepos || []) ===
        JSON.stringify([...hiddenRepos]) &&
      JSON.stringify(data.orders || []) === JSON.stringify([...orders]) &&
      data.selected === selected &&
      JSON.stringify(data.groups) === JSON.stringify(groups)
    )
      return
    by('msg').textContent = ''
    if (!background) notes = await request('notes', {})
    if (revision !== visibilityRevision) return
    hiddenRepos = new Set(data.hiddenRepos || [])
    orders = new Map(data.orders || [])
    groups = data.groups
    selected = data.selected
    if (!background)
      expanded = data.expanded === null ? null : new Set(data.expanded)
    draw()
  } finally {
    scanning = false
    if (pendingBase) scan().catch(fail)
  }
}
function refreshVisible() {
  if (!document.hidden) scan(true).catch(fail)
}
setInterval(refreshVisible, 4000)
document.addEventListener('visibilitychange', refreshVisible)
window.addEventListener('focus', refreshVisible)
function setView(list) {
  flat = list
  by('treeView').setAttribute('aria-pressed', String(!list))
  by('listView').setAttribute('aria-pressed', String(list))
  draw()
}
by('treeView').onclick = () => setView(false)
by('listView').onclick = () => setView(true)
by('refresh').onclick = () => scan().catch(fail)
by('filter').oninput = draw
function setAll(open) {
  main.querySelectorAll('details').forEach((d) => (d.open = open))
  remember()
}
by('expand').onclick = () => setAll(true)
by('fold').onclick = () => setAll(false)
scan().catch(fail)

orca.plugin.on('workspaceChanged', () => {
  visibilityRevision++
  hiddenRepos.clear()
  groups = []
  notes = []
  opened = ''
  selected = ''
  workspaceId = ''
  draw()
  scan().catch(fail)
})
