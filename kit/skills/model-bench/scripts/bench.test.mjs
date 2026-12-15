import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { codexArgs, CLAUDE_SANDBOX } from './sandbox.mjs'
import { parseScore, runSetup, runScore, discoverTasks, tasksFor, DEFAULT_TASKS, big } from './bench.mjs'

test('codex runs use workspace-write, never the full bypass', () => {
  const a = codexArgs('gpt-x', 'high', '/t/out')
  assert.deepEqual(a.slice(a.indexOf('--sandbox'), a.indexOf('--sandbox') + 2), ['--sandbox', 'workspace-write'])
  assert.ok(!a.includes('--dangerously-bypass-approvals-and-sandbox'))
  assert.ok(a.includes('--dangerously-bypass-hook-trust'))
})

test('claude runs sandbox Bash and keep edits to the cwd', () => {
  assert.equal(CLAUDE_SANDBOX[CLAUDE_SANDBOX.indexOf('--permission-mode') + 1], 'acceptEdits')
  const s = JSON.parse(CLAUDE_SANDBOX[CLAUDE_SANDBOX.indexOf('--settings') + 1]).sandbox
  assert.equal(s.enabled, true)
  assert.equal(s.autoAllowBashIfSandboxed, true)
  assert.ok(!CLAUDE_SANDBOX.includes('bypassPermissions'))
})

const mkdirs = (...names) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-test-'))
  for (const n of names) fs.mkdirSync(path.join(root, n), { recursive: true })
  return root
}

test('parseScore takes the last line with pass and total', () => {
  assert.deepEqual(parseScore('noise\n{"pass":1,"total":2}\nmore\n{"pass":3,"total":4}\n'), { pass: 3, total: 4 })
  assert.equal(parseScore('{"x":1}\nhello'), null)
  assert.equal(parseScore(''), null)
})

test('discoverTasks lists folders that have hidden/', () => {
  const root = mkdirs('a/hidden', 'b/ws', 'c/hidden')
  fs.writeFileSync(path.join(root, 'stray.txt'), 'x')
  assert.deepEqual(discoverTasks(root), ['a', 'c'])
})

test('tasksFor: engineer gets every hidden task in --tasks-dir, narrowed by --tasks', () => {
  const root = mkdirs('a/hidden', 'b/ws', 'c/hidden')
  assert.deepEqual(tasksFor({ role: 'engineer', dir: root }), ['a', 'c'])
  assert.deepEqual(tasksFor({ role: 'engineer', dir: root, only: ['c', 'zz'] }), ['c'])
  assert.deepEqual(tasksFor({ role: 'qa', dir: root }), [])
})

test('tasksFor: default folder keeps the fixed engineer list', () => {
  const t = tasksFor({ role: 'engineer', dir: DEFAULT_TASKS })
  assert.ok(t.includes('t8') && t.includes('p1'))
  assert.deepEqual(tasksFor({ role: 'qa', dir: DEFAULT_TASKS }), ['q1', 'q2', 'q3'])
})

test('big: every task in a --tasks-dir is a project task, the default folder only p* tasks', () => {
  const dir = mkdirs()
  assert.equal(big('h1', dir), true)
  assert.equal(big('t8', DEFAULT_TASKS), false)
  assert.equal(big('p1', DEFAULT_TASKS), true)
})

test('runScore returns the pass and total the script prints', () => {
  const task = mkdirs()
  fs.writeFileSync(path.join(task, 'score.mjs'), 'console.log("ran");\nconsole.log(JSON.stringify({ pass: 3, total: 4 }));\n')
  assert.deepEqual(runScore(task, mkdirs()), { pass: 3, total: 4 })
})

test('runScore throws when the script prints no JSON line', () => {
  const task = mkdirs()
  fs.writeFileSync(path.join(task, 'score.mjs'), 'console.log("no json here");\n')
  assert.throws(() => runScore(task, mkdirs()), /no JSON line/)
})

test('runSetup runs setup.mjs with the run dir, and reports a failure', () => {
  const task = mkdirs(), run = mkdirs()
  assert.equal(runSetup(task, run), '')
  fs.writeFileSync(path.join(task, 'setup.mjs'), 'import fs from "node:fs";\nfs.writeFileSync(process.argv[2] + "/marker", "ok");\n')
  assert.equal(runSetup(task, run), '')
  assert.equal(fs.readFileSync(path.join(run, 'marker'), 'utf8'), 'ok')
  fs.writeFileSync(path.join(task, 'setup.mjs'), 'process.exit(2)\n')
  assert.match(runSetup(task, run), /exit 2/)
})
