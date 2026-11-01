import type { EffortLevel } from "@anthropic-ai/claude-agent-sdk";
import { Notice, PluginSettingTab, SettingGroup, SettingPage, type App, type SettingDefinitionItem, type SettingDefinitionPage } from "obsidian";
import { resolveShellEnv } from "./cli";
import { EFFORT_LEVELS, modelOptions, PERMISSION_MODES, type ChatPermissionMode } from "./chat-options";
import type ApolloPlugin from "./main";
import { OBSIDIAN_TOOLS } from "./vault-tools";
import { FILE_PLACEHOLDER, newWorkflow, workflowName, workflowPreview, type Workflow } from "./workflows";

/** Where new chats open (TAB-2). */
export const CHAT_PLACEMENTS = {
	tab: "New tab",
	"split-right": "Split right",
	"split-down": "Split down",
	"right-sidebar": "Right sidebar",
} as const;

export type ChatPlacement = keyof typeof CHAT_PLACEMENTS;

/** How file and folder references are written into the input (CTX-8). */
export const REFERENCE_FORMATS = {
	plain: "Plain path (Claude reads it if needed)",
	mention: "@-mention (contents attached)",
} as const;

export type ReferenceFormat = keyof typeof REFERENCE_FORMATS;

/** Where workspace_present opens a note when the agent gives no hint (OBS-14). */
export const PRESENT_PLACEMENTS = {
	auto: "Auto",
	beside: "Beside the chat",
	tab: "New tab",
} as const;

export type PresentPlacement = keyof typeof PRESENT_PLACEMENTS;

/**
 * Icons Apollo can show for itself on the ribbon, chat tabs and menus, from
 * Obsidian's bundled Lucide set. Subagent rows keep the bot icon whatever
 * this is, because they are agents.
 */
export const APOLLO_ICONS = {
	"bot-message-square": "Chat bot",
	"message-square": "Speech bubble",
	sun: "Sun",
	orbit: "Orbit",
	sparkles: "Sparkles",
} as const;

export type ApolloIcon = keyof typeof APOLLO_ICONS;

export interface ApolloSettings {
	/** Absolute path to the `claude` binary. Empty means auto-detect. */
	cliPath: string;
	/** Permission mode for new chats. */
	defaultPermissionMode: ChatPermissionMode;
	/** Model alias or ID for new chats. */
	defaultModel: string;
	/** Effort for new chats, or "default" for the model's own. */
	defaultEffort: EffortLevel | "default";
	/** Output style for new chats, on top of Claude Code's preset prompt. Empty means the preset alone (§4.4). */
	outputStyle: string;
	openChatsIn: ChatPlacement;
	/** Minutes an idle chat keeps its Claude Code process. 0 keeps it until the chat closes. */
	idleTimeoutMinutes: number;
	referenceFormat: ReferenceFormat;
	/** Register Apollo's in-process MCP server of Obsidian tools (OBS-1). */
	obsidianTools: boolean;
	/** Obsidian tools turned off individually, by tool name. */
	disabledObsidianTools: string[];
	presentPlacement: PresentPlacement;
	/** Focus a presented note instead of leaving focus where it was (OBS-16). */
	presentFocus: boolean;
	/** Presents allowed per turn (OBS-18). */
	presentMaxPerTurn: number;
	/** Present notes the agent creates with Write (OBS-19). */
	autoPresent: boolean;
	/** Show thinking and tool calls in chats that haven't been switched individually. */
	showWork: boolean;
	icon: ApolloIcon;
	/** Prompts that run on a note from its menus (WF-1). */
	workflows: Workflow[];
}

export const DEFAULT_SETTINGS: ApolloSettings = {
	cliPath: "",
	defaultPermissionMode: "default",
	defaultModel: "opus",
	defaultEffort: "default",
	outputStyle: "",
	openChatsIn: "split-right",
	idleTimeoutMinutes: 10,
	referenceFormat: "plain",
	obsidianTools: true,
	disabledObsidianTools: [],
	presentPlacement: "auto",
	presentFocus: false,
	presentMaxPerTurn: 3,
	autoPresent: false,
	showWork: false,
	icon: "bot-message-square",
	workflows: [],
};

/** Control keys for per-tool toggles, which are stored in `disabledObsidianTools`. */
const TOOL_KEY = "obsidianTool:";

/** The keys a setting control can use: a setting, or one Obsidian tool's switch. */
type SettingKey = keyof ApolloSettings | `${typeof TOOL_KEY}${string}`;

// The base PluginSettingTab reads `plugin.settings` by control key. Writes go
// through the plugin, because data.json also holds chat metadata.
export class ApolloSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: ApolloPlugin,
	) {
		super(app, plugin);
	}

	override getControlValue(key: string): unknown {
		if (key.startsWith(TOOL_KEY)) return !this.plugin.settings.disabledObsidianTools.includes(key.slice(TOOL_KEY.length));
		return super.getControlValue(key);
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = this.plugin.settings;
		if (key.startsWith(TOOL_KEY)) {
			const name = key.slice(TOOL_KEY.length);
			const others = settings.disabledObsidianTools.filter((n) => n !== name);
			settings.disabledObsidianTools = value ? others : [...others, name];
		} else {
			(settings as unknown as Record<string, unknown>)[key] = value;
		}
		await this.plugin.save();
		// Tool toggles only show while the tools are on.
		if (key === "obsidianTools") this.update();
		if (key === "showWork") this.plugin.applyShowWork();
		if (key === "icon") this.plugin.applyIcon();
	}

	private async saveWorkflows(workflows: Workflow[]): Promise<void> {
		this.plugin.settings.workflows = workflows;
		await this.saveWorkflowEdit();
		this.update();
	}

	/** Saves a change to a workflow and gives its command the new name. */
	private async saveWorkflowEdit(): Promise<void> {
		this.plugin.registerWorkflowCommands();
		await this.plugin.save();
	}

	/** Each workflow is a page of its own, named after it, with its prompt as the description. */
	private workflowPages(): SettingDefinitionPage<SettingKey>[] {
		return this.plugin.settings.workflows.map((workflow) => ({
			type: "page",
			name: workflowName(workflow),
			desc: workflowPreview(workflow),
			page: () => new WorkflowPage(workflow, () => this.saveWorkflowEdit(), () => this.update()),
		}));
	}

	/** None, then each output style Claude Code last reported. */
	private outputStyles(): Record<string, string> {
		const options: Record<string, string> = { "": "None (Claude Code default)" };
		const current = this.plugin.settings.outputStyle;
		// "default" is Claude Code's prompt without a style, which None already covers.
		const styles = this.plugin.catalogue.outputStyles.filter((s) => s !== "default");
		if (current && !styles.includes(current)) styles.push(current);
		for (const style of styles) options[style] = style;
		return options;
	}

	override getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		return [
			{
				name: "Claude CLI path",
				desc: "Absolute path to the claude binary. Leave empty to auto-detect from your login shell.",
				control: {
					type: "text",
					key: "cliPath",
					validate: (value) => (value && !value.startsWith("/") ? "Must be an absolute path." : undefined),
				},
			},
			{
				name: "Detect Claude CLI",
				desc: "Show the path auto-detection finds.",
				action: () => {
					void resolveShellEnv().then(({ claudePath }) => {
						new Notice(claudePath ? `Found claude at ${claudePath}` : "claude not found on login shell PATH.");
					});
				},
			},
			{
				name: "Default permission mode",
				desc: "Permission mode for new chats. Each chat can switch mode from its header. Auto needs a model that supports it; Haiku doesn't.",
				control: {
					type: "dropdown",
					key: "defaultPermissionMode",
					options: PERMISSION_MODES,
				},
			},
			{
				name: "Default model",
				desc: "Model for new chats. Each chat can switch model from its toolbar, or use /model for older versions.",
				control: {
					type: "dropdown",
					key: "defaultModel",
					options: modelOptions(this.plugin.catalogue.models, this.plugin.settings.defaultModel),
				},
			},
			{
				name: "Default effort",
				desc: "How much Claude thinks in new chats. Default uses each model's own level. Each chat can switch from its toolbar. Models without effort settings, like Haiku, ignore it.",
				control: {
					type: "dropdown",
					key: "defaultEffort",
					options: { default: "Default", ...EFFORT_LEVELS },
				},
			},
			{
				name: "Output style",
				desc: "Output style for new chats.",
				control: {
					type: "dropdown",
					key: "outputStyle",
					options: this.outputStyles(),
				},
			},
			{
				name: "Open new chats in",
				desc: "Where new chats, resumed chats and forks open.",
				control: {
					type: "dropdown",
					key: "openChatsIn",
					options: CHAT_PLACEMENTS,
				},
			},
			{
				name: "Show thinking and tool calls",
				desc: "Show Claude's thinking and tool calls between messages. Off hides them; the status row still says what Claude is doing. Each chat can switch from a message's hover actions, its tab menu or the command.",
				control: { type: "toggle", key: "showWork" },
			},
			{
				name: "Icon",
				desc: "Apollo's icon on the ribbon, chat tabs, the New chat button and Add to chat menus.",
				control: {
					type: "dropdown",
					key: "icon",
					options: APOLLO_ICONS,
				},
			},
			{
				name: "Reference format",
				desc: "How files and folders are added to the input, from @, drag and drop, paste and commands. A plain path costs nothing until Claude decides to read it; an @-mention attaches the file's contents to the message.",
				control: {
					type: "dropdown",
					key: "referenceFormat",
					options: REFERENCE_FORMATS,
				},
			},
			{
				name: "Idle process timeout",
				desc: "Minutes before an idle chat stops its Claude Code process. The chat resumes on your next message. 0 keeps the process until the chat closes.",
				control: {
					type: "number",
					key: "idleTimeoutMinutes",
					min: 0,
					step: 1,
				},
			},
			{
				type: "list",
				heading: "Workflows",
				emptyState: `No workflows yet. A workflow is a prompt you run on a note from its right-click menu or the command palette, with ${FILE_PLACEHOLDER} where a file goes, if it uses one.`,
				addItem: {
					name: "Add workflow",
					action: () => void this.saveWorkflows([...this.plugin.settings.workflows, newWorkflow()]),
				},
				onDelete: (index) => void this.saveWorkflows(this.plugin.settings.workflows.filter((_, i) => i !== index)),
				onReorder: (from, to) => {
					const workflows = [...this.plugin.settings.workflows];
					const [moved] = workflows.splice(from, 1);
					if (moved) workflows.splice(to, 0, moved);
					void this.saveWorkflows(workflows);
				},
				items: this.workflowPages(),
			},
			{
				type: "group",
				heading: "Obsidian tools",
				items: [
					{
						name: "Include Obsidian tools",
						desc: "Gives Claude tools that use Obsidian's own API: links and backlinks, outlines, frontmatter and tag edits, link-safe moves, trash, opening notes for you to look at, and saving workflows. They run inside Obsidian, so there's no extra process. Read-only tools run without asking; the rest follow the chat's permission mode. Applies from a chat's next Claude Code process.",
						control: { type: "toggle", key: "obsidianTools" },
					},
					{
						type: "page",
						name: "Choose tools",
						desc: "Turn individual Obsidian tools on or off.",
						displayValue: () => {
							const on = OBSIDIAN_TOOLS.filter((t) => !this.plugin.settings.disabledObsidianTools.includes(t.name)).length;
							return `${on} of ${OBSIDIAN_TOOLS.length} on`;
						},
						visible: () => this.plugin.settings.obsidianTools,
						items: OBSIDIAN_TOOLS.map((t) => ({
							name: t.name,
							desc: t.requires ? `${t.summary} Only offered when ${t.requires} is enabled.` : t.summary,
							control: { type: "toggle" as const, key: `${TOOL_KEY}${t.name}` },
						})),
					},
					{
						name: "Present: default placement",
						desc: "Where workspace_present opens a note when Claude doesn't say. Auto reuses a note already open, then this chat's presentation pane, then a tab beside your last note, and otherwise splits the chat.",
						control: { type: "dropdown", key: "presentPlacement", options: PRESENT_PLACEMENTS },
					},
					{
						name: "Present: focus the note",
						desc: "Move the cursor to a presented note. Off keeps it where it was, usually the chat input.",
						control: { type: "toggle", key: "presentFocus" },
					},
					{
						name: "Present: max per turn",
						desc: "Notes Claude can open for you in one turn. Past the limit, it lists them as links instead.",
						control: { type: "number", key: "presentMaxPerTurn", min: 1, step: 1 },
					},
					{
						name: "Auto-present new notes",
						desc: "Open notes Claude creates with Write, the same way as workspace_present, within the same limit.",
						control: { type: "toggle", key: "autoPresent" },
					},
				],
			},
		];
	}
}

/**
 * One workflow's name and prompt (WF-1). Drawn by hand rather than from
 * definitions: redrawing the tab while a declarative page is open empties
 * the page, so the list picks up a new name when you leave instead.
 */
class WorkflowPage extends SettingPage {
	private changed = false;

	constructor(
		private readonly workflow: Workflow,
		private readonly save: () => Promise<void>,
		private readonly onLeave: () => void,
	) {
		super();
		this.title = workflowName(workflow);
	}

	override display(): void {
		this.containerEl.empty();
		new SettingGroup(this.containerEl)
			.addSetting((setting) =>
				setting
					.setName("Name")
					.setDesc("What the menu and the command palette show.")
					.addText((text) =>
						text
							.setPlaceholder("Untitled workflow")
							.setValue(this.workflow.name)
							.onChange((value) => {
								this.workflow.name = value;
								this.changed = true;
								void this.save();
							}),
					),
			)
			.addSetting((setting) =>
				setting
					.setName("Prompt")
					.setDesc(
						`Goes to a new chat as written. ${FILE_PLACEHOLDER} becomes a file's path, written as the Reference format setting says: the note whose menu you used, or from the command palette, one you pick. Leave it out if the workflow isn't about a file. Start with /skill-name to run a skill.`,
					)
					.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.setValue(this.workflow.prompt).onChange((value) => {
							this.workflow.prompt = value;
							this.changed = true;
							void this.save();
						});
					}),
			)
			.addSetting((setting) =>
				setting
					.setName("Send immediately")
					.setDesc("Turn this off to open the chat with the prompt in the input and the cursor after it, so you can finish it and send it yourself, as with /skill-name and an argument.")
					.addToggle((toggle) =>
						toggle.setValue(this.workflow.send).onChange((value) => {
							this.workflow.send = value;
							void this.save();
						}),
					),
			)
			.addSetting((setting) =>
				setting
					.setName("Show in menu")
					.setDesc("List it when you right-click in a note, and in a note's ⋯ and file explorer menus. It's always in the command palette.")
					.addToggle((toggle) =>
						toggle.setValue(this.workflow.showInMenu).onChange((value) => {
							this.workflow.showInMenu = value;
							void this.save();
						}),
					),
			);
	}

	override hide(): void {
		super.hide();
		if (this.changed) this.onLeave();
	}
}
