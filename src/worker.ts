import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { join, basename } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID, createHash } from 'node:crypto'

function run(args) {
  const shim = join(homedir(), '.config', 'orca', 'linux-orca-cli-shim', 'orca')
  const cli =
    process.env.ORCA_CLI_COMMAND ||
    (process.platform === 'linux'
      ? existsSync(shim)
        ? shim
        : 'orca-ide'
      : 'orca')
  const reply = JSON.parse(
    execFileSync(cli, [...args, '--json'], {
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 8000000,
    }),
  )
  if (!reply.ok) throw Error('Orca CLI failed')
  return reply.result
}

function discover(root) {
  const repos = []
  const skip = new Set([
    '.git',
    'node_modules',
    'vendor',
    '.cache',
    '.idea',
    '__pycache__',
    '.venv',
    'dist',
    'target',
    '.next',
    '.nuxt',
  ])
  const queue = ['.']
  for (let i = 0; i < queue.length; i++) {
    const relative = queue[i]
    const dir = join(root, relative)
    if (existsSync(join(dir, '.git'))) repos.push(relative)
    let children
    try {
      children = readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      if (!i) throw error
      continue
    }
    for (const entry of children) {
      if (entry.isDirectory() && !skip.has(entry.name))
        queue.push(join(relative, entry.name))
    }
  }
  return repos
}

function session(orca, workspaceInfo) {
  const root = realpathSync(workspaceInfo.path)
  const marker = 'review_page'
  const workspace = 'path:' + root
  const handlers = {}
  let repos = [],
    expanded = null,
    selected = ''
  function chats() {
    return run(['agent', 'list', '--worktree', workspace])
      .agents.filter(
        (a) =>
          a.kind === 'chat' &&
          a.orcaSessionId &&
          a.hostId === 'local' &&
          a.worktreeId === workspaceInfo.id,
      )
      .map((a) => ({ id: a.orcaSessionId, title: a.title || a.agent }))
  }
  function git(repo, ...args) {
    return execFileSync(
      'git',
      ['--no-optional-locks', '--literal-pathspecs', ...args],
      {
        cwd: join(root, repo),
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 4000000,
      },
    )
  }
  function files(repo) {
    if (realpathSync(join(root, repo)) !== join(root, repo))
      throw Error('Repository path changed')
    const rows = git(
      repo,
      'status',
      '--porcelain=v1',
      '--no-renames',
      '-z',
      '-uall',
    )
      .split('\0')
      .filter(Boolean)
    return rows.flatMap((row) => {
      if (row.endsWith('/')) return []
      if (
        repo === '.' &&
        row.startsWith('?? ') &&
        [marker, 'git_review.orcareview'].includes(row.slice(3))
      ) {
        const candidate = join(root, row.slice(3))
        const stat = lstatSync(candidate)
        if (
          stat.isFile() &&
          stat.size === 11 &&
          ['Git Review\n', 'git_review\n'].includes(
            readFileSync(candidate, 'utf8'),
          )
        )
          return []
      }
      const path = row.slice(3),
        x = row[0],
        y = row[1],
        out = []
      if (y !== ' ') out.push({ repo, path, staged: false, status: y })
      if (x !== ' ' && x !== '?')
        out.push({ repo, path, staged: true, status: x })
      return out
    })
  }
  const register = (method, fn) => {
    handlers[method] = fn
  }
  register('chats', async () => chats())
  let preview = { id: '', patch: '' }
  register('preview', async () => ({
    ...preview,
    workspaceId: workspaceInfo.id,
  }))

  const notes = new Map()

  const list = () => Array.from(notes.values())
  function notify() {
    orca.panels.post('notesChanged', {})
  }
  register('notes', async () => list())
  register('annotate', async ({ id, side, line, code, text, key }) => {
    if (
      id !== preview.id ||
      !id ||
      !['old', 'new'].includes(side) ||
      !Number.isInteger(line) ||
      line < 1 ||
      typeof code !== 'string' ||
      !text.trim() ||
      text.length > 5000
    )
      throw Error('Check your note')
    if (key && !notes.has(key)) throw Error('Note no longer exists')
    const note = {
      id,
      side,
      line,
      code,
      text: text.trim(),
      key: key || randomUUID(),
    }
    notes.set(note.key, note)
    notify()
    return note
  })
  register('removeNote', async ({ key }) => {
    notes.delete(key)
    notify()
    return true
  })
  register('submitNotes', async ({ chat, keys }) => {
    const batch = keys.map((k) => notes.get(k))
    if (
      !batch.length ||
      batch.some((n) => !n) ||
      !chats().some((a) => a.id === chat)
    )
      throw Error('Refresh chats and notes')
    const message =
      'Git review\n\n' +
      batch
        .map((n) => {
          const [repo, staged, path] = JSON.parse(n.id)
          return (
            repo +
            '/' +
            path +
            ':' +
            n.line +
            ' (' +
            (staged ? 'Staged' : 'Changes') +
            ', ' +
            (n.side === 'old' ? 'before' : 'after') +
            ')\n> ' +
            n.code.slice(0, 400) +
            '\n' +
            n.text
          )
        })
        .join('\n\n')
    if (message.length > 25000) throw Error('Too many notes')
    const receipt = run(['agent', 'send', chat, message])
    if (!receipt) throw Error('No delivery confirmation')
    keys.forEach((k) => notes.delete(k))
    notify()
    return true
  })
  const sortKey =
    'order-' + createHash('sha256').update(root).digest('hex').slice(0, 32)
  register('sortFolders', async ({ workspaceId, scope, order }) => {
    if (
      workspaceId !== workspaceInfo.id ||
      typeof scope !== 'string' ||
      !Array.isArray(order) ||
      !order.every((item) => typeof item === 'string') ||
      new Set(order).size !== order.length
    )
      throw Error('Invalid folder order')
    const orders = new Map((await orca.storage.get(sortKey)) || [])
    orders.set(scope, order)
    await orca.storage.set(sortKey, [...orders])
    return true
  })
  const hiddenKey = sortKey.replace('order-', 'hidden-')
  register('setRepoHidden', async ({ workspaceId, repo, hidden }) => {
    if (
      workspaceId !== workspaceInfo.id ||
      typeof hidden !== 'boolean' ||
      !repos.includes(repo)
    )
      throw Error('Select a repository in the current workspace')
    const names = new Set((await orca.storage.get(hiddenKey)) || [])
    if (hidden) names.add(repo)
    else names.delete(repo)
    await orca.storage.set(hiddenKey, [...names])
    return [...names]
  })
  let scannedAt = 0
  register('scan', async ({ background } = {}) => {
    if (!background || Date.now() - scannedAt > 60000) {
      repos = discover(root)
      scannedAt = Date.now()
    }
    const groups = repos.map((repo) => {
      try {
        return { repo, files: files(repo) }
      } catch {
        return { repo, error: true, files: [] }
      }
    })
    refreshPreview(groups)
    return {
      expanded,
      selected,
      groups,
      workspaceId: workspaceInfo.id,
      rootName: basename(root),
      rootPath: root,
      hiddenRepos: (await orca.storage.get(hiddenKey)) || [],
      orders: (await orca.storage.get(sortKey)) || [],
    }
  })
  register('tree', async ({ keys }) => {
    expanded = keys
    return true
  })
  function readPatch(row) {
    const { repo, path, staged } = row
    let patch = ''
    if (row.status === '?') {
      const stat = lstatSync(join(root, repo, path))
      if (
        realpathSync(join(root, repo, path)) !== join(root, repo, path) ||
        !stat.isFile() ||
        stat.size > 750000
      )
        throw Error('File unavailable or too large')
      const text = readFileSync(join(root, repo, path), 'utf8')
      patch = text.includes('\0')
        ? 'Binary files differ'
        : '@@ -0,0 +1 @@\n' +
          text
            .replace(/\n$/, '')
            .split('\n')
            .map((l) => '+' + l)
            .join('\n')
    } else {
      patch = git(
        repo,
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--no-color',
        '--no-renames',
        '-U50000',
        ...(staged ? ['--cached'] : []),
        '--',
        path,
      )
    }
    return patch
  }
  function refreshPreview(groups) {
    if (!selected) return
    const [repo, staged, path] = JSON.parse(selected)
    const group = groups.find((g) => g.repo === repo)
    if (group?.error) return
    const row = group?.files.find((f) => f.path === path && f.staged === staged)
    const patch = row ? readPatch(row) : ''
    if (row && patch === preview.patch) return
    if (!row) selected = ''
    preview = { id: selected, patch, focus: '' }
    orca.panels.post('changed', { id: selected })
  }
  // The host opens files in the focused split. Reuse an existing visible
  // review frame before asking it to open the marker in that split.
  let pendingOpen
  register('reviewVisible', async ({ token }) => {
    if (pendingOpen?.token === token) pendingOpen?.finish(true)
    return true
  })
  function updateReview() {
    pendingOpen?.finish(true)
    const token = randomUUID()
    const received = new Promise((resolve) => {
      const finish = (visible) => {
        clearTimeout(timer)
        pendingOpen = undefined
        resolve(visible)
      }
      const timer = setTimeout(() => finish(false), 400)
      pendingOpen = { token, finish }
    })
    orca.panels.post('changed', {
      id: selected,
      token,
      workspaceId: workspaceInfo.id,
    })
    return received
  }
  register('open', async ({ repo, path, staged, keys, focus = '' }) => {
    if (!repos.includes(repo)) throw Error('Refresh files')
    const row = files(repo).find((f) => f.path === path && f.staged === staged)
    if (!row) throw Error('Refresh files')
    const patch = readPatch(row)
    const file = join(root, marker)
    if (!existsSync(file)) writeFileSync(file, 'Git Review\n', { flag: 'wx' })
    if (
      !lstatSync(file).isFile() ||
      lstatSync(file).size !== 11 ||
      readFileSync(file, 'utf8') !== 'Git Review\n'
    )
      throw Error('Review tab filename is already in use')
    expanded = keys
    selected = JSON.stringify([repo, staged, path])
    preview = { id: selected, patch, focus }
    if (await updateReview()) return true
    const active = await orca.host.call('workspace.readContext', {})
    if (active?.workspaceId !== workspaceInfo.id) return false
    await orca.host.call('editor.open', {
      workspaceId: workspaceInfo.id,
      path: marker,
    })
    return true
  })
  return handlers
}

export default function activate(orca) {
  const sessions = new Map()
  const bindings = new Map()
  const methods = [
    'scan',
    'open',
    'tree',
    'sortFolders',
    'setRepoHidden',
    'notes',
    'annotate',
    'removeNote',
    'submitNotes',
    'chats',
    'preview',
    'reviewVisible',
  ]
  orca.events.on('workspace.changed', () =>
    orca.panels.post('workspaceChanged', {}),
  )
  for (const method of methods)
    orca.panels.handle(method, async (input, { panel }) => {
      const active = await orca.host.call('workspace.readContext', {})
      const id = active?.workspaceId
      if (!id) throw Error('Select a local workspace')
      if (!sessions.has(id)) {
        const { workspaces } = await orca.host.call('workspace.list', {})
        const info = workspaces.find((w) => w.id === id)
        if (!info?.path || (info.hostId && info.hostId !== 'local'))
          throw Error('Local workspaces only')
        if (!sessions.has(id)) sessions.set(id, session(orca, info))
      }
      if (method === 'scan' || method === 'preview') bindings.set(panel.id, id)
      if (bindings.get(panel.id) !== id)
        throw Error('Refresh the active workspace')
      return sessions.get(id)[method](input)
    })
}
