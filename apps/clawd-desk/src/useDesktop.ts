import type { BridgethingClient } from '@bridgething/client';
import { useEffect, useRef, useState } from 'react';
import { demoSnapshot } from './demo';
import type { Snapshot } from './shared';

const CACHE_KEY = 'snapshot';
const CACHE_EVERY_MS = 5 * 60_000;
// the extension heartbeats every 30s; past this the desktop is gone
const STALE_MS = 75_000;
const HELLO_EVERY_MS = 15_000;

export type Desktop = {
  snap: Snapshot | null;
  live: boolean;
  // desktop clock minus device clock
  skew: number;
  receivedAt: number;
};

export function useDesktop(client: BridgethingClient, demo: boolean): Desktop {
  const [state, setState] = useState<Desktop>({ snap: null, live: false, skew: 0, receivedAt: 0 });
  const cachedAt = useRef(0);
  const receivedAt = useRef(0);

  useEffect(() => {
    if (!demo) return;
    const start = Date.now();
    const tick = () => {
      const now = Date.now();
      // ?demo=idle and ?demo=sleep hold one mood for screenshots; plain ?demo flips every 20s
      const mode = new URLSearchParams(location.search).get('demo');
      const working =
        mode === 'idle' || mode === 'sleep'
          ? false
          : mode === 'work'
            ? true
            : Math.floor((now - start) / 20_000) % 2 === 0;
      const snap = demoSnapshot(now, working);
      if (mode === 'sleep') snap.lastActivity = now - 5 * 3600_000;
      setState({ snap, live: true, skew: 0, receivedAt: now });
    };
    tick();
    const id = window.setInterval(tick, 5_000);
    return () => window.clearInterval(id);
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let gotLive = false;

    client.store.get({ key: CACHE_KEY }).then(r => {
      if (gotLive || !r.ok || !r.response.value) return;
      try {
        const snap = JSON.parse(r.response.value) as Snapshot;
        if (snap?.type === 'snapshot') setState({ snap, live: false, skew: 0, receivedAt: 0 });
      } catch {
        // a cache from an older build; the next live snapshot replaces it
      }
    });

    const offJson = client.forward.onJson(msg => {
      const snap = msg as Snapshot;
      if (snap?.type !== 'snapshot' || snap.v !== 1) return;
      gotLive = true;
      const now = Date.now();
      receivedAt.current = now;
      setState({ snap, live: true, skew: snap.generatedAt - now, receivedAt: now });
      if (now - cachedAt.current > CACHE_EVERY_MS) {
        cachedAt.current = now;
        void client.store.put({ key: CACHE_KEY, value: JSON.stringify(snap) }).catch(() => {});
      }
    });

    const hello = () => void client.forward.json({ type: 'hello' }).catch(() => {});
    const offConn = client.on(event => {
      if (event.type === 'open') hello();
    });
    if (client.connectionState === 'open') hello();

    const id = window.setInterval(() => {
      const live = receivedAt.current > 0 && Date.now() - receivedAt.current < STALE_MS;
      if (!live) hello();
      setState(s => (live === s.live ? s : { ...s, live }));
    }, HELLO_EVERY_MS);

    return () => {
      offJson();
      offConn();
      window.clearInterval(id);
    };
  }, [client, demo]);

  return state;
}
