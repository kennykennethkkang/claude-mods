import { expect, mock, test } from 'claude-code/testing'

import { answersOf, fit, lineSegs, told, todoOf, width } from '../hooks/register.tsx'
import { bare, classify, cleanSettings, modeFiles, questionBucket, questionPick, rate, sha256Hex, smartPick, tail, tuneOf } from '../hooks/smart.ts'

const BAND = {
  plugin: 'smart-select',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 } },
} as const

test('classifies a prompt into a task', () => {
  expect(classify('fix a typo in the readme')).toBe('tiny')
  expect(classify('fix the crash when saving')).toBe('fix')
  expect(classify('fix the button layout on mobile')).toBe('fix')
  expect(classify('add a retry to the upload queue')).toBe('feature')
  expect(classify('review the last commit')).toBe('review')
  expect(classify('audit the whole repo for dead code')).toBe('audit')
  expect(classify('compare these two libraries')).toBe('research')
  expect(classify('thanks')).toBe('other')
})

test('matches Switchboard task labels', () => {
  const cases = [
    ['Is new version deployed?', 'research'],
    ['Make sure site is deployed on to armasu.app. If login is needed I can provide right now.', 'other'],
    ['Give me commit message', 'other'],
    ['fix the layout', 'fix'],
    ['Redesign the home page so it looks modern and sleek', 'ui'],
    ['Add ask more to a specific research topic so I can add more information on to the same saved file. Also allow users to organize it into folders.', 'feature'],
    ['Switchboard could not merge this worktree (/x/.claude/worktrees/couple-of-things-0539) into main in /x: it clashes with main (both changed the same lines in README.md, src/components/EntryLabel.tsx). Fix it so the next merge goes through.', 'fix'],
    ['Fix a typo in the footer', 'tiny'],
    ['Review the diff on this branch', 'review'],
    ['Audit the whole repo for unused code', 'audit'],
    ['Research online which alert services are free and compare them', 'research'],
    ['The research tab is broken, results do not show up after a run', 'fix'],
    ['Proposed fix from the Learn review of 1853c56d: standups never reach Switchboard when the final message leaves them out.', 'fix'],
    ['Log finishReason in the ai-component-audit chat probe and rerun it', 'other'],
    ['Update wishlist items to look like closet items', 'ui'],
    ['Improve the internet at this new place, just pull up the pages and keep testing', 'feature'],
    ['Add a tip field to payments\n\nRun indefinitely is on for this chat. Ask every question you need now, in one AskUserQuestion round; after that you will not be able to ask. Then keep building and checking on your own: audit for bugs, errors, user problems and hard-to-use parts, fix them, add components that would help, run the checks and the risk-assess skill, repeat. Never commit. When nothing is left you can improve, end with the line `Run indefinitely: done`.', 'feature'],
    ["Switchboard to-do, in this order:\n1. Fix the login redirect after sign out (id 3f2a-9c)\n\nDo prerequisites first. When you find something that must be done before an item, add it to the to-do with the switchboard todo_add tool (before_id: that item's id) as a prerequisite, do it, then continue. Mark each item done with todo_done (its id) when it is finished.", 'fix'],
    ['Smart select: prove every pick is right and fix each wrong class at the root. The Run indefinitely text makes every Goal chat "audit".', 'fix'],
    ["Also was ab testing and mirofish ran on the current site. (Ask 2 of 3, split from one message. Other chats take: 1) Can you make sure changes are deployed?; 3) consolidate the items. Do only this ask.)", "research"],
    ["Record payment should be able to scan a statement and compare its items", "feature"],
    ["Update security audit by cloudflare, I believe the old version is in here. Please update any other plugins that need updates.", "feature"],
    ["Live contradiction probe check (from chat to-do-186-contradiction-probe): once OpenRouter has credits (jev.py status), run probeMemory once on the real notes (Learn's improve run, or a tsx script calling probeMemory(hub state) from extension/src/hub/probe.ts), then read the hits in node ~/.claude/skills/aar/scripts/memory-health.mjs under probed and judge whether they are real conflicts; tune PRESET wording in probe.ts and bump PROBE_V if too many are false.", "feature"],
    ["memory map still looks unfinished, make it look nicer, it looks very tacky right now", "ui"],
    ["Still having issues with the approve button, it goes away after a while; make it easier to use", "fix"],
    ["Switchboard to-do, in this order:\n1. Is the layout broken? (id 3f2a-9c)\n\nDo prerequisites first. When you find something that must be done before an item, add it to the to-do with the switchboard todo_add tool (before_id: that item's id) as a prerequisite, do it, then continue. Mark each item done with todo_done (its id) when it is finished.", "research"],
    ["Research channel3 and make a full document on its buy button, costs and integration", "research"],
    ["Research tab seems to be a bit broken, items do not show up in the right area", "fix"],
    ["I want to check for Channel3 if I add the buy and checkout button that option is only for beta users right? Does the buy directly go through armasu app or will it bring me to a new page? What happens to the details of users shipping and other information is that all filled within armasu?", "research"],
    ["Can you add a dark mode toggle? And can you make it remember the choice?", "feature"],
    ["Saving a deposit rewrites the bundle and the pay drops out. Cause looks like settleOps writing the wrong amount. Fix so a deposit save keeps the pay.", "fix"],
    ["Card offers do not seem to be labeled correctly please relabel and make sure that they are labeled as card offers.", "fix"],
    ["Please do a full systems check to see how everything connects together and if those connections make sense", "audit"],
    ["Update wishlist items to look like closet items make sure try on is easy to notice too.", "ui"],
    ["Lets do an in depth research on creating mods for gta 6 and roblox games. I want to see if I can make a workshop doing mods and games for these two to make money please search what is needed and what can be done to make money off of them.", "research"],
    ["Container chats show as ended on the board while running, and hub-send refuses them", "fix"],
    ["Research component is a bit weird make sure there is a tracker directly on switchboard making it easier to run use and also understand what is going on", "feature"],
    ["Issue with the HYSCash not matching up what the app shows. Pull up the login page, do a full check and then tell me where the problem is and fix it.", "fix"],
    ["I need a more in depth revamp of clearcard. Pages still seem extremely messy. Controls seem hard to use. Overall product is just not easy to use.", "ui"],
    ["Just want to check was channel3 account information migrated over to the armasu account from the yo account?", "research"],
    ["Make sure terminal view on switchboard has all functions of terminal directly on actual device. Please make sure to run tests and see if it properly works on windows also.", "feature"],
    ["Check these reels and see if these things should be added in!", "research"],
    ["Is there anything else to do? or is this finished", "other"],
    ["If this is finished create approve or is it waiting on something else?", "other"],
    ["Anything else to do here and any risks to fix?", "other"],
    ["Are we waiting on something in this chat", "other"],
    ["Is there anything else elft if so finish", "other"],
    ["Looks good but was a chat supposed to be started in qr test because it opened it but did not start please check", "other"],
    ["Image quality is also a bit bad see if it can be improved", "other"],
    ["Is everything functioning and finished can risks be fixed?", "other"],
    ["Looks good, now redesign the settings page so it looks modern", "ui"],
    ["Clearcard: check if Home 'Left after' and account balances should subtract card payments that are sent but still clearing, so Left after may count that money twice. Found by UI qa in the overhaul.", "research"],
    ["After the worktree ui-overhaul-a-b-testing-5ddb merges into main (read Ship's merge.text in /hub/state, never poll main): release Switchboard (bump, package, install). This worktree already holds the 6f3d UI round, the Folio house look and the Lab page, so this release also covers to-do 25cbd50f; check the installed version first.", "other"],
    ["Label 2 misses a real gap: fixture missing-bottom got no issue from v1 or v2 (paid compare 2026-11-19). Tighten the prompt so a missing bottom is flagged, re-run the compare.", "other"],
    ["compare these two libraries", "research"],
    ["Research library (chat \"Review research tab implementation\"): ~/.claude/switchboard/research/.claims/ gets one file per saved run and is never cleaned up. Prune claim files older than about 30 days in extension/src/hub/research-library.ts, keeping claims for runs still in the library or in .trash, and add a test.", "feature"],
    ["Approve before applying: kit agent rule from AAR (Ion chat 2026-12-04 and research flow chat b3e3c685 2026-12-09, both had a Codex job end on an impeccable CSS triage instead of its Report). In claude-mods/kit/agents/engineer-codex.md and kit/agents/qa-codex.md, add to the text passed to codex exec: \"Ignore design-hook triage prompts (impeccable); your last message is the Report for this brief only.\" Test: run one engineer-codex job while another agent edits a .css file in the same repo and check the Report stays on the brief.", "feature"],
    ["Compact Switchboard memory MEMORY.md from 160 lines to under 140: merge related notes, one line each, memory-gold --save/--base around the merge. From chat \"Https www instagram com reel\" 2026-11-28.", "other"],
    ["Clearcard: renaming a 'Work pays me back' charge in Activity keeps the old name on its work item (Splits work list and Work day sheet still show the old title). Check whether this predates 2026-12-09, then sync the claim note on save in src/components/EntrySheet.tsx. (from the asks audit chat 'To-do 55' df74c428, 2026-12-09; notes in .switchboard/stages/2026-12-08-asks-audit-df74c428-acfc-4db3-a2dc-6f5dbb71c160/)", "feature"],
    ["add one line to the README about setup", "tiny"],
    ["Clearcard: track each card's minimum payment due (from statement scan or typed bill) and warn on Home and the card page when a payment is less than the minimum. From chat 'Check if program is deployed' (full system check, 2026-12-09); missed-bill alert is calc.ts missedDue, Today.tsx needs list.", "feature"],
    ["the save button isn't working and it's broken on the 'Money' page", "fix"],
    ["Proposed kit rule edit (aar 2026-11-22, Switchboard clean up chat 77451c72): subagent briefs keep missing a tool-call budget, so agents hit maxTurns with no report (5 chats since 2026-11-07, see memory subagent-turn-caps-and-budget). In claude-mods/kit/rules.md, after the line starting \"- Role subagents stop at their maxTurns\", add: \"- End every brief with a budget and 'send the Report before it runs out': about 35 tool calls for engineer, 25 for qa and designer, 15 for researcher. A repo-wide unused or dead code audit starts from one `npx tsc --noEmit --noUnusedLocals --noUnusedParameters -p .` run, not a researcher reading files.\" Then setup --rules-only and check the diff of CLAUDE.md.", "feature"],
    ["check the diff", "review"],
    ["After the worktree x-6f3d merges into main: release the UI round (bump, package, install).", "other"],
    ["Add an age sweep for running containers with no claude process.", "feature"],
  ] as const
  expect(cases.map(([prompt]) => classify(prompt))).toEqual(cases.map(([, label]) => label))
})

test('ignores Goal and To-do instructions when classifying the ask', () => {
  const ask = 'Is search working?'
  const goal = 'Use the goal skill to pin this chat to this goal: ' + ask + '\nRun indefinitely is on. Audit for bugs. `Run indefinitely: done`.'
  const todo = 'Switchboard to-do, in this order:\n1. ' + ask + ' (id 3f2a-9c)\nDo prerequisites first. Add them to the to-do.'
  expect([classify(goal), classify(todo)]).toEqual(['research', 'research'])
})

test('hashes the project dir the way ponytail does', async () => {
  expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  const f = await modeFiles('/u/.claude/', '/u/proj/')
  expect(f.shared).toBe('/u/.claude/.ponytail-active')
  expect(f.project).toBe(`/u/.claude/ponytail-modes/${await sha256Hex('/u/proj')}`)
})

test('the learned table moves a pick only with 5 rows and a 0.15 better rate', () => {
  const opts = ['off', 'lite', 'full', 'ultra']
  const stats = (s: Record<string, { n: number; useful: number }>) => ({ stats: { ponytail: { fix: s } } })
  expect(smartPick('ponytail', 'fix', 'full', 'rule', opts, undefined)).toEqual({ pick: 'full', why: 'rule' })
  expect(smartPick('ponytail', 'fix', 'full', 'rule', opts, stats({ lite: { n: 5, useful: 5 } }))).toEqual({ pick: 'full', why: 'rule' })
  // 4 rows: too few
  expect(smartPick('ponytail', 'fix', 'full', 'rule', opts, stats({ full: { n: 5, useful: 0 }, lite: { n: 4, useful: 4 } })).pick).toBe('full')
  // full 3/10 vs lite 9/10: 0.33 vs 0.83
  const p = smartPick('ponytail', 'fix', 'full', 'rule', opts, stats({ full: { n: 10, useful: 3 }, lite: { n: 10, useful: 9 } }))
  expect(p).toEqual({ pick: 'lite', why: 'learned: lite kept 90% of 10' })
  // close rates stay with the rule
  expect(smartPick('ponytail', 'fix', 'full', 'rule', opts, stats({ full: { n: 10, useful: 7 }, lite: { n: 10, useful: 8 } })).pick).toBe('full')
  expect(rate(undefined)).toBe(0.5)
  // another task's stats do not count
  expect(smartPick('ponytail', 'ui', 'lite', 'r', opts, stats({ full: { n: 10, useful: 10 } })).pick).toBe('lite')
})

test('smart settings clean values and control the learned threshold', () => {
  const settings = cleanSettings({ minN: 4, margin: 0.1, kinds: { ponytail: { mode: 'learn', rules: { fix: 'lite', bad: 'bad' } }, question: { mode: 'off' } } })
  expect(tuneOf(settings, 'ponytail')).toEqual({ mode: 'learn', rules: { fix: 'lite' }, minN: 4, margin: 0.1 })
  expect(tuneOf(settings, 'question').mode).toBe('off')
  const learned = { stats: { ponytail: { fix: { full: { n: 4, useful: 1 }, lite: { n: 4, useful: 4 } } } } }
  expect(smartPick('ponytail', 'fix', 'full', 'rule', ['full', 'lite'], learned, tuneOf(settings, 'ponytail')).pick).toBe('lite')
  const fixed = { ...learned, settings: cleanSettings({ kinds: { ponytail: { mode: 'fixed' } } }) }
  expect(smartPick('ponytail', 'fix', 'full', 'rule', ['full', 'lite'], fixed).pick).toBe('full')
  const off = { ...learned, settings: cleanSettings({ kinds: { ponytail: { mode: 'off' } } }) }
  expect(smartPick('ponytail', 'fix', 'full', 'rule', ['full', 'lite'], off).pick).toBe('full')
})

test('a question pick is the Recommended option, else the first', () => {
  const q = { header: 'Side', options: [{ label: 'Left' }, { label: 'Right (Recommended)' }] }
  expect(questionPick(q)).toEqual({ pick: 'Right', options: ['Left', 'Right'], recommended: true })
  expect(questionPick({ options: [{ label: 'A' }, { label: 'B' }] })?.pick).toBe('A')
  expect(questionPick({ options: [] })).toBeUndefined()
  expect(bare('Approve (Recommended) ')).toBe('Approve')
})

test('reads answers from the answers map and from the ask tool text', () => {
  const qs = [{ question: 'Which side?' }, { question: 'Why?' }, { question: 'Skipped?' }]
  expect(answersOf({ answers: { 'Which side?': 'Right (Recommended)', 'Why?': { answers: ['Because'] } } }, undefined, qs)).toEqual(['Right', 'Because', undefined])
  expect(answersOf({}, '"Which side?": Left\n"Why?": Maybe, both', qs)).toEqual(['Left', 'Maybe, both', undefined])
})

test('the tail keeps this session, merges finals, ignores bad lines', () => {
  const text = [
    JSON.stringify({ t: 'pick', session: 's', kind: 'role', task: 'engineer', pick: 'sonnet', key: 'role:1' }),
    'not json',
    JSON.stringify({ t: 'final', session: 's', kind: 'role', key: 'role:1', final: 'opus' }),
    JSON.stringify({ t: 'pick', session: 'other', kind: 'role', task: 'qa', pick: 'haiku', key: 'role:2' }),
  ].join('\n')
  const rows = tail(text, 's', ['role'])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ task: 'engineer', pick: 'sonnet', final: 'opus' })
  expect(told({ task: 'fix', pick: 'off', why: 'x' })).toMatch(/off for this fix task/)
})

type Rig = { files: Map<string, string>; contexts: Array<readonly string[] | undefined>; listed: string[] }
function rig(on: never, init: Record<string, string> = {}, env: Record<string, string> = {}): Rig {
  const files = new Map(Object.entries(init))
  const contexts: Rig['contexts'] = []
  const listed: string[] = []
  const h = on as (ev: string, fn: (...a: never[]) => unknown) => void
  mock.env(on, { HOME: '/u', CLAUDE_PROJECT_DIR: '/u/proj', ...env })
  h('session.id', () => ({ value: 's1' }))
  h('session.cwd', () => ({ value: '/u/proj' }))
  h('clock.now', (() => ({ value: 1_000 })) as never)
  h('fs.read', ((_: unknown, e: { path: string }) => (files.has(e.path) ? { value: files.get(e.path) } : Promise.reject(new Error('missing')))) as never)
  h('fs.list', ((_: unknown, e: { path: string }) => (listed.push(e.path), { value: [...files.keys()].filter(k => k.startsWith(`${e.path}/`)).map(k => ({ name: k.slice(e.path.length + 1), kind: 'file', size: 1, mtimeMs: 0, isLink: false })) })) as never)
  h('fs.write', ((_: unknown, e: { path: string; text: string }) => { files.set(e.path, e.text); return { value: undefined } }) as never)
  h('prompt.submit', ((_: unknown, e: { text: string; context?: readonly string[] }) => { contexts.push(e.context); return { text: e.text } }) as never)
  return { files, contexts, listed }
}
const OWN = '/u/.claude/switchboard/smart-picks.d/s1-select.jsonl'
const rows = (r: Rig) => (r.files.get(OWN) ?? '').split('\n').filter(Boolean).map(l => JSON.parse(l))

test('the first prompt picks a level, writes ponytail files, tells the model, logs a pick', async ($, on) => {
  const r = rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  const hash = await sha256Hex('/u/proj')
  expect(r.files.get(`/u/.claude/ponytail-modes/${hash}`)).toBe('full')
  expect(r.files.get('/u/.claude/.ponytail-active')).toBe('full')
  expect((r.contexts[0] ?? []).join('\n')).toMatch(/ponytail level full for this fix task/)
  expect(rows(r)).toEqual([expect.objectContaining({ t: 'pick', kind: 'ponytail', task: 'fix', pick: 'full', session: 's1', cwd: '/u/proj', key: 'ponytail:1000', options: ['off', 'lite', 'full', 'ultra'] })])
})

test('a later switch logs a final, and Kenneth\'s level holds until the Smart button', async ($, on) => {
  const r = rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  const hash = await sha256Hex('/u/proj')
  // /ponytail ultra rewrote the flag
  r.files.set(`/u/.claude/ponytail-modes/${hash}`, 'ultra')
  await $.prompt.submit({ text: 'now redesign the settings page layout completely please' })
  expect(rows(r).map(x => [x.t, x.final ?? x.pick])).toEqual([['pick', 'full'], ['final', 'ultra']])
  expect(r.files.get(`/u/.claude/ponytail-modes/${hash}`)).toBe('ultra')
  expect(r.contexts[1]).toBeUndefined()
})

test('a new task prompt picks again, a short follow up does not', async ($, on) => {
  const r = rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  await $.prompt.submit({ text: 'and the other one' })
  await $.prompt.submit({ text: 'now redesign the settings page layout completely please' })
  expect(rows(r).map(x => `${x.task}:${x.pick}`)).toEqual(['fix:full', 'ui:lite'])
})

test('learned stats change the pick and say why', async ($, on) => {
  const learned = { stats: { ponytail: { fix: { full: { n: 10, useful: 2 }, lite: { n: 8, useful: 8 } } } } }
  const r = rig(on as never, { '/u/.claude/switchboard/smart-learned.json': JSON.stringify(learned) })
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(rows(r)[0]).toMatchObject({ pick: 'lite', why: 'learned: lite kept 100% of 8' })
})

test('ponytail off leaves the level, context and ledger alone', async ($, on) => {
  const r = rig(on as never, { '/u/.claude/switchboard/smart-settings.json': JSON.stringify({ kinds: { ponytail: { mode: 'off' } } }) })
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(r.files.has('/u/.claude/.ponytail-active')).toBe(false)
  expect(r.contexts[0]).toBeUndefined()
  expect(rows(r)).toEqual([])
})

test('fixed ponytail uses the task rule without learned movement', async ($, on) => {
  const learned = { stats: { ponytail: { fix: { full: { n: 20, useful: 0 }, lite: { n: 20, useful: 20 } } } } }
  const settings = { kinds: { ponytail: { mode: 'fixed', rules: { fix: 'ultra' } } } }
  const r = rig(on as never, { '/u/.claude/switchboard/smart-learned.json': JSON.stringify(learned), '/u/.claude/switchboard/smart-settings.json': JSON.stringify(settings) })
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(r.files.get('/u/.claude/.ponytail-active')).toBe('ultra')
  expect(rows(r)[0]).toMatchObject({ pick: 'ultra', why: 'your rule for fix' })
})

test('a question logs a pick, then the chosen answer', async ($, on) => {
  const r = rig(on as never)
  ;(on as never as (ev: string, fn: () => unknown) => void)('tool.call', () => ({ result: { answers: { 'Which side?': 'Left' } } }))
  const questions = [{ question: 'Which side?', header: 'Side', multiSelect: false, options: [{ label: 'Left' }, { label: 'Right (Recommended)' }] }]
  await $.tool.call({ tool: 'AskUserQuestion', questions } as never)
  expect(rows(r)).toEqual([
    expect.objectContaining({ t: 'pick', kind: 'question', task: 'scope', pick: 'Right', why: 'marked (Recommended) in the question', options: ['Left', 'Right'], key: 'question:1000' }),
    expect.objectContaining({ t: 'final', kind: 'question', key: 'question:1000', final: 'Left' }),
  ])
})

test('question off writes no rows', async ($, on) => {
  ;(on as never as (ev: string, fn: () => unknown) => void)('tool.call', () => ({ result: { answers: { 'Which side?': 'Right' } } }))
  const off = rig(on as never, { '/u/.claude/switchboard/smart-settings.json': JSON.stringify({ kinds: { question: { mode: 'off' } } }) })
  const q = [{ question: 'Which side?', header: 'Side', options: [{ label: 'Left' }, { label: 'Right (Recommended)' }] }]
  await $.tool.call({ tool: 'AskUserQuestion', questions: q } as never)
  expect(rows(off)).toEqual([])
})

test('fixed question picks keep the Recommended option despite learned rows', async ($, on) => {
  ;(on as never as (ev: string, fn: () => unknown) => void)('tool.call', () => ({ result: { answers: { 'Which side?': 'Right' } } }))
  const q = [{ question: 'Which side?', header: 'Side', options: [{ label: 'Left' }, { label: 'Right (Recommended)' }] }]
  const learned = { stats: { question: { scope: { Left: { n: 20, useful: 20 }, Right: { n: 20, useful: 0 } } } } }
  const fixed = rig(on as never, { '/u/.claude/switchboard/smart-settings.json': JSON.stringify({ kinds: { question: { mode: 'fixed' } } }), '/u/.claude/switchboard/smart-learned.json': JSON.stringify(learned) })
  await $.tool.call({ tool: 'AskUserQuestion', questions: q } as never)
  expect(rows(fixed)[0]).toMatchObject({ pick: 'Right', why: 'marked (Recommended) in the question' })
})

test('the ask tool reports through its text', async ($, on) => {
  const r = rig(on as never)
  ;(on as never as (ev: string, fn: () => unknown) => void)('tool.call', () => ({ result: {}, text: '"Go?": Yes' }))
  await $.tool.call({ tool: 'mcp__switchboard__ask', questions: [{ question: 'Go?', options: [{ label: 'Yes' }, { label: 'No' }] }] } as never)
  expect(rows(r).map(x => [x.t, x.task, x.pick ?? x.final])).toEqual([['pick', 'other', 'Yes'], ['final', undefined, 'Yes']])
})

test('the band shows the pick with a Smart button and stacks over another mod\'s row', async ($, on) => {
  const r = rig(on as never)
  const ledger = [{ t: 'pick', at: 1, session: 's1', kind: 'role', task: 'fix', pick: 'engineer', key: 'role:1' }, { t: 'pick', at: 1, session: 's1', kind: 'model', task: 'fix', pick: 'sonnet', key: 'model:1' }].map(x => JSON.stringify(x)).join('\n')
  r.files.set('/u/.claude/switchboard/smart-picks.d/s1-meter.jsonl', `${ledger}\n`)
  // the extension's own rows for the chat's model and effort stay in the shared file
  r.files.set('/u/.claude/switchboard/smart-picks.jsonl', [{ t: 'pick', at: 5, session: 's1', kind: 'model', task: 'fix', pick: 'opus', key: 'model:5' }, { t: 'pick', at: 6, session: 's1', kind: 'effort', task: 'fix', pick: 'high', key: 'effort:6' }].map(x => JSON.stringify(x)).join('\n') + '\n')
  ;(on as never as (ev: string, fn: (...a: never[]) => unknown) => void)('ui.render', (($: never, e: never) => {
    const { Text } = ($ as { ui: { resolve: (e: unknown) => { Text: never } } }).ui.resolve(e)
    return <Text>other row</Text>
  }) as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const row = await ui.find({ type: 'Text', text: /ponytail full/ })
  expect(row?.text).toContain('opus high')
  expect(row?.text).not.toContain('roles')
  expect(row?.text).not.toContain('why')
  expect(await ui.find({ type: 'Button', label: 'Smart' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /other row/ }))?.text).toBe('other row')
  // smart-picks.d keeps a file per chat ever run; only this chat's two are opened.
  expect(r.listed).toEqual([])
  await ui.unmount()
})

test('no pick yet, no band', async ($, on) => {
  rig(on as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', label: 'Smart' })).toBeUndefined()
  await ui.unmount()
})

test('the Smart button re-applies the pick over Kenneth\'s level and tells the next turn', async ($, on) => {
  const r = rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  const hash = await sha256Hex('/u/proj')
  r.files.set(`/u/.claude/ponytail-modes/${hash}`, 'ultra')
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'smart' })
  await ui.unmount()
  expect(r.files.get(`/u/.claude/ponytail-modes/${hash}`)).toBe('full')
  await $.prompt.submit({ text: 'carry on' })
  expect((r.contexts[1] ?? []).join('\n')).toMatch(/ponytail level full/)
})

test('the row is one line cut to the columns, and stays on a short terminal', async ($, on) => {
  rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 18 }, surface: 'terminal' })
  const row = await ui.find({ type: 'Text', text: /pony/ })
  expect(row?.text).not.toContain('\n')
  expect((row?.text ?? '').length + 'Smart'.length).toBeLessThanOrEqual(18)
  expect(row?.text.endsWith('…')).toBe(true)
  await ui.unmount()
  const short = await $.ui.mount({ ...BAND, props: { ...BAND.props, maxRows: 10 }, surface: 'terminal' })
  expect(await short.find({ type: 'Button', label: 'Smart' })).toBeDefined()
  await short.unmount()
  expect(fit('abcdef', 4)).toBe('abc…')
  expect(fit('abc', 4)).toBe('abc')
})

test('/smart re-applies the pick and tells the next turn', async ($, on) => {
  const r = rig(on as never)
  ;(on as never as (ev: string, fn: () => unknown) => void)('command.register', () => ({ value: { command: 'smart' } }))
  ;(on as never as (ev: string, fn: (_: unknown, e: { cwd: string }) => unknown) => void)('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/u/proj', surface: 'terminal', isInteractive: true })
  expect((await $.command.run({ command: 'smart' })).text).toBe('Smart select: no task picked yet.')
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  const hash = await sha256Hex('/u/proj')
  r.files.set(`/u/.claude/ponytail-modes/${hash}`, 'ultra')
  expect((await $.command.run({ command: 'smart' })).text).toBe('Smart: ponytail full (bug fix: root cause, short diff)')
  expect(r.files.get(`/u/.claude/ponytail-modes/${hash}`)).toBe('full')
})

test('question tasks use the hub bucket, from the header else the question text', () => {
  expect(questionBucket('Names', 'x')).toBe('naming')
  expect(questionBucket(undefined, 'Which name should the tab use?')).toBe('naming')
  expect(questionBucket('design', '')).toBe('design')
  expect(questionBucket('', 'Go?')).toBe('other')
})

test('a headerless question files under its bucket', async ($, on) => {
  const r = rig(on as never)
  ;(on as never as (ev: string, fn: () => unknown) => void)('tool.call', () => ({ result: {}, text: '"Rename the tab?": Yes' }))
  await $.tool.call({ tool: 'mcp__switchboard__ask', questions: [{ question: 'Rename the tab?', options: [{ label: 'Yes' }, { label: 'No' }] }] } as never)
  expect(rows(r)[0]).toMatchObject({ kind: 'question', task: 'naming' })
})

test('rows go to this session\'s own file and never rewrite the shared ledger', async ($, on) => {
  const r = rig(on as never, { '/u/.claude/switchboard/smart-picks.jsonl': '{"t":"pick","session":"x"}\n' })
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(r.files.get('/u/.claude/switchboard/smart-picks.jsonl')).toBe('{"t":"pick","session":"x"}\n')
  expect(rows(r)).toHaveLength(1)
})

const MODE = async () => `/u/.claude/ponytail-modes/${await sha256Hex('/u/proj')}`

test('another live chat that wrote the level in the last 10 minutes keeps it', async ($, on) => {
  const r = rig(on as never)
  r.files.set(await MODE(), 'ultra')
  r.files.set(`${await MODE()}.smart`, JSON.stringify({ session: 'other', at: 1_000 - 60_000 }))
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(r.files.get(await MODE())).toBe('ultra')
  expect(r.files.get('/u/.claude/.ponytail-active')).toBeUndefined()
  // the pick is still logged and told, just not written
  expect(rows(r)[0]).toMatchObject({ pick: 'full' })
  // their later change is not Kenneth's switch here
  r.files.set(await MODE(), 'lite')
  await $.prompt.submit({ text: 'now redesign the settings page layout completely please' })
  expect(rows(r).filter(x => x.t === 'final')).toEqual([])
})

test('a stale stamp from another chat does not block, and ours is stamped after a write', async ($, on) => {
  const r = rig(on as never)
  r.files.set(`${await MODE()}.smart`, JSON.stringify({ session: 'other', at: 1_000 - 11 * 60_000 }))
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(r.files.get(await MODE())).toBe('full')
  expect(JSON.parse(r.files.get(`${await MODE()}.smart`) ?? '{}')).toEqual({ session: 's1', at: 1_000 })
})

test('once Kenneth sets a level, switching back does not hand control to the mod', async ($, on) => {
  const r = rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  r.files.set(await MODE(), 'ultra')
  await $.prompt.submit({ text: 'carry on with that please' })
  r.files.set(await MODE(), 'full')
  await $.prompt.submit({ text: 'now redesign the settings page layout completely please' })
  expect(r.files.get(await MODE())).toBe('full')
  expect(rows(r).filter(x => x.t === 'pick')).toHaveLength(1)
})

test('/smart writes over a hand level', async ($, on) => {
  const r = rig(on as never)
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  r.files.set(await MODE(), 'lite')
  // /smart re-applies on purpose, even over a hand level
  await $.command.run({ command: 'smart' })
  expect(r.files.get(await MODE())).toBe('full')
})

test('a typed /ponytail before any pick holds his level', async ($, on) => {
  const r = rig(on as never)
  const hash = await sha256Hex('/u/proj')
  r.files.set(`/u/.claude/ponytail-modes/${hash}`, 'ultra')
  await $.prompt.submit({ text: '/ponytail ultra' })
  await $.prompt.submit({ text: 'fix the crash when saving a draft' })
  expect(r.files.get(`/u/.claude/ponytail-modes/${hash}`)).toBe('ultra')
  expect(rows(r)).toEqual([])
})

const text = (g: { t: string }[]) => g.map(x => x.t).join('')
const full = { todo: { n: 3, text: 'Fix the stuck chat card now', total: 4 }, ponytail: 'lite', model: 'opus high', cache: 'warm 42m' }

test('layout A folds model, then cache, then to-do text, then ponytail', () => {
  expect(text(lineSegs(full, 200))).toBe('To-do 3 Fix the stuck chat card now +3  │  ponytail lite  opus high  │  cache warm 42m')
  expect(text(lineSegs(full, 78))).toBe('To-do 3 Fix the stuck chat card now +3  │  ponytail lite  │  cache warm 42m')
  expect(text(lineSegs(full, 60))).toBe('To-do 3 Fix the stuck chat card now +3  │  ponytail lite')
  expect(text(lineSegs(full, 45))).toBe('To-do 3 Fix the stuck c… +3  │  ponytail lite')
  expect(text(lineSegs(full, 30))).toMatch(/^To-do 3 Fix the stuck chat.*…$/)
  expect(lineSegs(full, 30).reduce((n, g) => n + g.t.length, 0)).toBeLessThanOrEqual(30)
})

test('a cold cache is colored and never folds; styles are bold head, dim labels', () => {
  const g = lineSegs({ ponytail: 'lite', model: 'opus high', cache: 'cold' }, 30)
  expect(text(g)).toBe('ponytail lite  │  cache cold')
  expect(g.find(x => x.t === 'cold')?.c).toBe('warning')
  expect(g.find(x => x.t === 'ponytail ')?.dim).toBe(true)
  expect(lineSegs(full, 200)[0]).toEqual({ t: 'To-do 3', b: true })
})

test('todoOf reads the env JSON', () => {
  expect(todoOf('{"n":3,"text":" a  b ","total":2}')).toEqual({ n: 3, text: 'a b', total: 2 })
  expect(todoOf('nope')).toBeUndefined()
})

test('the row carries cache-keeper\'s state and the to-do when there is no pane', async ($, on) => {
  rig(on as never, {}, { SWITCHBOARD_TODO: JSON.stringify({ n: 3, text: 'Fix the card', total: 1 }) })
  ;(on as never as (ev: string, fn: (_: unknown, e: { key: string }, next: (e: unknown) => unknown) => unknown) => void)('state.get', (_, e, next) =>
    e.key === 'keep' ? { value: { value: { state: 'warm', warmUntil: 42 * 60_000, now: 0 }, version: 1 } } : next(e))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /To-do 3/ }))?.text).toBe('To-do 3 Fix the card  │  cache warm 42m')
  expect(await ui.find({ type: 'Button', label: 'Smart' })).toBeUndefined()
  await ui.unmount()
})

test('a cold cache never folds: the to-do text is cut instead', () => {
  const o = { todo: { n: 3, text: 'Fix the stuck chat card when the hub reloads twice', total: 4 }, ponytail: 'lite', model: 'opus high', cache: 'cold' }
  for (const room of [90, 60, 49, 40, 30, 20, 16]) {
    const t = text(lineSegs(o, room))
    expect(t.endsWith('cache cold')).toBe(true)
    expect(width(t)).toBeLessThanOrEqual(room)
  }
  expect(text(lineSegs(o, 49))).toMatch(/^To-do 3 Fix .*… \+3  │  cache cold$/)
  // no to-do: ponytail goes before the cold cache does
  expect(text(lineSegs({ ponytail: 'lite', model: 'opus high', cache: 'cold' }, 12))).toBe('cache cold')
})

test('widths count terminal cells, not characters', () => {
  const o = { todo: { n: 3, text: '修复卡住的聊天卡片并且重新加载中心服务器', total: 1 }, ponytail: 'lite', model: 'opus high', cache: 'warm 42m' }
  for (const room of [80, 60, 40, 25]) expect(width(text(lineSegs(o, room)))).toBeLessThanOrEqual(room)
  expect(width('漢字')).toBe(4)
  expect(fit('漢字漢字', 5)).toBe('漢字…')
})
