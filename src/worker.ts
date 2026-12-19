import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'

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
  if (existsSync(join(root, '.git'))) repos.push('.')
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (
      entry.isDirectory() &&
      entry.name !== '.git' &&
      existsSync(join(root, entry.name, '.git'))
    )
      repos.push(entry.name)
  }
  return repos
}

function session(orca, workspaceInfo) {
  const root = realpathSync(workspaceInfo.path)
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
      if (repo === '.' && row.slice(3) === 'git_review.orcareview') return []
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
  register('preview', async () => preview)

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
      throw Error('Проверь комментарий')
    if (key && !notes.has(key)) throw Error('Заметка уже удалена')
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
      throw Error('Обнови список чатов и заметок')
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
    if (message.length > 25000) throw Error('Слишком много заметок')
    const receipt = run(['agent', 'send', chat, message])
    if (!receipt) throw Error('Нет подтверждения')
    keys.forEach((k) => notes.delete(k))
    notify()
    return true
  })
  register('scan', async () => ({
    expanded,
    selected,
    groups: (repos = discover(root)).map((repo) => {
      try {
        return { repo, files: files(repo) }
      } catch {
        return { repo, error: true, files: [] }
      }
    }),
  }))
  register('tree', async ({ keys }) => {
    expanded = keys
    return true
  })
  register('open', async ({ repo, path, staged, keys, focus = '' }) => {
    if (
      !repos.includes(repo) ||
      !files(repo).some((f) => f.path === path && f.staged === staged)
    )
      throw Error('Обнови список файлов')
    expanded = keys
    const row = files(repo).find((f) => f.path === path && f.staged === staged)
    let patch = ''
    if (row.status === '?') {
      const stat = lstatSync(join(root, repo, path))
      if (
        realpathSync(join(root, repo, path)) !== join(root, repo, path) ||
        !stat.isFile() ||
        stat.size > 750000
      )
        throw Error('Файл недоступен или слишком большой')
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
    selected = JSON.stringify([repo, staged, path])
    preview = { id: selected, patch, focus }
    orca.panels.post('changed', { id: selected })
    const marker = 'git_review.orcareview'
    const file = join(root, marker)
    if (!existsSync(file)) writeFileSync(file, 'Git Review\n', { flag: 'wx' })
    if (
      !lstatSync(file).isFile() ||
      lstatSync(file).size !== 11 ||
      readFileSync(file, 'utf8') !== 'Git Review\n'
    )
      throw Error('Review tab filename is already in use')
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
    'notes',
    'annotate',
    'removeNote',
    'submitNotes',
    'chats',
    'preview',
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
