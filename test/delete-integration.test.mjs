import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, mkdir, writeFile, readdir, stat as statFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { apply } from '../index.js'
import { kitPaths } from '../src/host/paths.js'
import { writerHandlesFor } from '../src/host/session-fence.js'
import { createTrashManager } from '../src/host/trash.js'

class ScriptedAdapter extends LlmAdapter {
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async *stream() {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'answer' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** A small faithful Workspace entity/registry stand-in for the public registry surface Host uses. */
class FakeWorkspace {
  constructor(id, title, directory, ids) {
    this.id = id
    this.title = title
    this.defaultEnvironmentId = `env-${id}`
    this.directory = directory
    this._ids = [...ids]
  }
  get sessionIds() { return [...this._ids] }
  async detachSession(id) { this._ids = this._ids.filter((x) => x !== id) }
  async attachSession(id) { if (!this._ids.includes(id)) this._ids.unshift(id) }
  async insertSessionBefore(id, before) {
    const arr = this._ids.filter((x) => x !== id)
    let at = before === undefined ? arr.length : arr.indexOf(before)
    if (at < 0) at = arr.length
    arr.splice(at, 0, id)
    this._ids = arr
  }
}
class FakeRegistry {
  constructor(workspaces) {
    this.workspaces = workspaces
    this.archived = []
    this.pinned = []
    this.environments = {
      mainDirectory: (id) => {
        const workspace = this.workspaces.find((candidate) => candidate.defaultEnvironmentId === id)
        if (workspace === undefined) throw new Error('unknown environment')
        return workspace.directory
      },
    }
  }
  list() { return this.workspaces }
  get archivedSessionIds() { return [...this.archived] }
  get pinnedSessionIds() { return [...this.pinned] }
  async archiveSession(id) { if (!this.archived.includes(id)) this.archived.push(id); this.pinned = this.pinned.filter((x) => x !== id) }
  async unarchiveSession(id) { this.archived = this.archived.filter((x) => x !== id) }
  async pinSession(id) { if (!this.pinned.includes(id)) this.pinned = [id, ...this.pinned] }
  async unpinSession(id) { this.pinned = this.pinned.filter((x) => x !== id) }
}

async function makeFixture() {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-kit-delete-'))
  const home = join(temp, 'home')
  const paths = kitPaths(home)
  await mkdir(paths.trashRoot, { recursive: true })
  await mkdir(paths.projectionCacheDir, { recursive: true })
  process.env.DSH_HOME = home

  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  ctx.llm.registerAdapter(['mock'], new ScriptedAdapter())
  await ctx.plugin(JsonlPersistence, { root: paths.sessionsRoot, compression: 'none' })
  await mountAgentLoopTestHarness(ctx)

  const routes = new Map()
  ctx.provide('connection', { fetch: { register(route) { routes.set(route.path, route) } } })
  const ws = new FakeWorkspace('ws-1', 'Test project', temp, ['session-trash-a', 'session-trash-b'])
  const registry = new FakeRegistry([ws])
  ctx.provide('workspaceRegistry', registry)
  ctx.provide('sessionQuery', {
    async readTitleSnapshot(id) {
      if (id.endsWith('-a')) return { session: { id }, title: { title: 'Trip planning' } }
      if (id.endsWith('-b')) return { session: { id }, title: { title: 'Second conversation' } }
      return { session: { id } }
    },
  })
  const removed = []
  ctx.on('api-session/removed', (id) => removed.push(id))
  apply(ctx)

  const handles = []
  for (const id of ['session-trash-a', 'session-trash-b']) {
    const handle = await ctx.agents.create({ sessionId: brandString(id), agentOptions: { provider: 'mock', model: 'mock' } })
    handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: `hello ${id}` }], source: { kind: 'user' } }))
    await handle.agent.whenIdle()
    await ctx.sessions.flush(handle.agent.session)
    handles.push(handle)
  }
  // Deliberately keep both AgentHandles live: rc.4 does not destroy a resumed
  // Agent when a Client releases it, so this reproduces the real Host state.
  await writeFile(join(paths.projectionCacheDir, 'session-trash-a.json'), '{"fake":true}')
  await writeFile(join(paths.projectionCacheDir, 'session-trash-b.json'), '{"fake":true}')

  const post = async (path, body) => {
    const route = routes.get(`/api/conversation-kit/${path}`)
    assert.ok(route, `route ${path} registered`)
    const response = await route.fetch(new Request(`http://localhost/api/conversation-kit/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
    }))
    return { status: response.status, body: await response.json() }
  }
  return {
    ctx, temp, home, paths, routes, ws, registry, removed, post, handles,
    async cleanup() {
      try { await ctx.fiber.dispose() } catch {}
      await rm(temp, { recursive: true, force: true })
      delete process.env.DSH_HOME
    },
  }
}

async function trashEntries(paths) {
  try { return (await readdir(paths.trashRoot)).filter((name) => !name.startsWith('.')) } catch { return [] }
}

test('only permanent deletion is exposed: no recoverable trash route exists', async () => {
  const f = await makeFixture()
  try {
    assert.deepEqual([...f.routes.keys()].sort(), [
      '/api/conversation-kit/message.edit',
      '/api/conversation-kit/session.delete',
      '/api/conversation-kit/session.preview',
    ])
    for (const gone of ['session.trash', 'trash.list', 'trash.restore', 'trash.purge', 'trash.empty']) {
      assert.equal(f.routes.has(`/api/conversation-kit/${gone}`), false, `${gone} is not registered`)
    }
    const preview = await f.post('session.preview', { sessionId: 'session-trash-a' })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.preview.title, 'Trip planning')
    assert.equal(preview.body.preview.workspace.id, 'ws-1')
    assert.equal(preview.body.preview.workspace.path, f.temp, 'workspace path comes from its default environment')
    assert.equal(preview.body.preview.live, true)
    assert.equal(preview.body.preview.running, false)
    f.ws.path = 'C:/legacy-workspace'
    const legacyPreview = await f.post('session.preview', { sessionId: 'session-trash-a' })
    assert.equal(legacyPreview.body.preview.workspace.path, 'C:/legacy-workspace', 'DSH 0.3 workspace.path remains supported')
  } finally {
    await f.cleanup()
  }
})

test('session.delete permanently removes a live conversation, references, cache and writer with no recoverable entry', async () => {
  const f = await makeFixture()
  try {
    const a = 'session-trash-a'
    const b = 'session-trash-b'
    f.registry.pinned = [a]
    const originalAgent = f.ctx.agents.get(a)
    assert.ok(originalAgent, 'Host Agent is live before deletion')
    assert.ok(f.ctx.sessions.get(a) !== undefined)
    assert.ok(writerHandlesFor(f.ctx.sessionPersistence, a).length > 0, 'a write handle is open')

    const deleted = await f.post('session.delete', { sessionId: a, prior: { archivedBefore: false, pinnedBefore: true } })
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body))
    assert.equal(deleted.body.result.pending, undefined, 'the writer lifecycle seam deletes immediately')
    assert.equal(deleted.body.result.permanent, true)
    assert.equal(deleted.body.result.title, 'Trip planning')
    assert.equal(deleted.body.result.cacheCleared, true)
    assert.deepEqual(f.ws._ids, [b], 'workspace membership is removed')
    assert.deepEqual(f.registry.pinned, [], 'pin reference is removed')
    assert.ok(f.removed.includes(a), 'api-session/removed is emitted')
    assert.equal(await f.ctx.sessionPersistence.stat(a), undefined, 'DSH persistence no longer sees the session')
    assert.equal(f.ctx.sessions.get(a), undefined, 'surviving Session was detached from the in-memory store')
    assert.equal(f.ctx.agents.get(a), undefined, 'Agent registration was evicted so the id can be reopened later')
    assert.deepEqual(writerHandlesFor(f.ctx.sessionPersistence, a), [], 'no write handle remains')
    assert.deepEqual(f.registry.archived, [], 'temporary archive reference is cleaned up')
    await assert.rejects(statFile(join(f.paths.projectionCacheDir, `${a}.json`)))
    assert.equal(await statFile(join(f.paths.projectionCacheDir, `${b}.json`)).then(() => true), true, 'other cache is untouched')
    assert.deepEqual(await trashEntries(f.paths), [], 'no trash manifest or folder was created')

    const missing = await f.post('session.preview', { sessionId: a })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'SESSION_NOT_FOUND')
    assert.equal((await f.post('session.preview', { sessionId: '../escape' })).status, 400)
    assert.equal((await f.post('session.delete', { sessionId: '../escape' })).status, 400)
    assert.equal((await f.post('session.delete', {})).status, 400)
  } finally {
    await f.cleanup()
  }
})

test('when the writer-close seam is unavailable, permanent deletion archives and queues for the next Host start', async () => {
  const f = await makeFixture()
  try {
    const a = 'session-trash-a'
    f.registry.pinned = [a]
    const agent = f.ctx.agents.get(a)
    assert.ok(agent, 'real Host Agent is live')

    const realPersistence = f.ctx.sessionPersistence
    const facade = new Proxy(realPersistence, {
      get(target, prop) {
        if (prop === 'tracker') return undefined
        const value = Reflect.get(target, prop, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const manager = createTrashManager({
      ctx: {
        workspaceRegistry: f.registry,
        sessionPersistence: facade,
        sessions: f.ctx.sessions,
        agents: f.ctx.agents,
        get: (name) => f.ctx.get(name),
        emit: (...args) => f.ctx.emit(...args),
      },
      config: { trashRetentionDays: 0 },
      home: f.home,
      logger: { warn() {} },
    })

    const deferred = await manager.trash(a, { permanent: true, prior: { archivedBefore: false, pinnedBefore: true } })
    assert.equal(deferred.pending, true)
    assert.equal(deferred.permanent, true, 'the deferred operation is still permanent-only')
    assert.equal(deferred.entryId, null)
    assert.equal(deferred.pendingReason, 'writer-lifecycle-unavailable')
    assert.ok(await realPersistence.stat(a), 'log stays in place until the next start')
    assert.ok(f.ctx.agents.get(a), 'live Agent is not destroyed by the fallback')
    assert.ok(f.ctx.sessions.get(a), 'live Session remains until Host restart')
    assert.equal(writerHandlesFor(realPersistence, a).length > 0, true, 'writer was not closed unsafely')
    assert.deepEqual(f.registry.archived, [a], 'archive gate is active while pending')
    assert.deepEqual(f.registry.pinned, [], 'pin is held in the pending record, not the live registry')
    const listed = await manager.listEntries()
    assert.equal(listed.items.length, 0, 'nothing is falsely reported as deleted yet')
    assert.equal(listed.pending.length, 1)
    assert.equal(listed.pending[0].sessionId, a)
    assert.equal(listed.pending[0].mode, 'permanent')
    assert.equal((await manager.trash(a, { permanent: true })).pending, true, 'a repeated request reports the same pending state')
    assert.equal((await manager.listEntries()).pending.length, 1)

    // Simulate the next Host start: the old Agent is gone and startup finishes
    // the queued permanent deletion without leaving a trash entry.
    await f.handles[0].dispose()
    assert.equal(f.ctx.agents.get(a), undefined)
    assert.equal(f.ctx.sessions.get(a), undefined)
    const processed = await manager.processPendingDeletions()
    assert.deepEqual(processed, { processed: 1, remaining: 0 })
    assert.equal(await realPersistence.stat(a), undefined, 'pending deletion removed the session on restart')
    assert.deepEqual(await trashEntries(f.paths), [], 'deferred permanent deletion leaves no recoverable trash')
    const after = await manager.listEntries()
    assert.equal(after.pending.length, 0)
    assert.equal(after.items.length, 0)
    assert.deepEqual(f.registry.archived, [])
    assert.deepEqual(f.registry.pinned, [])
    assert.deepEqual(f.ws._ids, ['session-trash-b'])
  } finally {
    await f.cleanup()
  }
})

test('an unused blank conversation can be permanently deleted after preview materializes it', async () => {
  const f = await makeFixture()
  try {
    const id = 'session-trash-blank'
    f.ws._ids.push(id)
    await f.ctx.agents.create({ sessionId: brandString(id), agentOptions: { provider: 'mock', model: 'mock' } })
    const preview = await f.post('session.preview', { sessionId: id })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.preview.title, '')
    assert.equal(preview.body.preview.running, false)
    assert.equal(preview.body.preview.blockCode, undefined)
    assert.ok(f.ctx.agents.get(id), 'blank session still has its live Host Agent')
    const deleted = await f.post('session.delete', { sessionId: id })
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body))
    assert.equal(deleted.body.result.pending, undefined)
    assert.equal(deleted.body.result.permanent, true)
    assert.equal(deleted.body.result.sessionId, id)
    assert.equal(await f.ctx.sessionPersistence.stat(id), undefined)
    assert.equal(f.ctx.agents.get(id), undefined)
    assert.equal(f.ctx.sessions.get(id), undefined)
    assert.deepEqual(writerHandlesFor(f.ctx.sessionPersistence, id), [])
    assert.equal(f.ws._ids.includes(id), false)
    assert.deepEqual(await trashEntries(f.paths), [])
  } finally {
    await f.cleanup()
  }
})

test('a running conversation refuses permanent deletion before touching its files, and another conversation stays untouched', async () => {
  const f = await makeFixture()
  try {
    const id = 'session-trash-running'
    const ws = new FakeWorkspace('ws-run', 'Run', f.temp, [id])
    f.registry.workspaces.push(ws)
    const gate = Promise.withResolvers()
    let started
    const startedPromise = new Promise((resolve) => { started = resolve })
    class GatedAdapter extends LlmAdapter {
      resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
      async *stream() {
        started()
        await gate.promise
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'done' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
    f.ctx.llm.registerAdapter(['gated'], new GatedAdapter())
    const busyHandle = await f.ctx.agents.create({ sessionId: brandString(id), agentOptions: { provider: 'gated', model: 'gated' } })
    busyHandle.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'slow' }], source: { kind: 'user' } }))
    await startedPromise
    const preview = await f.post('session.preview', { sessionId: id })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.preview.running, true)
    assert.equal(preview.body.preview.blockCode, 'SESSION_BUSY')
    const refused = await f.post('session.delete', { sessionId: id })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error.code, 'SESSION_BUSY')
    assert.ok(await f.ctx.sessionPersistence.stat(id), 'file still exists')
    assert.deepEqual(ws._ids, [id], 'workspace reference untouched')
    assert.ok(f.ctx.agents.get(id), 'running Agent is kept')
    assert.ok(f.ctx.sessions.get(id), 'running Session is kept')
    assert.equal(writerHandlesFor(f.ctx.sessionPersistence, id).length > 0, true, 'running writer is untouched')
    gate.resolve()
    await busyHandle.agent.whenIdle()
    await busyHandle.dispose()

    // Deleting B must not remove A or its cache/workspace membership.
    const b = await f.post('session.delete', { sessionId: 'session-trash-b' })
    assert.equal(b.status, 200)
    assert.equal(b.body.result.permanent, true)
    assert.ok(await f.ctx.sessionPersistence.stat('session-trash-a'))
    assert.deepEqual(f.ws._ids, ['session-trash-a'], 'only B is detached from the shared project')
    assert.deepEqual(ws._ids, [id], 'the unrelated running project is untouched')
  } finally {
    await f.cleanup()
  }
})
