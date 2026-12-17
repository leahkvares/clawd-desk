import { open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';
import type { Day } from '../src/shared.ts';
import { modelLabel } from './models.ts';

type Source = 'code' | 'cowork';

type FileState = {
  source: Source;
  offset: number;
  mtimeMs: number;
  rem: string;
  decoder: TextDecoder;
  // the main transcript this file belongs to; a subagent file points at its parent
  sessionPath: string;
  sub: boolean;
};

export type SessionRecord = {
  path: string;
  id: string;
  source: Source;
  cwd: string | null;
  customTitle: string | null;
  summary: string | null;
  firstPrompt: string | null;
  model: string | null;
  // what the newest main-thread line was, which is how we tell working from waiting on the user
  lastKind: 'user' | 'tool' | 'text' | 'interrupted' | null;
  contextTokens: number | null;
  mtimeMs: number;
  subMtimeMs: number;
  seenMessage: boolean;
};

const CHUNK = 4 << 20;
const MAX_DEPTH = 12;

export class Transcripts {
  readonly files = new Map<string, FileState>();
  readonly sessions = new Map<string, SessionRecord>();
  readonly days = new Map<string, Day>();
  private readonly seen = new Set<string>();
  lastActivity: number | null = null;

  constructor(
    private readonly roots: { dir: string; source: Source }[],
    private readonly warn: (msg: string) => void,
  ) {}

  async scan(): Promise<boolean> {
    let changed = false;
    for (const root of this.roots) {
      const found: { path: string; size: number; mtimeMs: number }[] = [];
      await walk(root.dir, 0, found);
      for (const file of found) {
        const state = this.files.get(file.path) ?? this.track(file.path, root.source);
        if (file.size === state.offset && file.mtimeMs === state.mtimeMs) continue;
        if (file.size < state.offset) {
          // rewritten in place; dedupe keeps a reread from double counting
          state.offset = 0;
          state.rem = '';
          state.decoder = new TextDecoder();
        }
        state.mtimeMs = file.mtimeMs;
        const session = this.sessionFor(state);
        if (state.sub) session.subMtimeMs = Math.max(session.subMtimeMs, file.mtimeMs);
        else session.mtimeMs = Math.max(session.mtimeMs, file.mtimeMs);
        try {
          await this.read(file.path, state, file.size, session);
        } catch (err) {
          this.warn(`could not read ${file.path}: ${String(err)}`);
        }
        this.lastActivity = Math.max(this.lastActivity ?? 0, file.mtimeMs);
        changed = true;
      }
    }
    return changed;
  }

  private track(path: string, source: Source): FileState {
    const segments = path.split(sep);
    const subIdx = segments.lastIndexOf('subagents');
    const sub = subIdx > 0;
    const sessionPath = sub ? segments.slice(0, subIdx).join(sep) + '.jsonl' : path;
    const state: FileState = {
      source,
      offset: 0,
      mtimeMs: 0,
      rem: '',
      decoder: new TextDecoder(),
      sessionPath,
      sub,
    };
    this.files.set(path, state);
    return state;
  }

  private sessionFor(state: FileState): SessionRecord {
    let session = this.sessions.get(state.sessionPath);
    if (!session) {
      session = {
        path: state.sessionPath,
        id: basename(state.sessionPath, '.jsonl'),
        source: state.source,
        cwd: null,
        customTitle: null,
        summary: null,
        firstPrompt: null,
        model: null,
        lastKind: null,
        contextTokens: null,
        mtimeMs: 0,
        subMtimeMs: 0,
        seenMessage: false,
      };
      this.sessions.set(state.sessionPath, session);
    }
    return session;
  }

  private async read(path: string, state: FileState, size: number, session: SessionRecord) {
    const handle = await open(path, 'r');
    try {
      const buf = new Uint8Array(Math.min(CHUNK, Math.max(1, size - state.offset)));
      while (state.offset < size) {
        const { bytesRead } = await handle.read(buf, 0, Math.min(buf.length, size - state.offset), state.offset);
        if (bytesRead <= 0) break;
        state.offset += bytesRead;
        const text = state.rem + state.decoder.decode(buf.subarray(0, bytesRead), { stream: true });
        const lines = text.split('\n');
        state.rem = lines.pop() ?? '';
        for (const line of lines) if (line) this.line(line, state, session);
      }
    } finally {
      await handle.close();
    }
  }

  private line(line: string, state: FileState, session: SessionRecord) {
    // cheap gate before JSON.parse; transcripts are mostly tool output
    if (!line.includes('"type"')) return;
    let entry: Entry;
    try {
      entry = JSON.parse(line) as Entry;
    } catch {
      return;
    }
    const main = !state.sub && !entry.isSidechain;
    const type = entry.type;

    if (main) {
      if (type === 'custom-title' && typeof entry.customTitle === 'string') session.customTitle = entry.customTitle;
      if (type === 'summary' && typeof entry.summary === 'string') session.summary = entry.summary;
      if (typeof entry.sessionId === 'string' && entry.sessionId) session.id = entry.sessionId;
      if (typeof entry.cwd === 'string' && entry.cwd) session.cwd = entry.cwd;
    }
    if (type !== 'assistant' && type !== 'user') return;

    const ts = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : NaN;
    const message = entry.message;
    if (!message) return;
    if (main) session.seenMessage = true;

    if (type === 'assistant') {
      const label = modelLabel(message.model);
      const content = Array.isArray(message.content) ? (message.content as Block[]) : [];
      if (main && label) {
        session.model = label;
        session.lastKind = content.some(c => c?.type === 'tool_use') ? 'tool' : 'text';
      }
      const usage = message.usage;
      if (!usage || !label) return;
      const input = num(usage.input_tokens);
      const cw = num(usage.cache_creation_input_tokens);
      const cr = num(usage.cache_read_input_tokens);
      const out = num(usage.output_tokens);
      if (main) session.contextTokens = input + cw + cr;
      // claude code logs one line per content block, each carrying the same usage
      const key = `${message.id ?? ''}:${entry.requestId ?? ''}`;
      if (key !== ':' && this.seen.has(key)) return;
      if (key !== ':') this.seen.add(key);
      if (!Number.isFinite(ts)) return;
      const day = this.day(ts);
      day.in += input;
      day.out += out;
      day.cw += cw;
      day.cr += cr;
      day.n += 1;
      day.m[label] = (day.m[label] ?? 0) + input + out + cw + cr;
      return;
    }

    // user lines: real prompts, tool results, or interrupts
    const text = promptText(message.content);
    const toolResult =
      Array.isArray(message.content) && (message.content as Block[]).some(c => c?.type === 'tool_result');
    if (main) {
      if (text?.startsWith('[Request interrupted')) session.lastKind = 'interrupted';
      else if (!entry.isMeta) session.lastKind = 'user';
    }
    if (toolResult || entry.isMeta || !text || text.startsWith('<') || text.startsWith('[Request interrupted')) return;
    if (main && !session.firstPrompt) session.firstPrompt = text.replace(/\s+/g, ' ').slice(0, 80);
    const key = `u:${entry.uuid ?? ''}`;
    if (key !== 'u:' && this.seen.has(key)) return;
    if (key !== 'u:') this.seen.add(key);
    if (Number.isFinite(ts)) this.day(ts).p += 1;
  }

  private day(ts: number): Day {
    const d = dayKey(ts);
    let day = this.days.get(d);
    if (!day) {
      day = { d, in: 0, out: 0, cw: 0, cr: 0, n: 0, p: 0, m: {} };
      this.days.set(d, day);
    }
    return day;
  }
}

type Entry = {
  type?: string;
  uuid?: string;
  sessionId?: string;
  cwd?: string;
  timestamp?: string;
  requestId?: string;
  isSidechain?: boolean;
  isMeta?: boolean;
  customTitle?: unknown;
  summary?: unknown;
  message?: {
    id?: string;
    model?: string;
    content?: unknown;
    usage?: Record<string, unknown>;
  };
};

type Block = { type?: string; text?: string } | null;

function promptText(content: unknown): string | null {
  if (typeof content === 'string') return content.trim() || null;
  if (!Array.isArray(content)) return null;
  for (const block of content as Block[]) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) return block.text.trim();
  }
  return null;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function walk(dir: string, depth: number, out: { path: string; size: number; mtimeMs: number }[]) {
  if (depth > MAX_DEPTH) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      await walk(path, depth + 1, out);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      try {
        const info = await stat(path);
        out.push({ path, size: info.size, mtimeMs: info.mtimeMs });
      } catch {
        // vanished between readdir and stat
      }
    }
  }
}

export function projectName(cwd: string | null, fallback: string): string {
  if (!cwd) return fallback;
  return basename(cwd) || dirname(cwd) || fallback;
}
