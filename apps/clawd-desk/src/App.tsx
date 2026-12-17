import { BridgethingClient } from '@bridgething/client';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Clawd, Spark, type Mood } from './Clawd';
import { daemonUrl } from './daemon';
import { ago, clock, dayTotal, tokens } from './format';
import { MiniStatus, Panel, panelSize, type Metric, type Range } from './panels';
import { DEFAULT_LAYOUT, LAYOUT_DOC, parseLayout, type PanelId, type Snapshot } from './shared';
import { useDesktop } from './useDesktop';

const VERBS = [
  'Clauding',
  'Pondering',
  'Noodling',
  'Brewing',
  'Tinkering',
  'Percolating',
  'Wrangling',
  'Conjuring',
  'Schlepping',
  'Moseying',
];
const SLEEP_AFTER_MS = 3 * 3600_000;
const WAKE_FOR_MS = 60_000;
const PAGE_UNITS = 4;
const WHEEL_STEP = 60;

type View = 'dashboard' | 'buddy';

function paginate(layout: PanelId[]): PanelId[][] {
  const pages: PanelId[][] = [];
  let page: PanelId[] = [];
  let used = 0;
  for (const id of layout) {
    const size = panelSize(id);
    if (used + size > PAGE_UNITS) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(id);
    used += size;
  }
  if (page.length) pages.push(page);
  return pages;
}

export default function App() {
  const client = useMemo(() => new BridgethingClient({ url: daemonUrl() }), []);
  const demo = useMemo(() => new URLSearchParams(location.search).has('demo'), []);
  const desktop = useDesktop(client, demo);
  const snap = desktop.snap;

  const [config, setConfig] = useState<Record<string, string>>({});
  const [layout, setLayout] = useState<PanelId[]>(DEFAULT_LAYOUT);
  const [view, setView] = useState<View | null>(null);
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [rangeOverride, setRangeOverride] = useState<Range | null>(null);
  const [contextIndex, setContextIndex] = useState(0);
  const [tick, setTick] = useState(Date.now());
  const [wokeAt, setWokeAt] = useState(0);
  const [verb, setVerb] = useState(0);

  // settings and layout
  useEffect(() => {
    if (demo) return;
    client.config.list().then(r => {
      if (r.ok) setConfig(Object.fromEntries(r.response.entries.map(e => [e.key, e.value])));
    });
    const offConfig = client.config.onChanged(c =>
      setConfig(prev => {
        const next = { ...prev };
        if (c.value === null) delete next[c.key];
        else next[c.key] = c.value;
        return next;
      }),
    );
    client.doc.get({ key: LAYOUT_DOC }).then(r => r.ok && setLayout(parseLayout(r.response.value)));
    const offDoc = client.doc.onChanged(c => c.key === LAYOUT_DOC && setLayout(parseLayout(c.value)));
    return () => {
      offConfig();
      offDoc();
    };
  }, [client, demo]);

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const currentView: View = view ?? (config.start_view === 'buddy' ? 'buddy' : 'dashboard');
  const configRange = Number(config.token_range) as Range;
  const range: Range = rangeOverride ?? ([30, 60, 90].includes(configRange) ? configRange : 30);
  const metric: Metric = config.token_metric === 'io' ? 'io' : 'all';
  const sleepEnabled = config.sleep !== 'false';
  const now = tick + desktop.skew;

  const working = snap?.sessions.filter(s => s.state === 'working') ?? [];
  const asleep =
    sleepEnabled &&
    !working.length &&
    tick - wokeAt > WAKE_FOR_MS &&
    (snap?.lastActivity ? now - snap.lastActivity > SLEEP_AFTER_MS : !!snap);
  const mood: Mood = working.length ? 'working' : asleep ? 'sleeping' : 'idle';

  useEffect(() => {
    if (mood !== 'working') return;
    const id = window.setInterval(() => setVerb(v => (v + 1) % VERBS.length), 8000);
    return () => window.clearInterval(id);
  }, [mood]);

  const pages = useMemo(() => paginate(layout), [layout]);
  const pageCount = Math.max(1, pages.length);
  const current = Math.min(page, pageCount - 1);

  const go = useCallback(
    (delta: number) => {
      setDir(delta > 0 ? 1 : -1);
      setPage(p => (Math.min(p, pageCount - 1) + delta + pageCount) % pageCount);
    },
    [pageCount],
  );

  const jumpRef = useRef<(() => void) | null>(null);
  const poke = useCallback(() => setWokeAt(Date.now()), []);

  // physical controls
  useEffect(() => {
    let wheel = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '4') {
        const target = Number(e.key) - 1;
        if (target < pageCount) {
          setDir(target >= current ? 1 : -1);
          setPage(target);
          setView('dashboard');
        }
      } else if (e.key === 'm') {
        setView(v => ((v ?? currentView) === 'buddy' ? 'dashboard' : 'buddy'));
      } else if (e.key === 'Escape') {
        setView('dashboard');
      } else if (e.key === 'Enter') {
        poke();
        jumpRef.current?.();
      }
    };
    const onWheel = (e: WheelEvent) => {
      wheel += e.deltaX || e.deltaY;
      if (Math.abs(wheel) >= WHEEL_STEP) {
        go(wheel > 0 ? 1 : -1);
        wheel = 0;
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
    };
  }, [go, pageCount, current, currentView, poke]);

  // swipe between pages
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => (swipe.current = { x: e.clientX, y: e.clientY });
  const onPointerUp = (e: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - start.y)) go(dx < 0 ? 1 : -1);
  };

  const panelProps = {
    snap,
    now,
    range,
    metric,
    contextIndex,
    onCycleRange: () => setRangeOverride(r => ((r ?? range) === 30 ? 60 : (r ?? range) === 60 ? 90 : 30)),
    onCycleContext: () => setContextIndex(i => i + 1),
  };

  const status = (
    <StatusFoot
      mood={mood}
      verb={VERBS[verb]!}
      working={working.map(s => s.title)}
      lastActivity={snap?.lastActivity ?? null}
      now={now}
      hasSnap={!!snap}
      live={desktop.live}
    />
  );

  const head = (
    <div className="desk-head">
      <span>
        <b>clawd</b> <span className="dim">desk</span>
      </span>
      {snap && !desktop.live ? (
        <span className="dim">desktop offline</span>
      ) : (
        <span>{snap ? clock(now, snap.tzOffset) : ''}</span>
      )}
    </div>
  );

  const clawd = (scale: number, roam: number) => (
    <Clawd
      mood={mood}
      scale={scale}
      roam={roam}
      jumpRef={jumpRef}
      onTap={poke}
      note={<Sticky snap={snap} metric={metric} />}
    />
  );

  if (currentView === 'buddy') {
    return (
      <div
        className="buddy"
        onClick={() => {
          poke();
          jumpRef.current?.();
        }}>
        {head}
        {clawd(22, 150)}
        <div className="buddy-status">
          <div style={{ width: 300 }}>{status}</div>
          <MiniStatus snap={snap} />
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="desk-col">
        {head}
        {clawd(12, 30)}
        <div className="desk-foot">{status}</div>
      </div>
      <div className="panels-col" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        {layout.length === 0 ? (
          <div className="empty-note">no panels picked. choose some in the app's settings.</div>
        ) : (
          <div key={current} className={`page ${dir < 0 ? 'back' : ''}`}>
            {(pages[current] ?? []).map(id => (
              <Panel key={id} id={id} {...panelProps} />
            ))}
          </div>
        )}
        <div className="dots">
          {pageCount > 1 && pages.map((_, i) => <span key={i} className={i === current ? 'on' : ''} />)}
        </div>
      </div>
    </div>
  );
}

// a note pinned above the desk with today's numbers
function Sticky({ snap, metric }: { snap: Snapshot | null; metric: Metric }) {
  if (!snap) return null;
  const today = snap.days.find(d => d.d === snap.today);
  return (
    <div className="sticky">
      <i className="pin" />
      <div className="sticky-head">today</div>
      <div>
        <b>{tokens(today ? dayTotal(today, metric) : 0)}</b> tokens
      </div>
      <div>
        <b>{today?.p ?? 0}</b> prompts
      </div>
    </div>
  );
}

function StatusFoot({
  mood,
  verb,
  working,
  lastActivity,
  now,
  hasSnap,
  live,
}: {
  mood: Mood;
  verb: string;
  working: string[];
  lastActivity: number | null;
  now: number;
  hasSnap: boolean;
  live: boolean;
}) {
  if (mood === 'working') {
    return (
      <>
        <div className="state-line">
          <Spark size={14} />
          <span className="verb">{verb}…</span>
          <span className="muted">
            ({working.length} session{working.length === 1 ? '' : 's'})
          </span>
        </div>
        <div className="state-sub">{working.join(' · ')}</div>
      </>
    );
  }
  if (mood === 'sleeping') {
    return (
      <>
        <div className="state-line muted">
          <span className="pulse">z</span> napping
        </div>
        <div className="state-sub">
          {lastActivity ? `away ${ago(now - lastActivity).replace(' ago', '')} · ` : ''}tap to wake
        </div>
      </>
    );
  }
  return (
    <>
      <div className="state-line">
        <span className="dim">●</span>
        <span className="muted">{hasSnap ? 'hanging out' : 'waiting for desktop'}</span>
      </div>
      <div className="state-sub">
        {!hasSnap
          ? 'open the bridgething desktop app'
          : !live
            ? 'showing the last data the desktop sent'
            : lastActivity
              ? `last claude activity ${ago(now - lastActivity)}`
              : 'no claude activity found yet'}
      </div>
    </>
  );
}
