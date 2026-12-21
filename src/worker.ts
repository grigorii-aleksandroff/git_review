import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  rmSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { join, basename } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { homedir, tmpdir } from 'node:os'
import { randomUUID, createHash } from 'node:crypto'

// The Git comparison includes full context. Recover exactly the right side shown.
function rightSide(patch) {
  const lines = []
  let started = false,
    finalNewline = true,
    previous = ''
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@ ')) {
      started = true
      continue
    }
    if (!started) continue
    if (line.startsWith('+') || line.startsWith(' ')) lines.push(line.slice(1))
    if (line.startsWith('\\') && previous !== '-') finalNewline = false
    previous = line[0]
  }
  return lines.join('\n') + (lines.length && finalNewline ? '\n' : '')
}
function compareReview(snapshot, patch) {
  const before = gunzipSync(Buffer.from(snapshot, 'base64'), {
    maxOutputLength: 4000000,
  }).toString()
  const after = rightSide(patch)
  if (before === after) return ''
  const dir = mkdtempSync(join(tmpdir(), 'orca-review-'))
  try {
    writeFileSync(join(dir, 'before'), before, { mode: 0o600 })
    writeFileSync(join(dir, 'after'), after, { mode: 0o600 })
    try {
      return execFileSync(
        'git',
        [
          'diff',
          '--no-index',
          '--no-ext-diff',
          '--no-textconv',
          '--no-color',
          '-U4000000',
          '--',
          'before',
          'after',
        ],
        { cwd: dir, encoding: 'utf8', timeout: 5000, maxBuffer: 8000000 },
      )
    } catch (error) {
      if (error.status === 1 && error.stdout) return error.stdout
      throw error
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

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

async function session(orca, workspaceInfo) {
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
  let comparison = 'HEAD'
  function resolveBase(repo) {
    if (realpathSync(join(root, repo)) !== join(root, repo))
      throw Error('Repository path changed')
    const candidates =
      comparison === 'master'
        ? [
            ['master', 'refs/heads/master'],
            ['origin/master', 'refs/remotes/origin/master'],
            ['HEAD', 'HEAD'],
          ]
        : [['HEAD', 'HEAD']]
    for (const [base, ref] of candidates) {
      try {
        const commit = git(
          repo,
          'rev-parse',
          '--verify',
          '--quiet',
          ref + '^{commit}',
        ).trim()
        return { base, commit }
      } catch (error) {
        if (error.status !== 1) throw error
      }
    }
    return { base: 'HEAD', commit: '' }
  }
  function files(repo, { base, commit } = resolveBase(repo)) {
    const paths = new Map()
    if (commit) {
      const pairs = git(
        repo,
        'diff',
        '--name-status',
        '-z',
        '--no-renames',
        '--no-ext-diff',
        '--no-textconv',
        commit,
        '--',
      ).split('\0')
      for (let i = 0; i + 1 < pairs.length; i += 2)
        paths.set(pairs[i + 1], pairs[i])
    } else {
      // Before the first commit every existing tracked file is new.
      for (const path of git(repo, 'ls-files', '-z', '--cached').split('\0'))
        if (path && existsSync(join(root, repo, path))) paths.set(path, 'A')
    }
    const others = git(repo, 'ls-files', '-z', '--others', '--exclude-standard')
    for (const path of others.split('\0')) {
      if (!path || path.endsWith('/')) continue
      if (repo === '.' && [marker, 'git_review.orcareview'].includes(path)) {
        const candidate = join(root, path)
        const stat = lstatSync(candidate)
        if (
          stat.isFile() &&
          stat.size === 11 &&
          ['Git Review\n', 'git_review\n'].includes(
            readFileSync(candidate, 'utf8'),
          )
        )
          continue
      }
      if (!paths.has(path)) paths.set(path, '?')
    }
    return [...paths].map(([path, status]) => ({
      repo,
      path,
      status,
      base,
      commit,
    }))
  }
  const register = (method, fn) => {
    handlers[method] = fn
  }
  register('chats', async () => chats())
  let preview = { id: '', patch: '' }
  register('preview', async ({ since = false } = {}) => {
    const snapshot = reviewed.get(preview.id)?.snapshot
    const available = !!snapshot && /^@@ -/m.test(preview.patch)
    return {
      ...preview,
      available,
      patch:
        since && available
          ? compareReview(snapshot, preview.patch)
          : preview.patch,
      hash: digest(preview.patch),
      review: state(preview.id, digest(preview.patch)),
      workspaceId: workspaceInfo.id,
    }
  })

  const suffix = createHash('sha256').update(root).digest('hex').slice(0, 32)
  const notesKey = 'notes-' + suffix
  const reviewKey = 'reviewed-' + suffix
  // 0.9 stored separate [repo, staged, path] identifiers.
  function fileId(id) {
    const parts = JSON.parse(id)
    return JSON.stringify([parts[0], parts.at(-1)])
  }
  let notes = new Map(
    ((await orca.storage.get(notesKey)) || []).map((n) => [
      n.key,
      { ...n, id: fileId(n.id) },
    ]),
  )
  let reviewed = new Map(
    ((await orca.storage.get(reviewKey)) || []).map(([id, value]) => [
      fileId(id),
      value,
    ]),
  )
  const digest = (patch) => createHash('sha256').update(patch).digest('hex')
  function state(id, hash) {
    if (!reviewed.has(id)) return ''
    return (reviewed.get(id)?.hash ?? reviewed.get(id)) === hash
      ? 'reviewed'
      : 'changed'
  }
  async function saveNotes(next) {
    await orca.storage.set(notesKey, [...next.values()])
    notes = next
    notify()
  }
  register('markReviewed', async ({ id, hash, mark }) => {
    if (
      !id ||
      preview.id !== id ||
      !/^@@ -/m.test(preview.patch) ||
      typeof mark !== 'boolean' ||
      hash !== digest(preview.patch)
    )
      throw Error('Refresh the comparison first')
    const [repo, path] = JSON.parse(id)
    const file = files(repo).find((f) => f.path === path)
    if (!file || digest(readPatch(file)) !== hash)
      throw Error('File changed. Refresh the comparison first.')
    const next = new Map(reviewed)
    if (mark)
      next.set(id, {
        hash,
        snapshot: gzipSync(rightSide(preview.patch)).toString('base64'),
      })
    else next.delete(id)
    await orca.storage.set(reviewKey, [...next])
    reviewed = next
    const review = state(id, hash)
    orca.panels.post('reviewChanged', {
      workspaceId: workspaceInfo.id,
      id,
      review,
    })
    return review
  })

  const list = () => Array.from(notes.values())
  function notify() {
    orca.panels.post('notesChanged', {})
  }
  register('notes', async () => list())
  register(
    'annotate',
    async ({
      id,
      side,
      since = false,
      line,
      endLine = line,
      code,
      text,
      key,
    }) => {
      if (
        id !== preview.id ||
        !id ||
        !['old', 'new'].includes(side) ||
        !Number.isInteger(line) ||
        line < 1 ||
        !Number.isSafeInteger(endLine) ||
        endLine < line ||
        typeof code !== 'string' ||
        code.split('\n').length !== endLine - line + 1 ||
        !text.trim() ||
        text.length > 5000
      )
        throw Error('Check your note')
      if (key && !notes.has(key)) throw Error('Note no longer exists')
      const note = {
        id,
        side,
        line,
        endLine,
        base: preview.base,
        since: !!since,
        code,
        text: text.trim(),
        key: key || randomUUID(),
      }
      await saveNotes(new Map(notes).set(note.key, note))
      return note
    },
  )
  register('removeNote', async ({ key }) => {
    const next = new Map(notes)
    next.delete(key)
    await saveNotes(next)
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
          const [repo, path] = JSON.parse(n.id)
          return (
            repo +
            '/' +
            path +
            ':' +
            n.line +
            (n.endLine > n.line ? '-' + n.endLine : '') +
            ' (' +
            (n.base || 'All Changes') +
            ', ' +
            (n.side === 'old'
              ? n.since
                ? 'last review'
                : 'before'
              : 'after') +
            ')\n> ' +
            n.code
              .split('\n')
              .map((line) => line.slice(0, 400))
              .join('\n> ') +
            '\n' +
            n.text
          )
        })
        .join('\n\n')
    if (message.length > 25000) throw Error('Too many notes')
    const receipt = run(['agent', 'send', chat, message])
    if (!receipt) throw Error('No delivery confirmation')
    const next = new Map(notes)
    keys.forEach((k) => next.delete(k))
    await saveNotes(next)
    return true
  })
  const sortKey = 'order-' + suffix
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
  register('scan', async ({ background, comparison: requested } = {}) => {
    if (requested === 'HEAD' || requested === 'master') comparison = requested
    if (!background || Date.now() - scannedAt > 60000) {
      repos = discover(root)
      scannedAt = Date.now()
    }
    const groups = repos.map((repo) => {
      try {
        const ref = resolveBase(repo)
        return { repo, base: ref.base, files: files(repo, ref) }
      } catch {
        return { repo, error: true, files: [] }
      }
    })
    refreshPreview(groups)
    for (const group of groups)
      for (const row of group.files) {
        const id = JSON.stringify([row.repo, row.path])
        if (!reviewed.has(id)) continue
        try {
          row.review = state(
            id,
            digest(id === preview.id ? preview.patch : readPatch(row)),
          )
        } catch {
          row.review = 'changed'
        }
      }
    return {
      comparison,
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
    const { repo, path } = row
    let patch = ''
    if (row.status === '?' || !row.commit) {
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
            .join('\n') +
          (text.endsWith('\n') ? '\n' : '\n\\ No newline at end of file\n')
    } else {
      patch = git(
        repo,
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--no-color',
        '--no-renames',
        '-U4000000',
        row.commit,
        '--',
        path,
      )
    }
    return patch
  }
  function refreshPreview(groups) {
    if (!selected) return
    const [repo, path] = JSON.parse(selected)
    const group = groups.find((g) => g.repo === repo)
    if (group?.error) return
    const row = group?.files.find((f) => f.path === path)
    const patch = row ? readPatch(row) : ''
    if (row && row.base === preview.base && patch === preview.patch) return
    if (!row) selected = ''
    preview = { id: selected, base: row?.base ?? 'HEAD', patch, focus: '' }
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
  register('open', async ({ repo, path, keys, focus = '' }) => {
    if (!repos.includes(repo)) throw Error('Refresh files')
    const row = files(repo).find((f) => f.path === path)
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
    selected = JSON.stringify([repo, path])
    preview = { id: selected, base: row.base, patch, focus }
    if (await updateReview()) return true
    const active = await orca.host.call('workspace.readContext', {})
    if (active?.workspaceId !== workspaceInfo.id) return false
    await orca.host.call('editor.open', {
      workspaceId: workspaceInfo.id,
      path: marker,
    })
    return true
  })
  // Serialize mutations so overlapping saves cannot overwrite each other.
  let pending = Promise.resolve()
  for (const name of [
    'annotate',
    'removeNote',
    'submitNotes',
    'markReviewed',
  ]) {
    const fn = handlers[name]
    handlers[name] = (input) => {
      const result = pending.then(() => fn(input))
      pending = result.catch(() => {})
      return result
    }
  }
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
    'markReviewed',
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
      return (await sessions.get(id))[method](input)
    })
}
