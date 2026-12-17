# This project ships a native extension

`manifest.json` declares an `extension` block, so this bundle has two halves.

- `src/` is the webapp, running in the device's chromium kiosk.
- `extension/` is a Deno process on the desktop. The bridgething desktop app
  spawns it while the app is installed and enabled, with or without a Car Thing
  connected.

The two halves talk over the daemon's forward surface: `client.forward` in the
webapp, `device.send` and `ctx.on('message', ...)` in the extension. The daemon
delivers a forward while this webapp is the active one on that device.

The `ctx` contract, the permission grammar, the dev loop, and the gotchas:
`.claude/skills/bridgething/reference/extension.md`.

## How clawd-desk is put together

- `src/shared.ts` is the wire format (`Snapshot`) and the panel catalog. Both halves import it.
- `extension/transcripts.ts` tails `~/.claude/projects/**/*.jsonl` and Cowork transcripts incrementally, dedupes
  assistant lines by `message.id` + `requestId`, and aggregates per local day and model.
- `extension/statusline.ts` writes `~/.claude/clawd-desk/statusline.sh` and reads the status JSON it saves, one of
  the two sources for the 5-hour and weekly limits. `main.ts` takes each window from whichever source read it last.
- `extension/account.ts` is the opt-in `account_usage` poll of anthropic's undocumented `/api/oauth/usage`, using
  claude code's keychain or `.credentials.json` token. It never refreshes the token, polls at most every 5 minutes, and
  backs off on 429. Keychain reads use `Deno.Command`: the `node:child_process` shim needs env vars we do not grant.
- `extension/main.ts` rescans every 4s and broadcasts a snapshot when it changes, or every 30s as a heartbeat. The
  webapp sends `{ type: 'hello' }` on connect to get one right away.
- `src/App.tsx` packs the chosen panels into pages of four units (short = 1, tall = 2). The layout lives in the
  `layout` doc, which the settings page writes.
- `src/Clawd.tsx` is the pixel sprite: an 18-column SVG grid, with CSS for the jump and breathing.
- The device build runs on preact (`@preact/preset-vite`), like the settings page.
- `?demo`, `?demo=work`, `?demo=idle` and `?demo=sleep` render fake data with nothing attached.

Keep `manifest.json` permissions in step with the paths the extension touches. The dev loop runs it with exactly
those flags.
