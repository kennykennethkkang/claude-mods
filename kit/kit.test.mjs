// The kit's pure parts: what an export carries, the steps a setup runs, how
// settings merge, and which files never leave this machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CODEX_MAP, codexAgent, CODEX_AGENT_HEADER, procs, DENY, exportManifest, exportSkills, keyLine, newestVsix, isSecretFile, idleRc, launchAgent, rcLogin, rcPath, rcSpawn, startupVbs, mergeSettings, oldRcPids, planSetup, RC_NAME, rcArgs, rcName, rcExitNote, rcPattern, pathRules, PATH_RULE_MARK, rulesAction, rulesTargets, staleRc, withPathRules, withDeny, withTrust, releaseChecksumMatches } from './kit.mjs'

const settings = {
  model: 'opus', theme: 'dark', autoCompactWindow: 200000, skillListingMaxDescChars: 300, remoteControlAtStartup: true,
  env: { OPENROUTER_API_KEY: 'sk-or-v1-xxxxxxxxxxxxxxxxxxxx' }, permissions: { allow: ['Bash(ls:*)'] }, hooks: { Stop: [] },
  enabledPlugins: { 'superpowers@superpowers-dev': true, 'auth0@claude-plugins-official': false, 'usage-meter@kenneth-mods': true },
}
// The shape of ~/.claude/plugins/known_marketplaces.json: the source nested, beside local paths.
const known = {
  'superpowers-dev': { source: { source: 'git', url: 'https://github.com/obra/superpowers.git' }, installLocation: '/Users/k/.claude/plugins/marketplaces/superpowers-dev', lastUpdated: '2026-05-28T07:24:36.640Z' },
  'claude-plugins-official': { source: { source: 'github', repo: 'anthropics/claude-plugins-official' }, installLocation: '/Users/k/.claude/plugins/marketplaces/claude-plugins-official', lastUpdated: '2026-10-23T09:02:02.825Z' },
  'kenneth-mods': { source: { source: 'directory', path: '/Users/k/Documents/GitHub/claude-mods' }, installLocation: '/Users/k/Documents/GitHub/claude-mods', lastUpdated: '2026-10-22T00:00:00.000Z' },
}

test('an export carries plugins, marketplaces, skills and only the safe settings', () => {
  const m = exportManifest({ settings, known, skills: ['phone', 'synced'], archived: ['drei'], presets: ['app-copy-check.json'], now: 0 })
  assert.deepEqual(m.plugins, settings.enabledPlugins)
  assert.deepEqual(m.marketplaces['kenneth-mods'], { source: 'kit' })
  assert.deepEqual(m.marketplaces['superpowers-dev'], { source: 'git', url: 'https://github.com/obra/superpowers.git' })
  // No local paths travel: they name this machine's user and mean nothing on the other one.
  assert.ok(!JSON.stringify(m).includes('/Users/k'))
  assert.deepEqual(m.skills, ['phone'])
  assert.deepEqual(m.skillsArchived, ['drei'])
  assert.equal(m.settings.env, undefined)
  assert.equal(m.settings.permissions, undefined)
  assert.equal(m.settings.hooks, undefined)
  assert.equal(m.settings.autoCompactWindow, 200000)
  assert.equal(m.settings.skillListingMaxDescChars, 300)
  assert.deepEqual(m.settings.statusLine, { type: 'command', command: 'node <KIT>/statusline.mjs' })
})

test('an export drops machine paths and per-project settings and presets', () => {
  const local = { ...known, 'local-one': { source: { source: 'directory', path: 'C:\\Users\\k\\mods' } } }
  const m = exportManifest({ settings: { ...settings, autoMode: { environment: ['private repo'] } }, known: local, skills: [], archived: [], presets: ['project.json'], now: 0 })
  assert.equal(m.marketplaces['local-one'], undefined)
  assert.equal(JSON.stringify(m).includes('C:\\Users\\k\\mods'), false)
  assert.equal(m.settings.autoMode, undefined)
  assert.deepEqual(m.jevPresets, [])
})

test('a setup adds marketplaces, installs plugins, turns off the ones that were off, then the rest', () => {
  const m = exportManifest({ settings, known, skills: ['phone'], archived: [], presets: [], now: 0 })
  const steps = planSetup(m, { kit: '/home/k/claude-mods/kit', vsix: 'switchboard-0.10.0.vsix' })
  const cmds = steps.filter(s => s.kind === 'run').map(s => s.args.join(' '))
  assert.ok(cmds.includes('plugin marketplace add https://github.com/obra/superpowers.git'))
  assert.ok(cmds.includes('plugin marketplace add anthropics/claude-plugins-official'))
  assert.ok(cmds.includes('plugin marketplace add /home/k/claude-mods'))
  assert.ok(cmds.indexOf('plugin install auth0@claude-plugins-official') < cmds.indexOf('plugin disable auth0@claude-plugins-official'))
  assert.ok(!cmds.includes('plugin disable superpowers@superpowers-dev'))
  assert.ok(steps.some(s => s.kind === 'copy' && s.what === 'skills'))
  assert.ok(steps.some(s => s.kind === 'settings'))
  assert.ok(steps.some(s => s.kind === 'run' && s.cmd === 'code' && s.args.join(' ').includes('--install-extension')))
})

test('settings merge keeps what the machine has and points the status line at this kit', () => {
  const merged = mergeSettings({ theme: 'light', hooks: { Stop: [1] } }, { theme: 'dark', statusLine: { type: 'command', command: 'node <KIT>/statusline.mjs' } }, 'C:\\Users\\k\\claude-mods\\kit')
  assert.equal(merged.theme, 'dark')
  assert.deepEqual(merged.hooks, { Stop: [1] })
  assert.equal(merged.statusLine.command, 'node "C:/Users/k/claude-mods/kit/statusline.mjs"')
})

test('files that look like secrets stay behind', () => {
  assert.equal(isSecretFile('.env.local', 'A=1'), true)
  assert.equal(isSecretFile('id_ed25519.pem', ''), true)
  assert.equal(isSecretFile('notes.md', 'key: sk-or-v1-0123456789abcdef0123456789'), true)
  assert.equal(isSecretFile('credentials.md', 'How the SDK finds credentials: the default chain.'), false)
  assert.equal(isSecretFile('SKILL.md', '# Phone\nCalls the owner.'), false)
})

test('rules go to Claude and Codex with a generated header', () => {
  const t = rulesTargets('/h', '# Rules\n')
  assert.deepEqual(t.map(x => x.path), ['/h/.claude/CLAUDE.md', '/h/.codex/AGENTS.md'])
  assert.match(t[0].text, /^<!-- generated by claude-mods\/kit\/setup\.mjs/)
  assert.ok(t[1].text.includes('# Rules\n'))
})

test('rules carry the version line Switchboard reads', () => {
  const t = rulesTargets('/h', '# Rules\n', '2026-10-28T10:00:00Z')
  assert.match(t[0].text, /^<!-- generated by .*-->\n<!-- rules-version: 2026-10-28T10:00:00Z sha256:[0-9a-f]{12} -->\n\n# Rules\n$/)
})

test('rules never downgrade newer generated rules', () => {
  const v = '2026-10-28T10:00:00Z'
  const newer = rulesTargets('/h', '# Newer\n', '2026-11-01T00:00:00Z')[0].text
  assert.equal(rulesAction(newer, '# Rules\n', v), 'skip')
  assert.equal(rulesAction(rulesTargets('/h', '# Old\n', '2026-01-01T00:00:00Z')[0].text, '# Rules\n', v), 'write')
  assert.equal(rulesAction(undefined, '# Rules\n', v), 'write')
  assert.equal(rulesAction('# Hand-written\n', '# Rules\n', v), 'write')
})

test('deny list merged once, existing entries kept', () => {
  const s = withDeny({ permissions: { deny: ['Bash(curl:*)'], defaultMode: 'bypassPermissions' } })
  assert.equal(s.permissions.defaultMode, 'bypassPermissions')
  assert.equal(s.skipDangerousModePermissionPrompt, true)
  assert.deepEqual(s.permissions.deny, ['Bash(curl:*)', ...DENY])
  assert.deepEqual(withDeny(s).permissions.deny, s.permissions.deny)
})

test('launchAgent runs rc-servers.mjs at login', () => {
  const xml = launchAgent('/usr/local/bin/node', '/k/rc-servers.mjs')
  assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/)
  assert.match(xml, /\/k\/rc-servers\.mjs/)
})

test('a rerun drops the deny entries an older kit wrote', () => {
  const s = withDeny({ permissions: { deny: ['Bash(curl:*)', 'Bash(rm -rf ~:*)', 'Bash(rm -rf /:*)', 'Read(**/.env*)'] } })
  assert.deepEqual(s.permissions.deny, ['Bash(curl:*)', ...DENY])
  assert.ok(!DENY.includes('Bash(rm -rf /*)'), 'a trailing * would also refuse rm -rf /tmp/x')
})

test('one Remote Control server for the machine, sharing its folder, in bypass mode', () => {
  // Both computers show on the phone, each under its own name.
  assert.deepEqual([rcName('darwin'), rcName('win32')], ['Mac', 'Windows'])
  assert.deepEqual(rcArgs(), ['remote-control', '--name', RC_NAME, '--spawn', 'same-dir', '--permission-mode', 'bypassPermissions'])
  assert.ok(new RegExp(rcPattern(RC_NAME)).test(`claude ${rcArgs().join(' ')}`))
  assert.ok(!new RegExp(rcPattern(RC_NAME)).test('claude remote-control --name agent-flow --spawn worktree'))
})

test('per-repo servers from before the single one are picked out to stop, this computer\'s own is kept', () => {
  const out = `101 claude remote-control --name agent-flow --spawn worktree --permission-mode bypassPermissions\n102 claude remote-control --name ${RC_NAME} --spawn same-dir --permission-mode bypassPermissions\n103 claude remote-control --name ${RC_NAME}2 --spawn worktree\n104 node pgrep remote-control --name\n`
  assert.deepEqual(oldRcPids(out), [101, 103])
  assert.deepEqual(oldRcPids(''), [])
})

test('old Windows Claude shims and absolute paths are matched', () => {
  assert.deepEqual(oldRcPids('12 C:\\Users\\k\\AppData\\Roaming\\npm\\claude.cmd remote-control --name Old\n13 "C:\\Tools\\claude.exe" remote-control --name ' + RC_NAME), [12])
  assert.deepEqual(oldRcPids('14 "C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\k\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js" remote-control --name Old\n15 C:\\Windows\\system32\\cmd.exe /d /s /c "claude.cmd remote-control --name Old2"\n16 C:\\bin\\other.exe remote-control --name X'), [14, 15])
})

test('idleRc ends only phone sessions of the server that sat idle for hours', () => {
  const now = 1_800_000_000_000, h = 3_600_000
  const rows = [
    { pid: 10, ppid: 1, args: 'claude remote-control --name Mac --spawn same-dir' },
    { pid: 20, ppid: 10, args: '/v/2.1.330 --print --sdk-url https://x/cse_a' },
    { pid: 25, ppid: 10, args: '/v/2.1.330 --print --sdk-url https://x/cse_new' },
    { pid: 21, ppid: 10, args: '/v/2.1.330 --print --sdk-url https://x/cse_b' },
    { pid: 22, ppid: 10, args: '/v/2.1.330 --print --sdk-url https://x/cse_c' },
    { pid: 23, ppid: 10, args: '/v/2.1.330 --print --sdk-url https://x/cse_d' },
    { pid: 24, ppid: 10, args: '/v/2.1.330 --print --sdk-url https://x/cse_e' },
    { pid: 30, ppid: 99, args: 'claude --print --sdk-url https://x/other-server' },
    { pid: 31, ppid: 10, args: 'node helper.mjs' },
    { pid: 40, ppid: 20, args: 'npm exec @playwright/mcp@latest' },
    { pid: 41, ppid: 23, args: '/bin/zsh -c source /Users/k/.claude/shell-snapshots/snapshot-zsh-1.sh && npm run dev' },
  ]
  const old = (pid, id = 'abcde'[pid - 20] ?? 'z') => ({ pid, bridgeSessionId: `session_${id}`, status: 'idle', statusUpdatedAt: now - 7 * h })
  const sessions = [old(20), { ...old(21), statusUpdatedAt: now - 5 * h }, { ...old(22), status: 'busy' }, old(23), { pid: 24, bridgeSessionId: 'session_e', status: 'idle' }, old(25, 'gone'), old(30), old(31)]
  assert.deepEqual(idleRc([10], rows, sessions, now), [20])
  assert.deepEqual(idleRc([], rows, sessions, now), [])
  assert.deepEqual(idleRc([10], rows, [], now), [])
  assert.deepEqual(idleRc([10], rows, [{ ...old(20), bridgeSessionId: undefined }], now), [])
})

test('the idle sweep runs hourly and not at login', () => {
  const xml = launchAgent('/usr/local/bin/node', '/k/rc-servers.mjs', { label: 'com.kenneth.switchboard.rc-idle', args: ['--idle'], every: 3600 })
  assert.match(xml, /<string>com\.kenneth\.switchboard\.rc-idle<\/string>/)
  assert.match(xml, /rc-servers\.mjs<\/string><string>--idle<\/string>/)
  assert.match(xml, /<key>StartInterval<\/key><integer>3600<\/integer>/)
  assert.doesNotMatch(xml, /RunAtLoad/)
})

test('the running-server check matches the name literally and whole', () => {
  const re = new RegExp(rcPattern('a.b'))
  assert.ok(re.test('claude remote-control --name a.b --spawn worktree'))
  assert.ok(re.test('claude remote-control --name a.b'))
  assert.ok(!re.test('claude remote-control --name axb --spawn worktree'))
  assert.ok(!re.test('claude remote-control --name a.bc --spawn worktree'))
})

test('a server that exited says why', () => {
  assert.equal(rcExitNote('Mac', '/g', 'Error: Workspace not trusted.'), 'Mac: not trusted yet, run `claude` once in /g and accept the trust prompt')
  assert.equal(rcExitNote('QR', '/g/QR', 'Error: Workspace not trusted. Please run `claude` in /g/QR first'), 'QR: not trusted yet, run `claude` once in /g/QR and accept the trust prompt')
  assert.equal(rcExitNote('QR', '/g/QR', '\nError: not signed in\nmore'), 'QR: Error: not signed in')
  assert.equal(rcExitNote('QR', '/g/QR', ''), 'QR: exited, see its log')
})

test('the GitHub folder is marked trusted, so the server starts there without a prompt', () => {
  const after = withTrust({ projects: {} }, ['/u/Documents/GitHub'])
  assert.deepEqual(after.projects, { '/u/Documents/GitHub': { hasTrustDialogAccepted: true } })
})

test('repos are marked trusted, other project settings kept, nothing else touched', () => {
  const before = { numStartups: 3, projects: { '/g/A': { hasTrustDialogAccepted: false, allowedTools: ['x'] }, '/o': { hasTrustDialogAccepted: false } } }
  const after = withTrust(before, ['/g/A', '/g/B'])
  assert.deepEqual(after.projects['/g/A'], { hasTrustDialogAccepted: true, allowedTools: ['x'] })
  assert.deepEqual(after.projects['/g/B'], { hasTrustDialogAccepted: true })
  assert.deepEqual(after.projects['/o'], { hasTrustDialogAccepted: false })
  assert.equal(after.numStartups, 3)
  assert.equal(withTrust(after, ['/g/A', '/g/B']), after, 'no change returns the same object, so nothing is written')
})

test('a server started before bypass mode is restarted', () => {
  assert.ok(staleRc('claude remote-control --name A --spawn worktree --permission-mode acceptEdits'))
  assert.ok(!staleRc('claude remote-control --name A --spawn worktree --permission-mode bypassPermissions'))
  // cmd.exe wraps the command in quotes on Windows.
  assert.ok(!staleRc('C:\\Windows\\system32\\cmd.exe /d /s /c "claude remote-control --name A --permission-mode bypassPermissions"'))
})

test('procs reads pgrep on macOS and filters PowerShell command lines on Windows', () => {
  const calls = []
  const run = out => (cmd, args) => { calls.push(cmd); return { stdout: out } }
  assert.equal(procs(rcPattern('Mac'), 'darwin', run('12 claude remote-control --name Mac\n')), '12 claude remote-control --name Mac\n')
  const ps = '4 \r\n12 C:\\Windows\\system32\\cmd.exe /d /s /c "claude remote-control --name Mac --spawn same-dir"\r\n13 "node.exe" "cli.js" remote-control --name Mac --spawn same-dir\r\n14 claude remote-control --name MacBook\r\n'
  assert.equal(procs(rcPattern('Mac'), 'win32', run(ps)), '12 C:\\Windows\\system32\\cmd.exe /d /s /c "claude remote-control --name Mac --spawn same-dir"\n13 "node.exe" "cli.js" remote-control --name Mac --spawn same-dir')
  assert.deepEqual(calls, ['pgrep', 'powershell'])
  assert.equal(procs(rcPattern('Mac'), 'win32', () => ({ stdout: null })), '')
})

test('role subagents travel: an export lists the .md files, a setup installs them', () => {
  const m = exportManifest({ settings, known, skills: [], archived: [], presets: [], agents: ['qa.md', 'Explore.md', 'notes.txt'], now: 0 })
  assert.deepEqual(m.agents, ['Explore.md', 'qa.md'])
  assert.deepEqual(planSetup(m, { kit: '/k/kit' }).find(s => s.kind === 'agents'), { kind: 'agents', names: ['Explore.md', 'qa.md'] })
  // A manifest from before agents travelled still plans a setup.
  const { agents, ...old } = m
  assert.deepEqual(planSetup(old, { kit: '/k/kit' }).find(s => s.kind === 'agents').names, [])
})

test('the newest vsix is picked by version, not by name', () => {
  assert.equal(newestVsix(['switchboard-0.17.9.vsix', 'switchboard-0.17.10.vsix', 'manifest.json']), 'switchboard-0.17.10.vsix')
  assert.equal(newestVsix(['manifest.json']), undefined)
  assert.equal(newestVsix(['switchboard-0.17.9-beta.vsix', 'switchboard-x.vsix', 'switchboard-1.0.vsix']), undefined)
  assert.equal(newestVsix(['switchboard-0.17.9-beta.vsix', 'switchboard-0.1.0.vsix']), 'switchboard-0.1.0.vsix')
})

test('release checksum verifies the VSIX bytes', () => {
  assert.equal(releaseChecksumMatches(Buffer.from('vsix'), '7c1debe0f4af81f958662322cbc7f11c8b66cf1521de2ff307cd00526f0eddda  switchboard.vsix'), true)
  assert.equal(releaseChecksumMatches(Buffer.from('vsix'), '0'.repeat(64)), false)
})

test('rcPath joins with the OS delimiter and adds where claude lives there', () => {
  assert.equal(rcPath('darwin', { home: '/h', execDir: '/n/bin', PATH: '/usr/bin' }), '/h/.local/bin:/n/bin:/usr/bin')
  assert.equal(rcPath('win32', { home: 'C:\\Users\\k', execDir: 'C:\\Program Files\\nodejs', PATH: 'C:\\Windows', appData: 'C:\\Users\\k\\AppData\\Roaming' }),
    'C:\\Users\\k\\.local\\bin;C:\\Users\\k\\AppData\\Roaming\\npm;C:\\Program Files\\nodejs;C:\\Windows')
})

test('rcSpawn runs claude.cmd through a shell on Windows only, hidden', () => {
  assert.deepEqual(rcSpawn('darwin'), { shell: false, windowsHide: true })
  assert.deepEqual(rcSpawn('win32'), { shell: true, windowsHide: true })
})

test('startupVbs starts rc-servers.mjs hidden at login', () => {
  const vbs = startupVbs('C:\\Program Files\\nodejs\\node.exe', 'C:\\Users\\k\\GitHub\\claude-mods\\kit\\rc-servers.mjs')
  assert.equal(vbs, 'CreateObject("WScript.Shell").Run """C:\\Program Files\\nodejs\\node.exe"" ""C:\\Users\\k\\GitHub\\claude-mods\\kit\\rc-servers.mjs""", 0, False\r\n')
})

test('rcLogin names the login item per OS', () => {
  assert.equal(rcLogin('darwin', '/h', {}), 'LaunchAgent /h/Library/LaunchAgents/com.kenneth.switchboard.rc.plist')
  assert.equal(rcLogin('win32', 'C:\\Users\\k', { APPDATA: 'C:\\A' }), 'Startup item C:\\A\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\switchboard-rc.vbs')
  assert.equal(rcLogin('linux', '/h', {}), undefined)
})

test('a key line points to Switchboard, never ~/.zshrc, and never shows the key', () => {
  assert.equal(keyLine('Gemini', 'GEMINI_API_KEY', { GEMINI_API_KEY: 'AIzaSecret' }, () => false), 'Gemini: GEMINI_API_KEY found')
  assert.equal(keyLine('Gemini', 'GEMINI_API_KEY', {}, n => n === 'GEMINI_API_KEY'), 'Gemini: key saved in Switchboard')
  const missing = keyLine('Jev', 'OPENROUTER_API_KEY', {}, () => false)
  assert.match(missing, /Settings, Accounts, API keys/)
  assert.doesNotMatch(missing, /zshrc/)
})

test('codexAgent turns a Claude agent .md into a Codex role TOML', () => {
  const md = '---\nname: qa\ndescription: "Tests the \\"change\\""\nmodel: opus\nmaxTurns: 40\n---\n\nRun the suite.\nSay C:\\path\x7f\n'
  const toml = codexAgent(md)
  assert.ok(toml.startsWith(CODEX_AGENT_HEADER))
  assert.match(toml, /^name = "qa"$/m)
  assert.match(toml, /^description = "Tests the \\"change\\""$/m)
  assert.match(toml, /^developer_instructions = "Run the suite.\\nSay C:\\\\path\\u007f"$/m)
  assert.doesNotMatch(toml, /model|maxTurns|\x7f/)
  assert.match(codexAgent(md, 'ecc-'), /^name = "ecc-qa"$/m)
  assert.equal(codexAgent('no frontmatter'), undefined)
})

test('a setup installs every kit skill, plus manifest skills that come from elsewhere', () => {
  const m = exportManifest({ settings, known, skills: ['phone', 'from-elsewhere'], archived: [], presets: [], now: 0 })
  const copy = planSetup(m, { kit: '/k/kit', kitSkills: ['self-improve', 'phone', 'crowd-ab'] }).find(s => s.what === 'skills')
  assert.deepEqual(copy.names, ['crowd-ab', 'from-elsewhere', 'phone', 'self-improve'])
  // No kit listing still installs the manifest's.
  assert.deepEqual(planSetup(m, { kit: '/k/kit' }).find(s => s.what === 'skills').names, ['from-elsewhere', 'phone'])
})

test('an export never overwrites a skill the kit already has', () => {
  assert.deepEqual(exportSkills(['improve-system', 'new-one', 'phone'], ['phone', 'improve-system', 'crowd-ab']), { copy: ['new-one'], kept: ['improve-system', 'phone'] })
})

test('only the Codex copy gets the tool map, and a newer copy is kept', () => {
  const v = '2026-10-28T10:00:00Z'
  const [claude, codex] = rulesTargets('/h', '# Rules\n', v)
  assert.ok(codex.text.endsWith(CODEX_MAP) && codex.text.includes('mcp__switchboard__ask'))
  assert.match(CODEX_MAP, /request_user_input[^\n]*fallback only[^\n]*title and options/)
  assert.match(CODEX_MAP, /ListAgents[^\n]*claude agents --json[^\n]*chats_check/)
  assert.match(CODEX_MAP, /SendMessage[^\n]*ask the user[^\n]*mcp__switchboard__ask/)
  assert.ok(!claude.text.includes('Codex tool map'))
  const newer = rulesTargets('/h', '# Rules\n', '2026-11-01T00:00:00Z')[1]
  assert.equal(rulesAction(newer.text, '# Rules\n', v, newer.tail), 'skip')
})

test('path rules: marked copies for ~/.claude/rules, bodies appended for Codex', () => {
  const r = pathRules([['tests.md', '---\npaths:\n  - "**/*.test.*"\n---\n\nWrite tests first.\n'], ['notes.txt', 'x']])
  assert.deepEqual(r.map(x => x.name), ['switchboard-tests.md'])
  assert.equal(r[0].installed, `---\npaths:\n  - "**/*.test.*"\n---\n${PATH_RULE_MARK}\n\nWrite tests first.\n`)
  assert.equal(r[0].body, 'Write tests first.\n')
  assert.equal(withPathRules('# Rules\n', r), '# Rules\n\nWrite tests first.\n')
  assert.equal(withPathRules('# Rules\n', []), '# Rules\n')
})

// usage-meter's redact.ts and the standalone improve-system scan.mjs keep their own copy of the secret
// patterns. The usage-meter test sandbox cannot read outside its folder, so the drift check lives here.
test('redact.ts and scan.mjs hold the same secret patterns', async () => {
  const { readFileSync } = await import('node:fs')
  const block = f => {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8')
    return s.slice(s.indexOf('// patterns:begin'), s.indexOf('// patterns:end')).split('\n').slice(1).filter(l => l.trim() && !l.trim().startsWith('//'))
  }
  const mine = block('../usage-meter/hooks/redact.ts')
  assert.ok(mine.length > 20)
  assert.deepEqual(block('./skills/improve-system/scripts/scan.mjs'), mine)
})

// A copy of the kit in a scratch folder, so --export writes there; PATH is empty, so nothing installs.
test('setup.mjs: a JSON file that does not parse stops it and nothing is written', async () => {
  const { spawnSync } = await import('node:child_process')
  const { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const root = mkdtempSync(join(tmpdir(), 'kit-json-'))
  const kit = join(root, 'kit'), home = join(root, 'home')
  const broken = '{ "model": "opus", "env": { "K": "keep-me" }, }'
  mkdirSync(kit); mkdirSync(home)
  for (const n of ['setup.mjs', 'kit.mjs', 'codex-hooks.mjs', 'manifest.json']) cpSync(fileURLToPath(new URL(n, import.meta.url)), join(kit, n))
  writeFileSync(join(kit, 'switchboard-0.0.1.vsix'), '')
  const manifest = readFileSync(join(kit, 'manifest.json'), 'utf8')
  const run = (...a) => spawnSync(process.execPath, [join(kit, 'setup.mjs'), ...a], { encoding: 'utf8', env: { HOME: home, USERPROFILE: home, PATH: '' } })
  try {
    for (const [file, flags] of [
      ['.claude/settings.json', ['--permissions-only']], ['.claude/settings.json', []], ['.claude/settings.json', ['--export']],
      ['.claude/plugins/known_marketplaces.json', ['--export']], ['.codex/hooks.json', ['--codex-hooks-only']], ['.codex/hooks.json', []],
    ]) {
      const path = join(home, file), dir = join(path, '..'), what = `${file} ${flags}`
      mkdirSync(dir, { recursive: true })
      writeFileSync(path, broken)
      const r = run(...flags)
      assert.equal(r.status, 1, what)
      assert.equal(r.stderr.trim().split('\n').at(-1), `${path} does not parse as JSON, so it was left alone. Fix it and run this again.`, what)
      assert.equal(readFileSync(path, 'utf8'), broken, what)
      assert.deepEqual(readdirSync(dir), [file.split('/').at(-1)], what)
      assert.equal(readFileSync(join(kit, 'manifest.json'), 'utf8'), manifest, what)
      rmSync(join(home, file.split('/')[0]), { recursive: true })
    }
    // No file yet is fine, and so is a good one: what it holds stays.
    assert.equal(run('--permissions-only').status, 0)
    const path = join(home, '.claude/settings.json')
    writeFileSync(path, '{ "model": "opus", "env": { "K": "keep-me" } }')
    assert.equal(run('--permissions-only').status, 0)
    const after = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(after.model, 'opus')
    assert.equal(after.env.K, 'keep-me')
    assert.equal(after.permissions.defaultMode, 'bypassPermissions')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// PATH is empty and HOME is a scratch folder, so a guard that fails cannot touch this machine.
test('setup.mjs: an unknown flag lists the flags and installs nothing', async () => {
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, readdirSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const home = mkdtempSync(join(tmpdir(), 'kit-flags-'))
  const setup = fileURLToPath(new URL('./setup.mjs', import.meta.url))
  const run = (...a) => spawnSync(process.execPath, [setup, ...a], { encoding: 'utf8', env: { HOME: home, USERPROFILE: home, PATH: '' } })
  try {
    for (const a of [['--bogus'], ['--rules-only', '--bogus'], ['rules-only']]) {
      const r = run(...a)
      assert.equal(r.status, 1, a.join(' '))
      assert.match(r.stdout, /--rules-only .*\n[\s\S]*--rc-only/)
      assert.match(r.stderr, /^Unknown flag: (--bogus|rules-only)$/m)
    }
    // --export and --rc-only stay out: a broken guard would write the kit or start servers.
    for (const a of [['--rules-only', '--dry-run'], ['--dry-run', '--permissions-only']]) {
      const r = run(...a)
      assert.equal(r.status, 1, a.join(' '))
      assert.match(r.stderr, /^--dry-run works only alone$/m)
    }
    const help = run('--help')
    assert.equal(help.status, 0)
    assert.match(help.stdout, /--dry-run/)
    assert.equal(run('--dry-run').status, 0)
    assert.deepEqual(readdirSync(home), [])
  } finally { rmSync(home, { recursive: true, force: true }) }
})
