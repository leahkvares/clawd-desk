import type { Day } from './shared';

export function tokens(n: number): string {
  if (n >= 1e9) return `${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${trim(n / 1e3)}k`;
  return String(Math.round(n));
}

function trim(v: number): string {
  return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(2).replace(/\.?0+$/, '');
}

export function pct(v: number | null | undefined): string {
  if (v === null || v === undefined) return '--';
  return `${Math.round(v)}%`;
}

export function duration(ms: number): string {
  if (ms < 0) ms = 0;
  const m = Math.round(ms / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

export function ago(ms: number): string {
  const s = duration(ms);
  return s === 'now' ? 'just now' : `${s} ago`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// a Date whose UTC fields read as the desktop's wall clock
export function desktopClock(ms: number, tzOffset: number): Date {
  return new Date(ms - tzOffset * 60_000);
}

export function clock(ms: number, tzOffset: number): string {
  const d = desktopClock(ms, tzOffset);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function weekdayClock(ms: number, tzOffset: number): string {
  return `${WEEKDAYS[desktopClock(ms, tzOffset).getUTCDay()]} ${clock(ms, tzOffset)}`;
}

export function monthName(i: number): string {
  return MONTHS[i] ?? '';
}

// yyyy-mm-dd arithmetic in utc so the device's own zone never shifts a day
export function addDays(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = Date.UTC(y!, m! - 1, d!) + delta * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function weekday(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

export function shortDate(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${d}`;
}

export function dayTotal(day: Day, metric: 'all' | 'io'): number {
  return metric === 'io' ? day.in + day.out : day.in + day.out + day.cw + day.cr;
}
