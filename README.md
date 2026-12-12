# Whiteboard

Whiteboard groups local Claude Code Desktop, Codex and DSH sessions by project. Drag up to three projects into **Now**, see which conversations are waiting on you, and pick up a thread from its card. The board works without an API key or a scheduled agent.

**Windows preview · v0.1.0** · [MIT license](LICENSE)

## Start on Windows

1. Install [Node.js 24](https://nodejs.org/) if needed. There are no npm dependencies.
2. Download the Windows ZIP from the repository’s Releases page. Extract it to a private, writable folder outside shared or synced directories.
3. Double-click **Open Whiteboard.cmd**. The launcher opens Microsoft Edge in its own window.

You can also run `node board.mjs` from the extracted folder and open [the local board](http://127.0.0.1:4177) in a browser. The server exits after roughly two hours without browser activity. Close the previous server before launching another copy on the same port.

**Before you start**, Whiteboard automatically reads supported local session files, including message excerpts. Only use it on a trusted personal computer. Check what is visible before sharing your screen.

## Using the board

- **Now, Soon, Parked.** Drag a card to change its priority. Newly detected project folders active within 14 days start in Soon. Older ones active within 60 days start in Parked. You decide where they go after that.
- **Cards.** Click a card to edit its purpose, next step, due date or current summary. Add a manual project with **+ Card**. Drag loose threads onto cards to group them.
- **Activity.** Orange marks a question. Cyan marks an active session. The top bar summarizes detected messages over seven days. Counts and activity signals depend on the source.
- **Missing projects.** Check the footer for unavailable sources and the off-board list for older threads. The readers depend on local file formats that can change. A chat that exists only on a website will not appear.

## Optional daily summaries

Click **Daily summaries**, choose a local time, copy the request and send it in one local Claude Code Desktop or Codex Desktop chat. Review the folder and schedule before approving. Verify the first run in the agent’s Scheduled view. Use one agent per board.

The task updates the “Going on” field of Now cards with changed, nonempty session statuses. It skips summaries you wrote until you clear them. Manual cards without a session have no status to summarize.

If you need to set up the schedule manually, select the extracted folder and a local daily schedule. Paste the text following “Instructions for each run” from the setup request. Keep the computer awake and the agent running at the scheduled time. Whiteboard itself can be closed. Pause or remove the task in the agent’s Scheduled view.

[Claude Desktop scheduling](https://code.claude.com/docs/en/desktop-scheduled-tasks) · [Codex scheduling](https://developers.openai.com/codex/app/automations/)

## Privacy and backups

The board listens on the loopback interface only. It reads local session data and does not make model calls. Other processes on the same machine may be able to read the board.

**Optional automation uses your agent plan.** The setup request contains the installation folder. Daily output includes project names and status excerpts from connected sources. Your chosen agent may send these to its provider. Excerpts can contain sensitive information. Leave automation off if that is unsuitable.

- Keep `data/` private. It contains your board, local identifiers, paths, notes and a backup. Back it up before upgrading. To migrate, close the old board and copy this directory into the new installation.
- Keep `daily-update.json` private. It can contain recent summaries. The commands below can also print private information.
- Share the original release archive. A running installation accumulates personal files even if they are ignored by Git. Redact logs, paths and screenshots before posting an issue.

## Command line

Run these from the app folder. The daily workflow uses the first two commands.

| Command | Purpose |
| --- | --- |
| `node board.mjs --daily` | List eligible Now cards with short IDs, names and status excerpts. |
| `node board.mjs --apply-daily` | Apply matching summaries from `daily-update.json`. Reject stale board revisions. |
| `node board.mjs --missing` | List cards that need a project description. |
| `node board.mjs --brief` | Read recent conversation excerpts for Now cards. This is more detailed than the daily output. |
| `node board.mjs --describe file.json` | Import descriptions or summaries by project key or name. This can overwrite existing text. |
| `node board.mjs --dump` | Print detected projects and source diagnostics. |

## License

Released under the [MIT License](LICENSE).
