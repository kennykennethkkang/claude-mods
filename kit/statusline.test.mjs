// The status line's one row, from the JSON Claude Code pipes to it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { line } from './statusline.mjs'

const plain = s => s.replace(/\x1b\[[0-9;]*m/g, '')
const NOW = Date.parse('2026-10-23T12:00:00Z')

test('model, context against the compaction point, both limits with resets, and cost', () => {
  const input = {
    model: { display_name: 'Opus 5.5' },
    context_window: { total_input_tokens: 82_000, context_window_size: 1_000_000 },
    cost: { total_cost_usd: 1.234 },
    rate_limits: {
      five_hour: { used_percentage: 41, resets_at: '2026-10-23T14:10:00Z' },
      seven_day: { used_percentage: 78, resets_at: Date.parse('2026-10-25T09:00:00Z') / 1000 },
    },
  }
  assert.equal(plain(line(input, { autoCompactWindow: 200_000 }, NOW)), 'Opus 5.5 · 82K of 200K · 5h 41% 2h 10m · week 78% 1d 21h · $1.23')
})

test('falls back to the window size and leaves out what is missing', () => {
  const input = { model: { display_name: 'Sonnet 5.5' }, context_window: { total_input_tokens: 5_000, context_window_size: 200_000 } }
  assert.equal(plain(line(input, {}, NOW)), 'Sonnet 5.5 · 5K of 200K')
})

test('turns the context amber past 80% and red past 95% of the compaction point, with a word', () => {
  const at = n => line({ model: { display_name: 'M' }, context_window: { total_input_tokens: n } }, { autoCompactWindow: 100_000 }, NOW)
  assert.match(at(85_000), /\x1b\[33m85K high/)
  assert.match(at(96_000), /\x1b\[31m96K near full/)
  assert.doesNotMatch(at(50_000), /\x1b\[3[13]m/)
})

test('tones the limits the same way', () => {
  const at = p => line({ model: { display_name: 'M' }, rate_limits: { seven_day: { used_percentage: p } } }, {}, NOW)
  assert.match(at(85), /\x1b\[33mweek 85% high/)
  assert.match(at(97), /\x1b\[31mweek 97% near full/)
  assert.equal(plain(at(40)), 'M · week 40%')
})

test('ends with the branch when there is one', () => {
  assert.equal(plain(line({ model: { display_name: 'M' } }, {}, NOW, 'MVP-main')), 'M · MVP-main')
})

test('the branch shows in a repo, a folder inside it, a worktree and a submodule', () => {
  const root = mkdtempSync(join(tmpdir(), 'kit-branch-'))
  const put = (path, text) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text) }
  const branch = dir => {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('./statusline.mjs', import.meta.url))], { encoding: 'utf8', env: { HOME: root }, input: JSON.stringify({ model: { display_name: 'M' }, workspace: { current_dir: join(root, dir) } }) })
    return plain(r.stdout).trim()
  }
  try {
    put('app/.git/HEAD', 'ref: refs/heads/main\n')
    put('app/src/deep/a.ts', '')
    put('app/.git/worktrees/w1/HEAD', 'ref: refs/heads/feat/one\n')
    put('app/.claude/worktrees/w1/.git', `gitdir: ${join(root, 'app/.git/worktrees/w1')}\n`)
    put('app/.claude/worktrees/w1/src/a.ts', '')
    put('app/.git/modules/sub/HEAD', 'ref: refs/heads/sub-main\n')
    put('app/sub/.git', 'gitdir: ../.git/modules/sub\n')
    put('app/loose/.git', 'gitdir: /nowhere\n')
    put('detached/.git/HEAD', '0123456789abcdef0123456789abcdef01234567\n')
    put('plain/a.txt', '')
    assert.equal(branch('app'), 'M · main')
    assert.equal(branch('app/src/deep'), 'M · main')
    assert.equal(branch('app/.claude/worktrees/w1'), 'M · feat/one')
    assert.equal(branch('app/.claude/worktrees/w1/src'), 'M · feat/one')
    assert.equal(branch('app/sub'), 'M · sub-main')
    // A broken link shows nothing, never the outer repo's branch.
    for (const d of ['app/loose', 'detached', 'plain']) assert.equal(branch(d), 'M', d)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
