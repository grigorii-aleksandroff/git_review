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
  writeFileSync(join(repo, 'sample file'), 'after\n')
  writeFileSync(join(repo, 'new'), 'new\n')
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
  const files = (await api.scan()).groups[0].files
  assert.equal(files.length, 3)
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
    assert.match(
      patch,
      f.status === '?' ? /\+new/ : f.staged ? /\+before/ : /\+after/,
    )
    await api.annotate({
      id,
      side: 'new',
      line: 1,
      code: 'example',
      text: 'review',
    })
  }
  assert.equal((await api.notes()).length, 3)
  const changed = files.find((f) => f.status === 'M' && !f.staged)
  editorVisible = false
  await api.open(changed)
  assert.equal(opens, 2, 'A closed review must reopen')
  editorVisible = true
  writeFileSync(join(repo, changed.path), 'changed again\n')
  await api.scan()
  assert.match((await api.preview()).patch, /changed again/)
  git('restore', '--worktree', '--', changed.path)
  assert.equal((await api.scan()).selected, '')
  assert.equal((await api.preview()).patch, '')
  assert.equal((await api.notes()).length, 3)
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
  assert.equal((await api.notes()).length, 3)
})
