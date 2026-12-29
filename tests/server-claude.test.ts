// The real server with a stand-in `claude` program (tests/fixtures/fake-claude.mjs): linking status,
// what is sent to Claude, what comes back, and every way it can fail.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildAdviceRequest } from '../src/core/planning/advice.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { missingServerFeatures } from '../src/core/shared/serverFeatures.ts';

const dir = mkdtempSync(join(tmpdir(), 'jardin-claude-test-'));
const port = 20000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}/api/`;
const modeFile = join(dir, 'mode');
const logFile = join(dir, 'calls.jsonl');
let proc: ChildProcess;

const setMode = (m: string) => writeFileSync(modeFile, m);
const calls = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const get = async (p: string) => {
  const r = await fetch(base + p);
  return { status: r.status, body: await r.json() };
};
const post = async (p: string, b: unknown) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json() };
};

const site = { ...sampleGarden(new Date(2026, 10, 9)).site, lastFrost: '03-16', firstFrost: '11-23' };
const request = () =>
  buildAdviceRequest([{ bed: newBed({ widthFt: 4, lengthFt: 8, name: 'My private bed' }), sunAt: () => 7 }], [{ plantId: 'tomato' }, { plantId: 'lettuce' }], { site, season: 2027, notBefore: new Date(2026, 10, 9) }, 3, new Date(2026, 10, 9));

beforeAll(async () => {
  setMode('ok');
  const env: NodeJS.ProcessEnv = {
    ...process.env, DATA_DIR: dir, PORT: String(port),
    JARDIN_CLAUDE_BIN: resolve('tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_MODE_FILE: modeFile, FAKE_CLAUDE_LOG: logFile,
    // A stray API key in the environment must never reach Claude (it would turn subscription use into API billing).
    ANTHROPIC_API_KEY: 'sk-ant-test-not-real',
  };
  for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN', 'PUSHOVER_TOKEN', 'PUSHOVER_USER', 'JARDIN_CLAUDE_USE_API_KEY']) delete env[k];
  proc = spawn(process.execPath, ['server/index.ts'], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + 'health')).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}, 20000);

afterAll(() => {
  proc?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe('linking Claude', () => {
  it('advertises the feature, so a stale server is noticed', async () => {
    const { body } = await get('health');
    expect(body.features).toContain('plan-advice');
    expect(missingServerFeatures(body)).toEqual([]);
  });

  it('reports a subscription sign-in without revealing who is signed in', async () => {
    const { status, body } = await get('claude/status?refresh=1');
    expect(status).toBe(200);
    expect(body).toMatchObject({ available: true, method: 'subscription', plan: 'pro' });
    expect(body.message).toMatch(/Claude account/);
    const text = JSON.stringify(body);
    expect(text).not.toContain('someone@example.com');
    expect(text).not.toContain('Org');
  });

  it('says so when Claude Code is not signed in, and refuses to plan', async () => {
    setMode('signedout');
    const st = await get('claude/status?refresh=1');
    expect(st.body).toMatchObject({ available: false, reason: 'not-signed-in' });
    expect(st.body.message).toMatch(/sign in/i);
    const r = await post('plan/advise', { request: request() });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('not-signed-in');
    setMode('ok');
    expect((await get('claude/status?refresh=1')).body.available).toBe(true);
  });
});

describe('asking Claude to plan', () => {
  it('returns Claude’s numbers and suggestions, checked', async () => {
    const { status, body } = await post('plan/advise', { request: request() });
    expect(status).toBe(200);
    const a = body.advice;
    expect(a.source).toBe('claude');
    expect(a.summary).toBe('A balanced plan.');
    expect(a.quantities.tomato).toEqual({ plants: 3, reason: 'Right for 3' });
    expect(a.quantities.lettuce.plants).toBe(3);
    expect(a.suggestions).toHaveLength(3);
    const offered = new Set(request().candidates);
    for (const s of a.suggestions) expect(offered.has(s.plantId)).toBe(true);
  });

  it('runs claude with no tools, no settings and no saved session, in a scratch folder', async () => {
    const run = calls().filter((c) => !c.args.includes('auth')).pop();
    expect(run).toBeTruthy();
    const { args } = run;
    expect(args).toContain('-p');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    for (const flag of ['--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands']) expect(args).toContain(flag);
    expect(args[args.indexOf('--output-format') + 1]).toBe('json');
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1]).required).toContain('quantities');
    expect(run.cwd.toLowerCase()).toContain('jardin-claude');
  });

  it('sends garden facts only — no bed names, and never an API key', async () => {
    for (const c of calls()) expect(c.apiKeySeen).toBeNull();
    const run = calls().filter((c) => !c.args.includes('auth')).pop();
    const prompt = JSON.parse(run.stdin);
    expect(Object.keys(prompt).sort()).toEqual(['beds', 'candidates', 'firstFallFrost', 'household', 'lastSpringFrost', 'picks', 'season', 'today', 'totalEmptySquares']);
    expect(run.stdin).not.toContain('My private bed');
    expect(prompt.household).toBe(3);
    expect(prompt.beds).toEqual([{ bed: 1, size: '4x8 ft', emptySquares: 32, avgDirectSunHours: 7, soil: 'raised-mix' }]);
  });

  it('keeps only sensible parts of a bad answer', async () => {
    setMode('garbage');
    const { status, body } = await post('plan/advise', { request: request() });
    expect(status).toBe(200);
    const a = body.advice;
    expect(a.quantities.tomato.plants).toBe(32); // 99999 clamped to what the bed holds
    expect(a.quantities.lettuce.reason).toMatch(/built-in/); // missing: the estimate stands in
    expect(a.suggestions).toEqual([]); // rosemary (perennial), ghost and a pick are all dropped
    expect(a.summary.length).toBe(400);
    expect(a.note).toMatch(/left out/);
    setMode('ok');
  });

  it('passes on Claude’s own error message (a usage limit, say)', async () => {
    setMode('error');
    const { status, body } = await post('plan/advise', { request: request() });
    expect(status).toBe(502);
    expect(body.error).toMatch(/usage limit/);
    setMode('ok');
  });

  it('copes with output that is not JSON at all', async () => {
    setMode('notjson');
    const { status, body } = await post('plan/advise', { request: request() });
    expect(status).toBe(502);
    expect(body.error).toMatch(/didn.t answer/);
    setMode('ok');
  });

  it('refuses a malformed request before spending anything', async () => {
    const before = calls().length;
    for (const bad of [{}, { request: null }, { request: { ...request(), picks: [] } }, { request: { ...request(), frost: { last: 'x', first: 'y' } } }]) {
      const r = await post('plan/advise', bad);
      expect(r.status).toBe(400);
    }
    expect(calls().length).toBe(before);
  });
});
