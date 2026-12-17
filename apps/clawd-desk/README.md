# clawd-desk

A desk buddy for the Car Thing. Clawd hangs out at his desk, jumps when you tap him, types on his laptop while your
Claude sessions are working, and naps when you have been away for a few hours. Next to him sit panels styled after the
Claude Code CLI and status line, which you can mix and match.

![dashboard](screenshots/01-dashboard.png)

## Panels

| panel          | size  | shows                                                                    |
| -------------- | ----- | ------------------------------------------------------------------------ |
| status line    | short | model, session, cost, and context / 5h / 7d bars in one CLI-style line   |
| 5-hour limit   | short | the rolling 5 hour limit, with when it resets                            |
| weekly limit   | short | the 7 day limit, with when it resets                                     |
| context window | short | context used by the open sessions; tap to cycle through them             |
| sessions       | tall  | sessions open right now, which are working, model, context, cost         |
| daily tokens   | tall  | stacked tokens per day over 30, 60 or 90 days; tap to cycle              |
| activity       | tall  | a contributions-style graph of active days, with streaks                 |
| models         | tall  | which models you use, by tokens, over the same 30/60/90 day range        |

Pick and order them in the app's settings. A page holds four short panels or two tall ones, and the settings page shows
where the page breaks fall.

## Controls

| control         | does                                  |
| --------------- | ------------------------------------- |
| tap clawd       | he jumps (and wakes up if napping)    |
| wheel / swipe   | flip panel pages                      |
| preset 1-4      | jump to page 1-4                      |
| mode            | switch between panels and big clawd   |
| wheel click     | make clawd jump                       |
| back            | back to the panels                    |

## Where the numbers come from

The desktop extension runs on your computer and reads:

- **Claude Code transcripts** in `~/.claude/projects/**/*.jsonl` (also `~/.config/claude/projects`). Every assistant
  response logs its token usage and model, which gives the daily tokens, the models, the activity graph, the open
  sessions and their context. Subagent transcripts are counted too, and repeated lines are deduplicated.
- **Cowork transcripts**, which the Claude desktop app keeps under `local-agent-mode-sessions` in its app data folder
  (`~/Library/Application Support/Claude` on macOS, `%APPDATA%\Claude` on Windows, `~/.config/Claude` on Linux). If
  the folder is not there, it is skipped.
- **The status line bridge** for the limit bars (below).

A session counts as **working** when its transcript was written in the last 20 seconds, or when its last line is a tool
call or a prompt that Claude has not answered yet (up to 10 minutes). Clawd gets on his laptop while any session is
working.

### Limit bars: the status line bridge

Claude Code only reports your 5-hour and weekly limits to its status line command. On start, the extension writes a
small script to `~/.claude/clawd-desk/statusline.sh`. Point Claude Code's status line at it in `~/.claude/settings.json`:

```json
"statusLine": {
  "type": "command",
  "command": "~/.claude/clawd-desk/statusline.sh"
}
```

The script saves the JSON that Claude Code pipes in to `~/.claude/clawd-desk/status/<session>.json`, then prints a
plain `Opus │ ctx 42% │ 5h 23% │ 7d 41%` line (it needs `jq` for that line, and saves the JSON either way). To keep a
status line you already have, pass its command as the first argument:

```json
"command": "~/.claude/clawd-desk/statusline.sh '~/.claude/my-statusline.sh'"
```

The limits are shared across claude.ai chat, Cowork and Claude Code, so the bars cover all three. They update whenever
Claude Code refreshes its status line. Claude Code only sends them on Pro, Max and Ultra plans, after the first
response in a session. The bridge also gives the session list exact context sizes, costs and session names.

### What it cannot see

- **claude.ai chat** keeps no transcripts on your computer, so chat tokens do not show in the daily tokens, models or
  activity panels. Chat does count toward the limit bars.
- Context size for a session without the bridge is a guess: 200k, or 1M once a session goes past 200k tokens.
- A `CLAUDE_CONFIG_DIR` outside `~/.claude` is not covered by the extension's read permissions.

## Options

- **Start on**: panels or big clawd.
- **Token history**: 30, 60 or 90 days for the daily tokens and models panels.
- **Count tokens**: everything, or input + output only. Cache reads are usually most of the total.
- **Session idle window**: how long a quiet session stays in the list.
- **Clawd naps**: whether he falls asleep after 3 hours with no Claude activity.

## Develop

```sh
bun install
bun run --cwd apps/clawd-desk dev          # page in a browser + the extension, against a connected car thing
bun run --cwd apps/clawd-desk dev:device   # the same, on the car thing's screen
bun run check                              # typecheck, build, bundle, validate the catalog
```

Open `http://localhost:5173/?demo` for fake data with no Car Thing or extension. Add `=work`, `=idle` or `=sleep` to
hold one mood, which is how the store screenshots were made.

## Permissions

The extension asks for:

- read access to `~/.claude`, `~/.config/claude` and the Claude desktop app's data folder;
- write access to `~/.claude/clawd-desk` only, for the bridge script and its status files;
- the `HOME`, `USERPROFILE`, `APPDATA` and `CLAUDE_CONFIG_DIR` environment variables.

It makes no network requests.
