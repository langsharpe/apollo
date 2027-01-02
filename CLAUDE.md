# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Apollo is a desktop-only Obsidian plugin (Obsidian 1.16.2+) that runs Claude Code inside a vault through `@anthropic-ai/claude-agent-sdk`. `spec.md` is the source of truth for requirements; the IDs in code comments (`TAB-6`, `HIST-3a`, `SLS-5`, `OBS-13`, `RND-8`, …) refer to its tables. `docs/m*-findings.md` and `docs/progress.md` record verified SDK and Claude Code behaviour per milestone. Check them before assuming how the SDK behaves.

## Commands

```sh
npm install
npm run build   # tsc --noEmit, then a minified main.js, installed into the dev vault
npm run dev     # esbuild watch with inline sourcemaps, no type-check
npx tsc --noEmit   # type-check only
npm run lint    # ESLint with Obsidian's plugin rules (what the community directory review runs)
npm test        # unit tests, without Obsidian; build first, since one loads main.js
```

`npm run build` (the type-check), `npm run lint` and `npm test` are the checks to run. `.github/workflows/check.yml` runs all three on every push. Lint has no errors; its remaining warnings are open items in `plan.md` (section J), so don't add new ones.

Unit tests are in `tests/` and use Node's test runner. They cover logic with no DOM: parsing, diffs, saved data, the command catalogue, SDK options. `scripts/test.mjs` bundles them with `tests/obsidian-stub.ts` in place of `obsidian`, so importing something new from `obsidian` in a tested file may need adding there. Add tests when changing that kind of logic; check anything that draws in the real app instead. `docs/release-checks.md` has the checks in the real app to run before a release; update it when a change adds something they should cover.

Two TypeScripts are installed, because typescript-eslint can't run on TypeScript 7: `@typescript/native` is TypeScript 7 and provides `tsc`, and `typescript` is TypeScript 6, used only by the linter. `obsidian` is pinned to the newest typings that aren't newer than `minAppVersion` (not every Obsidian release has typings), so newer APIs don't type-check; raise the two together. Until Apollo 1.0, `minAppVersion` is the latest public Obsidian version: check it before each release and raise it if there's a newer one. ESLint stays on 9 until the plugins that `eslint-plugin-obsidianmd` depends on accept 10.

Every build copies `manifest.json`, `main.js` and `styles.css` into `~/Code/ApolloTest/.obsidian/plugins/apollo/` (override with `APOLLO_VAULT=/path/to/vault`) and writes a `.hotreload` marker, so the Hot Reload plugin reloads Apollo about a second later. To verify in the real app, use the Obsidian CLI:

```sh
obsidian vault=ApolloTest plugin:reload id=apollo
obsidian vault=ApolloTest dev:errors
obsidian vault=ApolloTest dev:screenshot   # returns the frame from before the latest change; take two captures
obsidian vault=ApolloTest eval ...          # used to drive real chats when testing
```

Probe scripts in `scripts/` check SDK and Claude Code behaviour outside Obsidian, in throwaway temp vaults (run directly with `node`, e.g. `node scripts/probe-m3.mts`). Without `--turns` they make no model calls; with it they run short Haiku (sometimes Sonnet) turns. The README lists what each one covers. New SDK behaviour that the UI depends on usually gets a probe and a findings doc.

## Architecture

Source is grouped by area under `src/`: `chat/` (the chat view, its session, input and commands), `transcript/` (everything rendered into a chat), `sessions/` (saved chats and the sidebar list), `obsidian/` (Obsidian's API: tools, note panes, references, internals), `settings/` (settings and workflows), `claude/` (finding and configuring Claude Code), `ui/` (modals and text helpers) and `shims/` (used by the bundler). `main.ts` stays at the top.

- **`main.ts`**, `ApolloPlugin`: registers the views and commands, owns `SessionStore`, `CommandCatalogue` and the set of live `ChatSession`s (all killed on unload). `data.json` holds settings plus `sessionMeta` (pins, fork parents) and the catalogue cache.
- **`chat/chat-view.ts`**, `ChatView` (`apollo-chat` ItemView, one per leaf): owns the session, status and tab state, handles `SDKMessage`s in `handle()` and drives its `Transcript`, Apollo's own slash commands (`/new`, `/clear`, `/fork`, `/model`, `/effort`, `/mode`), the toolbar dropdowns, and tab state persistence (`ChatViewState` through `getState`/`setState`).
- **`chat/chat-session.ts`**, `ChatSession`: one long-lived SDK `query()` in streaming-input mode per chat. The process starts on the first message, not at load (plugin load must never spawn processes). It is released after the idle timeout and resumes the same session on the next message. Mid-chat changes go through `setModel`, `setPermissionMode` and `applyFlagSettings`.
- **`chat/apollo-commands.ts`**: the slash commands Apollo handles itself (`APOLLO_COMMANDS`, `parseApolloCommand`), which `ChatView` runs and the catalogue lists.
- **`chat/chat-options.ts`**: the permission modes, model and effort choices a chat offers, the "default" ↔ `null` conversion, and the `/mode` and `/effort` argument parsers.
- **`claude/config.ts`**, `buildOptions`: the single place that maps settings and chat state to SDK `Options`: vault cwd, CLI path, login-shell PATH, `settingSources`, the in-process `apollo` MCP server, a `PreToolUse` hook on `Write`, and `thinking-display: summarized`.
- **`claude/cli.ts`**: finds `claude` and `PATH` through the login shell, since Obsidian launched from the Dock has launchd's minimal PATH.
- **`sessions/sessions.ts`**, `SessionStore`: every session read and write goes through the SDK (`listSessions`, `getSessionMessages`, `forkSession`, `renameSession`, `deleteSession`) against Claude Code's own transcripts in `~/.claude/projects/`. Apollo stores no transcripts or titles, which is what keeps `claude --resume` in sync. `sessions/session-list-view.ts` is the sidebar list.
- **`chat/chat-toolbar.ts`**, `ChatToolbar`: the row under the input (info icon, model/effort/mode dropdowns, open-notes button, Send and Stop). It draws and reports; `ChatView` decides what each choice does.
- **`transcript/transcript-scroll.ts`**, `TranscriptScroller`: scroll anchoring for the transcript (RND-11): following the end while pinned, putting a sent message at the top with room below it, and keeping a clicked message still.
- **Transcript rendering**: `transcript/work.ts` (`WorkSection`, the collapsed run of thinking and tool calls between messages) contains `transcript/thinking.ts` blocks and `transcript/activity.ts` groups of tool calls (file links, change summaries). `transcript/tool-calls.ts` is their DOM-free knowledge (tool kinds, the Obsidian tool table, summaries, progress text) and `transcript/collapsible.ts` the shared expand/collapse header. `transcript/progress.ts` is the status row at the end of the transcript, fed by `transcript/tasks.ts` (`AgentTasks`, subagents tracked from task events). `transcript/permission-card.ts` renders inline approval and AskUserQuestion cards, using `transcript/diff.ts`.
- **`transcript/transcript.ts`**, `Transcript`: everything rendered into the transcript and the state of a turn as it streams in (reply and thinking being written, work sections, tool calls awaiting results, agent rows, message actions, history replay, clicks on references). The live `handle()` and history replay drive the same object; it renders, and `ChatView` decides.
- **`transcript/transcript-history.ts`**: reading saved transcripts, with no DOM: `contentBlocks`, `userPrompt` and the text cleanup for slash commands, interruptions and task reports.
- **Input**: `chat/chat-input.ts` (textarea, `@` picker, drag and drop, path paste), `chat/input-menu.ts` (shared floating suggestion list that never takes focus), `chat/catalogue.ts` (slash-menu entries scanned from `.claude/skills`, `.claude/commands`, `~/.claude` and plugins, then reconciled with what Claude Code reports), `obsidian/references.ts` (formatting, finding and linkifying vault paths).
- **`obsidian/obsidian-internals.ts`**: every non-public Obsidian API (leaf `tabHeaderEl`/`updateHeader`, `vault.getConfig`, `hotkeyManager`, `dragManager`, internal and community plugins, menu and ribbon internals) as optional types behind small accessors. Check this file first when Obsidian updates.
- **`obsidian/workspace.ts`**: leaf helpers shared by the input, presenter and tools (`leafFilePath`, `openFiles`, `isInSidebar`).
- **`settings/workflows.ts`**: saved prompts that start a new chat (WF-1 to WF-6): the `Workflow` type, loading saved ones, and filling in `{{file}}`, with no DOM. `ApolloPlugin` registers one command per workflow (replaced whenever workflows change, IDs stable so hotkeys survive renames) and adds the menu items. Commands ask for the file with `pickFile`; menu items use the menu's file. `ChatView.run` sends a prompt; a workflow that doesn't send opens as a `draft`. Chats create and change them through the `workflow_list` and `workflow_save` tools, which save via `ApolloPlugin.saveWorkflow`.
- **`settings/settings.ts`**: `ApolloSettings`, its defaults, `loadSettings` (which replaces invalid saved values and drops unknown keys, so a new setting needs a line there) and `ApolloSettingTab`, the Obsidian-tool toggles and `WorkflowPage`, one workflow's page, drawn by hand because redrawing the tab while a declarative page is open empties the page. **`ui/modals.ts`**: `promptText`, `confirmAction`, `pickOne`, `pickFile`. **`transcript/markdown-stream.ts`**: `MarkdownStream`, which renders a reply as Markdown while it streams in (RND-1).
- **`ui/format.ts`**: small text helpers shared by views and tools (`errorMessage`, `plural`, `truncate`, `formatDuration`, `agentTotals`, and `isRecord` and `strings` for reading saved data).
- **Obsidian tools**: `obsidian/vault-tools.ts` builds an in-process SDK MCP server named `apollo` (tools reach Claude as `mcp__apollo__<tool>`) on Obsidian's API. Read-only tools go in `allowedTools`; the rest follow the permission mode. `obsidian/presenter.ts` handles `workspace_present`, reusing one marked pane per chat.

## Bundling gotchas

The SDK is **bundled** into `main.js`, not external (spec §7 says external; `docs/m0-findings.md` explains why that fails). `esbuild.config.mjs` works around Node-vs-DOM globals in Obsidian's renderer, scoped to the SDK's files:

- `import.meta.url` is defined as the bundle's file URL (the SDK calls `createRequire` on it).
- The SDK's `events` import goes to `src/shims/events.ts`, because Node's `setMaxListeners` rejects DOM `AbortSignal`s.
- `node:timers` is imported into the SDK modules, because DOM `setTimeout` has no `.unref()`. Without this, Stop leaves the `claude` process running.

The build also puts the licence notices of Apollo, the SDK and `zod` at the top of `main.js`, since minifying drops them. Bundling another package means adding its notice in `esbuild.config.mjs` and to the README's Licence section.

Aborting can end the SDK stream quietly instead of throwing, so check `signal.aborted` after the loop as well as in `catch`.

## Conventions

- Tabs for indentation (`.editorconfig`). Doc comments explain why, and cite spec IDs.
- In `styles.css`, use logical properties (`margin-inline-start`, not `margin-left`) so right-to-left interfaces mirror, and add elements holding people's or Claude's text to the `unicode-bidi: plaintext` rule.
- Use Obsidian's public API where possible. Internals live in `obsidian/obsidian-internals.ts`, typed as optional, and must tolerate being missing.
- User-facing behaviour is documented in `README.md` (Usage). Update it, and `spec.md` when requirements change, in the same commit as the feature.
- Before a release, run `docs/release-checks.md`. Releases bump the version in `manifest.json`, `package.json` and `package-lock.json` (both entries) and add an entry to `versions.json` with the manifest's `minAppVersion` (commit "Release x.y.z"). Then tag that commit on `main` `x.y.z`, with no `v`, and push the tag. `.github/workflows/release.yml` checks the versions, builds, attests the files and makes a draft release; write its notes and publish it by hand.
