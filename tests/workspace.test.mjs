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
  const api = {},
    panel = { id: 'a' }
  let active = 'one',
    opened
  activate({
    events: { on() {} },
    panels: {
      handle: (k, h) => (api[k] = (data = {}) => h(data, { panel })),
      post() {},
    },
    host: {
      call: async (method, p) => {
        if (method === 'workspace.readContext') return { workspaceId: active }
        if (method === 'workspace.list')
          return { workspaces: [{ id: active, path: root, hostId: 'local' }] }
        if (method === 'editor.open') opened = p
      },
    },
  })
  const files = (await api.scan()).groups[0].files
  assert.equal(files.length, 3)
  for (const f of files) {
    await api.open(f)
    const { id, patch } = await api.preview()
    assert.equal(opened.workspaceId, 'one')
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
  await assert.rejects(api.open({ repo: '..', path: 'x' }))
  active = 'two'
  await assert.rejects(api.notes())
  await api.scan()
  assert.deepEqual(await api.notes(), [])
  active = 'one'
  await api.scan()
  assert.equal((await api.notes()).length, 3)
})
