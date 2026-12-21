import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const source = readFileSync(
  new URL('../src/worker.ts', import.meta.url),
  'utf8',
)
const { default: activate } = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
)
test('workspace isolation, stages, preview and line notes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'git-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const repo = join(root, 'app')
  mkdirSync(repo)
  const git = (...args) => execFileSync('git', args, { cwd: repo })
  git('init', '-q')
  writeFileSync(join(repo, 'sample file'), 'before\n')
  git('add', 'sample file')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    'commit',
    '-qm',
    'base',
  )
  writeFileSync(join(repo, 'sample file'), 'intermediate\n')
  git('add', 'sample file')
  writeFileSync(join(repo, 'sample file'), 'after\n')
  writeFileSync(join(repo, 'new'), 'new\n  next\nlast\n')
  const other = mkdtempSync(join(tmpdir(), 'git-review-other-'))
  t.after(() => rmSync(other, { recursive: true, force: true }))
  const nested = join(other, 'services', 'web')
  mkdirSync(nested, { recursive: true })
  for (const cwd of [other, nested])
    execFileSync('git', ['init', '-q'], { cwd })
  writeFileSync(join(nested, 'only-here'), 'test')
  mkdirSync(join(repo, 'src'))
  const api = {},
    panel = { id: 'a' }
  let editorVisible = false,
    opens = 0
  let active = 'one',
    opened
  const storage = new Map()
  const restart = () =>
    activate({
      storage,
      events: { on() {} },
      panels: {
        handle: (k, h) => (api[k] = (data = {}) => h(data, { panel })),
        post(event, payload) {
          if (event === 'changed' && payload.token) {
            assert.equal(payload.workspaceId, active)
            void api.reviewVisible({
              token: editorVisible ? payload.token : 'stale',
            })
          }
        },
      },
      host: {
        call: async (method, p) => {
          if (method === 'workspace.readContext') return { workspaceId: active }
          if (method === 'workspace.list')
            return {
              workspaces: [
                {
                  id: active,
                  path: active === 'one' ? root : other,
                  hostId: 'local',
                },
              ],
            }
          if (method === 'editor.open') {
            opened = p
            opens++
          }
        },
      },
    })
  restart()
  const files = (await api.scan()).groups[0].files
  assert.equal(files.length, 2)
  const sort = { workspaceId: 'one', scope: 'repos', order: ['app', 'tools'] }
  await api.sortFolders(sort)
  assert.deepEqual((await api.scan()).orders, [['repos', sort.order]])
  await assert.rejects(api.sortFolders({ ...sort, workspaceId: 'two' }))
  for (const f of files) {
    await api.open(f)
    const { id, patch } = await api.preview()
    assert.equal(opened.workspaceId, 'one')
    assert.equal(opened.path, 'review_page')
    assert.equal(
      opens,
      1,
      'A visible review must not replace the chat in the focused split',
    )
    editorVisible = true
    assert.match(patch, f.status === '?' ? /\+new/ : /\+after/)
    await api.annotate({
      id,
      side: 'new',
      line: 1,
      code: 'example',
      text: 'review',
    })
  }
  assert.equal((await api.notes()).length, 2)
  const fakeCli = join(root, 'fake-cli')
  const delivery = join(root, 'delivery')
  writeFileSync(
    fakeCli,
    `#!/usr/bin/env node
const agents=[{kind:'chat',orcaSessionId:'test',hostId:'local',worktreeId:'one'}]
if(process.argv[3]==='send')require('node:fs').writeFileSync(${JSON.stringify(delivery)},process.argv[5])
console.log(JSON.stringify({ok:true,result:{agents}}))
`,
    { mode: 0o700 },
  )
  const original = process.env.ORCA_CLI_COMMAND
  process.env.ORCA_CLI_COMMAND = fakeCli
  try {
    await api.open(files.find((f) => f.status === '?'))
    const range = {
      id: (await api.preview()).id,
      side: 'new',
      line: 1,
      endLine: 3,
      code: 'new\n  next\nlast',
      text: 'Check this block',
    }
    await assert.rejects(api.annotate({ ...range, endLine: 2 }))
    const note = await api.annotate(range)
    restart()
    await api.scan()
    assert.deepEqual(
      (await api.notes()).find((n) => n.key === note.key),
      note,
    )
    await api.submitNotes({ chat: 'test', keys: [note.key] })
    assert.equal(
      readFileSync(delivery, 'utf8'),
      'Git review\n\napp/new:1-3 (HEAD, after)\n> new\n>   next\n> last\nCheck this block',
    )
    restart()
    await api.scan()
    assert.equal((await api.notes()).length, 2)
  } finally {
    if (original === undefined) delete process.env.ORCA_CLI_COMMAND
    else process.env.ORCA_CLI_COMMAND = original
  }
  const changed = files.find((f) => f.status === 'M')
  editorVisible = false
  await api.open(changed)
  assert.equal(opens, 2, 'A closed review must reopen')
  editorVisible = true
  const status = async () =>
    (await api.scan()).groups[0].files.find((f) => f.path === changed.path)
      ?.review
  const mark = async (mark = true) =>
    api.markReviewed({ ...(await api.preview()), mark })
  assert.equal(await mark(), 'reviewed')
  assert.equal(await status(), 'reviewed')
  git('add', changed.path)
  assert.equal(await status(), 'reviewed')
  assert.match((await api.preview()).patch, /-before\n\+after/)
  const before = await api.notes()
  const notesKey = [...storage.keys()].find((key) => key.startsWith('notes-'))
  storage.set(
    notesKey,
    before.map((note, i) => {
      const [repo, path] = JSON.parse(note.id)
      return { ...note, id: JSON.stringify([repo, i === 0, path]) }
    }),
  )
  restart()
  assert.equal(await status(), 'reviewed')
  assert.deepEqual(await api.notes(), before)
  await api.open(changed)
  const saved = await api.preview()
  assert.equal(saved.available, true)
  assert.equal((await api.preview({ since: true })).patch, '')
  writeFileSync(join(repo, changed.path), 'changed again\n')
  await assert.rejects(mark(), /File changed/)
  assert.equal(await status(), 'changed')
  await assert.rejects(api.markReviewed({ ...saved, mark: true }), /Refresh/)
  assert.equal((await api.preview()).review, 'changed')
  assert.match((await api.preview()).patch, /-before\n\+changed again/)
  assert.match(
    (await api.preview({ since: true })).patch,
    /-after\n\+changed again/,
  )
  assert.match((await api.preview()).patch, /-before\n/)
  assert.equal(await mark(), 'reviewed')
  assert.equal((await api.preview({ since: true })).patch, '')
  assert.equal(await mark(false), '')
  assert.equal((await api.preview()).available, false)
  assert.equal(await status(), undefined)
  git('restore', '--source=HEAD', '--worktree', '--', changed.path)
  assert.equal((await api.scan()).selected, '')
  assert.equal((await api.preview()).patch, '')
  assert.equal((await api.notes()).length, 2)
  await assert.rejects(api.open({ repo: '..', path: 'x' }))
  const hide = { workspaceId: 'one', repo: 'app', hidden: true }
  await assert.rejects(api.setRepoHidden({ ...hide, repo: join('app', 'src') }))
  await assert.rejects(api.setRepoHidden({ ...hide, workspaceId: 'two' }))
  assert.deepEqual(await api.setRepoHidden(hide), ['app'])
  assert.deepEqual((await api.scan()).hiddenRepos, ['app'])
  active = 'two'
  await assert.rejects(api.notes())
  const second = await api.scan()
  assert.deepEqual(
    second.groups.map((g) => g.repo),
    ['.', join('services', 'web')],
  )
  assert.deepEqual(second.orders, [])
  assert.deepEqual(second.hiddenRepos, [])
  await assert.rejects(
    api.setRepoHidden({ workspaceId: 'two', repo: 'services', hidden: true }),
  )
  assert.deepEqual(
    await api.setRepoHidden({ workspaceId: 'two', repo: '.', hidden: true }),
    ['.'],
  )
  assert.deepEqual(second.groups[0].files, [])
  execFileSync('git', ['add', 'only-here'], { cwd: nested })
  writeFileSync(join(nested, 'only-here'), 'edited before first commit')
  const initial = (await api.scan()).groups[1].files
  assert.equal(initial.length, 1)
  await api.open(initial[0])
  assert.match((await api.preview()).patch, /\+edited before first commit/)
  rmSync(join(nested, 'only-here'))
  assert.equal((await api.scan()).selected, '')
  writeFileSync(join(nested, 'only-here'), 'test')
  const marker = join(other, 'review_page')
  writeFileSync(marker, 'existing file')
  await assert.rejects(api.open(second.groups[1].files[0]), /already in use/)
  assert.equal(readFileSync(marker, 'utf8'), 'existing file')
  assert.equal((await api.scan()).selected, '')
  assert.equal(second.groups[1].files[0].path, 'only-here')
  assert.deepEqual(await api.notes(), [])
  active = 'one'
  assert.deepEqual((await api.scan()).hiddenRepos, ['app'])
  assert.deepEqual(await api.setRepoHidden({ ...hide, hidden: false }), [])
  assert.deepEqual((await api.scan()).hiddenRepos, [])
  assert.deepEqual((await api.scan()).orders, [['repos', sort.order]])
  assert.equal((await api.notes()).length, 2)
  const [first, secondNote] = await api.notes()
  await Promise.all([api.removeNote(first), api.removeNote(secondNote)])
  restart()
  await api.scan()
  assert.equal((await api.notes()).length, 0)

  git('checkout', '-qb', 'review-test')
  git('branch', '-f', 'master', 'HEAD')
  writeFileSync(join(repo, 'committed'), 'feature\n')
  git('add', 'committed')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    'commit',
    '-qm',
    'feature',
  )
  writeFileSync(join(repo, 'committed'), 'latest\n')
  const rows = async (comparison) =>
    (await api.scan({ comparison })).groups[0].files
  const head = await rows('HEAD')
  await api.open(head.find((f) => f.path === 'committed'))
  assert.match((await api.preview()).patch, /-feature\n\+latest/)
  const master = await rows('master')
  assert.equal(master.find((f) => f.path === 'committed').status, 'A')
  assert.equal(master.find((f) => f.path === 'new').status, '?')
  assert.equal((await api.preview()).base, 'master')
  assert.match((await api.preview()).patch, /\+latest/)
  assert.doesNotMatch((await api.preview()).patch, /-feature/)
  git('restore', 'committed')
  assert.ok((await rows('master')).some((f) => f.path === 'committed'))
  assert.ok(!(await rows('HEAD')).some((f) => f.path === 'committed'))
  assert.equal((await api.preview()).id, '')
  git('add', 'new')
  for (const mode of ['HEAD', 'master'])
    assert.equal((await rows(mode)).find((f) => f.path === 'new').status, 'A')
  git('branch', '-D', 'master')
  assert.equal((await rows('master'))[0].base, 'HEAD')
  git('update-ref', 'refs/remotes/origin/master', 'HEAD~1')
  assert.equal((await rows('master'))[0].base, 'origin/master')
})
