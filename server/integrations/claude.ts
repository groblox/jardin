// Claude, through the `claude` command-line program the gardener has signed in to with their own Claude
// account (the subscription). Jardin stores no key or login of its own and talks to nothing else.
//
// Each question runs `claude -p` once: no tools, no settings, hooks, plugins or MCP servers, no saved
// session, in an empty scratch folder — so Claude sees only the prompt Jardin builds, can't touch any
// file, and the run doesn't pick up the gardener's own Claude Code setup.
//
// An ANTHROPIC_API_KEY in the environment would make the program bill the API instead of the
// subscription; it is removed for these runs unless JARDIN_CLAUDE_USE_API_KEY=1.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../config.ts';
import { HttpError, messageOf } from '../http/errors.ts';

const MAX_OUTPUT = 5_000_000;
const WORK_DIR = join(tmpdir(), 'jardin-claude');

export interface ClaudeStatus {
  available: boolean;
  /** Why not, when it isn't. */
  reason?: 'not-installed' | 'not-signed-in' | 'error';
  /** Signed in with a Claude account (the subscription) or an API login. */
  method?: 'subscription' | 'api';
  /** The subscription's plan, e.g. "pro" or "max". */
  plan?: string;
  model: string;
  message: string;
}

/** What `claude -p --output-format json` prints. */
interface Answer {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
}

const fail = (message: string, status: number, extra?: Record<string, unknown>) => new HttpError(status, message, extra);

export type Claude = ReturnType<typeof createClaude>;

export function createClaude(config: Config['claude']) {
  function childEnv(): NodeJS.ProcessEnv {
    const env = { ...process.env };
    if (!config.useApiKey) {
      delete env.ANTHROPIC_API_KEY;
      delete env.ANTHROPIC_AUTH_TOKEN;
    }
    return env;
  }

  function run(args: string[], input: string | null, timeoutMs: number): Promise<{ code: number | null; out: string; err: string }> {
    const [cmd, pre] = /\.(c?js|mjs|ts)$/i.test(config.bin) ? [process.execPath, [config.bin]] : [config.bin, []];
    return mkdir(WORK_DIR, { recursive: true }).then(
      () =>
        new Promise((resolve, reject) => {
          const child = spawn(cmd, [...pre, ...args], { cwd: WORK_DIR, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
          let out = '';
          let err = '';
          let over = false;
          const timer = setTimeout(() => {
            child.kill();
            reject(fail('Claude took too long to answer. Try again.', 504));
          }, timeoutMs);
          child.stdout.on('data', (d: Buffer) => {
            out += d;
            if (out.length > MAX_OUTPUT && !over) {
              over = true;
              child.kill();
            }
          });
          child.stderr.on('data', (d: Buffer) => {
            if (err.length < 4000) err += d;
          });
          child.on('error', (e: NodeJS.ErrnoException) => {
            clearTimeout(timer);
            reject(e.code === 'ENOENT' ? fail('Claude Code isn’t installed on the computer running Jardin.', 503, { code: 'not-installed' }) : fail(`Couldn’t start Claude: ${e.message}`, 502));
          });
          child.on('close', (code) => {
            clearTimeout(timer);
            if (over) reject(fail('Claude’s answer was unexpectedly large.', 502));
            else resolve({ code, out, err });
          });
          child.stdin.on('error', () => {}); // a program that exits early closes the pipe
          child.stdin.end(input ?? '');
        }),
    );
  }

  let cached: { at: number; status: ClaudeStatus } | null = null;

  /** Whether Claude can be asked: the program is there and signed in. Cached for a minute. */
  async function claudeStatus(refresh = false): Promise<ClaudeStatus> {
    if (!refresh && cached && Date.now() - cached.at < 60_000) return cached.status;
    const status = await readStatus();
    cached = { at: Date.now(), status };
    return status;
  }

  async function readStatus(): Promise<ClaudeStatus> {
    try {
      const { out, err } = await run(['auth', 'status', '--json'], null, 15_000);
      let j: { loggedIn?: boolean; authMethod?: string; subscriptionType?: string } | null = null;
      try {
        j = JSON.parse(out);
      } catch {
        /* not JSON */
      }
      if (!j || typeof j !== 'object')
        return { available: false, reason: 'error', model: config.model, message: `Claude Code answered, but not in a way Jardin understands${err ? ` (${err.trim().slice(0, 120)})` : ''}.` };
      if (!j.loggedIn) return { available: false, reason: 'not-signed-in', model: config.model, message: 'Claude Code is installed but not signed in. Run `claude` in a terminal and sign in with your Claude account.' };
      const method = j.authMethod === 'claude.ai' ? 'subscription' : 'api';
      const plan = typeof j.subscriptionType === 'string' ? j.subscriptionType.slice(0, 20) : undefined;
      return {
        available: true, method, plan, model: config.model,
        message: method === 'subscription' ? `Signed in with your Claude account${plan ? ` (${plan} plan)` : ''}.` : 'Signed in to Claude Code with an API login (usage is billed to that account).',
      };
    } catch (e) {
      const reason = e instanceof HttpError && e.extra.code === 'not-installed' ? 'not-installed' : 'error';
      return { available: false, reason, model: config.model, message: messageOf(e).slice(0, 200) };
    }
  }

  let busy = false;

  /** One question to Claude, answered as JSON matching `schema`. One at a time. */
  async function askClaude(system: string, user: string, schema: object): Promise<unknown> {
    if (busy) throw fail('Claude is already working on another plan. Try again in a moment.', 429);
    busy = true;
    try {
      const args = [
        '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--system-prompt', system, '--model', config.model,
        '--tools', '', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources', '',
      ];
      const { out, err, code } = await run(args, user, config.timeoutMs);
      let j: Answer | Answer[] | undefined;
      try {
        j = JSON.parse(out);
      } catch {
        throw fail(`Claude didn’t answer${err ? `: ${err.trim().slice(0, 160)}` : code ? ` (exit ${code})` : ''}.`, 502);
      }
      if (Array.isArray(j)) j = j.find((e) => e?.type === 'result') ?? j[j.length - 1];
      if (!j || j.is_error || (j.subtype && j.subtype !== 'success')) {
        // Usage limits and sign-in problems come back as the result text.
        const why = typeof j?.result === 'string' ? j.result.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
        throw fail(why || 'Claude returned an error.', 502);
      }
      if (j.structured_output && typeof j.structured_output === 'object') return j.structured_output;
      if (typeof j.result === 'string') {
        try {
          return JSON.parse(j.result.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
        } catch {
          /* fall through */
        }
      }
      throw fail('Claude’s answer wasn’t in the expected form.', 502);
    } finally {
      busy = false;
    }
  }

  return { status: claudeStatus, ask: askClaude };
}
