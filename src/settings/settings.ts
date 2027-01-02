import type { EffortLevel } from "@anthropic-ai/claude-agent-sdk";
import { Notice, PluginSettingTab, SettingGroup, SettingPage, type App, type SettingDefinitionItem, type SettingDefinitionPage } from "obsidian";
import { resolveShellEnv } from "../claude/cli";
import { EFFORT_LEVELS, modelOptions, oneOf, PERMISSION_MODES, type ChatPermissionMode } from "../chat/chat-options";
import { isRecord, strings } from "../ui/format";
import type ApolloPlugin from "../main";
import { OBSIDIAN_TOOLS } from "../obsidian/vault-tools";
import { FILE_PLACEHOLDER, loadWorkflow, newWorkflow, uniqueWorkflowNames, workflowPreview, type Workflow } from "./workflows";

/** Where new chats open (TAB-2). */
export const CHAT_PLACEMENTS = {
	tab: "New tab",
	"split-right": "Split right",
	"split-down": "Split down",
	"right-sidebar": "Right sidebar",
} as const;

export type ChatPlacement = keyof typeof CHAT_PLACEMENTS;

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
	/** Register Apollo's in-process MCP server of Obsidian tools (OBS-1). */
	obsidianTools: boolean;
	/** Obsidian tools turned off individually, by tool name. */
	disabledObsidianTools: string[];
	presentPlacement: PresentPlacement;
	/** Focus a presented note instead of leaving focus where it was (OBS-16). */
	presentFocus: boolean;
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
	obsidianTools: true,
	disabledObsidianTools: [],
	presentPlacement: "auto",
	presentFocus: false,
	autoPresent: false,
	showWork: false,
	icon: "bot-message-square",
	workflows: [],
};

/**
 * Settings from `data.json`. A value that isn't valid, such as an option a
 * later version dropped or a hand-edited one, falls back to its default, and
 * keys Apollo no longer uses are left out, so the next save removes them.
 */
export function loadSettings(saved: Record<string, unknown>): ApolloSettings {
	const text = (key: "cliPath" | "defaultModel" | "outputStyle"): string => {
		const value = saved[key];
		return typeof value === "string" ? value : DEFAULT_SETTINGS[key];
	};
	const flag = (key: "obsidianTools" | "presentFocus" | "autoPresent" | "showWork"): boolean => {
		const value = saved[key];
		return typeof value === "boolean" ? value : DEFAULT_SETTINGS[key];
	};
	const { idleTimeoutMinutes, disabledObsidianTools, workflows } = saved;
	return {
		cliPath: text("cliPath"),
		defaultPermissionMode: oneOf(PERMISSION_MODES, saved.defaultPermissionMode) ?? DEFAULT_SETTINGS.defaultPermissionMode,
		defaultModel: text("defaultModel") || DEFAULT_SETTINGS.defaultModel,
		defaultEffort: oneOf(EFFORT_LEVELS, saved.defaultEffort) ?? DEFAULT_SETTINGS.defaultEffort,
		outputStyle: text("outputStyle"),
		openChatsIn: oneOf(CHAT_PLACEMENTS, saved.openChatsIn) ?? DEFAULT_SETTINGS.openChatsIn,
		idleTimeoutMinutes:
			typeof idleTimeoutMinutes === "number" && idleTimeoutMinutes >= 0 ? idleTimeoutMinutes : DEFAULT_SETTINGS.idleTimeoutMinutes,
		obsidianTools: flag("obsidianTools"),
		disabledObsidianTools: strings(disabledObsidianTools),
		presentPlacement: oneOf(PRESENT_PLACEMENTS, saved.presentPlacement) ?? DEFAULT_SETTINGS.presentPlacement,
		presentFocus: flag("presentFocus"),
		autoPresent: flag("autoPresent"),
		showWork: flag("showWork"),
		icon: oneOf(APOLLO_ICONS, saved.icon) ?? DEFAULT_SETTINGS.icon,
		workflows: Array.isArray(workflows) ? workflows.filter(isRecord).map(loadWorkflow) : [],
	};
}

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

	private async findCli(): Promise<void> {
		const { claudePath } = await resolveShellEnv();
		new Notice(claudePath ? `Found claude at ${claudePath}` : "Couldn't find claude on your login shell's PATH.");
	}

	/** Each workflow is a page of its own, named after it, with its prompt as the description. */
	private workflowPages(): SettingDefinitionPage<SettingKey>[] {
		const { workflows } = this.plugin.settings;
		const names = uniqueWorkflowNames(workflows);
		return workflows.map((workflow, i) => ({
			type: "page",
			name: names[i],
			desc: workflowPreview(workflow),
			page: () => new WorkflowPage(workflow, names[i], () => this.saveWorkflowEdit(), () => this.update()),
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
				name: "Icon",
				desc: "Used on the ribbon, chat tabs, the New chat button and Add to chat menus.",
				control: {
					type: "dropdown",
					key: "icon",
					options: APOLLO_ICONS,
				},
			},
			{
				name: "Default permission mode",
				desc: "How new chats handle permissions. Each chat can change it from its toolbar. Auto needs a model that supports it, which rules out some older ones.",
				control: {
					type: "dropdown",
					key: "defaultPermissionMode",
					options: PERMISSION_MODES,
				},
			},
			{
				name: "Default model",
				desc: "Model for new chats. Change it per chat from the toolbar, or use /model for older versions.",
				control: {
					type: "dropdown",
					key: "defaultModel",
					options: modelOptions(this.plugin.catalogue.models, this.plugin.settings.defaultModel),
				},
			},
			{
				name: "Default effort",
				desc: "How hard Claude thinks in new chats. Default uses the model's own level. Change it per chat from the toolbar. Models without effort levels, like Haiku 4.5, ignore it.",
				control: {
					type: "dropdown",
					key: "defaultEffort",
					options: { default: "Default", ...EFFORT_LEVELS },
				},
			},
			{
				name: "Output style",
				desc: "How Claude writes in new chats, from Claude Code's output styles.",
				control: {
					type: "dropdown",
					key: "outputStyle",
					options: this.outputStyles(),
				},
			},
			{
				name: "Open new chats in",
				desc: "Where new, resumed and forked chats open.",
				control: {
					type: "dropdown",
					key: "openChatsIn",
					options: CHAT_PLACEMENTS,
				},
			},
			{
				name: "Show thinking and tool calls",
				desc: "Show Claude's thinking and tool calls between messages. When off, the status row still shows what Claude is doing. Double-click it to toggle for one chat.",
				control: { type: "toggle", key: "showWork" },
			},
			{
				type: "list",
				heading: "Workflows",
				emptyState: `No workflows yet. A workflow is a saved prompt you run from a note's right-click menu or the command palette. Put ${FILE_PLACEHOLDER} where the file's path goes.`,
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
						desc: "Gives Claude tools built on Obsidian's API: links, outlines, properties, tags, link-safe moves, trash, showing you notes and saving workflows. They run inside Obsidian. Read-only tools run without asking; the rest follow the chat's permission mode. Takes effect the next time a chat starts Claude Code.",
						control: { type: "toggle", key: "obsidianTools" },
					},
					{
						type: "page",
						name: "Choose tools",
						desc: "Turn individual tools on or off.",
						displayValue: () => {
							const on = OBSIDIAN_TOOLS.filter((t) => !this.plugin.settings.disabledObsidianTools.includes(t.name)).length;
							return `${on} of ${OBSIDIAN_TOOLS.length} on`;
						},
						visible: () => this.plugin.settings.obsidianTools,
						items: OBSIDIAN_TOOLS.map((t) => ({
							name: t.name,
							desc: t.requires ? `${t.summary} Needs ${t.requires} enabled.` : t.summary,
							control: { type: "toggle" as const, key: `${TOOL_KEY}${t.name}` },
						})),
					},
					{
						name: "Note placement",
						desc: "Where Claude opens a note when it doesn't say. Auto tries, in order: the note's tab if it's already open, this chat's note pane, a tab beside your last note, then a split beside the chat.",
						control: { type: "dropdown", key: "presentPlacement", options: PRESENT_PLACEMENTS },
					},
					{
						name: "Focus opened notes",
						desc: "Move the cursor into a note Claude opens. Off leaves it where it was, usually the chat input.",
						control: { type: "toggle", key: "presentFocus" },
					},
					{
						name: "Open new notes",
						desc: "Open notes Claude creates, using the same placement and limit.",
						control: { type: "toggle", key: "autoPresent" },
					},
				],
			},
			{
				type: "group",
				heading: "Installation",
				items: [
					{
						name: "Claude CLI path",
						desc: "Path to the claude binary. Leave empty to find it through your login shell.",
						control: {
							type: "text",
							key: "cliPath",
							validate: (value) => (value && !value.startsWith("/") ? "Use an absolute path, starting with /." : undefined),
						},
					},
					{
						name: "Find Claude CLI",
						desc: "Check which path Apollo finds on its own.",
						action: () => void this.findCli(),
					},
					{
						name: "Idle timeout",
						desc: "Minutes before an idle chat stops its Claude Code process. It restarts on your next message. 0 keeps it running until the chat closes.",
						control: {
							type: "number",
							key: "idleTimeoutMinutes",
							min: 0,
							step: 1,
						},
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
		title: string,
		private readonly save: () => Promise<void>,
		private readonly onLeave: () => void,
	) {
		super();
		this.title = title;
	}

	override display(): void {
		this.containerEl.empty();
		new SettingGroup(this.containerEl)
			.addSetting((setting) =>
				setting
					.setName("Name")
					.setDesc("Shown in menus and the command palette.")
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
						`Sent to a new chat as written. ${FILE_PLACEHOLDER} becomes a file's path, the note whose menu you used, or one you pick from the command palette. Leave it out if the workflow doesn't need a file. Start with /skill-name to run a skill.`,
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
					.setDesc("Turn off to open the chat with the prompt in the input and the cursor at the end, so you can add to it before sending.")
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
					.setDesc("List it in the right-click menu, a note's ⋯ menu and the file explorer menu. It's always in the command palette.")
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
