import { addDays } from './format';
import { STATUSLINE_COMMAND, type Day, type Snapshot } from './shared';

// deterministic fake usage so ?demo renders the same screen every time
function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function demoSnapshot(now: number, working: boolean): Snapshot {
  const r = rand(7);
  const d = new Date(now);
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const days: Day[] = [];
  for (let i = 300; i >= 0; i--) {
    const key = addDays(today, -i);
    const weekend = [0, 6].includes(new Date(`${key}T12:00:00Z`).getUTCDay());
    if (r() < (weekend ? 0.55 : 0.12)) continue;
    const scale = (0.3 + r() * 1.2) * (i < 60 ? 1.6 : 1);
    const n = Math.round(20 + r() * 220 * scale);
    const io = Math.round(n * (600 + r() * 900));
    const cw = Math.round(n * 2400 * scale);
    const cr = Math.round(n * 38000 * scale);
    const total = io + cw + cr;
    const opus = i < 90 ? 0.55 + r() * 0.2 : 0.3;
    const haiku = 0.05 + r() * 0.08;
    const m: Record<string, number> = {
      [i < 90 ? 'Opus 5.5' : 'Opus 4.5']: Math.round(total * opus),
      'Sonnet 5.5': Math.round(total * (1 - opus - haiku)),
      'Haiku 5.5': Math.round(total * haiku),
    };
    if (i < 20 && r() < 0.5) m['Fable 5.2'] = Math.round(total * 0.1);
    days.push({ d: key, in: Math.round(io * 0.1), out: Math.round(io * 0.9), cw, cr, n, p: Math.round(n / 6), m });
  }
  return {
    type: 'snapshot',
    v: 1,
    generatedAt: now,
    today,
    tzOffset: d.getTimezoneOffset(),
    limits: {
      fiveHour: { pct: 37, resetsAt: now + (2 * 60 + 14) * 60_000 },
      sevenDay: { pct: 58, resetsAt: now + (3 * 24 + 7) * 3600_000 },
      updatedAt: now - 40_000,
      source: 'account',
      account: 'ok',
    },
    bridge: { seen: true, command: STATUSLINE_COMMAND },
    sessions: working
      ? [
          {
            id: 'a',
            title: 'clawd desk buddy for the car thing',
            project: 'clawd-desk',
            source: 'code',
            model: 'Opus 5.5',
            state: 'working',
            lastActive: now - 3_000,
            contextTokens: 84_200,
            contextSize: 200_000,
            contextPct: 42,
            costUsd: 3.21,
          },
          {
            id: 'b',
            title: 'refactor the billing webhooks',
            project: 'api',
            source: 'code',
            model: 'Sonnet 5.5',
            state: 'working',
            lastActive: now - 9_000,
            contextTokens: 151_000,
            contextSize: 200_000,
            contextPct: 75.5,
            costUsd: 1.08,
          },
          {
            id: 'c',
            title: 'weekly planning notes',
            project: 'cowork',
            source: 'cowork',
            model: 'Opus 5.5',
            state: 'idle',
            lastActive: now - 14 * 60_000,
            contextTokens: 22_500,
            contextSize: 200_000,
            contextPct: 11,
            costUsd: null,
          },
        ]
      : [],
    days,
    lastActivity: working ? now - 3_000 : now - 25 * 60_000,
  };
}
