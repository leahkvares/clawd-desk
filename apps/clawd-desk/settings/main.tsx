import { ConfigForm, closeSettings, type ConfigFormHandle } from '@bridgething/client/form';
import { settings } from '@bridgething/client/settings';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LAYOUT_DOC, PANELS, parseLayout, STATUSLINE_COMMAND, type PanelId } from '../src/shared';
import './style.css';

const UNITS = 4;
const SNIPPET = `"statusLine": {
  "type": "command",
  "command": "${STATUSLINE_COMMAND}"
}`;

function info(id: PanelId) {
  return PANELS.find(p => p.id === id)!;
}

// page breaks match the device: four short rows per page, tall panels take two
function pageStarts(layout: PanelId[]): Set<number> {
  const starts = new Set<number>([0]);
  let used = 0;
  layout.forEach((id, i) => {
    const size = info(id).size;
    if (used + size > UNITS) {
      starts.add(i);
      used = 0;
    }
    used += size;
  });
  return starts;
}

function Settings() {
  const form = useRef<ConfigFormHandle>(null);
  const [layout, setLayout] = useState<PanelId[] | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    const load = () =>
      settings.doc.get(LAYOUT_DOC).then(
        kv => setLayout(parseLayout(kv.value)),
        (err: unknown) => {
          setLayout(parseLayout(null));
          setStatus(errText(err));
        },
      );
    load();
    const offDoc = settings.onDocChanged((key, value) => key === LAYOUT_DOC && setLayout(parseLayout(value)));
    const offRefresh = settings.onRefresh(load);
    return () => {
      offDoc();
      offRefresh();
    };
  }, []);

  async function save(next: PanelId[]) {
    setLayout(next);
    try {
      await settings.doc.set(LAYOUT_DOC, JSON.stringify({ panels: next }));
      setStatus('');
    } catch (err) {
      setStatus(errText(err));
    }
  }

  function move(i: number, delta: number) {
    if (!layout) return;
    const j = i + delta;
    if (j < 0 || j >= layout.length) return;
    const next = [...layout];
    [next[i], next[j]] = [next[j]!, next[i]!];
    void save(next);
  }

  async function close() {
    try {
      await closeSettings(form.current);
    } catch (err) {
      setStatus(errText(err));
    }
  }

  const unused = PANELS.filter(p => !layout?.includes(p.id));
  const starts = layout ? pageStarts(layout) : new Set<number>();
  let pageNo = 0;

  return (
    <main>
      <h1>
        <span className="accent">✻</span> clawd-desk
      </h1>
      <p className="hint">a desk buddy for your claude usage</p>

      <h2>panels</h2>
      <p className="note">
        shown in this order. turn the wheel or swipe to flip pages, press 1-4 to jump to one, and press m to switch to
        the big clawd view.
      </p>
      {!layout ? (
        <p className="note">loading…</p>
      ) : (
        <ul className="panels">
          {layout.map((id, i) => {
            const p = info(id);
            return (
              <li key={id} className={starts.has(i) ? 'page-start' : ''}>
                {starts.has(i) && <span className="page-label">page {++pageNo}</span>}
                <div className="panel-row">
                  <div className="panel-text">
                    <div>
                      {p.label} <span className="size">{p.size === 2 ? 'tall' : 'short'}</span>
                    </div>
                    <div className="note">{p.hint}</div>
                  </div>
                  <div className="panel-actions">
                    <button type="button" aria-label="move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="move down"
                      disabled={i === layout.length - 1}
                      onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button type="button" aria-label="remove" onClick={() => save(layout.filter(x => x !== id))}>
                      ✕
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
          {unused.length > 0 && (
            <li className="page-start">
              <span className="page-label">not shown</span>
            </li>
          )}
          {unused.map(p => (
            <li key={p.id} className="unused">
              <div className="panel-row">
                <div className="panel-text">
                  <div>
                    {p.label} <span className="size">{p.size === 2 ? 'tall' : 'short'}</span>
                  </div>
                  <div className="note">{p.hint}</div>
                </div>
                <div className="panel-actions">
                  <button type="button" aria-label="add" onClick={() => save([...layout, p.id])}>
                    +
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2>limit bars</h2>
      <p className="note">
        the 5-hour and weekly bars can come from two places. turn on <b>limits from your claude account</b> below to
        read them from your account every 5 minutes. that works if you only use the claude desktop app, as long as you
        have logged in to claude code once. it uses an undocumented anthropic endpoint, so it may stop working without
        notice.
      </p>
      <p className="note">
        or, if you use claude code in a terminal, point its status line at the bridge the extension installs, in{' '}
        <code>~/.claude/settings.json</code>:
      </p>
      <pre>{SNIPPET}</pre>
      <p className="note">
        to keep a status line you already have, pass its command as an argument:{' '}
        <code>{STATUSLINE_COMMAND} 'your-command'</code>. with both on, each bar shows whichever was read last. the
        limits are shared by claude.ai chat, cowork and claude code, so the bars cover all three.
      </p>

      <h2>options</h2>
      <ConfigForm ref={form} />

      <div className="row">
        <button type="button" onClick={close}>
          Done
        </button>
      </div>
      <p className="status">{status}</p>
    </main>
  );
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

createRoot(document.getElementById('root')!).render(<Settings />);
