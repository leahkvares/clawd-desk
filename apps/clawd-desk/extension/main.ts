import { asJson, defineExtension, json, type Device } from '@bridgething/extension';
import { join } from 'node:path';
import { STATUSLINE_COMMAND, type DeviceToDesktop, type Limit, type Session, type Snapshot } from '../src/shared.ts';
import { AccountUsage, type AccountRead } from './account.ts';
import { claudeDirs, coworkDirs } from './paths.ts';
import { installBridge, readStatus, type StatusRead } from './statusline.ts';
import { dayKey, projectName, Transcripts, type SessionRecord } from './transcripts.ts';

const SCAN_MS = 4_000;
const HEARTBEAT_MS = 30_000;
// a line written this recently means claude is busy whatever the line was
const HOT_MS = 20_000;
// a tool call or a prompt with no answer yet, this recently, still counts as working
const PENDING_MS = 10 * 60_000;
const DAYS_KEPT = 371;
const MAX_SESSIONS = 8;

let timer: ReturnType<typeof setTimeout> | undefined;
let stopped = false;

defineExtension({
  start(ctx) {
    const transcripts = new Transcripts(
      [
        ...claudeDirs().map(dir => ({ dir: join(dir, 'projects'), source: 'code' as const })),
        ...coworkDirs().map(dir => ({ dir, source: 'cowork' as const })),
      ],
      msg => ctx.log.warn(msg),
    );
    let status: StatusRead | null = null;
    const account = new AccountUsage(ctx.webapp.version, (level, msg) => ctx.log[level](msg));
    let current: Snapshot | null = null;
    let lastBody = '';
    let lastSentAt = 0;

    const sendTo = (device: Device) => {
      if (current && device.connected && device.active) device.send(json(current));
    };

    ctx.on('device', event => {
      if (event.type === 'disconnected') return;
      sendTo(event.device);
    });

    ctx.on('message', (device, message) => {
      const payload = asJson<DeviceToDesktop>(message);
      if (payload?.type === 'hello') sendTo(device);
    });

    // turning the option on should not wait out a poll interval
    ctx.on('config', (_device, key, value) => {
      if (key === 'account_usage' && value === 'true') void account.poll(true, true);
    });

    const tick = async () => {
      if (stopped) return;
      try {
        await transcripts.scan();
        status = await readStatus();
        const live = ctx.devices.filter(d => d.connected);
        // only spend the endpoint's tight budget while some car thing wants it
        await account.poll(live.some(d => d.config.account_usage === 'true'));
        const idleMinutes = idleWindow(live.map(d => d.config.idle_minutes));
        current = snapshot(transcripts, status, account.current, idleMinutes);
        const body = JSON.stringify({ ...current, generatedAt: 0 });
        // sessions age into idle on their own, so a quiet desk still needs the heartbeat
        const now = Date.now();
        if (body !== lastBody || now - lastSentAt > HEARTBEAT_MS) {
          lastBody = body;
          lastSentAt = now;
          ctx.broadcast(json(current));
        }
      } catch (err) {
        ctx.log.error(`scan failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
      }
      if (!stopped) timer = setTimeout(tick, SCAN_MS);
    };

    ctx.log.info('clawd-desk is watching claude transcripts');
    void installBridge(msg => ctx.log.warn(msg)).then(tick);
  },
  stop() {
    stopped = true;
    clearTimeout(timer);
  },
});

function idleWindow(values: (string | undefined)[]): number {
  for (const v of values) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 30;
}

// each window comes from whichever source read it most recently
function pick(
  statusline: Limit | null,
  statuslineAt: number | null,
  fromAccount: Limit | null,
  accountAt: number | null,
): { limit: Limit | null; at: number | null; source: 'statusline' | 'account' | null } {
  if (fromAccount && (!statusline || (accountAt ?? 0) >= (statuslineAt ?? 0)))
    return { limit: fromAccount, at: accountAt, source: 'account' };
  if (statusline) return { limit: statusline, at: statuslineAt, source: 'statusline' };
  return { limit: null, at: null, source: null };
}

function snapshot(transcripts: Transcripts, status: StatusRead, account: AccountRead, idleMinutes: number): Snapshot {
  const now = Date.now();
  const sessions: Session[] = [];
  for (const record of transcripts.sessions.values()) {
    const session = describe(record, status, now, idleMinutes);
    if (session) sessions.push(session);
  }
  sessions.sort((a, b) => (a.state === b.state ? b.lastActive - a.lastActive : a.state === 'working' ? -1 : 1));

  const cutoff = dayKey(now - DAYS_KEPT * 86_400_000);
  const days = [...transcripts.days.values()].filter(d => d.d >= cutoff).sort((a, b) => (a.d < b.d ? -1 : 1));

  return {
    type: 'snapshot',
    v: 1,
    generatedAt: now,
    today: dayKey(now),
    tzOffset: new Date(now).getTimezoneOffset(),
    limits: (() => {
      const five = pick(status.fiveHour, status.fiveHourAt, account.fiveHour, account.fetchedAt);
      const seven = pick(status.sevenDay, status.sevenDayAt, account.sevenDay, account.fetchedAt);
      const newest = (five.at ?? 0) >= (seven.at ?? 0) ? five : seven;
      return {
        fiveHour: five.limit,
        sevenDay: seven.limit,
        updatedAt: newest.at,
        source: newest.source,
        account: account.state,
      };
    })(),
    bridge: { seen: status.seen, command: STATUSLINE_COMMAND },
    sessions: sessions.slice(0, MAX_SESSIONS),
    days,
    lastActivity: transcripts.lastActivity,
  };
}

function describe(record: SessionRecord, status: StatusRead, now: number, idleMinutes: number): Session | null {
  if (!record.seenMessage) return null;
  const lastActive = Math.max(record.mtimeMs, record.subMtimeMs);
  const age = now - lastActive;
  const pending = record.lastKind === 'tool' || record.lastKind === 'user';
  const working = age < HOT_MS || (pending && age < PENDING_MS);
  if (!working && age > idleMinutes * 60_000) return null;

  const live = status.bySession.get(record.id);
  const contextTokens = live?.contextTokens ?? record.contextTokens;
  // transcripts do not say which context size a session runs with; past 200k it has to be the 1m window
  const contextSize =
    live?.contextSize ?? (contextTokens === null ? null : contextTokens > 200_000 ? 1_000_000 : 200_000);
  const contextPct =
    live?.contextPct ??
    (contextTokens !== null && contextSize ? Math.min(100, (contextTokens * 100) / contextSize) : null);
  const project = projectName(record.cwd, record.source === 'cowork' ? 'cowork' : 'session');

  return {
    id: record.id,
    title: live?.title ?? record.customTitle ?? record.summary ?? record.firstPrompt ?? project,
    project,
    source: record.source,
    model: live?.model ?? record.model,
    state: working ? 'working' : 'idle',
    lastActive,
    contextTokens,
    contextSize,
    contextPct,
    costUsd: live?.costUsd ?? null,
  };
}
