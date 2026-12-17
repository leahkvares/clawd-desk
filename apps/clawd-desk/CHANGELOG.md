# clawd-desk

## 0.2.0

- Limits from your Claude account: an opt-in setting that reads the 5-hour and weekly limits from Anthropic's account
  usage endpoint, so the bars work when you only use the Claude desktop app. It uses Claude Code's saved login, polls
  every 5 minutes, and backs off when rate limited.
- The limit panels say where their numbers came from and how old they are, and explain what to do when the account
  login is missing or expired.

## 0.1.0

First release.

- Clawd hangs out at his desk, jumps when tapped, types on his laptop while Claude sessions are working, and naps when
  you are away.
- Mix-and-match panels: status line, 5-hour limit, weekly limit, context window, running sessions, daily tokens over
  30/60/90 days, a contributions-style activity graph, and a model breakdown.
- A desktop extension reads Claude Code and Cowork transcripts, plus a statusline bridge for the limit bars.
