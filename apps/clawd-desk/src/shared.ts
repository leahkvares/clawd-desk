// wire format between the desktop extension and the device webapp. both halves import this file.

export type Limit = {
  pct: number;
  // unix ms
  resetsAt: number | null;
};

// where the account usage poll stands: off, working, or why it is not
export type AccountState = 'off' | 'ok' | 'no-login' | 'expired' | 'rate-limited' | 'error';

export type LimitSource = 'statusline' | 'account';

export type SessionState = 'working' | 'idle';

export type Session = {
  id: string;
  title: string;
  project: string;
  source: 'code' | 'cowork';
  model: string | null;
  state: SessionState;
  // unix ms of the last transcript write
  lastActive: number;
  contextTokens: number | null;
  contextSize: number | null;
  contextPct: number | null;
  costUsd: number | null;
};

export type Day = {
  // local yyyy-mm-dd on the desktop
  d: string;
  in: number;
  out: number;
  cw: number;
  cr: number;
  // assistant responses
  n: number;
  // user prompts
  p: number;
  // tokens per model label
  m: Record<string, number>;
};

export type Snapshot = {
  type: 'snapshot';
  v: 1;
  generatedAt: number;
  // desktop local date and Date#getTimezoneOffset, since the car thing's own clock zone may differ
  today: string;
  tzOffset: number;
  limits: {
    fiveHour: Limit | null;
    sevenDay: Limit | null;
    // when the numbers shown were last read, from whichever source supplied them
    updatedAt: number | null;
    source: LimitSource | null;
    account: AccountState;
  };
  bridge: {
    // true once a statusline bridge file has ever been seen
    seen: boolean;
    command: string;
  };
  sessions: Session[];
  days: Day[];
  lastActivity: number | null;
};

export type DeviceToDesktop = { type: 'hello' };

export const PANELS = [
  { id: 'statusline', label: 'status line', size: 1, hint: 'model, context, 5h and weekly in one cli-style line' },
  { id: 'five_hour', label: '5-hour limit', size: 1, hint: 'progress bar for the rolling 5 hour window' },
  { id: 'weekly', label: 'weekly limit', size: 1, hint: 'progress bar for the 7 day window' },
  { id: 'context', label: 'context window', size: 1, hint: 'context used by the latest session; tap to cycle' },
  { id: 'sessions', label: 'sessions', size: 2, hint: 'sessions running right now' },
  { id: 'tokens', label: 'daily tokens', size: 2, hint: 'tokens per day over 30/60/90 days; tap to cycle' },
  { id: 'activity', label: 'activity', size: 2, hint: 'contributions-style graph of active days' },
  { id: 'models', label: 'models', size: 2, hint: 'which models you use, by tokens' },
] as const;

export type PanelId = (typeof PANELS)[number]['id'];

export const DEFAULT_LAYOUT: PanelId[] = [
  'statusline',
  'five_hour',
  'weekly',
  'context',
  'sessions',
  'tokens',
  'activity',
  'models',
];

export const LAYOUT_DOC = 'layout';

export function parseLayout(raw: string | null | undefined): PanelId[] {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const parsed = JSON.parse(raw) as { panels?: unknown };
    if (!Array.isArray(parsed.panels)) return DEFAULT_LAYOUT;
    const known = new Set<string>(PANELS.map(p => p.id));
    const seen = new Set<string>();
    const out: PanelId[] = [];
    for (const id of parsed.panels) {
      if (typeof id === 'string' && known.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id as PanelId);
      }
    }
    return out;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export const STATUSLINE_COMMAND = '~/.claude/clawd-desk/statusline.sh';
