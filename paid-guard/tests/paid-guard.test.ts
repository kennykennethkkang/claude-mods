import { expect, test } from 'claude-code/testing'

import { spendOf } from '../hooks/register.ts'

test('spots paid calls', () => {
  expect(spendOf('Bash', { command: 'bland call send --task x' })?.key).toBe('bland')
  expect(spendOf('Bash', { command: 'curl -s localhost:3000/api/shop/search?q=coat' })?.key).toBe('shop')
  expect(spendOf('Bash', { command: 'curl -X POST http://localhost:3000/api/closet/virtualtryon/newblack' })?.key).toBe('newblack')
  expect(spendOf('Bash', { command: 'aws ec2 terminate-instances --instance-ids i-1' })?.key).toBe('aws')
  expect(spendOf('Bash', { command: 'aws --profile p --region r ec2 terminate-instances' })?.key).toBe('aws')
  expect(spendOf('Bash', { command: 'aws ec2 --region us-east-1 run-instances' })?.key).toBe('aws')
  expect(spendOf('Bash', { command: 'aws s3 rm s3://b --recursive' })?.key).toBe('aws')
  expect(spendOf('mcp__openrouter__generate-image', {})?.key).toBe('openrouter')
  expect(spendOf('Bash', { command: 'python3 ~/.claude/skills/claude-x-jev/scripts/jev.py ask --preset p-route x' })?.key).toBe('openrouter')
  expect(spendOf('Bash', { command: 'python3 jev.py status' })).toBeUndefined()
  expect(spendOf('mcp__perplexity__perplexity_research', {})?.key).toBe('perplexity')
  expect(spendOf('mcp__plugin_bland_bland__send_sms', {})?.key).toBe('bland')
  expect(spendOf('mcp__plugin_aws-core_aws-mcp__aws___call_aws', { cli_command: 'aws rds delete-db-instance --db-instance-identifier armasu-beta' })?.key).toBe('aws')
  expect(spendOf('Bash', { command: 'python3 scripts/upload_to_stitch.py --project p site.html' })?.key).toBe('stitch')
  expect(spendOf('Bash', { command: 'curl -X POST https://stitch.googleapis.com/v1/projects' })?.key).toBe('stitch')
})

test('an AWS change is seen with quoted flags, continued lines and every change verb', () => {
  for (const c of [
    'aws --profile "prod" ec2 run-instances', 'aws --profile "my prod" ec2 run-instances', "aws --profile 'my prod' ec2 run-instances", 'aws --profile="my prod" ec2 run-instances',
    'aws ec2 \\\n  run-instances --image-id x', 'aws \\\n  --profile "p" \\\n  ec2 run-instances', 'aws "ec2" "run-instances"', 'aws s3 "rm" s3://b/x',
    'bash -c "aws s3 ls" && bash -c "aws ec2 run-instances"', "sh -c 'aws s3 ls' ; sh -c 'aws ec2 run-instances'", 'bash -c "aws --profile \\"my prod\\" ec2 run-instances"',
    'aws ec2 allocate-address', 'aws ec2 request-spot-instances', 'aws autoscaling set-desired-capacity --desired-capacity 9', 'aws cloudformation execute-change-set --change-set-name x',
    'aws route53 change-resource-record-sets', 'aws ec2 release-address', 'aws lambda publish-version', 'aws lambda add-permission', 'aws lambda remove-permission', 'aws sns publish --message x',
    'aws ssm send-command', 'aws sqs purge-queue', 'aws ec2 authorize-security-group-ingress', 'aws iam tag-role', 'aws kms schedule-key-deletion', 'aws batch submit-job', 'aws dynamodb batch-write-item',
    'aws dynamodb transact-write-items', 'aws cognito-idp admin-delete-user', 'aws ec2 disassociate-address', 'aws elasticache increase-replica-count', 'aws rds promote-read-replica', 'aws redshift resize-cluster',
  ]) expect(spendOf('Bash', { command: c })?.key ?? `free: ${c}`).toBe('aws')
  expect(spendOf('mcp__plugin_aws-core_aws-mcp__aws___call_aws', { cli_command: 'aws --profile "my prod" ec2 run-instances' })?.key).toBe('aws')
})

test('AWS reads stay free, whatever their values are called', () => {
  for (const c of [
    'aws ec2 describe-instances --filters "Name=tag:x,Values=set-a" --query "Reservations[].{a: b, start: c}"', 'aws --profile "my prod" s3 ls', 'aws lambda get-function --function-name send-email',
    'aws iam list-roles --path-prefix "/add-ons/"', 'aws s3api head-object --bucket b --key release-notes.md', 'aws ec2 wait instance-running --instance-ids i-1', 'aws sts get-caller-identity',
    'aws sts assume-role --role-arn a --role-session-name tag-x', 'aws help', 'aws ec2 help', 'aws configure set region us-east-1', 'aws configure list', 'aws --profile p batch describe-jobs', 'aws --profile p transfer list-servers',
    'aws dynamodb batch-get-item --request-items file://x', 'aws dynamodb transact-get-items', 'aws cognito-idp admin-get-user --username add-x', 'aws logs filter-log-events --log-group-name publish-log', 'aws \\\n s3 ls', 'npm run aws', 'cp a aws',
  ]) expect(spendOf('Bash', { command: c })?.key ?? 'free').toBe('free')
})

test('a long run of aws words and quotes is checked quickly', () => {
  for (const s of ['aws ', 'aws "', "aws '", 'aws "a" ', "aws 'a\"", 'aws --a "b c" ', '--a b ', 'aws \\\n']) {
    const t = performance.now()
    spendOf('Bash', { command: `aws ${s.repeat(3_000)}` })
    expect(performance.now() - t).toBeLessThan(1500)
  }
})

test('leaves free calls alone', () => {
  expect(spendOf('Bash', { command: 'aws ec2 describe-instances' })).toBeUndefined()
  expect(spendOf('Bash', { command: 'aws --profile prod s3 ls s3://b' })).toBeUndefined()
  expect(spendOf('Bash', { command: 'curl -s localhost:3000/api/closet' })).toBeUndefined()
  expect(spendOf('mcp__openrouter__list-models', {})).toBeUndefined()
  expect(spendOf('mcp__perplexity__perplexity_other', {})).toBeUndefined()
  expect(spendOf('Read', { file_path: '/x' })).toBeUndefined()
  expect(spendOf('Bash', { command: 'bash scripts/fetch-stitch.sh https://example.com/s.html out.html' })).toBeUndefined()
  expect(spendOf('mcp__plugin_aws-core_aws-mcp__aws___call_aws', { cli_command: 'aws rds describe-db-instances' })).toBeUndefined()
  expect(spendOf('mcp__plugin_aws-core_aws-mcp__aws___search_documentation', { search_phrase: 'create bucket' })).toBeUndefined()
})

test('a free call goes straight through', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  const ran = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(JSON.stringify(ran)).not.toMatch(/paid-guard/)
})

const HOME = '/h'
const SB = `${HOME}/.claude/switchboard`
const MONTH = new Date().toISOString().slice(0, 7)
const off = () => ({ [`${SB}/testing/profiles.json`]: JSON.stringify({ localOnly: false, profiles: [] }) })

// Stands for the engine: files in a map, every ask counted, no real network.
type Opts = { fetched?: string[]; env?: Record<string, string>; keychain?: Record<string, string>; body?: unknown; bodies?: Record<string, unknown> }
function engine(on: Parameters<Parameters<typeof test>[1]>[1], files: Record<string, string>, o: Opts = {}) {
  const asked: string[] = []
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : o.env?.[e.name] }))
  on('fs.read', (_, e) => (e.path in files ? { value: files[e.path] } : { deny: 'ENOENT' }))
  on('fs.write', (_, e) => { files[e.path] = e.text; return { value: undefined } })
  on('session.cwd', () => ({ value: '/p' }))
  on('session.id', () => ({ value: 's' }))
  // The 4 s limit check timer never fires here.
  on('clock.sleep', () => new Promise(() => {}))
  on('process.run', (_, e) => {
    const name = e.argv[e.argv.indexOf('-a') + 1]
    const v = o.keychain?.[name]
    return { value: { exitCode: v ? 0 : 44, stdout: v ? `${v}\n` : '', stderr: '' } }
  })
  on('http.fetch', (_, e) => {
    o.fetched?.push(`${e.url} ${JSON.stringify(e.init?.headers ?? {})}`)
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(o.bodies?.[e.url] ?? o.body ?? {}) } }
  })
  // $.ui.ask is an AskUserQuestion call; no answer here, so the mod reads it as Deny.
  on('tool.call', (_, e) => {
    if (e.tool === 'AskUserQuestion') { asked.push(JSON.stringify(e)); return { deny: 'no one here' } }
    return { result: {} }
  })
  return asked
}

test('a provider with no cap API asks, and unattended means deny', async ($, on) => {
  const asked = engine(on, {})
  const ran = await $.tool.call({ tool: 'mcp__perplexity__perplexity_search', query: 'x' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/No spend limit confirmed: this provider has no API/)
  expect(JSON.stringify(ran)).toMatch(/paid-guard: Kenneth did not allow/)
})

test('gemini runs under its cap and is counted, then asks once the cap is hit', async ($, on) => {
  const files: Record<string, string> = { [`${SB}/spend-policy.json`]: JSON.stringify({ gemini: { mode: 'cap', monthlyUsd: 0.1 } }) }
  const asked = engine(on, files)
  const cmd = { tool: 'Bash', command: 'curl https://generativelanguage.googleapis.com/v1/x' }
  await $.tool.call(cmd)
  expect(asked.length).toBe(0)
  expect(JSON.parse(files[`${SB}/spend.json`])).toEqual({ month: MONTH, keys: { gemini: { calls: 1, usd: 0.05 } } })
  await $.tool.call(cmd)
  expect(asked.length).toBe(0)
  const third = await $.tool.call(cmd)
  expect(asked.length).toBe(1)
  expect(JSON.stringify(third)).toMatch(/paid-guard/)
})

test('last month spend does not count', async ($, on) => {
  const files: Record<string, string> = {
    [`${SB}/spend-policy.json`]: JSON.stringify({ gemini: { mode: 'cap', monthlyUsd: 1 } }),
    [`${SB}/spend.json`]: JSON.stringify({ month: '2000-01', keys: { gemini: { calls: 99, usd: 99 } } }),
  }
  const asked = engine(on, files)
  await $.tool.call({ tool: 'Bash', command: 'curl https://generativelanguage.googleapis.com/v1/x' })
  expect(asked.length).toBe(0)
  expect(JSON.parse(files[`${SB}/spend.json`]).keys.gemini.calls).toBe(1)
})

test('aws always asks', async ($, on) => {
  const asked = engine(on, {})
  await $.tool.call({ tool: 'Bash', command: 'aws ec2 terminate-instances --instance-ids i-1' })
  expect(asked.length).toBe(1)
})

test('openrouter with a limit on the key runs, checked at most every 10 min', async ($, on) => {
  const fetched: string[] = []
  const asked = engine(on, off(), { fetched, env: { OPENROUTER_API_KEY: 'sk-test' }, body: { data: { limit: 20, limit_remaining: 12.5 } } })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(fetched).toEqual(['https://openrouter.ai/api/v1/key {"Authorization":"Bearer sk-test"}'])
  expect(asked.length).toBe(0)
})

test('openrouter asks when the limit is nearly spent', async ($, on) => {
  const asked = engine(on, off(), { env: { OPENROUTER_API_KEY: 'sk-test' }, body: { data: { limit: 10, limit_remaining: 0.5 } } })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/\$0\.50 of its limit is left/)
})

test('openrouter key with no limit set asks and names why, without the key', async ($, on) => {
  const asked = engine(on, off(), { keychain: { OPENROUTER_API_KEY: 'sk-secret-from-keychain' }, body: { data: { limit: null, limit_remaining: null } } })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/no credit limit set on openrouter\.ai/)
  expect(asked[0]).not.toMatch(/sk-secret/)
})

const KEY = 'https://openrouter.ai/api/v1/key'
const CREDITS = 'https://openrouter.ai/api/v1/credits'

test('openrouter key with no limit runs on prepaid account credit', async ($, on) => {
  const fetched: string[] = []
  const asked = engine(on, off(), { fetched, env: { OPENROUTER_API_KEY: 'sk-test' }, bodies: {
    [KEY]: { data: { limit: null, limit_remaining: null } },
    [CREDITS]: { data: { total_credits: 25, total_usage: 3.75 } },
  } })
  await $.tool.call({ tool: 'Bash', command: 'python3 jev.py ask --preset p-route x' })
  expect(asked.length).toBe(0)
  expect(fetched.map(f => f.split(' ')[0])).toEqual([KEY, CREDITS])
})

test('openrouter key with no limit and spent credit asks', async ($, on) => {
  const asked = engine(on, off(), { env: { OPENROUTER_API_KEY: 'sk-test' }, bodies: {
    [KEY]: { data: { limit: null, limit_remaining: null } },
    [CREDITS]: { data: { total_credits: 10, total_usage: 10 } },
  } })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/no prepaid credit left/)
})

test('openrouter prepaid credit nearly gone asks', async ($, on) => {
  const asked = engine(on, off(), { env: { OPENROUTER_API_KEY: 'sk-test' }, bodies: {
    [KEY]: { data: { limit: null, limit_remaining: null } },
    [CREDITS]: { data: { total_credits: 10, total_usage: 9.6 } },
  } })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/\$0\.40 of its limit is left/)
})

test('no key saved anywhere means no cap confirmed', async ($, on) => {
  const fetched: string[] = []
  const asked = engine(on, off(), { fetched })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(fetched.length).toBe(0)
  expect(asked[0]).toMatch(/no OPENROUTER_API_KEY saved/)
})

test('bland prepaid balance with no auto recharge runs', async ($, on) => {
  const asked = engine(on, {}, { env: { BLAND_API_KEY: 'org_test' }, body: { billing: { current_balance: 30 } } })
  await $.tool.call({ tool: 'mcp__plugin_bland_bland__send_sms' })
  expect(asked.length).toBe(0)
})

test('bland with auto recharge on asks', async ($, on) => {
  const asked = engine(on, {}, { env: { BLAND_API_KEY: 'org_test' }, body: { billing: { current_balance: 30, refill_to: 50 } } })
  await $.tool.call({ tool: 'mcp__plugin_bland_bland__send_sms' })
  expect(asked[0]).toMatch(/auto recharge is on/)
})

test('a limit check that never answers times out and asks', async ($, on) => {
  const asked: string[] = []
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : e.name === 'BLAND_API_KEY' ? 'org_test' : undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('fs.write', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/p' }))
  on('session.id', () => ({ value: 's' }))
  on('clock.sleep', () => ({ value: undefined }))
  on('http.fetch', () => new Promise(() => {}))
  on('tool.call', (_, e) => {
    if (e.tool === 'AskUserQuestion') { asked.push(JSON.stringify(e)); return { deny: 'no one here' } }
    return { result: {} }
  })
  const ran = await $.tool.call({ tool: 'mcp__plugin_bland_bland__send_call' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/bland limit check did not answer/)
  expect(JSON.stringify(ran)).toMatch(/paid-guard: Kenneth did not allow/)
})

test('a failing home lookup never holds a free call, and a paid one stays held naming why', async ($, on) => {
  on('tool.call', (_, e) => (e.tool === 'AskUserQuestion' ? { deny: 'no one here' } : { result: {} }))
  on('env.get', () => ({ deny: 'env read failed' }))
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'git status --short | wc -l' } as any))).not.toMatch(/paid-guard/)
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'bland call send --task x' } as any))).toMatch(/guard failed \(\w+/)
})

test('Local only refuses OpenRouter without asking, and lets Jev runs through to Ollama', async ($, on) => {
  const fetched: string[] = []
  const asked = engine(on, {}, { fetched, env: { OPENROUTER_API_KEY: 'sk-test' } })
  expect(JSON.stringify(await $.tool.call({ tool: 'mcp__openrouter__send-message' }))).toMatch(/Local only is on/)
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'curl -s https://openrouter.ai/api/v1/chat/completions -d @x' } as any))).toMatch(/Local only is on/)
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'python3 jev.py ask --preset crowd-ab.json --input i.jsonl' } as any))).not.toMatch(/paid-guard/)
  expect(asked.length).toBe(0)
  expect(fetched.length).toBe(0)
})

test('Local only saved off goes back to the spend policy', async ($, on) => {
  const asked = engine(on, { [`${SB}/testing/profiles.json`]: JSON.stringify({ localOnly: false, profiles: [] }) }, { keychain: { OPENROUTER_API_KEY: 'sk-x' }, body: { data: { limit: null, limit_remaining: null } } })
  await $.tool.call({ tool: 'mcp__openrouter__send-message' })
  expect(asked.length).toBe(1)
})
