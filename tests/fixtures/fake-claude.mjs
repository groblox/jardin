// A stand-in for the `claude` program, for the server tests. The mode is read from the file named by
// FAKE_CLAUDE_MODE_FILE on every run, so a test can change it without restarting the server; each run
// is appended to FAKE_CLAUDE_LOG (args, stdin, whether an API key reached it).
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const mode = process.env.FAKE_CLAUDE_MODE_FILE && existsSync(process.env.FAKE_CLAUDE_MODE_FILE) ? readFileSync(process.env.FAKE_CLAUDE_MODE_FILE, 'utf8').trim() : 'ok';
const stdin = await new Promise((resolve) => {
  let s = '';
  process.stdin.on('data', (d) => (s += d));
  process.stdin.on('end', () => resolve(s));
  process.stdin.on('error', () => resolve(s));
});
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, stdin, apiKeySeen: process.env.ANTHROPIC_API_KEY ?? null, cwd: process.cwd() }) + '\n');
const out = (o) => process.stdout.write(JSON.stringify(o));

if (args[0] === 'auth') {
  if (mode === 'signedout') {
    out({ loggedIn: false });
    process.exit(1);
  }
  out({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro', email: 'someone@example.com', orgName: 'Someone’s Org' });
  process.exit(0);
}

const base = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0 };
if (mode === 'error') out({ ...base, subtype: 'success', is_error: true, result: 'You’ve hit your usage limit. It resets at 5pm.' });
else if (mode === 'notjson') process.stdout.write('hello');
else if (mode === 'garbage') out({ ...base, structured_output: { summary: '<script>alert(1)</script>' + 'x'.repeat(2000), quantities: [{ id: 'nope', plants: 5, reason: 'x' }, { id: 'tomato', plants: 99999, reason: 'lots' }], suggestions: [{ id: 'rosemary', plants: 2, reason: 'perennial' }, { id: 'ghost', plants: 1, reason: 'x' }, { id: 'tomato', plants: 1, reason: 'a pick' }] } });
else {
  // The prompt is the JSON the server built: answer 3 plants of each pick and suggest the first candidates.
  const q = JSON.parse(stdin);
  out({
    ...base,
    result: 'ok',
    structured_output: {
      summary: 'A balanced plan.',
      quantities: q.picks.map((p) => ({ id: p.id, plants: 3, reason: `Right for ${q.household}` })),
      suggestions: q.candidates.slice(0, 3).map((c) => ({ id: c.id, plants: 4, reason: `Suits ${c.name}` })),
    },
  });
}
