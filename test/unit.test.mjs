import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { Config, resolveConfig } from '../src/host/config.js'
import {
  EDIT_MARKER_PREFIX, entryNameFor, isInside, isSessionFileName, isValidEntryName, isValidSessionId,
  kitPaths, manifestSessionDir, safeRelativeDir, validateManifest,
} from '../src/host/paths.js'

test('config defaults to automatic cleanup off and validates its bounded integer', () => {
  assert.deepEqual(resolveConfig(undefined), { trashRetentionDays: 0 })
  assert.deepEqual(resolveConfig({}), { trashRetentionDays: 0 })
  assert.deepEqual(resolveConfig({ trashRetentionDays: 30 }), { trashRetentionDays: 30 })
  assert.deepEqual(resolveConfig({ trashRetentionDays: 3650 }), { trashRetentionDays: 3650 })
  for (const bad of [-1, 1.5, 3651, '30', Number.NaN, null, [], 'yes']) {
    assert.throws(() => resolveConfig({ trashRetentionDays: bad }), TypeError, `rejects ${String(bad)}`)
  }
  assert.throws(() => resolveConfig([]), TypeError)
  assert.throws(() => resolveConfig('x'), TypeError)
  // Cordis' standard-schema shape.
  assert.deepEqual(Config['~standard'].validate({ trashRetentionDays: 7 }), { value: { trashRetentionDays: 7 } })
  assert.equal(Config['~standard'].version, 1)
})

test('ids and entry names reject path syntax and traversal', () => {
  for (const good of ['session-1234', '0c6a2c05-102f-4434-a898-b5cccf272099', 'A_b-9', 'a.b']) assert.equal(isValidSessionId(good), true, good)
  for (const bad of ['', '..', '.', '../x', 'a/b', 'a\\b', 'x\0y', 'a b', '.hidden', 'session-'.repeat(30), 42, null]) assert.equal(isValidSessionId(bad), false, String(bad))
  for (const good of ['20261220T063237705Z-session-a-deadbeef', 'simple']) assert.equal(isValidEntryName(good), true)
  for (const bad of ['', '.', '..', '.staging-x', 'a/b', 'a\\b', 'a\0b']) assert.equal(isValidEntryName(bad), false, String(bad))
  assert.equal(isSessionFileName('session.v4.jsonl'), true)
  assert.equal(isSessionFileName('session.v4.jsonl.zstd'), true)
  assert.equal(isSessionFileName('session.jsonl'), false)
  assert.equal(isSessionFileName('../session.v4.jsonl'), false)
  assert.equal(isSessionFileName('session.v4.jsonl.exe'), false)
})

test('kitPaths derives from one DSH_HOME without touching disk', () => {
  const home = resolve('demo-home')
  const paths = kitPaths(home)
  assert.equal(paths.sessionsRoot, resolve(home, 'sessions'))
  assert.equal(paths.trashRoot, resolve(home, 'trash', 'dsh-conversation-kit', 'sessions'))
  assert.equal(paths.projectionCacheDir, resolve(home, 'storages', 'session_projcache', 'sessions'))
  assert.match(EDIT_MARKER_PREFIX, /^conversation-kit-edit:$/)
})

test('isInside only accepts strict descendants', () => {
  const root = resolve('C:/work/root')
  assert.equal(isInside(root, resolve(root, 'child')), true)
  assert.equal(isInside(root, resolve(root, 'a/b/c')), true)
  assert.equal(isInside(root, root), false)
  assert.equal(isInside(root, resolve(root, '..', 'escape')), false)
  assert.equal(isInside(root, resolve(root, 'childish')), true, 'lexical prefix is not enough; relative() is used')
  assert.equal(isInside(resolve('C:/work/root'), resolve('C:/work/root2/x')), false)
})

test('manifest validation rejects malformed or escaping data', () => {
  const base = {
    schema: 1, sessionId: 'session-a', title: 'Hello', deletedAt: new Date().toISOString(), deletedAtMs: Date.now(),
    sizeBytes: 12, eventCount: 3, wasArchived: false, wasPinned: true,
    sessionDirRel: 'encoded-dir/session-a', sessionFile: 'session.v4.jsonl.zstd',
    workspace: { id: 'ws-1', title: 'Project', path: 'C:/work', sessionIds: ['session-a'] },
  }
  assert.ok(validateManifest(base))
  const bad = [
    { ...base, schema: 2 },
    { ...base, sessionId: '../bad' },
    { ...base, deletedAt: 'not a date' },
    { ...base, deletedAtMs: Date.now() + 48 * 3600 * 1000 },
    { ...base, sizeBytes: -1 },
    { ...base, eventCount: '3' },
    { ...base, wasArchived: 'false' },
    { ...base, wasPinned: 1 },
    { ...base, sessionDirRel: '../outside/session-a' },
    { ...base, sessionDirRel: 'encoded/someone-else' },
    { ...base, sessionDirRel: '/absolute/session-a' },
    { ...base, sessionFile: '../session.v4.jsonl' },
    { ...base, workspace: { id: 'ws-1', title: 'P', path: 'C:/work', sessionIds: ['../bad'] } },
    null, [], 'str',
  ]
  for (const value of bad) assert.equal(validateManifest(value), undefined, JSON.stringify(value))
  assert.deepEqual(safeRelativeDir('a/b\\c'), ['a', 'b', 'c'])
  assert.equal(safeRelativeDir('../a'), undefined)
  assert.equal(safeRelativeDir('C:\\abs'), undefined)
  assert.equal(manifestSessionDir(resolve('home', 'sessions'), base), resolve('home', 'sessions', 'encoded-dir', 'session-a'))
  assert.match(entryNameFor('session-a', Date.UTC(2026, 11, 20), 'abcd'), /^20261220T000000000Z-session-a-abcd$/)
})
