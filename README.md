# Apollo

Obsidian plugin that runs Claude Code inside the vault. See [spec.md](spec.md).

Desktop only. Requires Obsidian 1.16.2 or later, and [Claude Code](https://code.claude.com/docs/en/setup) installed and signed in.

## What to know before you install

**Account and cost.** Apollo is free. It runs the copy of Claude Code already on your computer, so you need your own Claude subscription or API key. Usage counts towards your plan or is billed to you by your provider. You sign in through Claude Code, and Apollo doesn't store your login or API key.

**Network use.** Apollo makes no network connections of its own and collects no data. Claude Code does make its own connections, and it starts when you send your first message in a chat. Some are needed for it to work, such as sending your messages, the notes and files Claude reads, and the results of its tools to the model, or loading the connectors on your Claude account. Others are telemetry. These are controlled by Anthropic and your Claude Code settings, not by Apollo. Anthropic explains [what Claude Code sends and how to turn telemetry off](https://code.claude.com/docs/en/data-usage).

**What Claude can do.** Claude Code can read and edit files and run commands on your computer with your permissions, including outside the vault. Each chat has a permission mode that decides what it asks you about first. New chats start in Ask, which checks with you before editing files or running most commands. Accept edits and Auto ask less often. Rules in your Claude Code settings also apply.

**Files outside your vault.** Chats are saved by Claude Code in `~/.claude`, not in your vault. Apollo reads that folder to list your chats, skills, commands and plugins, and changes it when you rename, fork or delete a chat. It also runs your login shell to find Claude Code.

**Closed source parts.** Claude Code is closed source and isn't included with Apollo. Apollo does include Anthropic's Agent SDK, which is also closed source. See [Licence](#licence).

## Install

1. Install [Claude Code](https://code.claude.com/docs/en/setup) and sign in by running `claude` in a terminal.
2. Download `manifest.json`, `main.js` and `styles.css` from the [latest release](https://github.com/langsharpe/apollo/releases/latest) into `<vault>/.obsidian/plugins/apollo/`.
3. Restart Obsidian and turn on **Apollo** under Settings → Community plugins.

## Build

```sh
npm install
npm run build   # type-check, produce main.js, install into the dev vault
npm run dev     # rebuild and reinstall on change (no type-check)
npm run lint    # check src/ against Obsidian's plugin rules
npm test        # unit tests, without Obsidian (build first)
```

## Development

Every build installs `manifest.json`, `main.js` and `styles.css` into the dev vault at `~/Code/ApolloTest/.obsidian/plugins/apollo/` (override with `APOLLO_VAULT=/path/to/vault`). If the vault doesn't exist, that step is skipped. In a new vault, enable **Apollo** once under Settings → Community plugins.

GitHub runs lint, the build and the tests on every push. [docs/release-checks.md](docs/release-checks.md) has the checks in the real app that an AI agent runs before a release.

The build also writes a `.hotreload` marker, so with the [Hot Reload](https://github.com/pjeby/hot-reload) plugin enabled in the dev vault, Obsidian reloads Apollo about a second after each build.

Without Hot Reload, use the Obsidian CLI:

```sh
obsidian vault=ApolloTest plugin:reload id=apollo
obsidian vault=ApolloTest dev:errors
```

## Usage

### Chats and tabs

Run **Apollo: New chat** (or click the Apollo ribbon icon, or **New chat** in an empty tab) to open a chat. **Open new chats in** (settings) picks a new tab, a split right or down, or the right sidebar. **Icon** (settings) picks Apollo's icon for the ribbon, chat tabs and menus: a chat bot (the default), a speech bubble, a sun, an orbit or sparkles. **Apollo: New chat in current pane** (or `/new` in the input) starts a fresh session in the focused chat, or opens a chat in the focused empty tab. Other commands: *New chat in split*, *Close chat*, *Focus next chat*, *Focus previous chat*, *Open chat list*. Apollo sets no hotkeys; add your own under Settings → Hotkeys. `Mod+Alt+N` for *New chat in current pane* and `Mod+Shift+L` for *Add current note to chat* are free in a default Obsidian (`Mod` is Cmd on a Mac, Ctrl elsewhere). Apollo finds `claude` through your login shell; to override, set **Claude CLI path** in settings.

Each chat keeps one Claude Code process running between turns, and stops it after the **Idle timeout** (10 minutes by default). The next message resumes the session. Open chats, their drafts and scroll positions come back when Obsidian restarts. With **Readable line length** (Settings → Editor) on, a chat in a wide pane keeps its transcript and input to your theme's line width, like a note.

### Model, effort and mode

Pick the model (Opus, Sonnet, Fable, Haiku, each shown with its current version, e.g. Opus 5.5), the effort (Default, Low, Medium, High, Extra high, Max, as the model supports; hidden for models without effort levels, such as Haiku 4.5) and the permission mode (Ask, Accept edits, Plan, Auto) in the chat toolbar; the defaults for new chats are settings, with Opus as the default model and each model's own effort as the default effort. `/model` still offers pinned and older versions, and `/effort` sets the effort from the input. **Output style** (settings) picks an output style for new chats, built-in or your own from `.claude/output-styles`. None keeps Claude Code's default prompt, as in the CLI. Each chat keeps the style it started with, and the info icon's tooltip shows it. Custom and appended system prompts aren't offered.

### Thinking and tool calls

Claude's thinking and tool calls between messages collapse into one row that summarises what it did ("Thought, read 3 files, ran 1 command"), with the files read or edited listed as links underneath. Click it to see the steps: each *Thought* row opens to the thinking summary, and each run of consecutive tool calls opens to its individual calls, where a failed call has a red dot. These rows are hidden unless **Show thinking and tool calls** (settings) is on. To switch one chat, double-click the status row while Claude works, which also opens each row one level to its steps, or use the tab's ⋯ menu or run *Show or hide thinking and tool calls*. To see just one reply's steps, hover the message you sent and click the brain icon below it: that shows or hides the thinking and tool calls up to your next message, opened one level.

### The status row

While Claude works, a status row at the end of the transcript says what it's doing now ("Reading notes/a.md", "Running npm test for 1m 10s") and how long the turn has run. It turns amber and its spinner stops if Claude Code goes quiet for longer than the step should take, and orange when Claude is waiting for your answer. Subagents get a row each, with their latest step, tool count and time; a chat stays working until its background agents finish, and Claude's reply when they report back shows like any other turn. A chat that finishes while you're looking elsewhere keeps a dot on its tab until you look.

### Approvals and questions

Tool calls that need approval show an inline card. When Claude asks questions, the card shows one at a time with the caret in the answer box, so you can type and press Enter to move on; Enter on the last one submits. Clicking an option works too.

### Stop and queued messages

Stop (or `Esc`) interrupts the turn and any agents still running, and messages sent during a turn queue until it ends.

### Scrolling

A message you send scrolls to the top of the chat, so Claude's reply reads from its start; the chat only follows the reply once you scroll to its end.

### Chat list and forking

**Claude chats** (the messages ribbon icon, or *Open chat list*) lists every Claude Code session for the vault, including ones started in the terminal. Click to open or resume; right-click to fork, rename, pin or delete. In an open chat, double-click the title above the transcript to rename it. Sessions are Claude Code's own transcripts, so you can carry on with any of them in a terminal: choose *Copy session ID* and run `claude --resume <id>` in the vault. Claude Code's own `claude --resume` list leaves out chats started in Apollo. Hover one of your messages and click the branch icon below it to fork from there: the fork puts that message back in the input to edit and resend. Every message also has a copy icon, which copies its text as Markdown.

### Context and references

Type `@` in the input to pick a file or folder, or drag one in from the file explorer, a tab or Finder. You can also right-click it and choose *Add to chat*, run *Add current note to chat*, or select text and run *Add selection to chat*. The toolbar's files button lists open notes. Pasting an absolute path inside the vault turns it into a vault-relative reference. References go in as plain paths, which Claude reads only if it needs to. Paths in Claude's replies and tool calls are clickable. In your sent messages, references, URLs and `[[wikilinks]]` are links too.

### Slash commands

Type `/` to open the slash menu: Apollo's own commands (`/new`, `/clear`, `/fork`, `/model`, `/effort`, `/mode`), skills, custom commands, MCP prompts and Claude Code's built-ins. It's served from a catalogue Apollo builds by scanning `.claude/skills`, `.claude/commands`, `~/.claude` and enabled plugins, then reconciles with what Claude Code reports when a chat starts.

### Workflows

A workflow is a saved prompt that starts a new chat. Add them under **Workflows** in Apollo's settings. Give each a name and a prompt, which can start with `/skill-name` to run a skill. Put `{{file}}` where a file's path should go, or leave it out if the workflow isn't about a file. A prompt is otherwise used as written.

**Send immediately** decides what happens next. On, the prompt goes straight away, so `/summarize {{file}}` runs on the file. Off, the chat opens with the prompt in the input and the cursor after it, so `/brief1on1` is waiting for you to type a name and press Enter.

Every workflow is a command in the palette (*Apollo: Summarise*), so it can have a hotkey, which survives renaming it. If the prompt uses `{{file}}`, the command always asks which file, with the current note first and the other open notes next, so Enter takes the note you're on. Turn on **Show in menu** to also list a workflow at the end of the menu when you right-click in a note, and of a note's ⋯ and file explorer menus. These run on that file without asking.

You can also ask Claude to make or change a workflow from a chat. It reads your saved workflows with `workflow_list` and saves with `workflow_save`, which follows the chat's permission mode, and the workflow is ready straight away. Claude saves it but doesn't run it. Deleting and reordering stay in settings.

### Obsidian tools

Claude also gets **Obsidian tools** that work through Obsidian's own API, inside the plugin: `vault_links` (links, backlinks and unresolved links), `vault_outline`, `vault_frontmatter` and `vault_tags` (property edits written by Obsidian), `vault_query` (find notes by tags, folder, properties and links), `vault_move` (renames that update links, or says which notes still link to the old name when Obsidian's "Automatically update internal links" is off), `vault_trash` (follows your Deleted files setting), `workspace_context` (active note, open tabs, selection), `workflow_list` and `workflow_save` (your [workflows](#workflows)) and `workspace_present`, which opens a note beside the chat without taking focus. Repeated presents reuse one pane, marked with Apollo's icon on its tab; pin it to keep it. Bridges to Templater or core Templates, Daily notes and Bases appear when those are enabled. Read-only tools run without asking; the rest follow the permission mode. Moves, trashes and property edits show a before/after summary in the chat. Settings → Obsidian tools turns them off, individually or all at once, and sets where presented notes open and whether notes Claude creates open automatically.

### Bundling

The Agent SDK is bundled into `main.js`. It expects Node globals that differ in Obsidian's renderer, so `esbuild.config.mjs` shims them. See [docs/m0-findings.md](docs/m0-findings.md), [docs/m1-findings.md](docs/m1-findings.md), [docs/m2-findings.md](docs/m2-findings.md), [docs/m3-findings.md](docs/m3-findings.md) and [docs/m5-obsidian-tools.md](docs/m5-obsidian-tools.md) and [docs/progress.md](docs/progress.md).

## Probing Claude Code behaviour

```sh
node scripts/probe-m0.mts           # MCP and output-style checks, no model calls
node scripts/probe-m0.mts --turns   # also runs three short Haiku turns
node scripts/probe-m1.mts           # streaming input, interrupt, permission modes (Haiku and Sonnet turns)
node scripts/probe-m2.mts           # message UUIDs, forks, rename and delete (Haiku turns, sessions cleaned up)
node scripts/probe-m3.mts           # command lists and skill precedence, no model calls
node scripts/probe-m3.mts --turns   # also slash commands, skills and quoted @-mentions (Haiku turns)
node scripts/probe-m5.mts           # in-process MCP server next to project servers and strict mode, no model calls
node scripts/probe-m5.mts --turns   # also alwaysLoad vs deferred tools, allowedTools, tool errors (Haiku turns)
```

## Licence

Apollo's own code is under the [MIT licence](LICENSE).

`main.js` also contains two packages under their own licences, with their notices at the top of the file:

- [`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) is © Anthropic PBC, all rights reserved. It isn't open source, and Apollo's MIT licence doesn't cover it. Its use is subject to [Anthropic's legal agreements](https://code.claude.com/docs/en/legal-and-compliance).
- [`zod`](https://github.com/colinhacks/zod) is under the MIT licence.

Apollo is an independent project. It isn't made by, endorsed by or affiliated with Anthropic or Obsidian.
