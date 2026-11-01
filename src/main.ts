import { FileSystemAdapter, Notice, Plugin, TFile, View, WorkspaceTabs, debounce, setIcon, type Editor, type Menu, type TAbstractFile, type WorkspaceLeaf } from "obsidian";
import { CommandCatalogue, type CatalogueCache } from "./catalogue";
import { CHAT_VIEW_TYPE, ChatView, NEW_CHAT_TITLE, type ChatViewState } from "./chat-view";
import { userPrompt } from "./transcript-history";
import type { ChatSession } from "./chat-session";
import { errorMessage } from "./format";
import { confirmAction, pickFile, promptText } from "./modals";
import { deferredHeader, menuSectionOrder, printHotkey, refreshTabHeader, setRibbonItemIcon, usedMenuSections } from "./obsidian-internals";

import { formatSelection } from "./references";
import { SESSION_LIST_VIEW_TYPE, SessionListView } from "./session-list-view";
import { SessionStore, type SessionMeta } from "./sessions";
import { APOLLO_ICONS, ApolloSettingTab, ApolloSettings, DEFAULT_SETTINGS, type ChatPlacement } from "./settings";
import { isRunnable, loadWorkflow, usesFile, workflowName, workflowPrompt, type Workflow } from "./workflows";
import { openFiles } from "./workspace";

interface PluginData extends Partial<ApolloSettings> {
	sessionMeta?: Partial<SessionMeta>;
	catalogue?: CatalogueCache;
}

/** Where "Add to chat" puts references. */
type ChatTarget = "active" | "new";

/** A message to fork from: the fork keeps the conversation up to it. */
export interface ForkPoint {
	uuid: string;
	role: "user" | "assistant";
}

export default class ApolloPlugin extends Plugin {
	override settings: ApolloSettings = { ...DEFAULT_SETTINGS };
	store!: SessionStore;
	catalogue!: CommandCatalogue;

	/** Sessions with a running Claude Code process, so every process can be killed on unload. */
	readonly sessions = new Set<ChatSession>();

	/** The chat that last had focus, where "Add to chat" goes. */
	private lastChat: WorkspaceLeaf | null = null;

	/** IDs of the commands registered for workflows, so they can be replaced when workflows change. */
	private workflowCommandIds: string[] = [];

	/** The "New Apollo chat" ribbon button, which shows the icon setting. */
	private ribbonEl: HTMLElement | null = null;

	private settingTab!: ApolloSettingTab;

	private readonly requestSave = debounce(() => void this.save(), 1000, true);

	override async onload(): Promise<void> {
		const { sessionMeta, catalogue, ...settings }: PluginData = (await this.loadData()) ?? {};
		this.settings = { ...DEFAULT_SETTINGS, ...settings };
		// An icon since dropped from the list falls back to the default.
		if (!(this.settings.icon in APOLLO_ICONS)) this.settings.icon = DEFAULT_SETTINGS.icon;
		// Workflows saved without an ID get one now, and keep it, so their commands' hotkeys stick.
		this.settings.workflows = (settings.workflows ?? []).map(loadWorkflow);
		if (settings.workflows?.some((w) => !w.id)) this.requestSave();
		this.store = new SessionStore(
			() => this.vaultPath(),
			{ pinned: sessionMeta?.pinned ?? [], forkedFrom: sessionMeta?.forkedFrom ?? {} },
			() => this.save(),
		);
		// Served from the cache at once; re-scanned once the layout is ready, off the startup path (SLS-3).
		this.catalogue = new CommandCatalogue(() => this.vaultPath(), catalogue ?? {}, () => this.requestSave());
		this.app.workspace.onLayoutReady(() => void this.catalogue.scan());
		// ~/.claude isn't watched; check it when Obsidian regains focus (SLS-4).
		this.registerDomEvent(window, "focus", () => this.catalogue.scanIfStale());
		this.register(() => {
			this.catalogue.close();
			this.requestSave.run();
		});
		this.settingTab = new ApolloSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);

		this.registerView(CHAT_VIEW_TYPE, (leaf) => new ChatView(leaf, this));
		this.registerView(SESSION_LIST_VIEW_TYPE, (leaf) => new SessionListView(leaf, this));
		this.app.workspace.onLayoutReady(() => this.repairGhostTabs());

		this.registerCommands();
		this.registerMenus();
		this.registerEmptyTabActions();

		this.ribbonEl = this.addRibbonIcon(this.settings.icon, "New Apollo chat", () => void this.openChat());
		this.addRibbonIcon("messages-square", "Open Apollo chat list", () => void this.openChatList());

		this.registerEvent(this.app.workspace.on("quit", () => this.closeAll()));
		// The chat that last had focus is where "Add to chat" goes.
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				if (leaf?.view instanceof ChatView) this.lastChat = leaf;
				// Hotkeys can change while a tab is open; refresh the shown one when an empty tab gets focus.
				if (leaf?.view.getViewType() === "empty") this.addEmptyTabActions();
			}),
		);
	}

	private registerCommands(): void {
		// TAB-3.
		this.addCommand({
			id: "new-chat",
			name: "New chat",
			callback: () => void this.openChat(),
		});
		this.addCommand({
			id: "new-chat-in-split",
			name: "New chat in split",
			callback: () => void this.openChat({}, "split-right"),
		});
		// TAB-3a. Mod+Shift+N is core "New note in new pane", so the default is Mod+Alt+N.
		this.addCommand({
			id: "new-chat-in-current-pane",
			name: "New chat in current pane",
			hotkeys: [{ modifiers: ["Mod", "Alt"], key: "N" }],
			callback: () => this.newChatInCurrentPane(),
		});
		this.addCommand({
			id: "close-chat",
			name: "Close chat",
			checkCallback: (checking) => this.withActiveChat(checking, (view) => view.leaf.detach()),
		});
		this.addCommand({
			id: "toggle-work",
			name: "Show or hide thinking and tool calls",
			checkCallback: (checking) => this.withActiveChat(checking, (view) => view.toggleWork()),
		});
		this.addCommand({
			id: "focus-next-chat",
			name: "Focus next chat",
			callback: () => void this.focusChat(1),
		});
		this.addCommand({
			id: "focus-previous-chat",
			name: "Focus previous chat",
			callback: () => void this.focusChat(-1),
		});
		this.addCommand({
			id: "open-chat-list",
			name: "Open chat list",
			callback: () => void this.openChatList(),
		});
		// CTX-4. Mod+Shift+L is free in a default Obsidian (M0 findings).
		this.addCommand({
			id: "add-current-note",
			name: "Add current note to chat",
			hotkeys: [{ modifiers: ["Mod", "Shift"], key: "L" }],
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) void this.addToChat([file], "active");
				return true;
			},
		});
		// CTX-5.
		this.addCommand({
			id: "add-selection",
			name: "Add selection to chat",
			editorCheckCallback: (checking, editor, ctx) => {
				if (!ctx.file || !editor.somethingSelected()) return false;
				if (!checking) void this.addSelection(editor, ctx.file);
				return true;
			},
		});
		this.registerWorkflowCommands();
	}

	/**
	 * One command per workflow, named after it (WF-4). The ID is the
	 * workflow's, so a hotkey survives a rename. Called again whenever
	 * workflows change.
	 */
	registerWorkflowCommands(): void {
		for (const id of this.workflowCommandIds) this.removeCommand(id);
		this.workflowCommandIds = this.settings.workflows.map((workflow) => {
			// removeCommand takes the ID without the plugin's prefix, which addCommand adds.
			const id = `workflow-${workflow.id}`;
			this.addCommand({
				id,
				name: workflowName(workflow),
				icon: "workflow",
				checkCallback: (checking) => {
					if (!isRunnable(workflow)) return false;
					if (!checking) void this.runWorkflowFromCommand(workflow);
					return true;
				},
			});
			return id;
		});
	}

	/**
	 * Adds a workflow, or replaces the saved one with its ID (WF-6). The saved
	 * object is updated rather than swapped, because an open settings page
	 * edits that object.
	 */
	async saveWorkflow(workflow: Workflow): Promise<void> {
		const saved = this.settings.workflows.find((w) => w.id === workflow.id);
		if (saved) Object.assign(saved, workflow);
		else this.settings.workflows.push(workflow);
		this.registerWorkflowCommands();
		// Settings keeps the list it last built, even across closing and reopening.
		this.settingTab.update();
		await this.save();
	}

	/**
	 * Runs a workflow from its command. One that uses `{{file}}` always asks
	 * which file, with the active note first, then the rest of the open notes,
	 * so Enter takes the note you're on (WF-4).
	 */
	private async runWorkflowFromCommand(workflow: Workflow): Promise<void> {
		if (!usesFile(workflow)) {
			await this.runWorkflow(workflow, null);
			return;
		}
		const active = this.app.workspace.getActiveFile();
		const first = [...(active ? [active] : []), ...openFiles(this.app)];
		const file = await pickFile(this.app, first, `Pick a file for ${workflowName(workflow)}`);
		if (file) await this.runWorkflow(workflow, file);
	}

	/** A command that runs on the active chat and is unavailable without one. */
	private withActiveChat(checking: boolean, run: (view: ChatView) => void): boolean {
		const view = this.app.workspace.getActiveViewOfType(ChatView);
		if (!view) return false;
		if (!checking) run(view);
		return true;
	}

	private registerMenus(): void {
		// CTX-3.
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				this.addChatMenuItems(menu, [file]);
				if (file instanceof TFile) this.addWorkflowItems(menu, file);
			}),
		);
		this.registerEvent(this.app.workspace.on("files-menu", (menu, files) => this.addChatMenuItems(menu, files)));
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor, info) => {
				const file = info.file;
				if (!file) return;
				if (editor.somethingSelected()) {
					// The editor menu's "action" group comes after the clipboard items and is unused for selections.
					menu.addItem((item) =>
						item
							.setSection("action")
							.setTitle("Add selection to chat")
							.setIcon(this.settings.icon)
							.onClick(() => void this.addSelection(editor, file)),
					);
				}
				this.addWorkflowItems(menu, file);
			}),
		);
	}

	/**
	 * Workflows switched on for menus, each an item of its own that runs on
	 * the menu's file, in a section menus don't list, which puts them last,
	 * below core's items (WF-3).
	 */
	private addWorkflowItems(menu: Menu, file: TFile): void {
		for (const workflow of this.settings.workflows) {
			if (!workflow.showInMenu || !isRunnable(workflow)) continue;
			menu.addItem((item) =>
				item
					.setSection("apollo-workflows")
					.setTitle(workflowName(workflow))
					.setIcon("workflow")
					.onClick(() => void this.runWorkflow(workflow, file)),
			);
		}
	}

	/**
	 * Opens a new chat with a workflow's prompt for `file`, and sends it, or
	 * leaves it in the input with a space after it, ready for the rest (WF-3, WF-5).
	 */
	private async runWorkflow(workflow: Workflow, file: TFile | null): Promise<void> {
		const prompt = workflowPrompt(workflow, file, this.settings.referenceFormat);
		if (!workflow.send) {
			await this.openChat({ draft: `${prompt} ` });
			return;
		}
		const leaf = await this.openChat();
		await leaf.loadIfDeferred();
		if (leaf.view instanceof ChatView) leaf.view.run(prompt);
	}

	private registerEmptyTabActions(): void {
		// Empty tabs get a "New chat" button next to core's "New note" and "Go to file".
		this.app.workspace.onLayoutReady(() => this.addEmptyTabActions());
		this.registerEvent(this.app.workspace.on("layout-change", () => this.addEmptyTabActions()));
		this.register(() => {
			for (const leaf of this.app.workspace.getLeavesOfType("empty")) leaf.view.containerEl.querySelector(".apollo-new-chat-action")?.remove();
		});
	}

	override onunload(): void {
		this.closeAll();
	}

	async save(): Promise<void> {
		const data: PluginData = { ...this.settings, sessionMeta: this.store.meta, catalogue: this.catalogue.toCache() };
		await this.saveData(data);
	}

	vaultPath(): string {
		const adapter = this.app.vault.adapter;
		if (!(adapter instanceof FileSystemAdapter)) throw new Error("Apollo needs a desktop vault.");
		return adapter.getBasePath();
	}

	/**
	 * Opens a chat where the "Open new chats in" setting says. With a session
	 * ID, focuses the tab that already has it, or resumes it in a new one.
	 */
	async openChat(state: Partial<ChatViewState> = {}, placement: ChatPlacement = this.settings.openChatsIn): Promise<WorkspaceLeaf> {
		const existing = state.sessionId ? this.chatLeaves().find((leaf) => leafSessionId(leaf) === state.sessionId) : undefined;
		const leaf = existing ?? this.newLeaf(placement);
		return this.showChat(leaf, existing ? undefined : state);
	}

	/** Focuses `leaf`, first making it a chat with `state` when one is given. */
	private async showChat(leaf: WorkspaceLeaf, state?: Partial<ChatViewState>): Promise<WorkspaceLeaf> {
		if (state) await leaf.setViewState({ type: CHAT_VIEW_TYPE, active: true, state: { ...state } });
		await this.focusLeaf(leaf);
		return leaf;
	}

	/** Adds file and folder references to a chat's input (CTX-3, CTX-4). */
	async addToChat(files: TAbstractFile[], target: ChatTarget): Promise<void> {
		await this.withChat(target, (view) => view.insertReferences(files));
	}

	/** Adds `path:L10-L24` and the selected text as a quote (CTX-5). */
	private async addSelection(editor: Editor, file: TFile): Promise<void> {
		const from = editor.getCursor("from");
		const to = editor.getCursor("to");
		// A selection ending at the start of a line doesn't include that line.
		const toLine = to.ch === 0 && to.line > from.line ? to.line - 1 : to.line;
		const block = formatSelection(file, from.line + 1, toLine + 1, editor.getSelection());
		await this.withChat("active", (view) => view.insertBlock(block));
	}

	/**
	 * Focuses the chat that last had focus (or any open chat), or opens a new
	 * one, then hands it over.
	 */
	private async withChat(target: ChatTarget, use: (view: ChatView) => void): Promise<void> {
		const leaves = this.chatLeaves();
		// Before any chat has had focus (e.g. after a restart), prefer one that's on screen.
		const fallback = leaves.find((l) => !l.isDeferred) ?? leaves[0] ?? null;
		let leaf: WorkspaceLeaf | null = null;
		if (target === "active") leaf = this.lastChat && leaves.includes(this.lastChat) ? this.lastChat : fallback;
		if (leaf) await this.focusLeaf(leaf);
		else leaf = await this.openChat();
		await leaf.loadIfDeferred();
		if (leaf.view instanceof ChatView) use(leaf.view);
	}

	/**
	 * "Add to chat" gets a group of its own in file menus. Each menu orders
	 * its sections (the file explorer: title, open, action-primary, action,
	 * info, view, system, danger; a note's More options: close, pane, open,
	 * action, …) and puts sections it doesn't list after Delete. Core fills
	 * different ones in each: action-primary is free on a file but holds New
	 * note on a folder, and info is shared with Copy path. So take the first
	 * preferred section the menu lists and hasn't used yet.
	 */
	private addChatMenuItems(menu: Menu, files: TAbstractFile[]): void {
		if (!files.length) return;
		const what = files.length > 1 ? `${files.length} items` : "";
		const sections = menuSectionOrder(menu);
		const used = usedMenuSections(menu);
		const section = sections ? (["action-primary", "open", "close"].find((s) => sections.includes(s) && !used.has(s)) ?? "action") : "action";
		menu.addItem((item) =>
			item
				.setSection(section)
				.setTitle(what ? `Add ${what} to chat` : "Add to chat")
				.setIcon(this.settings.icon)
				.onClick(() => void this.addToChat(files, "active")),
		);
		menu.addItem((item) =>
			item
				.setSection(section)
				.setTitle(what ? `Add ${what} to new chat` : "Add to new chat")
				.setIcon("message-square-plus")
				.onClick(() => void this.addToChat(files, "new")),
		);
	}

	/** Session IDs open in a chat, including tabs Obsidian hasn't loaded yet. */
	openSessionIds(): Set<string> {
		return new Set(this.chatLeaves().map(leafSessionId).filter((id): id is string => !!id));
	}

	/**
	 * Forks a session into a new chat (HIST-3, HIST-3a). From an assistant
	 * message, the fork keeps everything up to that message. From a user
	 * message, it keeps everything before it and puts the message in the
	 * input, so it can be edited and sent again.
	 */
	async forkChat(sessionId: string, at?: ForkPoint): Promise<void> {
		try {
			let upTo = at?.uuid;
			let draft = "";
			if (at?.role === "user") {
				const messages = await this.store.messages(sessionId);
				const index = messages.findIndex((m) => m.uuid === at.uuid);
				if (index === -1) throw new Error("That message isn't in the saved transcript yet.");
				draft = userPrompt(messages[index]!.message);
				// Forking before the first message is just a new chat.
				if (index === 0) {
					await this.openChat({ draft });
					return;
				}
				upTo = messages[index - 1]!.uuid;
			}
			const forkId = await this.store.fork(sessionId, upTo);
			await this.openChat({ sessionId: forkId, draft });
		} catch (err) {
			new Notice(`Couldn't fork this chat: ${errorMessage(err)}`);
		}
	}

	copySessionId(sessionId: string): void {
		void navigator.clipboard.writeText(sessionId).then(() => new Notice("Session ID copied."));
	}

	async renameChat(sessionId: string, current: string): Promise<void> {
		const title = await promptText(this.app, "Rename chat", current, "Rename");
		if (!title || title === current) return;
		await this.saveChatTitle(sessionId, title);
	}

	/** Saves a chat's title to its transcript, where the CLI sees it too. Shows a notice if that fails. */
	async saveChatTitle(sessionId: string, title: string): Promise<void> {
		try {
			await this.store.rename(sessionId, title);
		} catch (err) {
			new Notice(`Couldn't rename this chat: ${errorMessage(err)}`);
		}
	}

	async deleteChat(sessionId: string, title: string): Promise<void> {
		const ok = await confirmAction(
			this.app,
			"Delete chat",
			`Delete “${title}”? This deletes its transcript from ~/.claude, so neither Apollo nor claude --resume can open it again.`,
			"Delete",
		);
		if (!ok) return;
		for (const leaf of this.chatLeaves()) if (leafSessionId(leaf) === sessionId) leaf.detach();
		try {
			await this.store.delete(sessionId);
		} catch (err) {
			new Notice(`Couldn't delete this chat: ${errorMessage(err)}`);
		}
	}

	private newChatInCurrentPane(): void {
		const view = this.app.workspace.getActiveViewOfType(View);
		if (view instanceof ChatView) view.newChat();
		else if (view?.getViewType() === "empty") void this.openChatIn(view.leaf);
		else void this.openChat();
	}

	/** Replaces a leaf's view, such as an empty tab's, with a new chat. */
	private async openChatIn(leaf: WorkspaceLeaf): Promise<void> {
		await this.showChat(leaf, {});
	}

	/**
	 * Adds "New chat" to each empty tab's actions, or updates its icon and hotkey.
	 * Obsidian has no API for them, so this adds a button to core's list,
	 * styled like core's own.
	 */
	private addEmptyTabActions(): void {
		// The hotkey that does the same from here: a chat in this tab.
		const hotkey = printHotkey(this.app, `${this.manifest.id}:new-chat-in-current-pane`);
		for (const leaf of this.app.workspace.getLeavesOfType("empty")) {
			const list = leaf.view.containerEl.querySelector<HTMLElement>(".empty-state-action-list");
			if (!list) continue;
			const action = list.querySelector<HTMLElement>(".apollo-new-chat-action") ?? this.createEmptyTabAction(list, leaf);
			const icon = action.querySelector<HTMLElement>(".text-button-icon");
			if (icon) setIcon(icon, this.settings.icon);
			action.querySelector(".empty-state-hotkey")?.remove();
			if (hotkey) action.createSpan({ cls: "empty-state-hotkey", text: ` ${hotkey}` });
		}
	}

	private createEmptyTabAction(list: HTMLElement, leaf: WorkspaceLeaf): HTMLElement {
		const action = list.createDiv({
			cls: "text-icon-button tappable mod-pill empty-state-action apollo-new-chat-action",
			attr: { tabindex: "0", role: "button", "aria-label": "New chat" },
		});
		action.createSpan({ cls: "text-button-icon" });
		action.createSpan({ cls: "text-button-label", text: "New chat" });
		action.addEventListener("click", () => void this.openChatIn(leaf));
		action.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" && e.key !== " ") return;
			e.preventDefault();
			void this.openChatIn(leaf);
		});
		return action;
	}

	private newLeaf(placement: ChatPlacement): WorkspaceLeaf {
		const { workspace } = this.app;
		if (placement === "right-sidebar") return workspace.getRightLeaf(false) ?? workspace.getLeaf("tab");
		// New tabs and splits go next to the most recent leaf. Obsidian can leave a
		// leaf in the main area outside any tab group (e.g. one opened when the area
		// was empty); a "tab" beside it is another bare leaf with no tab bar. Splitting
		// from it instead puts the new leaf in a tab group of its own.
		const recent = workspace.getMostRecentLeaf(workspace.rootSplit);
		if (recent && !(recent.parent instanceof WorkspaceTabs)) {
			return workspace.createLeafBySplit(recent, placement === "split-down" ? "horizontal" : "vertical");
		}
		switch (placement) {
			case "tab":
				return workspace.getLeaf("tab");
			case "split-right":
				return workspace.getLeaf("split", "vertical");
			case "split-down":
				return workspace.getLeaf("split", "horizontal");
		}
	}

	/** Chats that follow the setting pick up its new value. */
	applyShowWork(): void {
		for (const view of this.chatViews()) view.applyShowWork();
	}

	/**
	 * Shows the icon setting's new value everywhere it's already drawn. Menus
	 * read the setting when they open.
	 */
	applyIcon(): void {
		const { icon } = this.settings;
		if (this.ribbonEl) {
			setIcon(this.ribbonEl, icon);
			// The ribbon keeps its own copy for its menu and redraws; update it too.
			setRibbonItemIcon(this.app, this.ribbonEl, icon);
		}
		this.addEmptyTabActions();
		for (const view of this.chatViews()) view.applyIcon();
		this.repairGhostTabs();
	}

	private chatLeaves(): WorkspaceLeaf[] {
		return this.app.workspace.getLeavesOfType(CHAT_VIEW_TYPE);
	}

	/** The chats Obsidian has loaded; deferred tabs have no view yet. */
	private chatViews(): ChatView[] {
		return this.chatLeaves().flatMap((leaf) => (leaf.view instanceof ChatView ? [leaf.view] : []));
	}

	/**
	 * While Apollo's view is unregistered (a plugin reload, or Apollo disabled),
	 * Obsidian shows chat tabs as its unknown pane, with a ghost icon and
	 * "apollo-chat" as the title, and a layout saved then keeps both. A tab
	 * restored in the background is deferred and shows the saved icon and
	 * title until it's opened, and registering the view again only rebuilds
	 * loaded tabs. So put the right header on deferred chats, without loading
	 * them (TAB-4). This also gives them a newly chosen icon.
	 */
	private repairGhostTabs(): void {
		let repaired = false;
		for (const leaf of this.chatLeaves()) {
			if (!leaf.isDeferred) continue;
			const view = deferredHeader(leaf.view);
			const saved = leaf.getViewState().state?.title;
			const title = typeof saved === "string" && saved ? saved : NEW_CHAT_TITLE;
			if (view.icon === undefined || (view.icon === this.settings.icon && view.title === title)) continue;
			view.icon = this.settings.icon;
			view.title = title;
			refreshTabHeader(leaf);
			repaired = true;
		}
		if (repaired) this.app.workspace.requestSaveLayout();
	}

	/** Cycles focus through open chats. From outside a chat, starts at the first or last. */
	private async focusChat(step: 1 | -1): Promise<void> {
		const leaves = this.chatLeaves();
		if (!leaves.length) return;
		const active = this.app.workspace.getActiveViewOfType(ChatView)?.leaf;
		const index = active ? leaves.indexOf(active) : -1;
		const next = index === -1 ? (step === 1 ? 0 : leaves.length - 1) : (index + step + leaves.length) % leaves.length;
		await this.focusLeaf(leaves[next]!);
	}

	private async focusLeaf(leaf: WorkspaceLeaf): Promise<void> {
		await this.app.workspace.revealLeaf(leaf);
		this.app.workspace.setActiveLeaf(leaf, { focus: true });
		if (leaf.view instanceof ChatView) leaf.view.focusInput();
	}

	private async openChatList(): Promise<void> {
		await this.app.workspace.ensureSideLeaf(SESSION_LIST_VIEW_TYPE, "left", { active: true, reveal: true });
	}

	private closeAll(): void {
		for (const session of [...this.sessions]) session.close();
	}
}

/** The session a chat leaf shows. Works for deferred tabs, whose saved state stands in for the view. */
function leafSessionId(leaf: WorkspaceLeaf): string | null {
	if (leaf.view instanceof ChatView) return leaf.view.sessionId;
	const id = leaf.getViewState().state?.sessionId;
	return typeof id === "string" ? id : null;
}
