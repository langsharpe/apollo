# Release checks

Instructions for an AI agent to check Apollo in the real app before a release. They cover what `npm test` can't: anything that draws, talks to Claude Code, or depends on Obsidian's windows and focus.

Run every check before a minor or major release. For a patch, run sections 1, 2, 3 and 12, plus the sections that cover what changed since the last tag (`git diff --stat <last tag>..HEAD`). If you skip a check, say so in the report.

## Rules

- **Only use the dev vault, `ApolloTest`.** Never point these checks at another vault. Every command below names it; keep it that way.
- **Only touch what you made.** Notes go in the `Release checks` folder. Delete only chats recorded by `setup` (below), by ID. The vault holds the user's own notes and chats, and they may start one while you work.
- **Put back what you change**: settings, interface language, layout. Section 12 checks this.
- **Use Haiku** (`model: "haiku"`) for chats, except where a check says otherwise. The whole run takes about ten short turns.
- **A check passes only if you saw it pass.** Don't infer a result from the source. Report what you couldn't check as not checked.
- **When something fails**, run it again on its own first, and work out whether Apollo or the check is wrong. Don't loosen a check to make it pass.
- This isn't a release. Don't bump versions, tag, push or publish unless the user asks.

## How to drive the app

Obsidian must be running with `ApolloTest` open and Apollo enabled. The snippets in this file are named. This shell function runs one by name, from the repo root:

```sh
check() { obsidian vault=ApolloTest eval code="$(awk -v n="$1" '$0=="```js " n{f=1;next} /^```/{f=0} f' docs/release-checks.md)"; }
shot() { obsidian vault=ApolloTest dev:screenshot path="$1" >/dev/null; sleep 0.5; obsidian vault=ApolloTest dev:screenshot path="$1"; }
```

Define both in each shell you open. Things that will otherwise catch you out:

- `dev:screenshot` returns the frame from *before* the latest change, so `shot` takes two. Look at the picture; don't just check that the file exists.
- Hot Reload reloads Apollo about a second after a build. To be sure the new build is running, run `obsidian vault=ApolloTest plugin:reload id=apollo`.
- A plugin reload closes running sessions, and an app reload also drops everything on `window`. Run `setup` again after either. It keeps the original record.
- Menus are native macOS menus by default, which aren't in the DOM or in screenshots. `setup` makes Obsidian draw them itself until the next app reload. Close one with `document.querySelectorAll(".menu").forEach(e => e.remove())`.
- `element.focus()` and `window.focus()` don't move focus between Obsidian's windows. Use the leaf's `getContainer().focus()`, then wait for it: focus arrives a few milliseconds later. Check `doc.hasFocus()`, not only `activeElement`, because each window keeps its own.
- The snippets use Apollo's private fields, so a refactor can break them. If one throws, fix the snippet here as part of the release.

The focus checks need Obsidian in front and nobody clicking elsewhere, so tell the user before running them. If a line marked `(start)` fails, the check wasn't set up properly and the lines after it mean nothing: run it again.

## 1. Build and unit tests

Before Apollo 1.0, `minAppVersion` should be the latest public Obsidian version (`latestVersion` in [desktop-releases.json](https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/desktop-releases.json), not the one under `beta`). If it isn't, tell the user. `obsidian version` shows the version you're testing on, which should be the same.

```sh
git status --short          # expect nothing, so you test what will be released
npm ci
npm run lint                # expect 0 errors and 1 warning, execCommand in chat-input.ts
npm run build
npm test                    # expect 0 failures
npm audit --omit=dev        # report anything found
```

If the SDK version changed since the last tag, also run the probes, which check the SDK behaviour Apollo depends on: `node scripts/probe-m3.mts --turns` and `node scripts/probe-m5.mts --turns`, plus the others listed in the README for the areas that changed.

## 2. Loading and setup

Save the settings file, which section 12 puts back:

```sh
RC=$(mktemp -d) && echo "$RC"   # note this path; later shells need it
cp ~/Code/ApolloTest/.obsidian/plugins/apollo/data.json "$RC/data.json"
obsidian vault=ApolloTest plugin:reload id=apollo
check setup
```

`setup` makes the test notes, records the open tabs and language, and adds the helpers the other snippets use. It stops if `Release checks` exists without its record, which means the folder isn't from this.

```js setup
(async () => {
	const dir = "Release checks", record = `${dir}/record.json`, fs = app.vault.adapter;
	const p = app.plugins.plugins.apollo;
	if (!p) return "STOP: Apollo isn't enabled";
	if (app.vault.getName() !== "ApolloTest") return "STOP: wrong vault";
	if (await fs.exists(dir) && !(await fs.exists(record))) return `STOP: ${dir} exists and isn't ours`;
	const again = await fs.exists(record);
	if (!again) {
		const open = [];
		app.workspace.iterateAllLeaves((l) => { open.push(l.view.getViewType()); });
		await app.vault.createFolder(dir);
		await fs.write(record, JSON.stringify({ sessions: [], language: localStorage.getItem("language"), open: open.sort() }));
		await app.vault.create(`${dir}/One.md`, "# One\n\nSee [[Release checks/Two|two]].\n\n## Target\n\nThe secret word is *pelican*.\n");
		await app.vault.create(`${dir}/Two.md`, "# Two\n\nBack to [[Release checks/One]].\n");
		await app.vault.create(`${dir}/Three.md`, "# Three\n");
		await app.vault.create(`${dir}/Four.md`, "# Four\n");
	}
	const rc = (window.__rc = {
		dir, p,
		note: (name) => app.vault.getFileByPath(`${dir}/${name}.md`),
		/** Collects PASS and FAIL lines for one snippet. */
		results() {
			const lines = [];
			const ok = (name, pass, detail) => lines.push(`${pass ? "PASS" : "FAIL"} ${name}${detail === undefined ? "" : `  [${detail}]`}`);
			return { ok, lines };
		},
		async until(test, ms = 45000) {
			for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await test()) return true;
			return false;
		},
		async chat(state = {}) {
			const leaf = await p.openChat({ model: "haiku", mode: "default", effort: null, ...state }, "tab");
			await sleep(300);
			return leaf;
		},
		/** Records a chat as ours, so cleanup may delete it. Call it for every chat that gets a session. */
		async track(id) {
			if (!id) return;
			const saved = JSON.parse(await fs.read(record));
			if (!saved.sessions.includes(id)) saved.sessions.push(id);
			await fs.write(record, JSON.stringify(saved));
		},
		/** Sends a prompt and waits for the turn to end. */
		async turn(view, text) {
			view.run(text);
			await rc.until(() => view.session?.working, 10000);
			const ended = await rc.until(() => !view.session?.working);
			await rc.track(view.sessionId);
			await sleep(500);
			return ended;
		},
		button: (el, text) => [...el.querySelectorAll("button")].find((b) => b.textContent === text && b.isShown()),
	});
	// Let menus be seen, until the app reloads.
	const list = app.workspace.getLeavesOfType("apollo-sessions")[0] ?? app.workspace.getLeftLeaf(false);
	if (list.view.getViewType() !== "apollo-sessions") await list.setViewState({ type: "apollo-sessions" });
	await app.workspace.revealLeaf(list);
	const Menu = Object.getPrototypeOf(list.view.menu({ sessionId: "x", summary: "x" }, false));
	if (!Menu.__drawn) {
		Menu.__drawn = true;
		for (const name of ["showAtPosition", "showAtMouseEvent"]) {
			const show = Menu[name];
			Menu[name] = function (...args) { this.setUseNativeMenu(false); return show.apply(this, args); };
		}
	}
	return `${again ? "Helpers added again" : "Set up"}: Apollo ${p.manifest.version}, Obsidian ${document.title.match(/[\d.]+$/)?.[0] ?? "?"}`;
})()
```

Then check:

- [ ] **The version is the one being released**, in `setup`'s output.
- [ ] **No errors on load.** `obsidian vault=ApolloTest dev:errors` shows nothing from Apollo. "ResizeObserver loop" lines are harmless.
- [ ] **Loading starts no process.** With no message sent since the reload, no open chat has a process: `check idle` passes.
- [ ] **Startup time.** After `obsidian vault=ApolloTest reload`, `dev:startup` shows Apollo well under 200 ms (it was 78 ms in 0.6.0). Run `check setup` again.

```js idle
(async () => {
	const { ok, lines } = __rc.results();
	const leaf = await __rc.chat();
	const chats = app.workspace.getLeavesOfType("apollo-chat");
	ok("no chat has a process before its first message", chats.every((l) => !l.view.session?.running), `${chats.length} open`);
	leaf.detach();
	return lines.join("\n");
})()
```

## 3. A real conversation

`check conversation` runs two Haiku turns: streaming, Markdown, memory between turns, and reloading from Claude Code's saved transcript.

```js conversation
(async () => {
	const { ok, lines } = __rc.results();
	const leaf = await __rc.chat(), v = leaf.view;
	let early = false;
	const seen = new MutationObserver(() => { if (v.session?.working && v.contentEl.querySelector(".apollo-assistant li")) early = true; });
	seen.observe(v.contentEl, { childList: true, subtree: true });
	ok("first turn ends", await __rc.turn(v, "Without tools, reply with exactly: a level-2 heading 'Test', a ten-item bullet list of animals, a fenced js code block containing `const a = 1;`, then the sentence 'All done.'"));
	seen.disconnect();
	const reply = v.contentEl.querySelector(".apollo-assistant");
	ok("Markdown renders while it streams", early);
	ok("heading, list and code block", !!reply?.querySelector("h2") && reply.querySelectorAll("li").length === 10 && !!reply.querySelector("pre code"));
	ok("second turn ends", await __rc.turn(v, "What was the heading? Answer with that one word."));
	const last = [...v.contentEl.querySelectorAll(".apollo-assistant")].pop()?.textContent ?? "";
	ok("it remembers the first turn", /test/i.test(last), last.trim().slice(0, 40));
	// Notes such as "Done in 3s" aren't saved, so compare only what was said.
	const said = () => [...v.contentEl.querySelectorAll(".apollo-user, .apollo-assistant")].map((e) => e.textContent.trim()).join("\n");
	const before = said();
	await v.loadSession(v.sessionId);
	await sleep(500);
	ok("history reloads with the same messages", said() === before, `${before.length} characters`);
	ok("no errors shown", !v.contentEl.querySelector(".apollo-error"));
	leaf.detach();
	return lines.join("\n");
})()
```

Take a screenshot during another turn and look at it:

- [ ] The sent message is at the top, with the reply streaming in below it.
- [ ] The status row says what Claude is doing and for how long, and the tab shows the running dot.
- [ ] The title changes from "New chat" after the first turn, and the chat appears in the chat list.
- [ ] `claude --resume <id>`, run in the vault's folder with the chat's session ID, opens the conversation. Leave without sending anything. (The picker that plain `claude --resume` shows leaves out Apollo's chats.) It needs a real terminal: from a script, use a pty and keep reading it until Claude exits, or it hangs.

## 4. Approvals, questions and stopping

`check approvals` uses Ask mode: it denies one write, allows another, and stops a running turn.

```js approvals
(async () => {
	const { ok, lines } = __rc.results();
	const leaf = await __rc.chat(), v = leaf.view, { dir } = __rc;
	const card = () => [...v.contentEl.querySelectorAll(".apollo-card")].find((c) => __rc.button(c, "Allow once"));
	const write = async (name, choice) => {
		const old = __rc.note(name); // From an earlier run.
		if (old) await app.vault.delete(old);
		v.run(`Use the Write tool once to create "${dir}/${name}.md" containing the word ok. If it's refused, don't try again. Then say done.`);
		const shown = await __rc.until(card);
		await __rc.track(v.sessionId);
		ok(`${choice}: the card appears`, shown);
		ok(`${choice}: nothing is written before the answer`, !(await app.vault.adapter.exists(`${dir}/${name}.md`)));
		if (!shown) return;
		__rc.button(card(), choice).click();
		await __rc.until(() => !v.session?.working);
		await sleep(500);
	};
	await write("denied", "Deny");
	ok("Deny: the note isn't made", !(await app.vault.adapter.exists(`${dir}/denied.md`)));
	await write("allowed", "Allow once");
	ok("Allow once: the note is made", await app.vault.adapter.exists(`${dir}/allowed.md`));
	v.run("Without tools, count from 1 to 2000 in words, one per line.");
	await __rc.until(() => v.session?.working);
	await sleep(4000);
	const start = performance.now();
	v.stop();
	ok("Stop ends the turn within 5 s", await __rc.until(() => !v.session?.working, 5000), `${Math.round(performance.now() - start)} ms`);
	ok("the chat works after Stop", await __rc.turn(v, "Reply with the word ok."));
	const { session } = v;
	leaf.detach();
	await sleep(2000);
	ok("closing the chat ends its process", !session?.running);
	return lines.join("\n");
})()
```

Then by hand:

- [ ] **Questions.** Ask Claude to use AskUserQuestion with two questions. The card shows one at a time with the caret in the answer box, Enter moves on, Enter on the last one submits, and Claude's reply uses both answers.
- [ ] **Plan mode.** In a Plan chat, ask for a small edit (without saying "plan only", or Claude stops after the plan). The plan card renders Markdown, and *Approve and ask before edits* changes the mode dropdown to Ask, and the edit then asks first.
- [ ] **Queued messages.** Send a message during a turn. It waits, then runs. Stopping the turn instead puts it back in the input.
- [ ] **Subagents.** Ask for one Explore subagent. It gets its own row with steps and a time, and the chat stays working until it ends. No "Done in 0.0s" follows the last reply.
- [ ] **Narrow panes.** In a pane about 350 px wide, a chat with replies doesn't scroll sideways.
- [ ] **No stray processes.** Count with `pgrep -f "claude.*--output-format stream-json" | wc -l` before opening a chat and after closing it. The counts match. Don't kill any: other sessions on this computer look the same.

## 5. Model, effort and mode

- [ ] Change the model, effort and mode mid-chat from the toolbar. The next turn works, and the info icon's tooltip shows the new model.
- [ ] In a narrow pane (about 300 px, such as the right sidebar) the toolbar wraps, with Send and Stop in view and no sideways scrolling.
- [ ] The effort dropdown offers what the model supports, and is hidden after `/model claude-haiku-4-5-20251001`, which has no levels.
- [ ] `/model`, `/effort high` and `/mode plan` do the same from the input, and the dropdowns follow.
- [ ] Reopening a chat after switching its model shows only messages you sent, with no "/model" message.

## 6. Chat list and forks

- [ ] Right-click a test chat: Open, Fork, Rename, Pin, Copy session ID and Delete all work. Forks nest under their parent, and pinned chats move to the top. Delete asks first.
- [ ] *Fork from here* under your second message opens a new chat without that message, and puts it in the input.
- [ ] Double-click the title above the transcript to rename it. The tab and the list follow.
- [ ] Search narrows the list.

Forks are new chats: pass each one's ID to `__rc.track(id)` so that cleanup deletes it.

## 7. Input, references and slash menu

- [ ] `@` opens the file picker, filters as you type (a space ends the search), and Enter inserts a path.
- [ ] `/` opens the menu at once, grouped, each row with a source badge. Commands from `.claude` and `~/.claude` are listed.
- [ ] Arrow keys, Tab, Enter and Esc work in both menus, and the caret stays in the input.
- [ ] Pasting an absolute path to a vault note turns it into a relative one, and Mod+Z undoes it.
- [ ] *Add current note to chat*, *Add selection to chat* and the open-notes button insert the right text.
- [ ] A path in Claude's reply opens the note when clicked. A path with spaces is only a link if it's in quotes.

## 8. Obsidian tools

In an Ask chat, ask for each of these, one at a time:

- [ ] "What links to Release checks/Two.md?" uses `vault_links`, doesn't ask for approval, and names One.
- [ ] These depend on Obsidian's "Automatically update internal links" setting, which may be off in this vault. Check the next one with it on, then put it back.
- [ ] "Use vault_move to rename Release checks/Two.md to Renamed.md" asks first. Afterwards the link in `One.md` points to the new name, and the chat shows a before/after summary. Rename it back the same way.
- [ ] "Show me Release checks/One.md at the Target heading" opens it beside the chat, scrolled to the heading, with Apollo's icon on its tab and the caret still in the chat's input.

## 9. Pop-out windows

`check popout` makes no model calls. Windows open and close while it runs.

```js popout
(async () => {
	const w = app.workspace, { ok, lines } = __rc.results(), made = [];
	const [one, two, three, four] = ["One", "Two", "Three", "Four"].map(__rc.note);
	try {
		const leaf = await __rc.chat();
		made.push(leaf);
		w.moveLeafToPopout(leaf);
		await sleep(1200);
		const v = leaf.view, show = v.presenter, chatWin = v.containerEl.win, box = v.contentEl.querySelector("textarea");
		const where = () => `window ${chatWin.document.hasFocus()}, caret ${chatWin.document.activeElement === box}, active tab ${w.activeLeaf === leaf}`;
		const typing = () => where() === "window true, caret true, active tab true";
		const settle = () => sleep(700); // Focus moves between windows late.
		leaf.getContainer().focus();
		w.setActiveLeaf(leaf, { focus: true });
		v.focusInput();
		await settle();
		ok("(start) the chat is in its own window, with the caret", chatWin !== window && typing(), where());

		show.newTurn();
		await show.present(one.path, { placement: "beside" });
		await settle();
		const pane = show.pane;
		ok("beside: opens in the chat's window, marked", pane?.view.containerEl.win === chatWin && !!pane.tabHeaderEl.querySelector(".apollo-presentation-marker"));
		ok("beside: typing stays in the chat", typing(), where());
		await show.present(two.path);
		ok("the pane is reused", show.pane === pane && pane.view.file === two);
		pane.detach();
		await sleep(300);

		const main = w.createLeafInParent(w.rootSplit.children[0], 0);
		made.push(main);
		await main.openFile(one);
		await settle(); // Opening it focuses the main window, late.
		leaf.getContainer().focus();
		w.setActiveLeaf(leaf, { focus: true });
		v.focusInput();
		await settle();
		ok("(start) typing is in the chat", typing(), where());
		show.newTurn();
		await show.present(three.path, { placement: "auto" });
		await settle();
		if (show.pane) made.push(show.pane);
		ok("auto: opens beside the note in the main window", show.pane?.view.containerEl.win === window);
		ok("auto: typing stays in the chat", typing(), where());

		const drop = (item) => {
			v.input.value = "";
			app.dragManager.draggable = item;
			for (const type of ["dragover", "drop"]) box.dispatchEvent(new chatWin.DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new chatWin.DataTransfer() }));
			app.dragManager.draggable = null;
			return v.input.value;
		};
		ok("dropping a note", drop({ type: "file", file: one }).includes(one.path));
		ok("dropping a folder", drop({ type: "folder", file: one.parent }).includes(`${__rc.dir}/`));
		const both = drop({ type: "files", files: [one, two] });
		ok("dropping two notes", both.includes(one.path) && both.includes(two.path));
		v.input.value = "";

		// The other way round: the chat in the main window, the note in a pop-out.
		w.rootSplit.focus();
		w.setActiveLeaf(main, { focus: true });
		await settle(); // New tabs open in the active window.
		const home = await __rc.chat(), away = w.getLeaf("tab");
		made.push(home, away);
		await away.openFile(four);
		w.moveLeafToPopout(away);
		await sleep(1200);
		home.getContainer().focus();
		w.setActiveLeaf(home, { focus: true });
		home.view.focusInput();
		await settle();
		const typingHome = () => document.hasFocus() && w.activeLeaf === home && document.activeElement === home.view.contentEl.querySelector("textarea");
		ok("(start) typing is in a chat in the main window", home.view.containerEl.win === window && typingHome());
		home.view.presenter.newTurn();
		const how = await home.view.presenter.present(four.path);
		await settle();
		ok("a note already open in a pop-out isn't opened twice", /already open/.test(how));
		ok("showing it leaves typing in the main window", typingHome());

		chatWin.close();
		await sleep(800);
		ok("closing the window closes the chat", !w.getLeavesOfType("apollo-chat").includes(leaf));
	} catch (err) {
		lines.push(`FAIL threw: ${err.stack}`);
	} finally {
		app.dragManager.draggable = null;
		for (const l of made.reverse()) l.detach();
	}
	return lines.join("\n");
})()
```

A script can't do these. Ask the user to do them, or report them as not checked:

- [ ] Drag a chat's tab out of the window by hand. It keeps its transcript and draft.
- [ ] Drop a file from Finder on a chat in a pop-out. Its path is added, in quotes if it has spaces, with the warning that it's outside the vault.

## 10. Right-to-left interface

Obsidian has to restart in Arabic. The language is shared by all the computer's vaults, and others pick it up if they reload, so switch back as soon as you're done.

```sh
obsidian vault=ApolloTest eval code="localStorage.setItem('language','ar'); setTimeout(() => app.commands.executeCommandById('app:reload'), 200); 'ok'"
sleep 5; check setup; check rtl; shot "$RC/rtl.png"
```

`check rtl` fills the chat list with made-up chats, in memory only, and opens the slash menu.

```js rtl
(async () => {
	if (!document.body.hasClass("mod-rtl")) return "STOP: Obsidian isn't in a right-to-left language";
	const { ok, lines } = __rc.results(), { p } = __rc, { store } = p;
	p.saveData = async () => {}; // Nothing made up is saved. An app reload undoes all of this.
	const titles = { p1: "محادثة مثبتة بالعربية", a: "Release plan", a1: "Release plan (fork)", a2: "A deeper fork with a title long enough to be cut off at the end of its row", b: "تلخيص Untitled.md (مسودة)", c: "Open chat!" };
	const fake = Object.entries(titles).map(([sessionId, summary], i) => ({ sessionId, summary, customTitle: summary, lastModified: Date.now() - i * 60000, fileSize: 1 }));
	store.list = async () => fake;
	store.isPinned = (id) => id === "p1";
	Object.defineProperty(store, "meta", { configurable: true, value: { ...store.meta, forkedFrom: { a1: "a", a2: "a1" } } });
	p.openSessionIds = () => new Set(["c"]);
	const list = app.workspace.getLeavesOfType("apollo-sessions")[0];
	await app.workspace.revealLeaf(list);
	await list.view.refresh();
	const rows = [...list.view.contentEl.querySelectorAll(".apollo-session")];
	const indent = (i) => rows[i].getBoundingClientRect().right - rows[i].querySelector(".apollo-session-title").getBoundingClientRect().right;
	ok("forks indent from the right", indent(1) < indent(2) && indent(2) < indent(3));

	const leaf = await __rc.chat(), box = leaf.view.contentEl.querySelector("textarea");
	box.focus();
	box.value = "/c";
	box.setSelectionRange(2, 2);
	box.dispatchEvent(new InputEvent("input", { bubbles: true }));
	await sleep(700);
	const menu = [...leaf.view.containerEl.querySelectorAll(".apollo-menu")].find((e) => e.isShown());
	const edges = [...(menu?.querySelectorAll(".suggestion-content") ?? [])].map((c) => Math.max(...[...c.children].map((e) => c.getBoundingClientRect().right - e.getBoundingClientRect().right)));
	ok("commands and descriptions line up on the right", edges.length > 0 && edges.every((gap) => gap < 1), `${edges.length} rows`);
	return lines.join("\n");
})()
```

Look at the screenshot, then open the `@` menu, a chat row's ⋯ menu, the tab's ⋯ menu, and a saved chat with tool calls:

- [ ] Everything is mirrored: the list's pins, fork icons and open marker are on the right, badges on the left, Send on the left.
- [ ] English sentences keep their full stop at the end, not the start, and counts read "2 tools", not "tools 2".
- [ ] Arabic titles are cut off on the left, English ones on the right.
- [ ] Chevrons on collapsed rows point left.
- [ ] Code, commands and paths still read left to right.

Put the language back with `setup`'s record, then look at the slash menu in English too:

```sh
obsidian vault=ApolloTest eval code="(async () => { const { language } = JSON.parse(await app.vault.adapter.read('Release checks/record.json')); if (language) localStorage.setItem('language', language); else localStorage.removeItem('language'); setTimeout(() => app.commands.executeCommandById('app:reload'), 200); return 'language: ' + language })()"
sleep 5; check setup
```

## 11. Settings, workflows and restarting

- [ ] Every settings page opens without errors. A workflow's page opens, and isn't empty after you change something.
- [ ] Searching settings for "idle" and "permission mode" finds Apollo's settings.
- [ ] A workflow with `{{file}}` run from the command palette asks for the file. With *Send immediately* off, it opens a chat with the prompt as a draft, caret at the end.
- [ ] Renaming a workflow keeps its hotkey.
- [ ] *Show thinking and tool calls* shows and hides those rows in open chats.
- [ ] **Bad settings don't break loading.** Write `{"defaultModel": 5, "workflows": "x"}` to Apollo's `data.json`, reload the plugin, and check that it loads with defaults. Copy `$RC/data.json` back and reload again.
- [ ] **Restarting.** With a saved chat open and a draft in its input, run `obsidian vault=ApolloTest reload`. The chat, draft and scroll position come back, without starting a process.
- [ ] **Updating.** If you can, install the previous release's three files, open a chat, then install the new ones and reload. Settings, pins and chats survive.

Check appearance in a light and a dark theme: a chat with a code block, a tool call and an approval card, and the chat list.

## 12. Cleaning up

Close any chats you opened that have no messages, then:

```sh
check cleanup
# The command catalogue cached in this file changes by itself; the settings shouldn't.
cp "$RC/data.json" ~/Code/ApolloTest/.obsidian/plugins/apollo/data.json
obsidian vault=ApolloTest plugin:reload id=apollo
obsidian vault=ApolloTest dev:errors
```

`cleanup` deletes the recorded chats and moves the test folder to the trash. It lists differences in open tabs; an empty tab replaced by another is fine.

```js cleanup
(async () => {
	const { dir, p } = __rc, record = JSON.parse(await app.vault.adapter.read(`${dir}/record.json`)), out = [];
	// From the saved state, since tabs not looked at since a restart have no real view yet.
	const state = (l) => l.getViewState().state ?? {}, ours = [];
	for (const l of app.workspace.getLeavesOfType("apollo-chat")) if (record.sessions.includes(state(l).sessionId)) ours.push(l);
	app.workspace.iterateAllLeaves((l) => { if (String(state(l).file ?? "").startsWith(`${dir}/`)) ours.push(l); });
	for (const l of ours) l.detach();
	await sleep(1000);
	for (const id of record.sessions) if (await p.store.info(id)) await p.store.delete(id);
	const left = (await p.store.list()).filter((s) => record.sessions.includes(s.sessionId)).length;
	out.push(`${record.sessions.length} test chats recorded, ${left} left`);
	await app.vault.trash(app.vault.getFolderByPath(dir), true);
	out.push(`language ${localStorage.getItem("language") === record.language ? "restored" : "NOT RESTORED"}`);
	const open = [];
	app.workspace.iterateAllLeaves((l) => { open.push(l.view.getViewType()); });
	out.push(`tabs before: ${record.open.join(", ")}`, `tabs now: ${open.sort().join(", ")}`);
	return out.join("\n");
})()
```

## Report

Give the user, in this order:

1. Whether it's ready to release.
2. Each failure: what you did, what you expected, what happened, and whether the last release did it too.
3. What wasn't checked, and why. Always list the two by-hand pop-out checks unless the user did them, and the lowest supported Obsidian version (`minAppVersion`) unless you ran that version.
4. The versions you used: Apollo, Obsidian, Claude Code (`claude --version`) and macOS.
5. Anything you couldn't put back.

If a check here was wrong or out of date, fix this file in its own commit.
