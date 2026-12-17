import type { ReactNode } from 'react';
import { Spark } from './Clawd';
import {
  addDays,
  ago,
  clock,
  dayTotal,
  duration,
  monthName,
  pct,
  shortDate,
  tokens,
  weekday,
  weekdayClock,
} from './format';
import { PANELS, type AccountState, type Day, type Limit, type PanelId, type Session, type Snapshot } from './shared';

export type Range = 30 | 60 | 90;
export type Metric = 'all' | 'io';

export type PanelProps = {
  snap: Snapshot | null;
  // desktop wall clock in ms
  now: number;
  range: Range;
  metric: Metric;
  contextIndex: number;
  onCycleRange: () => void;
  onCycleContext: () => void;
};

const BODY_WIDTH = 448;
const MODEL_COLORS = ['#d97757', '#f0b49c', '#a3502f', '#9c9a92', '#6f6d66', '#4e4d48'];

export function panelSize(id: PanelId): 1 | 2 {
  return PANELS.find(p => p.id === id)?.size ?? 1;
}

export function Panel({ id, ...props }: PanelProps & { id: PanelId }) {
  switch (id) {
    case 'statusline':
      return <StatusLinePanel {...props} />;
    case 'five_hour':
      return <LimitPanel {...props} which="fiveHour" />;
    case 'weekly':
      return <LimitPanel {...props} which="sevenDay" />;
    case 'context':
      return <ContextPanel {...props} />;
    case 'sessions':
      return <SessionsPanel {...props} />;
    case 'tokens':
      return <TokensPanel {...props} />;
    case 'activity':
      return <ActivityPanel {...props} />;
    case 'models':
      return <ModelsPanel {...props} />;
  }
}

function Box({
  title,
  right,
  size,
  children,
  onTap,
}: {
  title: ReactNode;
  right?: ReactNode;
  size: 1 | 2;
  children: ReactNode;
  onTap?: () => void;
}) {
  return (
    <div className={`box s${size}`} onClick={onTap}>
      <div className="box-title">{title}</div>
      {right !== undefined && <div className="box-right">{right}</div>}
      <div className="box-body">{children}</div>
    </div>
  );
}

export function Bar({ value, cells = 32, mini = false }: { value: number | null; cells?: number; mini?: boolean }) {
  const on = value === null ? 0 : Math.round((Math.max(0, Math.min(100, value)) / 100) * cells);
  const hot = value !== null && value >= 90;
  return (
    <div className={`bar ${mini ? 'mini' : ''} ${hot ? 'hot' : ''}`}>
      {Array.from({ length: cells }, (_, i) => (
        <i key={i} className={i < on ? 'on' : ''} />
      ))}
    </div>
  );
}

function Waiting({ snap }: { snap: Snapshot | null }) {
  return <div className="empty-note">{snap ? 'nothing yet' : 'waiting for the desktop extension…'}</div>;
}

// --- status line ---------------------------------------------------------------------------

function StatusLinePanel({ snap, now }: PanelProps) {
  const session = snap?.sessions[0] ?? null;
  const limits = snap?.limits;
  return (
    <Box
      size={1}
      title={
        <>
          <b>❯</b> status line
        </>
      }
      right={snap ? clock(now, snap.tzOffset) : undefined}>
      {!snap ? (
        <Waiting snap={snap} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9, paddingTop: 2 }}>
          <div className="row ellipsis">
            <span className="orange">{session?.model ?? 'claude'}</span>
            <span className="dim">·</span>
            <span className="ellipsis soft grow">{session ? session.title : 'no session running'}</span>
            {session?.costUsd != null && <span className="muted">${session.costUsd.toFixed(2)}</span>}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Seg label="ctx" value={session?.contextPct ?? null} />
            <span className="dim">│</span>
            <Seg label="5h" value={limits?.fiveHour?.pct ?? null} />
            <span className="dim">│</span>
            <Seg label="7d" value={limits?.sevenDay?.pct ?? null} />
          </div>
        </div>
      )}
    </Box>
  );
}

export function MiniStatus({ snap }: { snap: Snapshot | null }) {
  const session = snap?.sessions[0] ?? null;
  return (
    <div className="row grow" style={{ gap: 8 }}>
      <Seg label="ctx" value={session?.contextPct ?? null} />
      <span className="dim">│</span>
      <Seg label="5h" value={snap?.limits.fiveHour?.pct ?? null} />
      <span className="dim">│</span>
      <Seg label="7d" value={snap?.limits.sevenDay?.pct ?? null} />
    </div>
  );
}

function Seg({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="row grow" style={{ gap: 6 }}>
      <span className="muted small">{label}</span>
      <div className="grow">
        <Bar value={value} cells={10} mini />
      </div>
      <span style={{ width: 34, textAlign: 'right' }}>{pct(value)}</span>
    </div>
  );
}

// --- limits --------------------------------------------------------------------------------

const ACCOUNT_NOTES: Partial<Record<AccountState, string>> = {
  'no-login': 'no claude code login found. run claude in a terminal and log in once',
  expired: 'your claude code login expired. open claude code once to refresh it',
  'rate-limited': 'anthropic is rate limiting usage checks; trying again in a few minutes',
  error: 'could not read your account usage; trying again in a few minutes',
};

function LimitPanel({ snap, now, which }: PanelProps & { which: 'fiveHour' | 'sevenDay' }) {
  const limit: Limit | null = snap?.limits[which] ?? null;
  const account: AccountState = snap?.limits.account ?? 'off';
  const title = which === 'fiveHour' ? '5-hour limit' : 'weekly limit';
  const resets =
    limit?.resetsAt && snap
      ? which === 'fiveHour'
        ? `resets in ${duration(limit.resetsAt - now)} · ${clock(limit.resetsAt, snap.tzOffset)}`
        : `resets ${weekdayClock(limit.resetsAt, snap.tzOffset)} · in ${duration(limit.resetsAt - now)}`
      : limit
        ? 'window reset; fills in with your next message'
        : '';
  const source = snap?.limits.source === 'account' ? 'account' : 'status line';
  // a failing poll keeps its last numbers; say so instead of hiding them
  const retrying = snap?.limits.source === 'account' && account !== 'ok' ? ' · stale' : '';
  const updated = snap?.limits.updatedAt ? `${source} · ${ago(now - snap.limits.updatedAt)}${retrying}` : undefined;
  return (
    <Box size={1} title={title} right={limit ? updated : undefined}>
      {!snap ? (
        <Waiting snap={snap} />
      ) : !limit ? (
        <div className="empty-note">
          {ACCOUNT_NOTES[account] ??
            (account === 'ok' ? (
              'your account reported no limit for this window'
            ) : snap.bridge.seen ? (
              'no limit data yet; claude code sends it after a reply on a pro or max plan'
            ) : (
              <span>
                turn on <code>limits from your claude account</code> in settings, or point claude code's statusLine at{' '}
                <code>{snap.bridge.command}</code>
              </span>
            ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
          <div className="row" style={{ gap: 14 }}>
            <span className="big" style={{ width: 70, color: limit.pct >= 90 ? 'var(--red)' : undefined }}>
              {pct(limit.pct)}
            </span>
            <div className="grow">
              <Bar value={limit.pct} cells={28} />
            </div>
          </div>
          <div className="muted small ellipsis">{resets}</div>
        </div>
      )}
    </Box>
  );
}

// --- context -------------------------------------------------------------------------------

function ContextPanel({ snap, contextIndex, onCycleContext }: PanelProps) {
  const sessions = snap?.sessions.filter(s => s.contextTokens !== null) ?? [];
  const session: Session | null = sessions.length ? sessions[contextIndex % sessions.length]! : null;
  return (
    <Box
      size={1}
      title="context window"
      right={sessions.length > 1 ? `${(contextIndex % sessions.length) + 1}/${sessions.length} · tap` : undefined}
      onTap={onCycleContext}>
      {!session ? (
        snap ? (
          <div className="empty-note">no session open right now</div>
        ) : (
          <Waiting snap={snap} />
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
          <div className="row" style={{ gap: 14 }}>
            <span className="big" style={{ width: 70 }}>
              {pct(session.contextPct)}
            </span>
            <div className="grow">
              <Bar value={session.contextPct} cells={28} />
            </div>
          </div>
          <div className="row small">
            <span className="muted">
              {tokens(session.contextTokens ?? 0)}/{tokens(session.contextSize ?? 200_000)}
            </span>
            <span className="orange">{session.model ?? ''}</span>
            <span className="dim ellipsis grow">{session.title}</span>
          </div>
        </div>
      )}
    </Box>
  );
}

// --- sessions ------------------------------------------------------------------------------

function SessionsPanel({ snap, now }: PanelProps) {
  const sessions = snap?.sessions ?? [];
  const working = sessions.filter(s => s.state === 'working').length;
  return (
    <Box size={2} title="sessions" right={snap ? `${working} working · ${sessions.length} open` : undefined}>
      {!snap ? (
        <Waiting snap={snap} />
      ) : !sessions.length ? (
        <div className="empty-note">no sessions open. clawd is on break.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 2 }}>
          {sessions.slice(0, 5).map(s => (
            <div key={s.id} style={{ height: 30 }}>
              <div className="row" style={{ gap: 8 }}>
                <span style={{ width: 14, display: 'grid', placeItems: 'center' }}>
                  {s.state === 'working' ? <Spark size={12} /> : <span className="dim">●</span>}
                </span>
                <span className="ellipsis grow">{s.title}</span>
                <span className="orange small">{s.model ?? ''}</span>
                <span className="muted small" style={{ width: 34, textAlign: 'right' }}>
                  {pct(s.contextPct)}
                </span>
              </div>
              <div className="row dim small" style={{ gap: 8, paddingLeft: 22 }}>
                <span className="ellipsis grow">
                  {s.source === 'cowork' ? 'cowork' : s.project}
                  {s.costUsd != null ? ` · $${s.costUsd.toFixed(2)}` : ''}
                </span>
                <span>{s.state === 'working' ? 'working' : `idle ${duration(now - s.lastActive)}`}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Box>
  );
}

// --- daily tokens --------------------------------------------------------------------------

function rangeDays(snap: Snapshot, range: number): Day[] {
  const byDay = new Map(snap.days.map(d => [d.d, d]));
  const out: Day[] = [];
  for (let i = range - 1; i >= 0; i--) {
    const d = addDays(snap.today, -i);
    out.push(byDay.get(d) ?? { d, in: 0, out: 0, cw: 0, cr: 0, n: 0, p: 0, m: {} });
  }
  return out;
}

function TokensPanel({ snap, range, metric, onCycleRange }: PanelProps) {
  if (!snap)
    return (
      <Box size={2} title="daily tokens">
        <Waiting snap={snap} />
      </Box>
    );
  const days = rangeDays(snap, range);
  const totals = days.map(d => dayTotal(d, metric));
  const sum = totals.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...totals);
  const active = totals.filter(t => t > 0).length;
  const W = BODY_WIDTH;
  const H = 148;
  const left = 0;
  const slot = W / days.length;
  const barW = Math.max(1, slot - (range <= 30 ? 3 : range <= 60 ? 2 : 1));
  const y = (v: number) => (v / max) * H;
  return (
    <Box
      size={2}
      title={
        <>
          daily tokens · <b>{range}d</b>
        </>
      }
      right={`${tokens(sum)} total · ${tokens(active ? sum / active : 0)}/active day · tap`}
      onTap={onCycleRange}>
      <div style={{ position: 'relative', paddingTop: 4 }}>
        <svg width={W} height={H + 1} style={{ display: 'block' }}>
          {[0.5, 1].map(f => (
            <line
              key={f}
              x1={0}
              x2={W}
              y1={H - H * f + 0.5}
              y2={H - H * f + 0.5}
              stroke="#34332f"
              strokeDasharray="2 3"
            />
          ))}
          {days.map((d, i) => {
            const x = left + i * slot;
            const io = d.in + d.out;
            const parts: [number, string][] =
              metric === 'io'
                ? [[io, '#d97757']]
                : [
                    [io, '#d97757'],
                    [d.cw, '#a3502f'],
                    [d.cr, '#5f5d57'],
                  ];
            let base = H;
            return (
              <g key={d.d}>
                {parts.map(([v, color], j) => {
                  const h = y(v);
                  base -= h;
                  return h > 0 ? <rect key={j} x={x} y={base} width={barW} height={h} fill={color} /> : null;
                })}
              </g>
            );
          })}
          <line x1={0} x2={W} y1={H + 0.5} y2={H + 0.5} stroke="#4e4d48" />
        </svg>
        <div
          className="small dim"
          style={{ position: 'absolute', top: 0, left: 0, background: 'var(--bg)', padding: '0 4px 0 0' }}>
          {tokens(max)}
        </div>
        <div className="row small dim" style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <span>{shortDate(days[0]!.d)}</span>
          {metric === 'all' ? (
            <span>
              <span className="orange">■</span> in/out <span style={{ color: '#a3502f' }}>■</span> cache write{' '}
              <span style={{ color: '#5f5d57' }}>■</span> cache read
            </span>
          ) : (
            <span>input + output</span>
          )}
          <span>today</span>
        </div>
      </div>
    </Box>
  );
}

// --- activity ------------------------------------------------------------------------------

function ActivityPanel({ snap }: PanelProps) {
  if (!snap)
    return (
      <Box size={2} title="activity">
        <Waiting snap={snap} />
      </Box>
    );
  const CELL = 11;
  const GAP = 2;
  const LABEL = 22;
  const weeks = Math.floor((BODY_WIDTH - LABEL + GAP) / (CELL + GAP));
  const byDay = new Map(snap.days.map(d => [d.d, d.n + d.p]));
  // the grid ends on the column holding today, sunday at the top like github
  const lastSunday = addDays(snap.today, -weekday(snap.today));
  const firstSunday = addDays(lastSunday, -(weeks - 1) * 7);

  const counts: number[] = [];
  for (const v of byDay.values()) if (v > 0) counts.push(v);
  counts.sort((a, b) => a - b);
  const q = (f: number) => counts[Math.min(counts.length - 1, Math.floor(f * counts.length))] ?? 1;
  const cuts = [q(0.25), q(0.5), q(0.75)];
  const shade = (v: number) =>
    v <= 0
      ? 'var(--cell)'
      : v <= cuts[0]!
        ? 'var(--orange-faint)'
        : v <= cuts[1]!
          ? 'var(--orange-low)'
          : v <= cuts[2]!
            ? 'var(--orange-mid)'
            : 'var(--orange)';

  const cells: ReactNode[] = [];
  const months: ReactNode[] = [];
  let lastMonth = -1;
  let activeDays = 0;
  for (let w = 0; w < weeks; w++) {
    const sunday = addDays(firstSunday, w * 7);
    const month = Number(sunday.slice(5, 7)) - 1;
    if (month !== lastMonth && w < weeks - 1) {
      if (lastMonth !== -1 || w === 0)
        months.push(
          <text key={`m${w}`} x={LABEL + w * (CELL + GAP)} y={9} fill="#6f6d66" fontSize={10}>
            {monthName(month)}
          </text>,
        );
      lastMonth = month;
    }
    for (let d = 0; d < 7; d++) {
      const key = addDays(sunday, d);
      if (key > snap.today) continue;
      const v = byDay.get(key) ?? 0;
      if (v > 0) activeDays++;
      cells.push(
        <rect
          key={key}
          x={LABEL + w * (CELL + GAP)}
          y={14 + d * (CELL + GAP)}
          width={CELL}
          height={CELL}
          rx={2}
          fill={shade(v)}
          stroke={key === snap.today ? 'var(--fg)' : undefined}
          strokeWidth={key === snap.today ? 1 : undefined}
        />,
      );
    }
  }

  const { current, longest } = streaks(byDay, snap.today);
  const gridH = 14 + 7 * (CELL + GAP);
  return (
    <Box size={2} title="activity" right={`${activeDays} active days · ${weeks} weeks`}>
      <svg width={BODY_WIDTH} height={gridH} style={{ display: 'block', marginTop: 2 }}>
        {months}
        {['', 'Mon', '', 'Wed', '', 'Fri', ''].map((l, i) => (
          <text key={i} x={0} y={14 + i * (CELL + GAP) + 9} fill="#6f6d66" fontSize={9}>
            {l}
          </text>
        ))}
        {cells}
      </svg>
      <div className="row small" style={{ justifyContent: 'space-between', marginTop: 10 }}>
        <span className="muted">
          streak <span className="orange">{current}d</span> · longest {longest}d
        </span>
        <span className="row dim" style={{ gap: 3 }}>
          less
          {['var(--cell)', 'var(--orange-faint)', 'var(--orange-low)', 'var(--orange-mid)', 'var(--orange)'].map(c => (
            <i key={c} style={{ width: 10, height: 10, borderRadius: 2, background: c, display: 'inline-block' }} />
          ))}
          more
        </span>
      </div>
    </Box>
  );
}

function streaks(byDay: Map<string, number>, today: string): { current: number; longest: number } {
  const keys = [...byDay.entries()]
    .filter(([, v]) => v > 0)
    .map(([k]) => k)
    .sort();
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of keys) {
    run = prev && addDays(prev, 1) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }
  // today does not break a streak until it is over
  let current = 0;
  let cursor = (byDay.get(today) ?? 0) > 0 ? today : addDays(today, -1);
  while ((byDay.get(cursor) ?? 0) > 0) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, longest };
}

// --- models --------------------------------------------------------------------------------

function ModelsPanel({ snap, range, onCycleRange }: PanelProps) {
  if (!snap)
    return (
      <Box size={2} title="models">
        <Waiting snap={snap} />
      </Box>
    );
  const totals = new Map<string, number>();
  for (const d of rangeDays(snap, range))
    for (const [m, v] of Object.entries(d.m)) totals.set(m, (totals.get(m) ?? 0) + v);
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const sum = sorted.reduce((a, [, v]) => a + v, 0);
  const shown = sorted.slice(0, 5);
  const rest = sorted.slice(5).reduce((a, [, v]) => a + v, 0);
  if (rest > 0) shown.push(['other', rest]);
  return (
    <Box
      size={2}
      title={
        <>
          models · <b>{range}d</b>
        </>
      }
      right={`${tokens(sum)} tokens · tap`}
      onTap={onCycleRange}>
      {!sum ? (
        <div className="empty-note">no usage in the last {range} days</div>
      ) : (
        <div style={{ paddingTop: 4 }}>
          <div style={{ display: 'flex', height: 16, gap: 2, marginBottom: 14 }}>
            {shown.map(([m, v], i) => (
              <div key={m} style={{ flex: v, minWidth: 3, background: MODEL_COLORS[i % MODEL_COLORS.length] }} />
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {shown.map(([m, v], i) => (
              <div key={m} className="row">
                <i style={{ width: 10, height: 10, background: MODEL_COLORS[i % MODEL_COLORS.length], flex: 'none' }} />
                <span className="ellipsis" style={{ width: 130 }}>
                  {m}
                </span>
                <div className="grow">
                  <Bar value={(v / sum) * 100} cells={20} mini />
                </div>
                <span style={{ width: 40, textAlign: 'right' }}>{pct((v / sum) * 100)}</span>
                <span className="muted" style={{ width: 56, textAlign: 'right' }}>
                  {tokens(v)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Box>
  );
}
