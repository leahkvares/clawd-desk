import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import type { AccountState, Limit } from '../src/shared.ts';
import { claudeDirs } from './paths.ts';

// anthropic's account usage endpoint is undocumented. community tools agree on this shape, and it
// throttles hard, so poll rarely and back off on 429 instead of retrying.
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const KEYCHAIN_SERVICE = 'Claude Code-credentials';
// always here on macOS; an absolute path keeps the run permission to this one binary
const SECURITY = '/usr/bin/security';
const POLL_MS = 5 * 60_000;
const BACKOFF_MS = [10 * 60_000, 20 * 60_000, 30 * 60_000];
const TIMEOUT_MS = 15_000;

export type AccountRead = {
  state: AccountState;
  fiveHour: Limit | null;
  sevenDay: Limit | null;
  // when the numbers were fetched
  fetchedAt: number | null;
};

type Token = { accessToken: string; expiresAt: number | null };

export class AccountUsage {
  private read: AccountRead = { state: 'off', fiveHour: null, sevenDay: null, fetchedAt: null };
  private nextAt = 0;
  private failures = 0;
  private inFlight = false;

  constructor(
    private readonly version: string,
    private readonly log: (level: 'info' | 'warn', msg: string) => void,
  ) {}

  get current(): AccountRead {
    return this.read;
  }

  // called on every scan tick; does nothing until the poll interval has passed
  async poll(enabled: boolean, force = false): Promise<boolean> {
    if (!enabled) {
      const changed = this.read.state !== 'off';
      this.read = { state: 'off', fiveHour: null, sevenDay: null, fetchedAt: null };
      this.nextAt = 0;
      this.failures = 0;
      return changed;
    }
    const now = Date.now();
    if (this.inFlight || (!force && now < this.nextAt)) return false;
    this.inFlight = true;
    const before = JSON.stringify(this.read);
    try {
      await this.fetchOnce(now);
    } catch (err) {
      this.log('warn', `account usage failed: ${String(err)}`);
      this.backoff('error');
    } finally {
      this.inFlight = false;
    }
    return JSON.stringify(this.read) !== before;
  }

  private async fetchOnce(now: number) {
    const token = await readToken();
    if (!token) {
      this.fail('no-login', POLL_MS);
      return;
    }
    // never refresh it ourselves: refresh tokens are single use and claude code would lose its login
    if (token.expiresAt !== null && token.expiresAt <= now) {
      this.fail('expired', POLL_MS);
      return;
    }
    let res: Response;
    try {
      res = await fetch(USAGE_URL, {
        headers: {
          Authorization: `Bearer ${token.accessToken}`,
          'anthropic-beta': 'oauth-2025-04-20',
          'anthropic-version': '2023-06-01',
          Accept: 'application/json',
          'User-Agent': `clawd-desk/${this.version} (bridgething)`,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      this.log('warn', `account usage request failed: ${String(err)}`);
      this.backoff('error');
      return;
    }
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel();
      this.fail('expired', POLL_MS);
      return;
    }
    if (res.status === 429) {
      await res.body?.cancel();
      this.log('warn', 'account usage is rate limited; backing off');
      this.backoff('rate-limited');
      return;
    }
    if (!res.ok) {
      await res.body?.cancel();
      this.log('warn', `account usage answered ${res.status}`);
      this.backoff('error');
      return;
    }
    let body: UsageJson;
    try {
      body = (await res.json()) as UsageJson;
    } catch {
      this.backoff('error');
      return;
    }
    const fiveHour = window(body.five_hour, now);
    const sevenDay = window(body.seven_day, now);
    if (!fiveHour && !sevenDay) {
      this.log('warn', 'account usage had no five_hour or seven_day window; the endpoint may have changed');
      this.backoff('error');
      return;
    }
    if (this.read.state !== 'ok') this.log('info', 'reading limits from your claude account');
    this.read = { state: 'ok', fiveHour, sevenDay, fetchedAt: now };
    this.failures = 0;
    this.nextAt = now + POLL_MS;
  }

  // keep the last good numbers on a transient failure; the panel shows how old they are
  private backoff(state: AccountState) {
    const delay = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)]!;
    this.failures += 1;
    this.nextAt = Date.now() + delay;
    this.read = { ...this.read, state };
  }

  private fail(state: AccountState, retryIn: number) {
    this.read = { state, fiveHour: null, sevenDay: null, fetchedAt: null };
    this.nextAt = Date.now() + retryIn;
  }
}

function window(raw: UsageWindow | null | undefined, now: number): Limit | null {
  if (!raw || typeof raw.utilization !== 'number' || !Number.isFinite(raw.utilization)) return null;
  const parsed = typeof raw.resets_at === 'string' ? Date.parse(raw.resets_at) : NaN;
  const resetsAt = Number.isFinite(parsed) ? parsed : null;
  if (resetsAt !== null && resetsAt <= now) return { pct: 0, resetsAt: null };
  return { pct: Math.max(0, raw.utilization), resetsAt };
}

async function readToken(): Promise<Token | null> {
  try {
    const fromEnv = process.env.CLAUDE_CODE_OAUTH_TOKEN;
    if (fromEnv) return { accessToken: fromEnv, expiresAt: null };
  } catch {
    // not granted
  }
  if (process.platform === 'darwin') {
    const raw = await keychain();
    const token = raw ? parseCredentials(raw) : null;
    if (token) return token;
  }
  for (const dir of claudeDirs()) {
    try {
      const token = parseCredentials(await readFile(join(dir, '.credentials.json'), 'utf8'));
      if (token) return token;
    } catch {
      // no file here
    }
  }
  return null;
}

type DenoCommand = new (
  cmd: string,
  opts: { args: string[]; stdout: 'piped'; stderr: 'null'; clearEnv: boolean; signal: AbortSignal },
) => { output(): Promise<{ success: boolean; stdout: Uint8Array }> };

// Deno.Command rather than node:child_process, whose shim reads env vars the manifest does not grant
async function keychain(): Promise<string | null> {
  const Command = (globalThis as { Deno?: { Command?: DenoCommand } }).Deno?.Command;
  if (!Command) return null;
  try {
    const out = await new Command(SECURITY, {
      args: ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'],
      stdout: 'piped',
      stderr: 'null',
      clearEnv: true,
      signal: AbortSignal.timeout(10_000),
    }).output();
    return out.success ? new TextDecoder().decode(out.stdout).trim() || null : null;
  } catch {
    return null;
  }
}

function parseCredentials(raw: string): Token | null {
  try {
    const data = JSON.parse(raw) as { claudeAiOauth?: { accessToken?: unknown; expiresAt?: unknown } };
    const oauth = data.claudeAiOauth;
    if (!oauth || typeof oauth.accessToken !== 'string' || !oauth.accessToken) return null;
    const exp = typeof oauth.expiresAt === 'number' && Number.isFinite(oauth.expiresAt) ? oauth.expiresAt : null;
    // expiresAt is epoch ms; tolerate seconds in case that changes
    return { accessToken: oauth.accessToken, expiresAt: exp === null ? null : exp < 1e12 ? exp * 1000 : exp };
  } catch {
    return null;
  }
}

type UsageWindow = { utilization?: unknown; resets_at?: unknown };
type UsageJson = { five_hour?: UsageWindow | null; seven_day?: UsageWindow | null };
