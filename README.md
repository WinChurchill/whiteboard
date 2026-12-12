# <img src="docs/mark.svg" width="34" height="34" alt=""> Whiteboard

**One local project board for Claude Code, Codex and DSH.** See what’s running, which conversations need a decision and where you left off. Drag up to three projects into **Now** and leave the rest in **Soon** or **Parked**.

**[Download for your computer](https://winchurchill.github.io/whiteboard/)** · [Release notes](https://github.com/WinChurchill/whiteboard/releases/tag/v0.2.0) · [MIT license](LICENSE)

[![Whiteboard showing three active projects and the questions waiting for an answer](docs/board.png)](docs/board.png)

*The running app with fictional projects. Yellow marks current priorities, orange flags questions and cyan shows ongoing work.*

## Download v0.2.0

Pick a build and extract the whole archive to a private, writable folder. **Node.js is included.** The board needs no package manager, account or API key.

| Platform | Direct download | Launch from the extracted folder |
| --- | --- | --- |
| Windows x64 | [Download ZIP](https://github.com/WinChurchill/whiteboard/releases/download/v0.2.0/Whiteboard-windows-x64.zip) | Double-click `Open Whiteboard.cmd` |
| macOS on Apple silicon | [Download ZIP](https://github.com/WinChurchill/whiteboard/releases/download/v0.2.0/Whiteboard-macos-arm64.zip) | Double-click `Open Whiteboard.command` |
| Linux x64 · glibc | [Download tar.gz](https://github.com/WinChurchill/whiteboard/releases/download/v0.2.0/Whiteboard-linux-x64.tar.gz) | Run `./whiteboard` in a terminal |
| Linux ARM64 · glibc | [Download tar.gz](https://github.com/WinChurchill/whiteboard/releases/download/v0.2.0/Whiteboard-linux-arm64.tar.gz) | Run `./whiteboard` in a terminal |

[SHA-256 checksums](https://github.com/WinChurchill/whiteboard/releases/download/v0.2.0/SHA256SUMS.txt) · [All releases](https://github.com/WinChurchill/whiteboard/releases)

The launchers are unsigned. The macOS download is not notarized. If your system blocks a launcher, use the [source instructions](#run-from-source). The Linux builds target glibc distributions. On Linux, `uname -m` reports `x86_64` for x64 or `aarch64` for ARM64.

**Before you start**, Whiteboard automatically reads supported session files on your computer. Project paths, recent messages and private questions may appear on screen. Use a trusted personal machine and keep the app folder out of shared or synced directories.

## Your first board

1. **Check the footer.** It lists the sources Whiteboard can read. Missing apps are fine. If there are no local sessions, use **+ Card** to create a project.
2. **Pick your priorities.** Drag a card into Now. Click to add a next step, due date or description. Drag a loose thread onto a project to group related conversations.
3. **Resume a conversation.** Use **Waiting on you** to review open questions. Claude and Codex links open the original thread when the relevant desktop app handles them.
4. **Review the week.** The bar shows the share of detected messages that went to your current priorities. Time spent can differ from message volume.

Projects active within 14 days start in Soon. Older ones active within 60 days start in Parked. You control subsequent moves. Check the off-board list for older projects. Source formats and activity signals vary between app versions. Web-only chats without local session data won’t appear.

## Daily summaries are optional

Select **Daily summaries**, choose a time and copy the setup request into **one** local Claude Code Desktop or Codex Desktop chat. Review the folder and schedule before approving. Check the first run in the agent’s Scheduled view. Keep the computer awake and the chosen agent running at the scheduled time. The board window can be closed.

The task updates **Going on** for visible Now cards with changed, nonempty statuses. It skips handwritten summaries until you clear them. Pause or remove the task in the agent’s Scheduled view.

The board itself makes no model calls. **The optional task uses your agent plan.** The setup request includes the app folder. Project names and status excerpts from connected sources may be sent to your agent’s provider. Skip automation if that would expose sensitive information.

[Claude scheduling](https://code.claude.com/docs/en/desktop-scheduled-tasks) · [Codex scheduling](https://developers.openai.com/codex/app/automations/)

## Data and upgrades

- **Private files.** Keep `data/` and `daily-update.json` private. They can contain notes, summaries, identifiers and paths. Share the original release archive. Redact screenshots and diagnostic output before reporting issues.
- **Upgrading from v0.1.0.** Stop the previous server, back up `data/` and copy it into the new Whiteboard folder before launching. Update the folder and runtime in any scheduled task. Keep only one schedule for the board.
- **Local access.** Whiteboard listens on [127.0.0.1:4177](http://127.0.0.1:4177). Other processes on the computer may be able to read it. If the window doesn’t open automatically, visit that address while the server is running. Close the server terminal to stop it. It also shuts down after about two hours without browser activity.

## Run from source

Install [Node.js 24](https://nodejs.org/) and run the following in a terminal.

```sh
git clone https://github.com/WinChurchill/whiteboard.git
cd whiteboard
node --test
node board.mjs --open
```

No npm install or build step is required. For a different port, set `WHITEBOARD_PORT` before launch.

<details>
<summary>Command line and repository layout</summary>

The output of the following commands can include private information. For portable builds replace `node` with `./runtime/node` or `./runtime/node.exe`.

| Command | Purpose |
| --- | --- |
| `node board.mjs --daily` | List eligible Now cards with short IDs, names and status excerpts. |
| `node board.mjs --apply-daily` | Apply matching summaries from `daily-update.json`. Reject stale revisions. |
| `node board.mjs --missing` | List cards that need a description. |
| `node board.mjs --brief` | Read recent conversation excerpts for Now cards. |
| `node board.mjs --describe file.json` | Import descriptions or summaries by key or name. This can overwrite existing text. |
| `node board.mjs --dump` | Print detected projects and source diagnostics. |

| Location | Responsibility |
| --- | --- |
| `board.mjs` | App startup, local window and session cache |
| `lib/` | Session readers, grouping, storage, daily updates, CLI and HTTP server |
| `web/` | Board interface, placement rules and setup prompt |
| `tests/` | Node test suite using synthetic data and temporary folders |
| `scripts/` | Python packaging and native smoke checks |
| `docs/` | Static GitHub Pages website and sample images |

To reproduce a build with Python 3.11+, run `python3 scripts/pack.py linux-x64` followed by `python3 scripts/check_bundle.py linux-x64` on the matching platform. Other targets are `windows-x64`, `macos-arm64` and `linux-arm64`. The packager verifies the official Node.js download against a pinned checksum. CI checks the extracted launcher, runtime and state round trip on each platform.

</details>

## License

Whiteboard uses the [MIT License](LICENSE). Portable archives also contain the Node.js license and third-party notices in `runtime/LICENSE`.
