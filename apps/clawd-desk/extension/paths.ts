import { join } from 'node:path';
import process from 'node:process';

function env(name: string): string | undefined {
  try {
    return process.env[name] || undefined;
  } catch {
    // deno throws for a variable the manifest did not grant
    return undefined;
  }
}

export function homeDir(): string {
  return env('HOME') ?? env('USERPROFILE') ?? '.';
}

export function claudeDirs(): string[] {
  const home = homeDir();
  const dirs = new Set<string>();
  const configured = env('CLAUDE_CONFIG_DIR');
  if (configured) for (const dir of configured.split(',')) if (dir.trim()) dirs.add(dir.trim());
  dirs.add(join(home, '.claude'));
  dirs.add(join(home, '.config', 'claude'));
  return [...dirs];
}

// cowork runs on the agent sdk inside the claude desktop app, which keeps its transcripts under app data
export function coworkDirs(): string[] {
  const home = homeDir();
  const appData = env('APPDATA') ?? join(home, 'AppData', 'Roaming');
  return [
    join(home, 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions'),
    join(appData, 'Claude', 'local-agent-mode-sessions'),
    join(home, '.config', 'Claude', 'local-agent-mode-sessions'),
  ];
}

export function bridgeDir(): string {
  return join(homeDir(), '.claude', 'clawd-desk');
}
