import { chmod, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Limit } from '../src/shared.ts';
import { modelLabel } from './models.ts';
import { bridgeDir } from './paths.ts';

// claude code pipes its statusline json into this; the 5h and weekly limits only exist there.
// no ${ or backticks in here: it is a String.raw template.
const SCRIPT = String.raw`#!/usr/bin/env bash
# clawd-desk statusline bridge, written by the clawd-desk bridgething extension.
# claude code pipes its statusline json here; a copy lands in ~/.claude/clawd-desk/status/ for the car thing.
# ~/.claude/settings.json:  "statusLine": { "type": "command", "command": "~/.claude/clawd-desk/statusline.sh" }
# to keep a status line you already have, pass its command as the first argument:
#   "command": "~/.claude/clawd-desk/statusline.sh '~/.claude/my-statusline.sh'"
input=$(cat)
dir="$HOME/.claude/clawd-desk/status"
mkdir -p "$dir" 2>/dev/null
id=$(printf '%s' "$input" | tr -d '\n' | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p')
[ -n "$id" ] || id=unknown
tmp="$dir/.$id.$$"
printf '%s' "$input" > "$tmp" 2>/dev/null && mv -f "$tmp" "$dir/$id.json" 2>/dev/null
if [ -n "$1" ]; then
  printf '%s' "$input" | sh -c "$1"
  exit $?
fi
if command -v jq >/dev/null 2>&1; then
  printf '%s' "$input" | jq -r '
    def pct(x): if x == null then "--" else "\(x | floor)%" end;
    "\(.model.display_name // "claude") │ ctx \(pct(.context_window.used_percentage)) │ 5h \(pct(.rate_limits.five_hour.used_percentage)) │ 7d \(pct(.rate_limits.seven_day.used_percentage))"'
else
  printf 'clawd-desk\n'
fi
`;

const STALE_MS = 14 * 24 * 3600_000;

export type StatusEntry = {
  sessionId: string;
  mtimeMs: number;
  model: string | null;
  title: string | null;
  contextTokens: number | null;
  contextSize: number | null;
  contextPct: number | null;
  costUsd: number | null;
};

export type StatusRead = {
  seen: boolean;
  updatedAt: number | null;
  fiveHour: Limit | null;
  sevenDay: Limit | null;
  fiveHourAt: number | null;
  sevenDayAt: number | null;
  bySession: Map<string, StatusEntry>;
};

export async function installBridge(warn: (msg: string) => void): Promise<void> {
  const dir = bridgeDir();
  const path = join(dir, 'statusline.sh');
  try {
    await mkdir(join(dir, 'status'), { recursive: true });
    const current = await readFile(path, 'utf8').catch(() => null);
    if (current !== SCRIPT) {
      await writeFile(`${path}.part`, SCRIPT);
      await rename(`${path}.part`, path);
    }
    await chmod(path, 0o755).catch(() => {});
  } catch (err) {
    warn(`could not write the statusline bridge to ${path}: ${String(err)}`);
  }
}

export async function readStatus(): Promise<StatusRead> {
  const dir = join(bridgeDir(), 'status');
  const result: StatusRead = {
    seen: false,
    updatedAt: null,
    fiveHour: null,
    sevenDay: null,
    fiveHourAt: null,
    sevenDayAt: null,
    bySession: new Map(),
  };
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return result;
  }
  const now = Date.now();
  let fiveAt = 0;
  let sevenAt = 0;
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('.')) continue;
    const path = join(dir, name);
    let mtimeMs: number;
    let raw: string;
    try {
      mtimeMs = (await stat(path)).mtimeMs;
      if (now - mtimeMs > STALE_MS) {
        await unlink(path).catch(() => {});
        continue;
      }
      raw = await readFile(path, 'utf8');
    } catch {
      continue;
    }
    let data: StatusJson;
    try {
      data = JSON.parse(raw) as StatusJson;
    } catch {
      continue;
    }
    result.seen = true;
    result.updatedAt = Math.max(result.updatedAt ?? 0, mtimeMs);
    const five = limit(data.rate_limits?.five_hour, now);
    if (five && mtimeMs > fiveAt) {
      fiveAt = mtimeMs;
      result.fiveHour = five;
      result.fiveHourAt = mtimeMs;
    }
    const seven = limit(data.rate_limits?.seven_day, now);
    if (seven && mtimeMs > sevenAt) {
      sevenAt = mtimeMs;
      result.sevenDay = seven;
      result.sevenDayAt = mtimeMs;
    }
    if (typeof data.session_id === 'string') {
      const cw = data.context_window;
      const tokens = finite(cw?.total_input_tokens);
      const size = finite(cw?.context_window_size);
      result.bySession.set(data.session_id, {
        sessionId: data.session_id,
        mtimeMs,
        model: modelLabel(data.model?.id) ?? data.model?.display_name ?? null,
        title: typeof data.session_name === 'string' ? data.session_name : null,
        contextTokens: tokens,
        contextSize: size,
        contextPct: finite(cw?.used_percentage) ?? (tokens !== null && size ? (tokens * 100) / size : null),
        costUsd: finite(data.cost?.total_cost_usd),
      });
    }
  }
  return result;
}

function limit(raw: { used_percentage?: unknown; resets_at?: unknown } | undefined, now: number): Limit | null {
  const pct = finite(raw?.used_percentage);
  if (pct === null) return null;
  const resets = finite(raw?.resets_at);
  const resetsAt = resets === null ? null : resets * 1000;
  // a window whose reset has passed starts over at zero
  if (resetsAt !== null && resetsAt <= now) return { pct: 0, resetsAt: null };
  return { pct, resetsAt };
}

function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

type StatusJson = {
  session_id?: unknown;
  session_name?: unknown;
  model?: { id?: string; display_name?: string };
  cost?: { total_cost_usd?: unknown };
  context_window?: {
    total_input_tokens?: unknown;
    context_window_size?: unknown;
    used_percentage?: unknown;
  };
  rate_limits?: {
    five_hour?: { used_percentage?: unknown; resets_at?: unknown };
    seven_day?: { used_percentage?: unknown; resets_at?: unknown };
  };
};
